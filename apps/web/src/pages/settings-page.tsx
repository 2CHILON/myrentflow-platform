import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../api/client';
import type { EmailSettings } from '../api/types';
import { Button } from '../components/button';
import { Card, PageTitle } from '../components/card';
import { ErrorMessage, Loading } from '../components/feedback';
import { useSession } from '../session/session';
import { useWorkspace } from '../session/workspace';

const topics: { key: keyof EmailSettings; label: string; staffOnly?: boolean }[] = [
  { key: 'repairs', label: 'Repairs' },
  { key: 'rent_paid', label: 'Rent received', staffOnly: true },
  { key: 'payments_to_confirm', label: 'Payments to confirm', staffOnly: true },
  { key: 'move_outs', label: 'Tenants moving out', staffOnly: true },
];

export function SettingsPage() {
  const { user } = useWorkspace();
  const { signOut } = useSession();
  const [error, setError] = useState<Error | null>(null);
  return (
    <>
      <PageTitle>Settings</PageTitle>
      <Card title="Your account">
        <p>{user.name}</p>
        <p className="text-muted">{user.email}</p>
        {user.phone && <p className="text-muted">{user.phone}</p>}
      </Card>
      <EmailChoices />
      {error && <ErrorMessage error={error} />}
      <Button variant="secondary" onClick={() => void signOut().catch(setError)}>
        Log out
      </Button>
    </>
  );
}

function EmailChoices() {
  const queryClient = useQueryClient();
  const { memberships } = useWorkspace();
  const isStaff = memberships.some(({ role }) => role !== 'tenant' && role !== 'former_tenant');
  const key = ['email-settings'];
  const url = '/me/notifications/settings';

  const settings = useQuery({
    queryKey: key,
    queryFn: () => api<{ emails: EmailSettings }>(url),
  });
  const save = useMutation({
    mutationFn: (body: Partial<EmailSettings>) =>
      api<{ emails: EmailSettings }>(url, { method: 'PATCH', body }),
    onSuccess: (saved) => queryClient.setQueryData(key, saved),
  });

  if (settings.isPending) return <Loading />;
  if (settings.isError) {
    return <ErrorMessage error={settings.error} retry={() => void settings.refetch()} />;
  }
  return (
    <Card title="Emails">
      <p className="text-muted">
        Everything always appears under Notifications. Receipts, refunds and security messages are
        always emailed too.
      </p>
      <ul className="mt-3 divide-y divide-line">
        {topics
          .filter(({ staffOnly }) => isStaff || !staffOnly)
          .map(({ key: topic, label }) => (
            <li key={topic}>
              <label className="flex min-h-12 items-center justify-between gap-4">
                {label}
                <input
                  type="checkbox"
                  className="size-5 accent-brand"
                  checked={settings.data.emails[topic]}
                  disabled={save.isPending}
                  onChange={(event) => save.mutate({ [topic]: event.target.checked })}
                />
              </label>
            </li>
          ))}
      </ul>
      {save.isError && <ErrorMessage error={save.error} />}
    </Card>
  );
}
