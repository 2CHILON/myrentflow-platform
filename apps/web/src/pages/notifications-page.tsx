import { hasPermission, type Role } from '@myrentflow/shared';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../api/client';
import type { Notification, NotificationPage } from '../api/types';
import { Button } from '../components/button';
import { Card, PageTitle } from '../components/card';
import { ErrorMessage, Loading } from '../components/feedback';
import { formatMoment, isTenant } from '../lib/format';
import { useWorkspace } from '../session/workspace';

/** For the number in the menu; looks again every minute. */
export function useUnreadCount() {
  const { data } = useQuery({
    queryKey: ['notifications', 'unread'],
    queryFn: () => api<NotificationPage>('/me/notifications?limit=1'),
    refetchInterval: 60_000,
  });
  return data?.unread ?? 0;
}

const reload = (client: QueryClient) => client.invalidateQueries({ queryKey: ['notifications'] });

const pages = {
  payment: (id: string) => `/payments/${id}`,
  payment_account: (_id: string, role: Role) =>
    hasPermission(role, 'payment_account:manage') ? '/payment-accounts' : null,
  repair: (id: string) => `/repairs/${id}`,
  move_out: (id: string, role: Role) => (isTenant(role) ? '/moving-out' : `/move-outs/${id}`),
  calendar_note: (id: string, role: Role) =>
    hasPermission(role, 'calendar:manage') ? `/calendar/${id}` : null,
};

/** Where to read more: about the organization that is open now, or the person's own. */
function useLinkOf() {
  const { current } = useWorkspace();
  return ({ organizationId, link }: Notification) =>
    current && (organizationId === null || organizationId === current.organization.id)
      ? pages[link.type](link.id, current.role)
      : null;
}

export function NotificationsPage() {
  const linkOf = useLinkOf();
  const queryClient = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: ['notifications', 'list'],
    queryFn: ({ pageParam }) =>
      api<NotificationPage>(`/me/notifications${pageParam ? `?before=${pageParam}` : ''}`),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next,
  });
  const markRead = useMutation({
    mutationFn: (path: string) => api(`/me/notifications/${path}`, { method: 'POST' }),
    onSuccess: () => reload(queryClient),
  });

  if (list.isPending) return <Loading />;
  if (list.isError) return <ErrorMessage error={list.error} retry={() => void list.refetch()} />;

  const notifications = list.data.pages.flatMap((page) => page.notifications);
  const unread = list.data.pages[0]?.unread ?? 0;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>Notifications</PageTitle>
        {unread > 0 && (
          <Button
            variant="secondary"
            busy={markRead.isPending}
            onClick={() => markRead.mutate('read-all')}
          >
            Mark all as read
          </Button>
        )}
      </div>
      {markRead.isError && <ErrorMessage error={markRead.error} />}
      {notifications.length === 0 && (
        <Card>
          <p className="text-muted">
            Nothing yet. Payments, repairs, move-outs and reminders appear here.
          </p>
        </Card>
      )}
      <ul className="space-y-3">
        {notifications.map((notification) => {
          const { id, title, body, createdAt, read } = notification;
          const link = linkOf(notification);
          return (
            <li
              key={id}
              className={`rounded-xl border bg-surface p-4 ${read ? 'border-line' : 'border-brand'}`}
            >
              <details
                onToggle={(event) => {
                  if (event.currentTarget.open && !read) markRead.mutate(`${id}/read`);
                }}
              >
                <summary className="cursor-pointer">
                  <span className={read ? '' : 'font-semibold'}>{title}</span>
                  {!read && (
                    <span className="ml-2 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand">
                      New
                    </span>
                  )}
                  <span className="block text-sm text-muted">{formatMoment(createdAt)}</span>
                </summary>
                <p className="mt-3 whitespace-pre-line wrap-anywhere">{body}</p>
                {link && (
                  <Link
                    to={link}
                    className="mt-3 inline-block text-brand underline underline-offset-4"
                  >
                    Open
                  </Link>
                )}
              </details>
            </li>
          );
        })}
      </ul>
      {list.hasNextPage && (
        <Button
          variant="secondary"
          busy={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          Show older
        </Button>
      )}
    </>
  );
}
