const FAST_POLL_MS = 2000;
const MAX_NORMAL_POLL_MS = 6000;
const BUSY_HOLD_MS = 8000;
const MIN_ROWS_PER_SECOND = 2.2;

function timedContinuation(continuations) {
  if (!Array.isArray(continuations) || continuations.length !== 1) return null;
  const entry = continuations[0];
  if (
    entry?.invalidationContinuationData ||
    entry?.liveChatReplayContinuationData ||
    entry?.playerSeekContinuationData ||
    entry?.reloadContinuationData
  )
    return null;
  const timed = entry?.timedContinuationData;
  const delay = Number(timed?.timeoutMs);
  return typeof timed?.continuation === 'string' &&
    timed.continuation &&
    delay > 0 &&
    delay <= MAX_NORMAL_POLL_MS
    ? delay
    : null;
}

// A shorter poll naturally contains fewer rows. Measure arrival rate rather than
// asking every response to contain a full slow poll's worth of comments.
export function createLivePollCadence({ now = () => performance.now() } = {}) {
  let lastAt = null;
  let busyUntil = 0;

  function reset() {
    lastAt = null;
    busyUntil = 0;
  }

  function getPollMs(continuations, count) {
    const delay = timedContinuation(continuations);
    if (!count || delay === null) {
      reset();
      return null;
    }

    const at = now();
    if (lastAt !== null && (at < lastAt || at - lastAt >= BUSY_HOLD_MS)) reset();
    const first = lastAt === null;
    const elapsed = first ? delay : at - lastAt;
    const interval = Math.max(FAST_POLL_MS, elapsed);
    lastAt = at;

    const sustained =
      count >= (first ? 12 : 5) &&
      (first || elapsed >= FAST_POLL_MS - 200) &&
      count * 1000 >= MIN_ROWS_PER_SECOND * interval;
    if (count >= 18 || sustained) busyUntil = at + BUSY_HOLD_MS;
    return delay > FAST_POLL_MS && at < busyUntil ? FAST_POLL_MS : null;
  }

  return { getPollMs, reset };
}
