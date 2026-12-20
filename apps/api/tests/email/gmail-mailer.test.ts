import { describe, expect, it, vi } from 'vitest';
import { GmailMailer, type Transport } from '../../src/lib/gmail-mailer.js';
import { logger } from '../../src/lib/logger.js';

const account = { user: 'myrentflow@example.com', appPassword: 'abcdefghijklmnop' };
const email = { to: 'tom@example.com', subject: 'Your login code', text: 'It is 123456.' };

function pretendGmail(sendMail: Transport['sendMail']) {
  const transport = { sendMail: vi.fn(sendMail), close: vi.fn() };
  return { transport, gmail: new GmailMailer(account, transport) };
}

describe('GmailMailer', () => {
  it('sends as MyRentFlow from the Gmail account', async () => {
    const { transport, gmail } = pretendGmail(() => Promise.resolve());
    await gmail.send(email);

    expect(transport.sendMail).toHaveBeenCalledExactlyOnceWith({
      from: { name: 'MyRentFlow', address: account.user },
      ...email,
      html: expect.stringContaining('It is 123456.') as unknown,
    });
  });

  it('starts the subject of a code email with the code', async () => {
    const { transport, gmail } = pretendGmail(() => Promise.resolve());
    await gmail.send({ ...email, code: '123456' });

    const sent = transport.sendMail.mock.calls[0]![0];
    expect(sent.subject).toBe('123456 is your MyRentFlow code');
    expect(sent.html).toContain('Your login code</h1>');
  });

  it('logs the reason of a failure, and tells the person only to try again', async () => {
    const log = vi.spyOn(logger, 'error');
    const reason = new Error('Daily user sending limit exceeded');
    const { gmail } = pretendGmail(() => Promise.reject(reason));

    await expect(gmail.send(email)).rejects.toMatchObject({
      statusCode: 503,
      code: 'EMAIL_NOT_SENT',
      message: expect.not.stringContaining('limit') as unknown,
    });
    expect(log).toHaveBeenCalledWith({ err: reason }, expect.any(String));
    log.mockRestore();
  });

  it('closes its connections', () => {
    const { transport, gmail } = pretendGmail(() => Promise.resolve());
    gmail.close();
    expect(transport.close).toHaveBeenCalledOnce();
  });
});
