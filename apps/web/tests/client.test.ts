import { describe, expect, it, vi } from 'vitest';

type Answer = { status?: number; body?: unknown };

/** Answers requests by path, and remembers them. Each test gets a client without a session. */
async function setup(answer: (path: string, init: RequestInit) => Answer) {
  const calls: { path: string; headers: Record<string, string> }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    calls.push({ path, headers: init.headers as Record<string, string> });
    const { status = 200, body = {} } = answer(path, init);
    return new Response(status === 204 ? null : JSON.stringify(body), { status });
  });
  const client = await import('../src/api/client');
  const count = (path: string) => calls.filter((call) => call.path === path).length;
  return { ...client, calls, count };
}

const isFresh = (init: RequestInit) =>
  (init.headers as Record<string, string>).Authorization === 'Bearer fresh';

describe('api', () => {
  it('renews an expired token once, even for several requests at the same time', async () => {
    const { api, count } = await setup((path, init) => {
      if (path === '/auth/refresh') return { body: { accessToken: 'fresh' } };
      return isFresh(init) ? { body: { path } } : { status: 401 };
    });

    const results = await Promise.all([api('/a'), api('/b'), api('/c')]);
    expect(results).toEqual([{ path: '/a' }, { path: '/b' }, { path: '/c' }]);
    // A second refresh with the same cookie would look like theft and log the person out.
    expect(count('/auth/refresh')).toBe(1);
  });

  it('reports the end of the session when it cannot be renewed', async () => {
    const { api, setSessionEndHandler, count } = await setup(() => ({ status: 401 }));
    const ended = vi.fn();
    setSessionEndHandler(ended);

    await expect(api('/a')).rejects.toMatchObject({ status: 401 });
    expect(ended).toHaveBeenCalledOnce();
    expect(count('/a')).toBe(1);
  });

  it('keeps the session when the connection fails', async () => {
    const { api, setSessionEndHandler } = await setup((path) => {
      if (path === '/auth/refresh') throw new TypeError('Failed to fetch');
      return { status: 401 };
    });
    const ended = vi.fn();
    setSessionEndHandler(ended);

    await expect(api('/a')).rejects.toMatchObject({ code: 'OFFLINE' });
    expect(ended).not.toHaveBeenCalled();
  });

  it('sends the chosen workspace, and shows the first validation message', async () => {
    const { api, setMembership, calls } = await setup(() => ({
      status: 400,
      body: {
        error: {
          code: 'BAD_REQUEST',
          message: 'Validation failed',
          details: [{ message: 'Give a reason' }],
        },
      },
    }));
    setMembership('m1');

    await expect(api('/a')).rejects.toThrow('Give a reason');
    expect(calls[0]?.headers['X-Membership-Id']).toBe('m1');
  });
});
