import { z } from 'zod';
import { env } from '../src/config/env.js';
import { GmailMailer } from '../src/lib/gmail-mailer.js';

/**
 * Checks the Gmail settings in apps/api/.env by sending one test email.
 *
 *   npm run email:try -- you@example.com
 */
async function main() {
  const to = z.email().safeParse(process.argv[2]);
  if (!to.success) throw new Error('Give an address: npm run email:try -- you@example.com');
  if (!env.GMAIL_USER || !env.GMAIL_APP_PASSWORD) {
    throw new Error('GMAIL_USER and GMAIL_APP_PASSWORD are empty in apps/api/.env');
  }

  const gmail = new GmailMailer({ user: env.GMAIL_USER, appPassword: env.GMAIL_APP_PASSWORD });
  try {
    await gmail.send({
      to: to.data,
      subject: 'MyRentFlow can send emails',
      text: 'This is a test. If you can read it, login codes and receipts will arrive too.',
    });
    console.log('Gmail accepted the email. Look in the inbox, and in spam if it is not there.');
  } finally {
    gmail.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
