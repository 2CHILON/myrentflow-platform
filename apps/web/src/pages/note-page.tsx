import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api } from '../api/client';
import type { CalendarNote } from '../api/types';
import { Card, PageTitle } from '../components/card';
import { ErrorMessage, Loading } from '../components/feedback';
import { Field, Form, Select, TextArea } from '../components/form';
import { Reveal } from '../components/reveal';
import { localDay, reminderAt, reminderParts } from '../lib/calendar';
import { useReload, useWorkspaceQuery } from '../session/workspace';

const NO_REMINDER = 'none';
const reminders: [value: string, label: string][] = [
  [NO_REMINDER, 'No reminder'],
  ['0', 'On the day'],
  ['1', 'The day before'],
  ['3', '3 days before'],
  ['7', 'A week before'],
];

export function NewNotePage() {
  const [params] = useSearchParams();
  return (
    <>
      <PageTitle>New note</PageTitle>
      <Card>
        <NoteForm day={params.get('day') ?? localDay()} />
      </Card>
    </>
  );
}

export function NotePage() {
  const { noteId = '' } = useParams();
  const query = useWorkspaceQuery<{ note: CalendarNote }>(`/me/calendar/${noteId}`);
  const reload = useReload();
  const navigate = useNavigate();
  if (query.isPending) return <Loading />;
  if (query.isError) return <ErrorMessage error={query.error} retry={() => void query.refetch()} />;

  const { note } = query.data;
  const back = `/calendar?day=${note.day}`;
  return (
    <>
      <PageTitle>Your note</PageTitle>
      <Card>
        <NoteForm key={note.id} day={note.day} note={note} />
        <div className="mt-4">
          <Reveal label="Delete this note">
            <Form
              submitLabel="Delete for good"
              onSubmit={async () => {
                await api(`/me/calendar/${note.id}`, { method: 'DELETE' });
                // Leave first: this page must not ask for a note that is gone.
                await navigate(back, { replace: true });
                await reload();
              }}
            >
              <p className="text-muted">
                The note and its reminder are deleted. This cannot be undone.
              </p>
            </Form>
          </Reveal>
        </div>
      </Card>
      <Link to={back} className="text-brand underline underline-offset-4">
        Back to the calendar
      </Link>
    </>
  );
}

function NoteForm({ day, note }: { day: string; note?: CalendarNote }) {
  const reload = useReload();
  const navigate = useNavigate();
  const saved = note?.remindAt ? reminderParts(note.day, note.remindAt) : null;
  const savedChoice = saved ? String(saved.daysBefore) : NO_REMINDER;
  const [choice, setChoice] = useState(savedChoice);
  // After travelling to another time zone, a saved reminder can be on another day.
  const options = [...reminders];
  if (!options.some(([value]) => value === savedChoice)) {
    options.push([savedChoice, `${savedChoice} days before`]);
  }

  return (
    <Form
      submitLabel="Save note"
      onSubmit={async ({ title, body, day: chosen = day, time = '' }) => {
        // Sent back exactly as it was, so that only a new time is checked and sent again.
        const same = chosen === day && choice === savedChoice && time === (saved?.time ?? '');
        const wanted = choice === NO_REMINDER ? null : reminderAt(chosen, Number(choice), time);
        const remindAt = same ? (note?.remindAt ?? null) : wanted;
        await api(note ? `/me/calendar/${note.id}` : '/me/calendar', {
          method: note ? 'PUT' : 'POST',
          body: { title, body, day: chosen, remindAt },
        });
        await reload();
        await navigate(`/calendar?day=${chosen}`, { replace: true });
      }}
    >
      <Field label="Title" name="title" defaultValue={note?.title} maxLength={120} required />
      <Field label="Day" name="day" type="date" defaultValue={day} required />
      <TextArea label="Note (optional)" name="body" defaultValue={note?.body} maxLength={2000} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="Remind me"
          value={choice}
          onChange={(event) => setChoice(event.target.value)}
          options={options}
        />
        {choice !== NO_REMINDER && (
          <Field
            label="At"
            name="time"
            type="time"
            defaultValue={saved?.time ?? '08:00'}
            hint="Under Notifications and by email"
            required
          />
        )}
      </div>
    </Form>
  );
}
