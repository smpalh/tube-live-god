// Only tune an ordinary, successful live continuation. Leave short hints,
// invalidations, replay/seek tokens and long server backoffs alone. The caller
// keeps its existing single poll loop and error handling.
export function busyLivePollMs(continuations, count) {
  if (count < 18 || !Array.isArray(continuations) || continuations.length !== 1) return null;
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
  return timed?.continuation && delay > 2000 && delay <= 6000 ? 2000 : null;
}
