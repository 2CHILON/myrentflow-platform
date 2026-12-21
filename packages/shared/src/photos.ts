/** How many photos fit: enough to show a home, few enough to stay cheap. */
export const PHOTO_LIMITS = { property: 20, repair: 4 } as const;

/** The browser makes every photo this wide or high at most, as a JPEG. */
export const PHOTO_MAX_SIDE = 1600;

/** The largest upload the bucket accepts, after the browser made the photo smaller. */
export const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
