import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../api/client';
import { Alert, ErrorMessage } from '../../components/feedback';
import { Field, Form } from '../../components/form';
import { useReload, useWorkspace } from '../../session/workspace';

interface TestResult {
  test: 'pending' | 'paid' | 'failed';
  reason: string | null;
}

/** Proves with KES 1 that the keys and the number of a payment account belong together. */
export function TestAccount({ accountId }: { accountId: string }) {
  const { user } = useWorkspace();
  const reload = useReload();
  const [attempt, setAttempt] = useState(0);
  const { data, error, refetch } = useQuery({
    queryKey: ['account-test', accountId, attempt],
    queryFn: async () => {
      const path = `/payment-accounts/${accountId}/test/result`;
      const result = await api<TestResult>(path, { method: 'POST' });
      // Now automatic: the list is loaded again, and no longer shows this test.
      if (result.test === 'paid') await reload();
      return result;
    },
    enabled: attempt > 0,
    refetchInterval: ({ state }) => (state.data?.test === 'pending' ? 3000 : false),
  });

  if (attempt > 0 && error) return <ErrorMessage error={error} retry={() => void refetch()} />;
  if (attempt > 0 && data?.test !== 'failed') {
    return (
      <p role="status" className="py-3">
        Enter your M-Pesa PIN on the phone. Waiting for Safaricom…
      </p>
    );
  }
  return (
    <div className="mt-3 space-y-3 rounded-lg bg-page p-4">
      {data?.test === 'failed' && (
        <Alert tone="bad">The test was not paid: {data.reason ?? 'no reason given'}</Alert>
      )}
      <Form
        submitLabel="Send the KES 1 test"
        onSubmit={async ({ phone }) => {
          await api(`/payment-accounts/${accountId}/test`, { method: 'POST', body: { phone } });
          setAttempt((count) => count + 1);
        }}
      >
        <Field
          label="Your M-Pesa number"
          name="phone"
          type="tel"
          defaultValue={user.phone ?? ''}
          hint="You pay KES 1 into this account. Check that it arrived there."
          required
        />
      </Form>
    </div>
  );
}
