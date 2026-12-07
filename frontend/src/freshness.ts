/**
 * Freshness wording for the top banner. Elapsed time alone is not evidence that the API is down:
 * panels can keep polling successfully while one view is old. So time-based staleness says only
 * that this view has not refreshed; only an actual failed request may claim the API is unreachable.
 */

export type Freshness = { kind: 'stale' | 'failed'; text: string };

export type FreshnessInput = {
  now: number;
  fetchedAt: number | null;
  attemptedAt: number | null;
  failedReason: string | null;
  staleAfterMs: number;
};

export function viewFreshness(input: FreshnessInput): Freshness | null {
  const { now, fetchedAt, attemptedAt, failedReason, staleAfterMs } = input;
  if (failedReason) {
    const failed = attemptedAt === null ? '' : ` at ${new Date(attemptedAt).toISOString()}`;
    const earlier = fetchedAt === null
      ? 'No response has been shown yet.'
      : ` The numbers below are from the response fetched at ${new Date(fetchedAt).toISOString()}.`;
    return { kind: 'failed', text: `The last request to the API failed${failed}: ${failedReason}.${earlier}` };
  }
  if (fetchedAt === null || now - fetchedAt <= staleAfterMs) return null;
  return {
    kind: 'stale',
    text: `This view has not refreshed since ${new Date(fetchedAt).toISOString()}; the numbers below are from that response. The API itself may still be answering other panels.`,
  };
}

/** Bounded backoff between automatic re-attempts after a failed read: 3, 6, 12, then 30 s. */
export const RETRY_BACKOFF_MS = [3000, 6000, 12000, 30000] as const;

export function retryDelayMs(failures: number): number {
  return RETRY_BACKOFF_MS[Math.min(Math.max(failures, 0), RETRY_BACKOFF_MS.length - 1)];
}
