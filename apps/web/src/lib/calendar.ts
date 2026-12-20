import type { Charge, MyHome } from '../api/types';

/** Days are text such as "2027-01-31": they sort well and have no time zone. */
const pad = (number: number) => String(number).padStart(2, '0');

/** The day it is for the reader now, which can differ from the day in UTC. */
export const localDay = (date = new Date()) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const addDays = (day: string, count: number) =>
  new Date(Date.parse(day) + count * 86_400_000).toISOString().slice(0, 10);

/** The first day of the month before or after this day. */
export function moveMonth(day: string, by: number) {
  const [year, month] = day.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 1 + by, 1)).toISOString().slice(0, 10);
}

/** The weeks that a month touches, Monday first, with the days around it. */
export function weeksOf(day: string): string[][] {
  const first = `${day.slice(0, 7)}-01`;
  const next = moveMonth(first, 1);
  const weekday = (new Date(first).getUTCDay() + 6) % 7; // Monday is 0
  const weeks: string[][] = [];
  for (let monday = addDays(first, -weekday); monday < next; monday = addDays(monday, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(monday, index)));
  }
  return weeks;
}

/** "The day before at 08:00" as a moment, on the reader's own clock. */
export const reminderAt = (day: string, daysBefore: number, time: string) =>
  new Date(`${addDays(day, -daysBefore)}T${time}:00`).toISOString();

/** The other way around, to fill in the form again. */
export function reminderParts(day: string, remindAt: string) {
  const moment = new Date(remindAt);
  return {
    daysBefore: Math.round((Date.parse(day) - Date.parse(localDay(moment))) / 86_400_000),
    time: `${pad(moment.getHours())}:${pad(moment.getMinutes())}`,
  };
}

export interface HomeDay {
  day: string;
  title: string;
}

/**
 * The days of a tenant's home that nobody has to type in. Months that are billed
 * have their own due day; for a later month it is the day the property uses.
 */
export function homeDays(
  month: string,
  home: MyHome,
  charges: Charge[],
  currentMonth = localDay().slice(0, 7),
): HomeDay[] {
  const { moveOutDate, status, startDate } = home.tenancy;
  const { rentDueDay } = home.property;
  const days = charges
    .filter(({ type }) => type === 'rent')
    .map(({ dueDate, status: paid }) => ({
      day: dueDate.slice(0, 10),
      title: paid === 'paid' ? 'Rent due (paid)' : 'Rent due',
    }));
  const billed = charges.some(({ type, period }) => type === 'rent' && period === month);
  const livesHere =
    (status === 'active' || status === 'notice_given') &&
    month >= startDate.slice(0, 7) &&
    (!moveOutDate || month <= moveOutDate.slice(0, 7));
  if (rentDueDay && livesHere && !billed && month > currentMonth) {
    days.push({ day: `${month}-${pad(rentDueDay)}`, title: 'Rent due' });
  }
  if (moveOutDate) days.push({ day: moveOutDate.slice(0, 10), title: 'Moving out' });
  return days;
}
