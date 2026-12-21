import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import type { MyInvitation } from '../api/types';
import { Button } from '../components/button';
import { Card } from '../components/card';
import { ErrorMessage } from '../components/feedback';
import { FirstPaymentLines } from '../components/first-payment';
import { dayOfMonth, formatDay, formatMoney, roleNames } from '../lib/format';
import { useWorkspace } from '../session/workspace';

/** Open invitations for the signed-in person; nothing when there are none. */
export function Invitations() {
  const list = useQuery({
    queryKey: ['invitations'],
    queryFn: () => api<{ invitations: MyInvitation[] }>('/me/invitations'),
  });
  if (list.isError) return <ErrorMessage error={list.error} retry={() => void list.refetch()} />;
  return list.data?.invitations.map((invitation) => (
    <Invitation key={invitation.id} invitation={invitation} />
  ));
}

function Invitation({ invitation }: { invitation: MyInvitation }) {
  const { id, role, organization, properties, doorNumber, startDate, terms, firstPayment } =
    invitation;
  const queryClient = useQueryClient();
  const { choose } = useWorkspace();
  const answer = useMutation({
    mutationFn: (action: 'accept' | 'decline') =>
      api<{ membership: { id: string } } | undefined>(`/me/invitations/${id}/${action}`, {
        method: 'POST',
      }),
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['me'] }),
        queryClient.invalidateQueries({ queryKey: ['invitations'] }),
      ]);
      if (result) choose(result.membership.id); // go straight to the new home or team
    },
  });

  return (
    <Card title={`Invitation from ${organization ?? 'an organization'}`}>
      <p>
        {role === 'tenant'
          ? `Your new home: ${properties[0] ?? ''}, ${doorNumber ?? ''}`
          : `Join as ${roleNames[role].toLowerCase()}${properties.length > 0 ? ` of ${properties.join(', ')}` : ''}`}
      </p>
      {startDate && <p className="text-muted">From {formatDay(startDate)}</p>}
      {terms && (
        <dl className="my-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1">
          <dt className="text-muted">Rent per month</dt>
          <dd>{formatMoney(terms.rentAmount)}</dd>
          <dt className="text-muted">Service charge per month</dt>
          <dd>{formatMoney(terms.serviceCharge)}</dd>
          {terms.rentDueDay && (
            <>
              <dt className="text-muted">Rent is due</dt>
              <dd>on the {dayOfMonth(terms.rentDueDay)} of every month</dd>
            </>
          )}
        </dl>
      )}
      {firstPayment && firstPayment.total > 0 && (
        <div className="my-4 rounded-lg border border-line p-4">
          <h3 className="mb-1 font-semibold">Your first payment, if you accept</h3>
          <FirstPaymentLines {...firstPayment} />
        </div>
      )}
      {answer.isError && <ErrorMessage error={answer.error} />}
      <div className="mt-4 flex gap-3">
        <Button busy={answer.isPending} onClick={() => answer.mutate('accept')}>
          Accept
        </Button>
        <Button
          variant="secondary"
          disabled={answer.isPending}
          onClick={() => answer.mutate('decline')}
        >
          Decline
        </Button>
      </div>
    </Card>
  );
}
