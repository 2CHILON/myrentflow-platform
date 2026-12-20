import { Bell, ChevronLeft, ChevronRight, House } from 'lucide-react';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import type { Bills, CalendarNote, MyHome } from '../api/types';
import { Button, ButtonLink } from '../components/button';
import { Card, PageTitle } from '../components/card';
import { ErrorMessage } from '../components/feedback';
import { LinkRow, Rows } from '../components/rows';
import { homeDays, localDay, moveMonth, weeksOf, type HomeDay } from '../lib/calendar';
import { formatDay, formatMoment, formatMonth } from '../lib/format';
import { useWorkspace, useWorkspaceQuery } from '../session/workspace';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const isDay = (value: string | null): value is string =>
  value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));

export function CalendarPage() {
  const { current } = useWorkspace();
  // In the address, so that coming back from a note shows the same day.
  const [params, setParams] = useSearchParams();
  const asked = params.get('day');
  const today = localDay();
  const chosen = isDay(asked) ? asked : today;
  const choose = (day: string) => setParams({ day }, { replace: true });
  const openMonth = (day: string) => choose(day.slice(0, 7) === today.slice(0, 7) ? today : day);

  const weeks = weeksOf(chosen);
  const [from, to] = [weeks[0]![0]!, weeks.at(-1)!.at(-1)!];
  const query = useWorkspaceQuery<{ notes: CalendarNote[] }>(`/me/calendar?from=${from}&to=${to}`);
  const isTenant = current?.role === 'tenant';
  const home = useWorkspaceQuery<MyHome>('/me/home', { enabled: isTenant });
  const bills = useWorkspaceQuery<Bills>('/me/bills', { enabled: isTenant });
  const month = chosen.slice(0, 7);
  const failed = [query, home, bills].find(({ isError }) => isError);

  const notes = query.data?.notes ?? [];
  const fromHome = home.data && bills.data ? homeDays(month, home.data, bills.data.charges) : [];
  const on = (day: string) => ({
    notes: notes.filter((note) => note.day === day),
    home: fromHome.filter((entry) => entry.day === day),
  });

  return (
    <>
      <PageTitle>Calendar</PageTitle>
      <p className="text-muted">Your notes are private: nobody else can open them here.</p>
      {failed?.error && <ErrorMessage error={failed.error} retry={() => void failed.refetch()} />}
      <Card>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold" aria-live="polite">
            {formatMonth(month)}
          </h2>
          <div className="flex items-center gap-2">
            {chosen !== today && (
              <Button variant="link" className="px-2" onClick={() => choose(today)}>
                Today
              </Button>
            )}
            <Button
              variant="secondary"
              aria-label="Previous month"
              onClick={() => openMonth(moveMonth(chosen, -1))}
            >
              <ChevronLeft aria-hidden className="size-5" />
            </Button>
            <Button
              variant="secondary"
              aria-label="Next month"
              onClick={() => openMonth(moveMonth(chosen, 1))}
            >
              <ChevronRight aria-hidden className="size-5" />
            </Button>
          </div>
        </div>
        <table className="w-full table-fixed border-separate border-spacing-0.5">
          <thead>
            <tr>
              {WEEKDAYS.map((name) => (
                <th key={name} scope="col" className="pb-1 text-sm font-medium text-muted">
                  <span aria-hidden>{name.slice(0, 3)}</span>
                  <span className="sr-only">{name}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={week[0]}>
                {week.map((day) => (
                  <td key={day} className="p-0 align-top">
                    <DayCell
                      day={day}
                      {...on(day)}
                      isToday={day === today}
                      isChosen={day === chosen}
                      isOutside={!day.startsWith(month)}
                      onChoose={() => choose(day)}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <DayList day={chosen} {...on(chosen)} />
    </>
  );
}

interface Entries {
  day: string;
  notes: CalendarNote[];
  home: HomeDay[];
}

interface DayCellProps extends Entries {
  isToday: boolean;
  isChosen: boolean;
  isOutside: boolean;
  onChoose: () => void;
}

/** Dots on phones, titles where there is room. */
function DayCell({ day, notes, home, isToday, isChosen, isOutside, onChoose }: DayCellProps) {
  const words = [...home, ...notes].map(({ title }) => title).join(', ');
  const frame = isChosen ? 'border-brand bg-brand-soft' : 'border-transparent hover:bg-brand-soft';
  const number = isToday
    ? 'bg-brand font-semibold text-white'
    : isOutside
      ? 'text-muted opacity-60'
      : '';
  return (
    <button
      type="button"
      aria-label={`${formatDay(day)}${isToday ? ', today' : ''}${words ? `: ${words}` : ''}`}
      aria-pressed={isChosen}
      onClick={onChoose}
      className={`flex min-h-12 w-full flex-col items-center gap-1 rounded-lg border-2 p-1 md:min-h-24 md:items-stretch ${frame}`}
    >
      <span
        className={`flex size-7 shrink-0 items-center justify-center rounded-full tabular-nums ${number}`}
      >
        {Number(day.slice(8))}
      </span>
      <span className="flex gap-1 md:hidden">
        {home.length > 0 && <span className="size-1.5 rounded-full bg-water" />}
        {notes.length > 0 && <span className="size-1.5 rounded-full bg-brand" />}
      </span>
      <span className="hidden space-y-1 text-left text-xs md:block">
        {home.map(({ title }) => (
          <Chip key={title} colour="bg-water">
            {title}
          </Chip>
        ))}
        {notes.slice(0, 2).map(({ id, title }) => (
          <Chip key={id} colour="bg-brand">
            {title}
          </Chip>
        ))}
        {notes.length > 2 && <span className="block text-muted">{notes.length - 2} more</span>}
      </span>
    </button>
  );
}

function Chip({ colour, children }: { colour: string; children: ReactNode }) {
  return (
    <span className={`block truncate rounded px-1.5 py-0.5 text-white ${colour}`}>{children}</span>
  );
}

function DayList({ day, notes, home }: Entries) {
  return (
    <Card title={formatDay(day)}>
      {notes.length + home.length === 0 && <p className="text-muted">Nothing on this day.</p>}
      <Rows>
        {home.map(({ title }) => (
          <li key={title} className="flex items-center gap-3 py-3">
            <House aria-hidden className="size-5 shrink-0 text-water" />
            <span>
              <span className="font-medium">{title}</span>
              <span className="block text-sm text-muted">Filled in for you</span>
            </span>
          </li>
        ))}
        {notes.map(({ id, title, body, remindAt, reminded }) => (
          <LinkRow
            key={id}
            to={`/calendar/${id}`}
            title={title}
            below={
              <>
                {body && <span className="line-clamp-2 wrap-anywhere">{body}</span>}
                {remindAt && (
                  <span className="flex items-center gap-1">
                    <Bell aria-hidden className="size-4" />
                    {reminded ? 'Reminded' : 'Reminder'}, {formatMoment(remindAt)}
                  </span>
                )}
              </>
            }
            beside={<ChevronRight aria-hidden className="size-5" />}
          />
        ))}
      </Rows>
      <ButtonLink to={`/calendar/new?day=${day}`} className="mt-3">
        Add a note
      </ButtonLink>
    </Card>
  );
}
