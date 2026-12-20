import { createTransport } from 'nodemailer';
import { env } from '../config/env.js';
import { AppError } from '../errors/app-error.js';
import { emailPage } from './email-page.js';
import { logger } from './logger.js';
import { setMailer, type Email, type Mailer } from './mailer.js';

export interface GmailAccount {
  user: string;
  appPassword: string;
}

/** The small part of Nodemailer used here, so tests can stand in for Gmail. */
export interface Transport {
  sendMail(mail: {
    from: { name: string; address: string };
    to: string;
    subject: string;
    text: string;
    html: string;
  }): Promise<unknown>;
  close(): void;
}

function connectToGmail({ user, appPassword }: GmailAccount): Transport {
  return createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true, // encrypted from the first byte
    auth: { user, pass: appPassword },
    // Reuses a few connections: Gmail refuses accounts that log in again for every email.
    pool: true,
    maxConnections: 3,
    // Someone is waiting for a login code, so give up long before the default 2 minutes.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    // An email never needs to read a file or a web page from the server.
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

/** Sends through a Gmail account with an app password. Personal accounts: 500 emails a day. */
export class GmailMailer implements Mailer {
  constructor(
    private readonly account: GmailAccount,
    private readonly transport: Transport = connectToGmail(account),
  ) {}

  async send(email: Email): Promise<void> {
    try {
      await this.transport.sendMail({
        // Gmail only sends as the account itself; the name is what people see.
        from: { name: 'MyRentFlow', address: this.account.user },
        to: email.to,
        // In front, so the code can be read and copied from a phone's notification.
        // What it is for stays in the heading and the first words of the email.
        subject: email.code ? `${email.code} is your MyRentFlow code` : email.subject,
        // Mail apps show the designed version, or the plain one if they cannot.
        text: email.text,
        html: emailPage(email),
      });
    } catch (error) {
      logger.error({ err: error }, 'Gmail did not accept an email');
      throw new AppError(
        503,
        'EMAIL_NOT_SENT',
        'We could not send the email. Please try again in a few minutes',
      );
    }
  }

  /** Closes the open connections, so that a script or the server can stop. */
  close(): void {
    this.transport.close();
  }
}

/** Sends all emails through Gmail from now on. Null when the settings name no account. */
export function connectGmail(): GmailMailer | null {
  const { GMAIL_USER: user, GMAIL_APP_PASSWORD: appPassword } = env;
  if (!user || !appPassword) return null;
  const gmail = new GmailMailer({ user, appPassword });
  setMailer(gmail);
  return gmail;
}
