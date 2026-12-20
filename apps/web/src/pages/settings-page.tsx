import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import type { EmailSettings } from '../api/types';
import { Card, PageTitle } from '../components/card';
import { Alert, ErrorMessage, Loading } from '../components/feedback';
import { Field, Form } from '../components/form';
import { useWorkspace } from '../session/workspace';
import { ChangeEmail } from './change-email';

const topics: { key: keyof EmailSettings; label: string; staffOnly?: boolean }[] = [
  { key: 'repairs', label: 'Repairs' },
  { key: 'calendar', label: 'Calendar reminders' },
  { key: 'rent_paid', label: 'Rent received', staffOnly: true },
  { key: 'payments_to_confirm', label: 'Payments to confirm', staffOnly: true },
  { key: 'move_outs', label: 'Tenants moving out', staffOnly: true },
];

export function SettingsPage() {
  return (
    <>
      <PageTitle>Profile and settings</PageTitle>
      <Profile />
      <ChangeEmail />
      <EmailChoices />
      <Link
        to="/settings/delete-account"
        className="inline-block py-2.5 text-bad underline underline-offset-4"
      >
        Delete my account
      </Link>
    </>
  );
}

function Profile() {
  const { user } = useWorkspace();
  const queryClient = useQueryClient();
  const [saved, setSaved] = useState(false);
  return (
    <Card title="Your profile">
      <Form
        submitLabel="Save"
        onSubmit={async ({ name, phone }) => {
          setSaved(false);
          await api('/me', { method: 'PATCH', body: { name, phone } });
          await queryClient.invalidateQueries({ queryKey: ['me'] });
          setSaved(true);
        }}
      >
        <Field
          label="Full name"
          name="name"
          autoComplete="name"
          defaultValue={user.name}
          maxLength={120}
          required
        />
        <Field
          label="Phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          defaultValue={user.phone ?? ''}
          maxLength={20}
          hint="Your M-Pesa number, e.g. 0712345678"
        />
        {saved && <Alert tone="good">Saved.</Alert>}
      </Form>
    </Card>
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
