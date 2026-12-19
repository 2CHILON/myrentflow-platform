import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import { api } from '../api/client';
import type { NotificationPage } from '../api/types';
import { Button } from '../components/button';
import { Card, PageTitle } from '../components/card';
import { ErrorMessage, Loading } from '../components/feedback';
import { formatMoment } from '../lib/format';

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

export function NotificationsPage() {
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
          <p className="text-muted">Nothing yet. Payments, repairs and move-outs appear here.</p>
        </Card>
      )}
      <ul className="space-y-3">
        {notifications.map(({ id, title, body, createdAt, read }) => (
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
            </details>
          </li>
        ))}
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
