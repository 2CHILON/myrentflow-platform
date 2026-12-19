/** True when MongoDB refused a write because a unique index already holds that value. */
export function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: number } | null)?.code === 11000;
}
