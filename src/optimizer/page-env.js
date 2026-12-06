// ---------------------------------------------------------------------------
// Page Environment & Native API Snapshot (captured at document-start)
// ---------------------------------------------------------------------------

/**
 * Returns the page's main-world window (`unsafeWindow` in Tampermonkey/Violentmonkey,
 * falling back to `window` in page-context or test environments).
 */
export function getPageWindow() {
  if (typeof unsafeWindow !== 'undefined' && unsafeWindow) {
    return unsafeWindow;
  }
  return typeof window !== 'undefined' ? window : globalThis;
}

const pageWin = getPageWindow();

// Snapshot native timing & network APIs BEFORE any optimizer patches `pageWin`,
// so our own internal scheduler, Virtual Chat, and Flow Chat never throttle themselves.
export const nativeSetTimeout = pageWin.setTimeout.bind(pageWin);
export const nativeClearTimeout = pageWin.clearTimeout.bind(pageWin);
export const nativeSetInterval = pageWin.setInterval.bind(pageWin);
export const nativeClearInterval = pageWin.clearInterval.bind(pageWin);
export const nativeRAF =
  typeof pageWin.requestAnimationFrame === 'function'
    ? pageWin.requestAnimationFrame.bind(pageWin)
    : (cb) => nativeSetTimeout(() => cb(Date.now()), 16);
export const nativeCancelRAF =
  typeof pageWin.cancelAnimationFrame === 'function'
    ? pageWin.cancelAnimationFrame.bind(pageWin)
    : (id) => nativeClearTimeout(id);
export const nativeFetch = typeof pageWin.fetch === 'function' ? pageWin.fetch.bind(pageWin) : null;
