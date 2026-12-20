import { useLocation } from 'react-router';
import { api } from '../../api/client';
import type { SentInvitation } from '../../api/types';
import { Badge, type Tone } from '../../components/badge';
import { ButtonLink } from '../../components/button';
import { Card, PageTitle } from '../../components/card';
import { Alert, ErrorMessage, Loading } from '../../components/feedback';
import { Form } from '../../components/form';
import { Reveal } from '../../components/reveal';
import { Rows } from '../../components/rows';
import { Place, useProperties } from '../../components/who';
import { formatDay, roleNames } from '../../lib/format';
import { useReload, useWorkspaceQuery } from '../../session/workspace';

const answers: Record<SentInvitation['status'], { label: string; tone: Tone }> = {
  pending: { label: 'Waiting', tone: 'warn' },
  accepted: { label: 'Accepted', tone: 'good' },
  declined: { label: 'Declined', tone: 'bad' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
  expired: { label: 'Expired', tone: 'neutral' },
};

/** Who was asked to join, and what they answered. */
export function InvitationsPage() {
  const list = useWorkspaceQuery<{ invitations: SentInvitation[] }>('/invitations');
  const { state } = useLocation() as { state: { invited?: string } | null };
  if (list.isPending) return <Loading />;
  if (list.isError) return <ErrorMessage error={list.error} retry={() => void list.refetch()} />;

  const waiting = list.data.invitations.filter(({ status }) => status === 'pending');
  const answered = list.data.invitations.filter(({ status }) => status !== 'pending');
  const rows = (invitations: SentInvitation[]) => (
    <Rows>
      {invitations.map((invitation) => (
        <Invitation key={invitation.id} invitation={invitation} />
      ))}
    </Rows>
  );
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>Invitations</PageTitle>
        <ButtonLink to="/invitations/new">Invite someone</ButtonLink>
      </div>
      {state?.invited && <Alert tone="good">Invitation sent to {state.invited}.</Alert>}
      <Card title="Waiting for an answer">
        {waiting.length === 0 && <p className="text-muted">No open invitations.</p>}
        {rows(waiting)}
      </Card>
      {answered.length > 0 && <Card title="Earlier">{rows(answered)}</Card>}
    </>
  );
}

function Invitation({ invitation }: { invitation: SentInvitation }) {
  const { id, email, role, propertyIds, unitId, status, startDate, expiresAt } = invitation;
  const reload = useReload();
  const properties = useProperties();
  const names = properties.data?.properties
    .filter((property) => propertyIds.includes(property.id))
    .map(({ name }) => name);
  const { label, tone } = answers[status];
  return (
    <li className="py-4" aria-label={email}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="font-medium wrap-anywhere">{email}</p>
          <p className="text-sm text-muted">
            {roleNames[role]}
            {unitId && propertyIds[0] ? (
              <>
                , <Place propertyId={propertyIds[0]} unitId={unitId} />
              </>
            ) : (
              names && names.length > 0 && `, ${names.join(', ')}`
            )}
          </p>
          {status === 'pending' && (
            <p className="text-sm text-muted">
              {startDate && `Moves in ${formatDay(startDate)}. `}Open until {formatDay(expiresAt)}.
            </p>
          )}
        </div>
        <Badge tone={tone}>{label}</Badge>
      </div>
      {status === 'pending' && (
        <Reveal label="Cancel">
          <Form
            submitLabel="Cancel this invitation"
            onSubmit={async () => {
              await api(`/invitations/${id}`, { method: 'DELETE' });
              await reload();
            }}
          >
            <p className="text-muted">They can no longer accept it. You can send a new one.</p>
          </Form>
        </Reveal>
      )}
    </li>
  );
}
