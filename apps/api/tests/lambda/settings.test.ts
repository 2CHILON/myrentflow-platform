import type { SSMClient } from '@aws-sdk/client-ssm';
import { describe, expect, it, vi } from 'vitest';
import { loadSettings } from '../../src/lambda/settings.js';

const stored = (Name: string, Value: string) => ({ Name: `/myrentflow/production/${Name}`, Value });

function pretendStore(...pages: object[]) {
  const send = vi.fn();
  for (const page of pages) send.mockResolvedValueOnce(page);
  return { send, client: { send } as unknown as Pick<SSMClient, 'send'> };
}

describe('loadSettings', () => {
  it('copies every page of settings, and keeps what the function already has', async () => {
    const { send, client } = pretendStore(
      { Parameters: [stored('MONGODB_URI', 'mongodb://one')], NextToken: 'more' },
      { Parameters: [stored('LOG_LEVEL', 'info'), stored('JWT_ACCESS_SECRET', 'two')] },
    );
    const environment = { SETTINGS_PATH: '/myrentflow/production', LOG_LEVEL: 'debug' };
    await loadSettings(environment, client);

    expect(environment).toEqual({
      SETTINGS_PATH: '/myrentflow/production',
      MONGODB_URI: 'mongodb://one',
      JWT_ACCESS_SECRET: 'two',
      LOG_LEVEL: 'debug',
    });
    expect(send.mock.calls[1]![0].input).toMatchObject({
      NextToken: 'more',
      WithDecryption: true,
    });
  });

  it('fetches nothing without a path', async () => {
    const { send, client } = pretendStore();
    await loadSettings({}, client);
    expect(send).not.toHaveBeenCalled();
  });
});
