import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import type { DeletionBlocker } from '../api/types';
import { Card, PageTitle } from '../components/card';
import { Alert, ErrorMessage, Loading } from '../components/feedback';
import { CodeField, Field, Form } from '../components/form';
import { useSession } from '../session/session';
import { useWorkspace } from '../session/workspace';

const url = '/me/account/deletion';

/** Says what goes and what stays, then asks for the password, then for a code. */
export function DeleteAccountPage() {
  const query = useQuery({
    queryKey: ['account-deletion'],
    queryFn: () => api<{ blockers: DeletionBlocker[] }>(url),
    staleTime: 0,
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorMessage error={query.error} retry={() => void query.refetch()} />;
  const { blockers } = query.data;

  return (
    <>
      <PageTitle>Delete your account</PageTitle>
      <Card title="Deleted for good">
        <ul className="list-disc space-y-1 pl-5">
          <li>Your login, email and phone number</li>
          <li>Your calendar notes and notifications</li>
          <li>The phone number or bank details for your deposit refund</li>
        </ul>
      </Card>
      <Card title="What stays">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Bills, payments, receipts and repairs, because the landlord needs these records. Your
            name as a tenant becomes “Deleted user”.
          </li>
          <li>The text you wrote in repairs and comments.</li>
          <li>
            <strong>If you worked as a caretaker, landlord or manager:</strong> your name stays on
            the receipts and records you made, so that everyone can see who made them.
          </li>
          <li>Emails we already sent.</li>
        </ul>
      </Card>
      {blockers.length > 0 ? (
        <Alert tone="warn">
          <p className="font-medium">You cannot delete your account yet.</p>
          <ul className="mt-1 list-disc space-y-1 pl-5">
            {blockers.map(({ message }) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        </Alert>
      ) : (
        <Card title="Confirm">
          <ConfirmDeletion />
        </Card>
      )}
      <Link to="/settings" className="inline-block text-brand underline underline-offset-4">
        Keep my account
      </Link>
    </>
  );
}

function ConfirmDeletion() {
  const { user } = useWorkspace();
  const { signOut } = useSession();
  const [codeSent, setCodeSent] = useState(false);

  if (codeSent) {
    return (
      <Form
        key="code" // a fresh form, so the password is not carried over
        submitLabel="Delete my account for good"
        onSubmit={async ({ code }) => {
          await api(`${url}/confirm`, { method: 'POST', body: { code } });
          await signOut('Your account is deleted. Goodbye!');
        }}
      >
        <p>We sent a code to {user.email}. This is the last step and cannot be undone.</p>
        <CodeField />
      </Form>
    );
  }
  return (
    <Form
      key="password"
      submitLabel="Email me a code"
      onSubmit={async ({ password }) => {
        await api(url, { method: 'POST', body: { password } });
        setCodeSent(true);
      }}
    >
      <p>Nothing is deleted until you enter the code from the email.</p>
      <Field
        label="Your password"
        name="password"
        type="password"
        autoComplete="current-password"
        required
      />
    </Form>
  );
}
