import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { api } from '../api/client';
import { Button } from '../components/button';
import { Card, PageTitle } from '../components/card';
import { Field, Form } from '../components/form';
import { Logo } from '../layout/logo';
import { roleNames } from '../lib/format';
import { useSession } from '../session/session';
import { useWorkspace } from '../session/workspace';
import { Invitations } from './invitations';

/** Shown when it is not clear where to go: no home or team yet, or several. */
export function ChooseWorkspacePage() {
  const { user, memberships, choose } = useWorkspace();
  const { signOut } = useSession();
  return (
    <main className="mx-auto max-w-md space-y-5 p-4 py-8">
      <Logo />
      <PageTitle>
        {memberships.length > 0 ? 'Where do you want to go?' : `Welcome, ${user.name}`}
      </PageTitle>
      <ul className="space-y-3">
        {memberships.map(({ id, role, organization }) => (
          <li key={id}>
            <Button
              variant="secondary"
              className="w-full py-3 text-left"
              onClick={() => choose(id)}
            >
              {organization.name}
              <span className="block text-sm font-normal text-muted">{roleNames[role]}</span>
            </Button>
          </li>
        ))}
      </ul>
      <Invitations />
      {memberships.length === 0 && <NoHomeYet email={user.email} />}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/settings" className="text-brand underline underline-offset-4">
          Profile and settings
        </Link>
        <Button variant="link" onClick={() => void signOut()}>
          Log out
        </Button>
      </div>
    </main>
  );
}

function NoHomeYet({ email }: { email: string }) {
  const queryClient = useQueryClient();
  const { choose } = useWorkspace();
  return (
    <>
      <Card title="Are you a tenant or on a team?">
        <p className="text-muted">
          Ask your landlord or manager to invite {email}. The invitation then appears on this page.
        </p>
      </Card>
      <Card title="Do you manage properties?">
        <Form
          submitLabel="Create organization"
          onSubmit={async ({ name }) => {
            const { membership } = await api<{ membership: { id: string } }>('/organizations', {
              method: 'POST',
              body: { name },
            });
            await queryClient.invalidateQueries({ queryKey: ['me'] });
            choose(membership.id);
          }}
        >
          <Field
            label="Name of your company or business"
            name="name"
            minLength={2}
            maxLength={120}
            hint="You become its owner and can add properties and people."
            required
          />
        </Form>
      </Card>
    </>
  );
}
