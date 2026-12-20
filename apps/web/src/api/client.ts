const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:4000';

/** An answer from the API that is not a success, with a message people can read. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * The access token lives only in this variable: not in localStorage, where any
 * script on the page could read it. After a reload it is gone, and the refresh
 * cookie, which scripts cannot read at all, gets a new one.
 */
let accessToken: string | null = null;
let membershipId: string | null = null;
let onSessionEnd: () => void = () => {};

export const setMembership = (id: string | null) => {
  membershipId = id;
};
/** Called when the API says that the session is over. */
export const setSessionEndHandler = (handler: () => void) => {
  onSessionEnd = handler;
};

interface Options {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
}

async function send(path: string, { method = 'GET', body }: Options) {
  try {
    return await fetch(`${API_URL}${path}`, {
      method,
      credentials: 'include', // the refresh cookie, only sent to /auth
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(membershipId ? { 'X-Membership-Id': membershipId } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError(0, 'OFFLINE', 'We cannot reach MyRentFlow. Check your connection.');
  }
}

interface ErrorBody {
  error?: { code?: string; message?: string; details?: unknown };
}

async function toError(response: Response) {
  const { error } = (await response.json().catch(() => ({}))) as ErrorBody;
  // Validation errors carry a list; the first one says what to fix.
  const details = Array.isArray(error?.details) ? (error.details as { message?: string }[]) : [];
  const message = details[0]?.message ?? error?.message ?? 'Something went wrong';
  return new ApiError(response.status, error?.code ?? 'UNKNOWN', message);
}

async function read<T>(response: Response): Promise<T> {
  if (!response.ok) throw await toError(response);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

let refreshing: Promise<boolean> | null = null;

/**
 * Trades the refresh cookie for a new access token. Each cookie works once, and
 * the API treats a second use as theft and ends the session. So requests on this
 * page share one refresh, and a browser lock makes other tabs wait their turn.
 */
export function refreshSession(): Promise<boolean> {
  const refresh = async () => {
    const response = await send('/auth/refresh', { method: 'POST' });
    if (response.status === 401) {
      accessToken = null;
      return false;
    }
    accessToken = (await read<{ accessToken: string }>(response)).accessToken;
    return true;
  };
  refreshing ??= (
    navigator.locks ? navigator.locks.request('myrentflow-refresh', refresh) : refresh()
  ).finally(() => {
    refreshing = null;
  });
  return refreshing;
}

/** A request as the signed-in user. An expired access token is renewed once, unnoticed. */
export async function api<T>(path: string, options: Options = {}): Promise<T> {
  let response = await send(path, options);
  if (response.status === 401) {
    if (!(await refreshSession())) {
      onSessionEnd();
      throw await toError(response);
    }
    response = await send(path, options);
  }
  return read<T>(response);
}

const post = async <T>(path: string, body?: unknown) =>
  read<T>(await send(path, { method: 'POST', body }));

type LoginResult = { mfaRequired: true; mfaTicket: string } | { accessToken: string };

/** Requests without a session. A 401 here means "wrong password", not "expired". */
export const auth = {
  signup: (body: { name: string; email: string; phone?: string; password: string }) =>
    post('/auth/signup', body),
  verifyEmail: (body: { email: string; code: string }) => post('/auth/verify-email', body),
  resendCode: (email: string) => post('/auth/resend-code', { email }),
  forgotPassword: (email: string) => post('/auth/password/forgot', { email }),
  resetPassword: (body: { email: string; code: string; newPassword: string }) =>
    post('/auth/password/reset', body),

  /** Returns a ticket when a code from the email is still needed. */
  async login(email: string, password: string): Promise<string | null> {
    const result = await post<LoginResult>('/auth/login', { email, password });
    if ('mfaRequired' in result && result.mfaRequired) return result.mfaTicket;
    accessToken = (result as { accessToken: string }).accessToken;
    return null;
  },
  async verifyCode(mfaTicket: string, code: string) {
    const result = await post<{ accessToken: string }>('/auth/mfa/verify', { mfaTicket, code });
    accessToken = result.accessToken;
  },
  /** Step 1 of a new email: sends a code to it. */
  changeEmail: (email: string, password: string) =>
    api('/me/account/email', { method: 'POST', body: { email, password } }),
  /** Step 2 ends every old session, so this device continues with the new one. */
  async confirmEmail(email: string, code: string) {
    const result = await api<{ accessToken: string }>('/me/account/email/confirm', {
      method: 'POST',
      body: { email, code },
    });
    accessToken = result.accessToken;
  },
  async logout() {
    await post('/auth/logout');
    accessToken = null;
    membershipId = null;
  },
};
