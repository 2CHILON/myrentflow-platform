import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import mongoose, { isValidObjectId } from 'mongoose';
import { env } from '../../config/env.js';
import { AppError } from '../../errors/app-error.js';
import { isDuplicateKey } from '../../lib/duplicate-key.js';
import { logger } from '../../lib/logger.js';
import type { Scope } from '../access/scope.js';
import { scopedRepository } from '../access/scoped-repository.js';
import { ChargeModel } from '../billing/charge.model.js';
import { UnitModel } from '../properties/unit.model.js';
import { TenancyModel } from '../tenancies/tenancy.model.js';
import { UserModel } from '../users/user.model.js';
import { announcePayment, applyConfirmation } from './confirmation.js';
import { failureReason } from './daraja.js';
import { mpesa, paymentRouteFor } from './mpesa-account.js';
import { MpesaRejectedError } from './mpesa-gateway.js';
import { PaymentModel, toPaymentView, type PaymentDocument } from './payment.model.js';
import { kenyanPhone, type StartPaymentInput, type StkCallback } from './payment.schemas.js';

const MINUTE = 60_000;
const PROMPT_LIFETIME = 5 * MINUTE;
const KEEP_ASKING_FOR = 24 * 60 * MINUTE;
const MPESA_LIMIT = 250_000;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const payments = (scope: Scope) =>
  scopedRepository(PaymentModel, scope, { property: 'propertyId', tenancy: 'tenancyId' });

async function totalOwed(tenancyId: mongoose.Types.ObjectId) {
  const open = await ChargeModel.find({ tenancyId, $expr: { $lt: ['$amountPaid', '$amount'] } });
  return open.reduce((sum, charge) => sum + charge.amount - charge.amountPaid, 0);
}

async function payerPhone(userId: string, given?: string) {
  if (given) return given;
  const user = await UserModel.findById(userId);
  const saved = kenyanPhone.safeParse(user?.phone ?? '');
  if (!saved.success) throw AppError.badRequest('Give the M-Pesa phone number to pay from');
  return saved.data;
}

const tenancyOf = (scope: Scope) => {
  if (scope.tenancyId === undefined) throw AppError.forbidden();
  return scopedRepository(TenancyModel, scope, { tenancy: '_id' }).getById(scope.tenancyId);
};

/** Tells the tenant's app which Pay screen to show. */
export async function getPaymentOptions(scope: Scope) {
  const tenancy = await tenancyOf(scope);
  const route = await paymentRouteFor(tenancy.organizationId, tenancy.propertyId);
  if (route.mode === 'none') return { mode: route.mode };
  const unit = await UnitModel.findById(tenancy.unitId);
  const { mode, kind, number } = route;
  // A Paybill asks for an account number; a Till does not.
  return { mode, kind, number, accountNumber: kind === 'paybill' ? unit?.doorNumber : null };
}

/** Sends the PIN prompt. The payment only counts once Safaricom confirms it. */
export async function startPayment(scope: Scope, input: StartPaymentInput) {
  const tenancy = await tenancyOf(scope);
  const route = await paymentRouteFor(tenancy.organizationId, tenancy.propertyId);
  if (route.mode === 'manual') {
    throw AppError.conflict(
      `Pay ${route.kind} ${route.number} with M-Pesa, then report the M-Pesa code`,
    );
  }
  if (route.mode === 'none') {
    throw AppError.conflict('M-Pesa payments are not set up for this property yet');
  }
  if (!env.MPESA_CALLBACK_BASE_URL) throw AppError.conflict('M-Pesa payments are not set up yet');
  const account = await route.credentials();
  const phone = await payerPhone(scope.userId, input.phone);
  const amount = input.amount ?? (await totalOwed(tenancy._id));
  if (amount === 0) throw AppError.badRequest('Nothing is owed; give an amount to pay ahead');
  if (amount > MPESA_LIMIT) {
    throw AppError.badRequest('M-Pesa allows up to 250,000 at once; give a smaller amount');
  }

  const waiting = await PaymentModel.findOne({ tenancyId: tenancy._id, status: 'pending' });
  if (waiting) await checkPayment(waiting);

  const token = randomBytes(32).toString('base64url');
  let payment: PaymentDocument;
  try {
    payment = await PaymentModel.create({
      organizationId: tenancy.organizationId,
      propertyId: tenancy.propertyId,
      unitId: tenancy.unitId,
      tenancyId: tenancy._id,
      method: 'mpesa',
      amount,
      phone,
      callbackTokenHash: sha256(token),
      ...(route.connectionId ? { connectionId: route.connectionId } : {}),
    });
  } catch (error) {
    if (isDuplicateKey(error)) {
      throw AppError.conflict('A payment is already waiting for your M-Pesa PIN');
    }
    throw error;
  }

  // Saved first: even if Safaricom's answer is lost, its confirmation finds the payment.
  try {
    const unit = await UnitModel.findById(tenancy.unitId);
    const checkoutRequestId = await mpesa.requestPayment(account, {
      phone,
      amount,
      reference: unit?.doorNumber ?? 'Rent',
      callbackUrl: `${env.MPESA_CALLBACK_BASE_URL}/callbacks/mpesa/${payment.id as string}/${token}`,
    });
    await PaymentModel.updateOne({ _id: payment._id }, { checkoutRequestId });
  } catch (error) {
    logger.error({ err: error, paymentId: payment.id }, 'M-Pesa prompt failed');
    const refused = error instanceof MpesaRejectedError;
    await PaymentModel.updateOne(
      { _id: payment._id, status: 'pending' },
      refused
        ? { status: 'failed', failureReason: 'M-Pesa did not accept the request' }
        : { status: 'unconfirmed' },
    );
    throw new AppError(
      502,
      'MPESA_UNAVAILABLE',
      refused
        ? 'M-Pesa did not accept the request, please try again later'
        : 'M-Pesa did not answer. If you entered your PIN, wait for the receipt before paying again',
    );
  }
  return payment;
}

/** Safaricom may send the same confirmation more than once; repeating it changes nothing. */
async function confirmPayment(payment: PaymentDocument, mpesaReceipt?: string) {
  const confirmed = await mongoose.connection.transaction((session) =>
    applyConfirmation(
      payment,
      { from: ['pending', 'unconfirmed', 'failed'], mpesaReceipt },
      session,
    ),
  );
  if (confirmed) {
    await announcePayment(payment);
  } else if (mpesaReceipt) {
    // Confirmed earlier by asking Safaricom, which does not return the code.
    await PaymentModel.updateOne(
      { _id: payment._id, mpesaReceipt: { $exists: false } },
      { mpesaReceipt },
    );
  }
}

async function failPayment(payment: PaymentDocument, reason: string) {
  await PaymentModel.updateOne(
    { _id: payment._id, status: { $in: ['pending', 'unconfirmed'] } },
    { status: 'failed', failureReason: reason },
  );
}

/**
 * Safaricom's confirmation. We do not rely on it being signed, so anyone could
 * try to post a fake one; each payment's address therefore holds a long random
 * secret, and the prompt id and the amount must match too.
 */
export async function handleCallback(paymentId: string, token: string, callback: StkCallback) {
  const payment = isValidObjectId(paymentId)
    ? await PaymentModel.findById(paymentId).select('+callbackTokenHash')
    : null;
  const given = Buffer.from(sha256(token));
  if (
    !payment?.callbackTokenHash ||
    !timingSafeEqual(Buffer.from(payment.callbackTokenHash), given)
  ) {
    throw AppError.notFound();
  }

  const { CheckoutRequestID, ResultCode, CallbackMetadata } = callback.Body.stkCallback;
  if (payment.checkoutRequestId && payment.checkoutRequestId !== CheckoutRequestID) {
    logger.error({ paymentId }, 'M-Pesa confirmation is for another prompt');
    return;
  }
  if (ResultCode !== 0) {
    await failPayment(payment, failureReason(ResultCode));
    return;
  }

  const item = (name: string) => CallbackMetadata?.Item.find((i) => i.Name === name)?.Value;
  const receipt = item('MpesaReceiptNumber');
  if (Number(item('Amount')) !== payment.amount || !receipt) {
    logger.error({ paymentId }, 'M-Pesa confirmation does not match the payment; check by hand');
    return;
  }
  try {
    await confirmPayment(payment, String(receipt));
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    logger.error({ paymentId }, 'This M-Pesa code already settled another payment');
  }
}

/** Asks Safaricom about a payment that has not been confirmed yet. */
async function checkPayment(payment: PaymentDocument) {
  if (payment.checkoutRequestId) {
    try {
      const route = await paymentRouteFor(payment.organizationId, payment.propertyId);
      // Only the account that sent the prompt knows about it.
      const same =
        route.mode === 'prompt' &&
        String(route.connectionId ?? '') === String(payment.connectionId ?? '');
      if (same) {
        const outcome = await mpesa.queryPayment(
          await route.credentials(),
          payment.checkoutRequestId,
        );
        if (outcome.state === 'paid') return await confirmPayment(payment);
        if (outcome.state === 'failed') return await failPayment(payment, outcome.reason);
      }
    } catch (error) {
      logger.warn({ err: error, paymentId: payment.id }, 'Could not check a payment with M-Pesa');
    }
  }
  // No answer is not a "no": the tenant may try again, and we keep asking.
  if (payment.createdAt.getTime() < Date.now() - PROMPT_LIFETIME) {
    await PaymentModel.updateOne(
      { _id: payment._id, status: 'pending' },
      { status: 'unconfirmed' },
    );
  }
}

/** System job: settles payments whose confirmation never reached us. */
export async function checkOpenPayments(now = new Date()) {
  const open = await PaymentModel.find({
    status: { $in: ['pending', 'unconfirmed'] },
    createdAt: {
      $gt: new Date(now.getTime() - KEEP_ASKING_FOR),
      $lt: new Date(now.getTime() - MINUTE),
    },
  });
  for (const payment of open) await checkPayment(payment);
}

export async function getPayment(scope: Scope, paymentId: string) {
  return toPaymentView(await payments(scope).getById(paymentId));
}

export async function listPayments(scope: Scope, propertyId?: string) {
  const list = await payments(scope)
    .find(propertyId === undefined ? {} : { propertyId })
    .sort({ createdAt: -1 })
    .limit(200);
  return list.map(toPaymentView);
}
