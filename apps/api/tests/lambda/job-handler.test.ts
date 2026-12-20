import mongoose from 'mongoose';
import { describe, expect, it, vi } from 'vitest';
import type * as Mongo from '../../src/db/mongo.js';
import { JOBS } from '../../src/jobs/jobs.js';
import { handleJobs } from '../../src/lambda/job-handler.js';
import { useTestDatabase } from '../helpers/db.js';

vi.mock('../../src/db/mongo.js', async (original) => ({
  ...(await original<typeof Mongo>()),
  connectToDatabase: () => Promise.resolve(), // the test is already connected
}));

useTestDatabase();

describe('the function that the scheduler calls', () => {
  it('runs the jobs it is asked for', async () => {
    const jobs = ['billing', 'moveOuts', 'payments', 'calendar'];
    expect(await handleJobs({ jobs })).toEqual({ done: jobs });
  });

  it.each([{}, { jobs: [] }, { jobs: ['deleteEverything'] }])('refuses %j', async (event) => {
    await expect(handleJobs(event)).rejects.toThrow();
  });

  it('finishes the other jobs, then reports the one that failed', async () => {
    vi.spyOn(JOBS, 'payments').mockRejectedValueOnce(new Error('No connection'));
    const calendar = vi.spyOn(JOBS, 'calendar');

    await expect(handleJobs({ jobs: ['payments', 'calendar'] })).rejects.toThrow(
      'Failed: payments',
    );
    expect(calendar).toHaveBeenCalledOnce();
  });

  it('creates the indexes of every collection', async () => {
    const users = mongoose.connection.collection('users');
    await users.dropIndexes();
    await handleJobs({ jobs: ['prepareDatabase'] });

    expect(await users.indexes()).toContainEqual(
      expect.objectContaining({ key: { email: 1 }, unique: true }),
    );
  });
});
