import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { auth } from '../api/client';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { Alert } from '../components/feedback';
import { CodeField, Field, Form } from '../components/form';
import { Reveal } from '../components/reveal';
import { useWorkspace } from '../session/workspace';

/** Two steps: the new address and the password, then the code from the new inbox. */
export function ChangeEmail() {
  const { user } = useWorkspace();
  const queryClient = useQueryClient();
  const [newEmail, setNewEmail] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  return (
    <Card title="Your email">
      <p className="wrap-anywhere">{user.email}</p>
      <p className="text-muted">You log in with it, and we send your receipts there.</p>
      {done && (
        <div className="mt-3">
          <Alert tone="good">Changed. Your other devices are logged out.</Alert>
        </div>
      )}
      {newEmail ? (
        <div className="mt-3 space-y-3">
          <p>
            If {newEmail} can be used, we sent it a code. Until you enter it, your old email keeps
            working.
          </p>
          <Form
            key="code" // a fresh form, so nothing typed before is carried over
            submitLabel="Confirm new email"
            onSubmit={async ({ code = '' }) => {
              await auth.confirmEmail(newEmail, code);
              await queryClient.invalidateQueries({ queryKey: ['me'] });
              setNewEmail(null);
              setDone(true);
            }}
          >
            <CodeField />
          </Form>
          <Button variant="link" onClick={() => setNewEmail(null)}>
            Cancel
          </Button>
        </div>
      ) : (
        <Reveal label="Change email">
          <Form
            key="email"
            submitLabel="Send a code to the new email"
            onSubmit={async ({ email = '', password = '' }) => {
              setDone(false);
              await auth.changeEmail(email, password);
              setNewEmail(email.trim());
            }}
          >
            <Field label="New email" name="email" type="email" autoComplete="email" required />
            <Field
              label="Your password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </Form>
        </Reveal>
      )}
    </Card>
  );
}
