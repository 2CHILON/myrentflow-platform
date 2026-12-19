import { hasPermission } from '@myrentflow/shared';
import { useState } from 'react';
import { api } from '../../api/client';
import type { MoveOut, MyHome } from '../../api/types';
import { Badge, type Tone } from '../../components/badge';
import { Button } from '../../components/button';
import { Card, PageTitle } from '../../components/card';
import { Details } from '../../components/details';
import { Alert, ErrorMessage, Loading } from '../../components/feedback';
import { Field, Form, TextArea } from '../../components/form';
import { formatDay, formatMoney, today } from '../../lib/format';
import { useWorkspace, useWorkspaceQuery } from '../../session/workspace';
import { readRefundTo, RefundToFields } from './refund-to-fields';

const statuses: Record<MoveOut['status'], { label: string; tone: Tone; explanation: string }> = {
  requested: {
    label: 'Waiting for an answer',
    tone: 'warn',
    explanation: 'This is sooner than the normal notice, so your landlord must accept the date.',
  },
  scheduled: {
    label: 'Date is fixed',
    tone: 'neutral',
    explanation: 'Your last month is billed in full. To change the date, talk to your landlord.',
  },
  settling: {
    label: 'Processing your deposit',
    tone: 'warn',
    explanation:
      'Your landlord checks the house, then sends your refund. The amounts below can still change.',
  },
  completed: {
    label: 'Completed',
    tone: 'good',
    explanation: 'Everything is settled. Your records stay available here.',
  },
  cancelled: { label: 'Cancelled', tone: 'neutral', explanation: 'You are staying.' },
};

type Reload = () => Promise<unknown>;

export function MovingOutPage() {
  const home = useWorkspaceQuery<MyHome>('/me/home');
  const list = useWorkspaceQuery<{ moveOuts: MoveOut[] }>('/move-outs');
  const reload = () => Promise.all([home.refetch(), list.refetch()]);
  if (home.isPending || list.isPending) return <Loading />;
  if (home.isError || list.isError) {
    const error = home.error ?? list.error ?? new Error('Something went wrong');
    return <ErrorMessage error={error} retry={() => void reload()} />;
  }

  const [latest] = list.data.moveOuts; // newest first
  return (
    <>
      <PageTitle>Moving out</PageTitle>
      {latest?.status === 'cancelled' && (
        <Alert tone="info">
          Moving out on {formatDay(latest.moveOutDate)} was cancelled. {latest.cancelReason}
        </Alert>
      )}
      {latest && latest.status !== 'cancelled' ? (
        <Progress moveOut={latest} reload={reload} />
      ) : (
        <GiveNotice noticeDays={home.data.property.noticeDays ?? 30} reload={reload} />
      )}
    </>
  );
}

function GiveNotice({ noticeDays, reload }: { noticeDays: number; reload: Reload }) {
  const { current, user } = useWorkspace();
  if (!current || !hasPermission(current.role, 'moveout:request')) return null;
  return (
    <Card title="Give notice">
      <p className="mb-4 text-muted">
        The normal notice is {noticeDays} days: your last day is {formatDay(today(noticeDays))} or
        later. A sooner date is possible if your landlord accepts it.
      </p>
      <Form
        submitLabel="Give notice"
        onSubmit={async (values) => {
          const { moveOutDate, reason } = values;
          await api('/move-outs', {
            method: 'POST',
            body: {
              moveOutDate,
              ...(reason ? { reason } : {}),
              refundTo: readRefundTo(values),
            },
          });
          await reload();
        }}
      >
        <Field
          label="Your last day"
          name="moveOutDate"
          type="date"
          min={today()}
          max={today(365)}
          required
        />
        <TextArea label="Reason (optional)" name="reason" maxLength={500} />
        <RefundToFields saved={{ method: 'mpesa', phone: user.phone ?? '' }} />
        <label className="flex items-start gap-3">
          <input type="checkbox" required className="mt-1 size-5 shrink-0 accent-brand" />I
          understand that once the date is fixed, only my landlord can cancel it.
        </label>
      </Form>
    </Card>
  );
}

function Progress({ moveOut, reload }: { moveOut: MoveOut; reload: Reload }) {
  const { id, status, moveOutDate, requestedBy, settlement, refund } = moveOut;
  const { label, tone, explanation } = statuses[status];
  return (
    <>
      <Card>
        <div className="space-y-2">
          <Badge tone={tone}>{label}</Badge>
          <p className="text-xl font-semibold">Last day: {formatDay(moveOutDate)}</p>
          <p className="text-muted">{explanation}</p>
          <p className="text-sm text-muted">Entered by {requestedBy}</p>
        </div>
        {status === 'requested' && (
          <div className="mt-4">
            <Form
              submitLabel="Withdraw, I am staying"
              onSubmit={async () => {
                await api(`/move-outs/${id}/withdraw`, { method: 'POST' });
                await reload();
              }}
            />
          </div>
        )}
      </Card>
      {settlement && (
        <Card title={status === 'completed' ? 'Your deposit' : 'Your deposit so far'}>
          <Details
            rows={[
              ...settlement.lines.map((line): [string, string] => [
                line.label,
                formatMoney(line.amount),
              ]),
              ['Refund to you', <strong key="refund">{formatMoney(settlement.refund)}</strong>],
              [
                'You still owe',
                settlement.stillOwed > 0 ? formatMoney(settlement.stillOwed) : null,
              ],
            ]}
          />
        </Card>
      )}
      {refund && refund.amount > 0 && (
        <Card title="Refund paid">
          <Details
            rows={[
              ['Amount', formatMoney(refund.amount)],
              ['Method', refund.method === 'bank' ? 'Bank' : 'M-Pesa'],
              ['Transaction code', refund.transactionCode],
              ['Paid on', refund.paidOn ? formatDay(refund.paidOn) : null],
            ]}
          />
        </Card>
      )}
      {status !== 'completed' && <WhereRefundGoes moveOut={moveOut} reload={reload} />}
    </>
  );
}

function WhereRefundGoes({ moveOut, reload }: { moveOut: MoveOut; reload: Reload }) {
  const { current } = useWorkspace();
  const [editing, setEditing] = useState(false);
  const { id, refundTo } = moveOut;
  if (!current || !hasPermission(current.role, 'moveout:refund_details')) return null;

  if (!editing) {
    return (
      <Card title="Where your refund goes">
        <Details
          rows={
            refundTo.method === 'mpesa'
              ? [['M-Pesa', refundTo.phone || 'No number yet']]
              : [
                  ['Bank', refundTo.bankName],
                  ['Name on the account', refundTo.accountName],
                  ['Account number', refundTo.accountNumber],
                ]
          }
        />
        <Button variant="secondary" className="mt-3" onClick={() => setEditing(true)}>
          Change
        </Button>
      </Card>
    );
  }
  return (
    <Card title="Where your refund goes">
      <Form
        submitLabel="Save"
        onSubmit={async (values) => {
          await api(`/move-outs/${id}/refund-to`, { method: 'PUT', body: readRefundTo(values) });
          await reload();
          setEditing(false);
        }}
      >
        <RefundToFields saved={refundTo} />
      </Form>
      <Button variant="link" className="mt-2" onClick={() => setEditing(false)}>
        Cancel
      </Button>
    </Card>
  );
}
