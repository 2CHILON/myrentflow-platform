import { z } from 'zod';
import '../app.js'; // registers every model, so that prepareDatabase knows them all
import { JOB_NAMES, runJob, type JobName } from '../jobs/jobs.js';
import { withConnections } from './invocation.js';

const jobEvent = z.object({ jobs: z.array(z.enum(JOB_NAMES)).min(1) });

/**
 * Called by the AWS scheduler with, for example, `{ "jobs": ["payments", "calendar"] }`.
 * One failing job does not stop the others. At the end it counts as a failed
 * call, so that AWS tries again and an alarm can go off.
 */
export async function handleJobs(event: unknown): Promise<{ done: JobName[] }> {
  const { jobs } = jobEvent.parse(event);
  return withConnections(async () => {
    const failed: JobName[] = [];
    for (const job of jobs) if (!(await runJob(job))) failed.push(job);
    if (failed.length > 0) throw new Error(`Failed: ${failed.join(', ')}`);
    return { done: jobs };
  });
}
