import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { auth, refreshSession, setMembership, setSessionEndHandler } from '../api/client';

type Status = 'checking' | 'offline' | 'signed-out' | 'signed-in';

interface Session {
  status: Status;
  signedIn: () => void;
  /** The message is shown on the login page. */
  signOut: (message?: string) => Promise<void>;
  message: string | null;
  retry: () => void;
}

const SessionContext = createContext<Session | null>(null);

export function useSession() {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession needs a SessionProvider');
  return session;
}

/** Knows whether someone is signed in. At the start it asks the API, using the cookie. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('checking');
  const [message, setMessage] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const end = useCallback(() => {
    setMembership(null);
    queryClient.clear(); // the next person on this device must not see anything of this one
    setStatus('signed-out');
  }, [queryClient]);

  const check = useCallback(() => {
    refreshSession().then(
      (ok) => setStatus(ok ? 'signed-in' : 'signed-out'),
      () => setStatus('offline'),
    );
  }, []);

  useEffect(() => {
    setSessionEndHandler(end);
    check();
  }, [end, check]);

  const value = useMemo<Session>(
    () => ({
      status,
      message,
      signedIn: () => {
        queryClient.clear();
        setMessage(null);
        setStatus('signed-in');
      },
      signOut: async (text) => {
        await auth.logout();
        setMessage(text ?? null);
        end();
      },
      retry: () => {
        setStatus('checking');
        check();
      },
    }),
    [status, message, end, check, queryClient],
  );
  return <SessionContext value={value}>{children}</SessionContext>;
}
