import { loadSettings } from './settings.js';

await loadSettings(); // before the rest, which reads the settings while it loads
const { handleJobs } = await import('./job-handler.js');

/** The function that the AWS scheduler calls. It has no web address. */
export const handler = handleJobs;
