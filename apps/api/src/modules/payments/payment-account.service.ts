import { Types } from 'mongoose';
import { env } from '../../config/env.js';
import { AppError } from '../../errors/app-error.js';
import { logger } from '../../lib/logger.js';
import { mailer } from '../../lib/mailer.js';
import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { staffEmails } from '../memberships/staff-contacts.js';
import { PropertyModel } from '../properties/property.model.js';
import { UserModel } from '../users/user.model.js';
import { credentialsOf, lockKeys, mpesa } from './mpesa-account.js';
import { MpesaRejectedError } from './mpesa-gateway.js';
import {
  PaymentAccountModel,
  toPaymentAccountView,
  type PaymentAccountDocument,
} from './payment-account.model.js';
import type { SaveAccountInput } from './payment-account.schemas.js';
import { PaymentModel } from './payment.model.js';

/** No property field: only organization-wide roles (owner, property manager) get in. */
const accounts = (scope: Scope) => scopedRepository(PaymentAccountModel, scope);

export async function listAccounts(scope: Scope) {
  return (await accounts(scope).find().sort({ createdAt: 1 })).map(toPaymentAccountView);
}

/** While a tenant is typing their PIN, the account they are paying must not change. */
async function refuseWhilePaying(scope: Scope, propertyId?: string | null) {
  const paying = await PaymentModel.exists({
    organizationId: scope.organizationId,
    status: 'pending',
    ...(propertyId ? { propertyId } : {}),
  });
  if (paying) {
    throw AppError.conflict('A tenant is paying right now; try again in a few minutes');
  }
}

/**
 * Whoever changes the Till can redirect the rent, so every change is emailed to
 * all owners and managers, and to the landlords whose rent it is.
 */
async function alertEveryone(scope: Scope, account: PaymentAccountDocument, change: string) {
  try {
    const [to, user, property] = await Promise.all([
      staffEmails(scope.organizationId, ['property_manager', 'landlord'], account.propertyId),
      UserModel.findById(scope.userId),
      account.propertyId ? PropertyModel.findById(account.propertyId) : null,
    ]);
    const where = property?.name ?? 'all properties without their own account';
    const who = `${user?.name ?? 'Someone'} (${user?.email ?? 'unknown'})`;
    const subject = `Payment account changed: ${where}`;
    const text = [
      `${who} ${change} for ${where}: ${account.kind} ${account.number}.`,
      'If you did not expect this, contact them now: this account receives the rent.',
    ].join('\n\n');
    await Promise.all(to.map((email) => mailer.send({ to: email, subject, text })));
  } catch (error) {
    logger.error({ err: error, accountId: account.id as string }, 'Payment account alert failed');
  }
}

/** Replaces the whole account, keys included; new keys start untested. */
export async function saveAccount(scope: Scope, input: SaveAccountInput) {
  const propertyId = input.propertyId ?? null;
  if (propertyId) {
    await scopedRepository(PropertyModel, scope, { property: '_id' }).getById(propertyId);
  }
  await refuseWhilePaying(scope, propertyId);

  const { kind, number, storeNumber, keys } = input;
  const { organizationId } = scope;
  const connectionId = new Types.ObjectId();
  const encryptedKeys = keys && lockKeys(keys, organizationId, connectionId);
  const account = await PaymentAccountModel.findOneAndUpdate(
    { organizationId, propertyId }, // from the scope, never the client
    {
      $set: {
        kind,
        number,
        connectionId,
        hasKeys: Boolean(encryptedKeys),
        updatedBy: scope.userId,
        ...(storeNumber ? { storeNumber } : {}),
        ...(encryptedKeys ? { encryptedKeys } : {}),
      },
      $unset: {
        verifiedAt: 1,
        testRequestId: 1,
        ...(storeNumber ? {} : { storeNumber: 1 }),
        ...(encryptedKeys ? {} : { encryptedKeys: 1 }),
      },
    },
    { upsert: true, returnDocument: 'after' },
  );
  await alertEveryone(scope, account, 'set the payment account');
  return toPaymentAccountView(account);
}

/** Deletes the account together with its keys. Payments and receipts stay. */
export async function removeAccount(scope: Scope, accountId: string) {
  const account = await accounts(scope).getById(accountId);
  await refuseWhilePaying(scope, account.propertyId?.toString());
  await accounts(scope).deleteOne({ _id: account._id });
  await alertEveryone(scope, account, 'removed the payment account');
}

/** Sends a KES 1 prompt into the account, to prove that the keys and number work. */
export async function startTest(scope: Scope, accountId: string, phone: string) {
  const account = await accounts(scope).getById(accountId);
  if (!env.MPESA_CALLBACK_BASE_URL) throw AppError.conflict('M-Pesa payments are not set up yet');
  const credentials = await credentialsOf(account);
  let testRequestId: string;
  try {
    testRequestId = await mpesa.requestPayment(credentials, {
      phone,
      amount: 1,
      reference: 'TEST',
      // Nothing listens there: we ask Safaricom for the result instead.
      callbackUrl: `${env.MPESA_CALLBACK_BASE_URL}/callbacks/mpesa/test`,
    });
  } catch (error) {
    logger.warn({ err: error, accountId }, 'M-Pesa account test failed');
    throw new AppError(
      502,
      'MPESA_UNAVAILABLE',
      error instanceof MpesaRejectedError
        ? 'Safaricom did not accept these details; check the numbers and keys'
        : 'Safaricom did not answer, please try again',
    );
  }
  await PaymentAccountModel.updateOne(
    { _id: account._id, connectionId: account.connectionId },
    { testRequestId },
  );
}

/** Asks what became of the test; once it is paid, prompts are switched on. */
export async function finishTest(scope: Scope, accountId: string) {
  const account = await accounts(scope).getById(accountId);
  if (account.verifiedAt) {
    return { test: 'paid', reason: null, account: toPaymentAccountView(account) };
  }
  if (!account.testRequestId) throw AppError.conflict('Send the KES 1 test first');

  const outcome = await mpesa.queryPayment(await credentialsOf(account), account.testRequestId);
  if (outcome.state !== 'paid') {
    const reason = outcome.state === 'failed' ? outcome.reason : null;
    return { test: outcome.state, reason, account: toPaymentAccountView(account) };
  }
  const verified = await PaymentAccountModel.findOneAndUpdate(
    { _id: account._id, connectionId: account.connectionId },
    { verifiedAt: new Date() },
    { returnDocument: 'after' },
  );
  if (!verified) throw AppError.conflict('The account was changed during the test');
  await alertEveryone(scope, verified, 'switched on automatic payments');
  return { test: 'paid', reason: null, account: toPaymentAccountView(verified) };
}
