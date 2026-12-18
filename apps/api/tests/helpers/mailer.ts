import { beforeEach } from 'vitest';
import { MemoryMailer, setMailer } from '../../src/lib/mailer.js';

/** Captures outgoing emails so tests can read the codes they contain. */
export function useTestMailer() {
  const holder = { mailer: new MemoryMailer() };

  beforeEach(() => {
    holder.mailer = new MemoryMailer();
    setMailer(holder.mailer);
  });

  return {
    get sent() {
      return holder.mailer.sent;
    },
    /** The 6-digit code in the latest email to this address. */
    codeFor(to: string): string {
      const email = holder.mailer.lastTo(to);
      const code = email?.text.match(/\b(\d{6})\b/)?.[1];
      if (!code) throw new Error(`No code emailed to ${to}`);
      return code;
    },
  };
}
