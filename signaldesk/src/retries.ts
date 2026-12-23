// Must stay longer than the 2-minute LLM timeout (ADR 0001).
export const LOCK_MS = 5 * 60 * 1000;
export const LOCK_EXPIRED = "No result was saved before the lock expired";

const RETRY_DELAYS_MS = [30 * 1000, 2 * 60 * 1000, 10 * 60 * 1000];
export const MAX_TRIES = RETRY_DELAYS_MS.length + 1;

/** When to try again after this many tries, or undefined when none are left. */
export function nextTryAt(tries: number, now: Date): Date | undefined {
  const delay = RETRY_DELAYS_MS[tries - 1];
  return delay === undefined ? undefined : new Date(now.getTime() + delay);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
