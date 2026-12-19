import { hasPermission } from '@myrentflow/shared';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../../api/client';
import type { Repair, RepairWithComments } from '../../api/types';
import { Badge, type Tone } from '../../components/badge';
import { ButtonLink } from '../../components/button';
import { Card, PageTitle } from '../../components/card';
import { Alert, ErrorMessage, Loading } from '../../components/feedback';
import { Field, Form, TextArea } from '../../components/form';
import { formatMoment } from '../../lib/format';
import { useWorkspace, useWorkspaceQuery } from '../../session/workspace';

const statuses: Record<Repair['status'], { label: string; tone: Tone }> = {
  open: { label: 'Reported', tone: 'warn' },
  approved: { label: 'Approved', tone: 'neutral' },
  in_progress: { label: 'Being repaired', tone: 'neutral' },
  closed: { label: 'Closed', tone: 'good' },
};

export function RepairsPage() {
  const { current } = useWorkspace();
  const list = useWorkspaceQuery<{ repairs: Repair[] }>('/repairs');
  if (list.isPending) return <Loading />;
  if (list.isError) return <ErrorMessage error={list.error} retry={() => void list.refetch()} />;

  const { repairs } = list.data;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>Repairs</PageTitle>
        {current && hasPermission(current.role, 'repair:create') && (
          <ButtonLink to="/repairs/new">Report a repair</ButtonLink>
        )}
      </div>
      {repairs.length === 0 && (
        <Card>
          <p className="text-muted">No repairs.</p>
        </Card>
      )}
      <ul className="space-y-3">
        {repairs.map(({ id, title, status, createdAt }) => (
          <li key={id}>
            <Link
              to={`/repairs/${id}`}
              className="flex items-center justify-between gap-4 rounded-xl border border-line bg-surface p-4 hover:border-brand"
            >
              <span className="min-w-0">
                <span className="font-medium wrap-anywhere">{title}</span>
                <span className="block text-sm text-muted">{formatMoment(createdAt)}</span>
              </span>
              <Badge tone={statuses[status].tone}>{statuses[status].label}</Badge>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export function NewRepairPage() {
  const navigate = useNavigate();
  return (
    <>
      <PageTitle>Report a repair</PageTitle>
      <Card>
        <Form
          submitLabel="Send"
          onSubmit={async ({ title, description }) => {
            const { repair } = await api<{ repair: Repair }>('/repairs', {
              method: 'POST',
              body: { title, description },
            });
            await navigate(`/repairs/${repair.id}`, { replace: true });
          }}
        >
          <Field
            label="What is broken?"
            name="title"
            placeholder="Leaking kitchen tap"
            minLength={3}
            maxLength={120}
            required
          />
          <TextArea
            label="Tell us more: where, since when, how bad?"
            name="description"
            minLength={3}
            maxLength={2000}
            required
          />
        </Form>
      </Card>
    </>
  );
}

export function RepairPage() {
  const { repairId } = useParams();
  const { current } = useWorkspace();
  const [sent, setSent] = useState(0);
  const query = useWorkspaceQuery<{ repair: RepairWithComments }>(`/repairs/${repairId}`);
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorMessage error={query.error} retry={() => void query.refetch()} />;

  const { title, description, status, reportedBy, createdAt, resolution, comments } =
    query.data.repair;
  const mayComment = current !== null && hasPermission(current.role, 'repair:comment');
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>{title}</PageTitle>
        <Badge tone={statuses[status].tone}>{statuses[status].label}</Badge>
      </div>
      {status === 'closed' && (
        <Alert tone="good">
          {resolution ?? 'This repair is closed.'}
          {mayComment && ' Not solved? Write a message below.'}
        </Alert>
      )}
      <Card>
        <p className="whitespace-pre-line wrap-anywhere">{description}</p>
        <p className="mt-2 text-sm text-muted">
          {reportedBy}, {formatMoment(createdAt)}
        </p>
      </Card>
      <Card title="Messages">
        {comments.length === 0 && <p className="text-muted">No messages yet.</p>}
        <ul className="space-y-3">
          {comments.map(({ id, author, body, createdAt: writtenAt }) => (
            <li key={id} className="rounded-lg bg-page p-3">
              <p className="text-sm text-muted">
                <span className="font-medium text-ink">{author}</span>, {formatMoment(writtenAt)}
              </p>
              <p className="mt-1 whitespace-pre-line wrap-anywhere">{body}</p>
            </li>
          ))}
        </ul>
        {mayComment && (
          <div className="mt-4">
            <Form
              key={sent} // an empty form after each message
              submitLabel="Send message"
              onSubmit={async ({ body }) => {
                await api(`/repairs/${repairId}/comments`, { method: 'POST', body: { body } });
                setSent((count) => count + 1);
                await query.refetch();
              }}
            >
              <TextArea label="Write a message" name="body" maxLength={2000} required />
            </Form>
          </div>
        )}
      </Card>
    </>
  );
}
