import { loadSettings } from './settings.js';

// The rest is imported afterwards, because it reads the settings while it loads.
// All of this runs once per copy (the cold start), not once per request.
await loadSettings();
const { createHttpHandler } = await import('./http-handler.js');

/** The function behind the web address: answers one request at a time. */
export const handler = createHttpHandler();
