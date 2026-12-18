import { logger } from './logger.js';

export interface Email {
  to: string;
  subject: string;
  text: string;
}

/**
 * Anything that can send an email. Auth code depends only on this interface, so
 * the console mailer used in development can be replaced by Amazon SES later
 * (aws-infra branch) without touching any auth logic.
 */
export interface Mailer {
  send(email: Email): Promise<void>;
}

/** Development mailer: prints the email to the API logs instead of sending it. */
export class ConsoleMailer implements Mailer {
  async send(email: Email): Promise<void> {
    logger.info({ to: email.to, subject: email.subject }, `\n📧 ${email.subject}\n${email.text}\n`);
  }
}

/** Test mailer: keeps every email in memory so tests can read the codes. */
export class MemoryMailer implements Mailer {
  readonly sent: Email[] = [];

  async send(email: Email): Promise<void> {
    this.sent.push(email);
  }

  lastTo(to: string): Email | undefined {
    return this.sent.findLast((email) => email.to === to);
  }
}

let current: Mailer = new ConsoleMailer();

export const mailer: Mailer = {
  send: (email) => current.send(email),
};

/** Swap the active mailer (used by tests and, later, by the SES setup). */
export function setMailer(next: Mailer): void {
  current = next;
}
