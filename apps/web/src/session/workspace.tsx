import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { api, setMembership } from '../api/client';
import type { Me, Membership } from '../api/types';
import { ErrorMessage, Loading } from '../components/feedback';

/**
 * A workspace is one membership: a role in one organization. Someone can be a
 * caretaker in one and a tenant in another, and looks at one at a time.
 */
interface Workspace {
  user: Me['user'];
  memberships: Membership[];
  current: Membership | null;
  choose: (id: string) => void;
}

const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace() {
  const workspace = useContext(WorkspaceContext);
  if (!workspace) throw new Error('useWorkspace needs a WorkspaceProvider');
  return workspace;
}

/** Only a preference, not a secret: the API checks that the membership is yours. */
const storageKey = (userId: string) => `myrentflow.workspace.${userId}`;

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const me = useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/me') });

  if (me.isPending) return <Loading />;
  if (me.isError) return <ErrorMessage error={me.error} retry={() => void me.refetch()} />;

  const { user, memberships } = me.data;
  const wanted = chosenId ?? localStorage.getItem(storageKey(user.id));
  const current =
    memberships.find(({ id }) => id === wanted) ??
    (memberships.length === 1 ? memberships[0]! : null);
  // Set before the pages below render, so that their first request already has it.
  setMembership(current?.id ?? null);

  const choose = (id: string) => {
    localStorage.setItem(storageKey(user.id), id);
    setMembership(id);
    // Everything except the person's own data belongs to the old workspace.
    queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] === 'workspace' });
    setChosenId(id);
  };
  return (
    <WorkspaceContext value={{ user, memberships, current, choose }}>{children}</WorkspaceContext>
  );
}

/** After a change: everything on the screen that may be different now is loaded again. */
export function useReload() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ['workspace'] });
}

/**
 * Loads data of the current workspace. The key keeps workspaces apart in the
 * cache. Saved answers are shown at once but always checked again, because a
 * bill or repair may have changed since the last look.
 */
export function useWorkspaceQuery<T>(
  path: string,
  options: { enabled?: boolean; refetchInterval?: (data: T | undefined) => number | false } = {},
) {
  const { enabled = true, refetchInterval } = options;
  const { current } = useWorkspace();
  return useQuery({
    queryKey: ['workspace', current?.id, path],
    queryFn: () => api<T>(path),
    enabled: enabled && current !== null,
    staleTime: 0,
    refetchInterval: ({ state }) => refetchInterval?.(state.data) ?? false,
  });
}
