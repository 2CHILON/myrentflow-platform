import { runJob, type JobName } from './jobs.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/**
 * Checking often instead of "at midnight on the 1st" means that a server that
 * was off that night catches up by itself.
 */
const TIMERS: { job: JobName; every: number; atStart?: boolean }[] = [
  { job: 'billing', every: 6 * HOUR, atStart: true },
  { job: 'moveOuts', every: HOUR, atStart: true },
  { job: 'payments', every: MINUTE },
  { job: 'calendar', every: MINUTE },
];

function startTimer(job: JobName, every: number, atStart = false): () => void {
  let running = false;
  const round = () => {
    if (running) return; // a slow round must not overlap the next one
    running = true;
    void runJob(job).finally(() => {
      running = false;
    });
  };
  if (atStart) round();
  const timer = setInterval(round, every);
  return () => clearInterval(timer);
}

/** Runs the jobs from inside a server that stays on. Returns a function that stops them. */
export function startTimers(only?: JobName[]): () => void {
  const stops = TIMERS.filter(({ job }) => !only || only.includes(job)).map((timer) =>
    startTimer(timer.job, timer.every, timer.atStart),
  );
  return () => stops.forEach((stop) => stop());
}
