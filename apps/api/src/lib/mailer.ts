import { logger } from './logger.js';

export interface Email {
  to: string;
  subject: string;
  text: string;
  /** The code that `text` contains, so the designed version can show it large. */
  code?: string;
}

/**
 * Anything that can send an email. The rest of the API depends only on this
 * interface, so Gmail can be replaced by Amazon SES later without touching it.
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

/** Swap the active mailer (used at startup, by the demo and by tests). */
export function setMailer(next: Mailer): void {
  current = next;
}
