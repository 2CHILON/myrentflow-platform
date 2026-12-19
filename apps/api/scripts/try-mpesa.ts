import { setTimeout as sleep } from 'node:timers/promises';
import { DarajaGateway } from '../src/modules/payments/daraja.js';
import type { MpesaAccount } from '../src/modules/payments/mpesa-gateway.js';
import { kenyanPhone } from '../src/modules/payments/payment.schemas.js';

/**
 * Checks the Daraja sandbox credentials in apps/api/.env by sending one test
 * prompt for KES 1. It needs no database and only ever uses the sandbox.
 *
 *   npm run mpesa:try -- 0712345678
 */

function setting(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is empty in apps/api/.env`);
  return value;
}

async function main() {
  const phone = kenyanPhone.safeParse(process.argv[2] ?? '');
  if (!phone.success) throw new Error('Give a phone number: npm run mpesa:try -- 0712345678');

  const account: MpesaAccount = {
    environment: 'sandbox',
    consumerKey: setting('MPESA_SANDBOX_CONSUMER_KEY'),
    consumerSecret: setting('MPESA_SANDBOX_CONSUMER_SECRET'),
    passkey: setting('MPESA_SANDBOX_PASSKEY'),
    shortcode: process.env.MPESA_SANDBOX_SHORTCODE || '174379',
  };

  const daraja = new DarajaGateway();
  const id = await daraja.requestPayment(account, {
    phone: phone.data,
    amount: 1,
    reference: 'TEST',
    // Safaricom requires an https address; this script asks for the result instead.
    callbackUrl: process.env.MPESA_CALLBACK_BASE_URL || 'https://example.com',
  });
  console.log('Credentials work. Prompt accepted by the sandbox; waiting for the result...');

  for (let attempt = 1; attempt <= 12; attempt += 1) {
    await sleep(8_000);
    const outcome = await daraja.queryPayment(account, id);
    if (outcome.state === 'paid') return console.log('Result: paid');
    if (outcome.state === 'failed') return console.log(`Result: not paid. ${outcome.reason}`);
    console.log(`Still waiting (${attempt} of 12)`);
  }
  console.log('No result yet. The credentials work, but the sandbox did not finish the payment.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
