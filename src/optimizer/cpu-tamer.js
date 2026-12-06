// ---------------------------------------------------------------------------
// Optimizer 1: CPU Tamer (Coalesced AnimationFrame & Background Tab Throttler)
// ---------------------------------------------------------------------------
// Inspired by YouTube CPU Tamer by AnimationFrame, redesigned with a zero-idle-loop
// earliest-deadline wake timer + single rAF batch flush so nothing spins when idle.

const BG_MIN_INTERVAL_MS = 1000;
const BG_MIN_TIMEOUT_MS = 250;
const VISIBLE_MIN_INTERVAL_MS = 32;
const RAF_SAFETY_FALLBACK_MS = 120;
const COALESCE_WINDOW_MS = 8;

function invokeTimerCallback(targetWin, fn, args) {
  if (typeof fn === 'function') {
    fn.apply(targetWin, args);
    return;
  }
  // Legacy string callbacks are rare on YouTube (Trusted Types), keep graceful fallback
  if (typeof fn === 'string' && typeof targetWin.eval === 'function') {
    targetWin.eval(fn);
  }
}

/**
 * Installs coalesced rAF timer scheduling on `targetWin`.
 * Returns a controller `{ setEnabled, getStats, uninstall }`.
 */
export function installCpuTamer(targetWin, { enabled = true } = {}) {
  if (!targetWin || typeof targetWin.setTimeout !== 'function') {
    return {
      setEnabled() {},
      getStats: () => ({ activeTimers: 0, flushes: 0 }),
      uninstall() {},
    };
  }

  // Prevent double-patching the same window
  if (targetWin.__ytfcCpuTamerController) {
    targetWin.__ytfcCpuTamerController.setEnabled(enabled);
    return targetWin.__ytfcCpuTamerController;
  }

  const origSetTimeout = targetWin.setTimeout.bind(targetWin);
  const origClearTimeout = targetWin.clearTimeout.bind(targetWin);
  const origSetInterval = targetWin.setInterval.bind(targetWin);
  const origClearInterval = targetWin.clearInterval.bind(targetWin);
  const origRAF =
    typeof targetWin.requestAnimationFrame === 'function'
      ? targetWin.requestAnimationFrame.bind(targetWin)
      : (cb) => origSetTimeout(() => cb(nowMs()), 16);
  const origCancelRAF =
    typeof targetWin.cancelAnimationFrame === 'function'
      ? targetWin.cancelAnimationFrame.bind(targetWin)
      : (id) => origClearTimeout(id);

  const perf = targetWin.performance;
  const nowMs = () => (perf && typeof perf.now === 'function' ? perf.now() : Date.now());
  const isHidden = () => Boolean(targetWin.document && targetWin.document.hidden);

  let isEnabled = Boolean(enabled);
  let nextSyntheticId = 1_000_000;
  // Map<id, { id, fn, args, interval, dueAt, isInterval }>
  const tasks = new Map();
  let wakeTimerId = null;
  let wakeTargetAt = Infinity;
  let rafPendingId = 0;
  let rafFallbackId = null;
  let flushCount = 0;

  function clearWakeSchedule() {
    if (wakeTimerId !== null) {
      origClearTimeout(wakeTimerId);
      wakeTimerId = null;
      wakeTargetAt = Infinity;
    }
  }

  function clearRafSchedule() {
    if (rafPendingId) {
      origCancelRAF(rafPendingId);
      rafPendingId = 0;
    }
    if (rafFallbackId !== null) {
      origClearTimeout(rafFallbackId);
      rafFallbackId = null;
    }
  }

  function schedulePump() {
    if (tasks.size === 0) {
      clearWakeSchedule();
      clearRafSchedule();
      return;
    }

    let earliest = Infinity;
    for (const task of tasks.values()) {
      if (task.dueAt < earliest) {
        earliest = task.dueAt;
      }
    }

    const now = nowMs();
    const waitMs = Math.max(0, earliest - now);

    if (waitMs <= COALESCE_WINDOW_MS) {
      clearWakeSchedule();
      scheduleFrameFlush();
      return;
    }

    // Only reschedule wake timer if new deadline is meaningfully earlier or none is pending
    if (wakeTimerId === null || earliest + 2 < wakeTargetAt) {
      clearWakeSchedule();
      wakeTargetAt = earliest;
      wakeTimerId = origSetTimeout(() => {
        wakeTimerId = null;
        wakeTargetAt = Infinity;
        scheduleFrameFlush();
      }, waitMs);
    }
  }

  function scheduleFrameFlush() {
    if (tasks.size === 0) return;

    // When tab is hidden, rAF is suspended by browsers — flush directly via native timer
    if (isHidden()) {
      if (rafPendingId || rafFallbackId !== null) return;
      rafFallbackId = origSetTimeout(() => {
        rafFallbackId = null;
        flushDueTasks();
      }, 0);
      return;
    }

    if (rafPendingId) return;
    rafPendingId = origRAF(() => {
      rafPendingId = 0;
      if (rafFallbackId !== null) {
        origClearTimeout(rafFallbackId);
        rafFallbackId = null;
      }
      flushDueTasks();
    });

    // Safety fallback in case this frame is an occluded/offscreen iframe where rAF is paused
    if (rafFallbackId === null) {
      rafFallbackId = origSetTimeout(() => {
        rafFallbackId = null;
        if (rafPendingId) {
          origCancelRAF(rafPendingId);
          rafPendingId = 0;
        }
        flushDueTasks();
      }, RAF_SAFETY_FALLBACK_MS);
    }
  }

  function flushDueTasks() {
    if (tasks.size === 0) return;
    flushCount++;

    const now = nowMs();
    const hidden = isHidden();
    const dueList = [];

    for (const task of tasks.values()) {
      if (task.dueAt <= now + COALESCE_WINDOW_MS) {
        dueList.push(task);
      }
    }

    for (let i = 0; i < dueList.length; i++) {
      const task = dueList[i];
      // Task might have been cleared by an earlier callback in this same batch
      if (!tasks.has(task.id)) continue;

      if (task.isInterval) {
        const effectiveInterval = hidden
          ? Math.max(task.interval, BG_MIN_INTERVAL_MS)
          : Math.max(task.interval, VISIBLE_MIN_INTERVAL_MS);
        task.dueAt = now + effectiveInterval;
      } else {
        tasks.delete(task.id);
      }

      try {
        invokeTimerCallback(targetWin, task.fn, task.args);
      } catch (err) {
        // Re-report errors asynchronously so one failing callback never breaks the batch
        origSetTimeout(() => {
          throw err;
        }, 0);
      }
    }

    schedulePump();
  }

  function normalizeDelay(delay) {
    const n = Number(delay);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function patchedSetTimeout(fn, delay = 0, ...args) {
    if (!isEnabled) {
      return origSetTimeout(fn, delay, ...args);
    }
    const rawDelay = normalizeDelay(delay);
    const hidden = isHidden();

    // Keep immediate 0ms micro-yields snappy when visible so UI startup/hydration is never sluggish
    if (rawDelay === 0 && !hidden) {
      return origSetTimeout(fn, 0, ...args);
    }

    const effectiveDelay =
      hidden && rawDelay > 0 ? Math.max(rawDelay, BG_MIN_TIMEOUT_MS) : rawDelay;
    const id = ++nextSyntheticId;
    tasks.set(id, {
      id,
      fn,
      args,
      interval: 0,
      dueAt: nowMs() + effectiveDelay,
      isInterval: false,
    });
    schedulePump();
    return id;
  }

  function patchedSetInterval(fn, delay = 0, ...args) {
    if (!isEnabled) {
      return origSetInterval(fn, delay, ...args);
    }
    const rawDelay = normalizeDelay(delay);
    const hidden = isHidden();
    const effectiveDelay = hidden
      ? Math.max(rawDelay, BG_MIN_INTERVAL_MS)
      : Math.max(rawDelay, VISIBLE_MIN_INTERVAL_MS);

    const id = ++nextSyntheticId;
    tasks.set(id, {
      id,
      fn,
      args,
      interval: rawDelay,
      dueAt: nowMs() + effectiveDelay,
      isInterval: true,
    });
    schedulePump();
    return id;
  }

  function patchedClearTimer(id) {
    if (tasks.delete(id)) {
      if (tasks.size === 0) {
        clearWakeSchedule();
        clearRafSchedule();
      }
      return;
    }
    origClearTimeout(id);
    origClearInterval(id);
  }

  const onVisibilityChange = () => {
    if (tasks.size === 0) return;
    if (!isHidden()) {
      // Tab became visible again: wake up promptly so UI catches up immediately
      clearRafSchedule();
      clearWakeSchedule();
      const now = nowMs();
      for (const task of tasks.values()) {
        if (
          task.isInterval &&
          task.dueAt > now + Math.max(task.interval, VISIBLE_MIN_INTERVAL_MS)
        ) {
          task.dueAt = now + Math.max(task.interval, VISIBLE_MIN_INTERVAL_MS);
        }
      }
      schedulePump();
    } else {
      // Tab hidden: drop pending rAF and reschedule via native background timer
      clearRafSchedule();
      schedulePump();
    }
  };

  if (targetWin.document && typeof targetWin.document.addEventListener === 'function') {
    targetWin.document.addEventListener('visibilitychange', onVisibilityChange, { passive: true });
  }

  try {
    targetWin.setTimeout = patchedSetTimeout;
    targetWin.clearTimeout = patchedClearTimer;
    targetWin.setInterval = patchedSetInterval;
    targetWin.clearInterval = patchedClearTimer;
  } catch {
    // Ignore if environment makes globals read-only
  }

  const controller = {
    setEnabled(next) {
      isEnabled = Boolean(next);
      if (!isEnabled && tasks.size > 0) {
        // Let any remaining queued tasks flush normally via schedulePump; new timers bypass directly
        schedulePump();
      }
    },
    getStats() {
      return {
        enabled: isEnabled,
        activeTimers: tasks.size,
        flushes: flushCount,
      };
    },
    uninstall() {
      clearWakeSchedule();
      clearRafSchedule();
      tasks.clear();
      if (targetWin.document && typeof targetWin.document.removeEventListener === 'function') {
        targetWin.document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      try {
        targetWin.setTimeout = origSetTimeout;
        targetWin.clearTimeout = origClearTimeout;
        targetWin.setInterval = origSetInterval;
        targetWin.clearInterval = origClearInterval;
        delete targetWin.__ytfcCpuTamerController;
      } catch {
        // ignore
      }
    },
  };

  try {
    targetWin.__ytfcCpuTamerController = controller;
  } catch {
    // ignore
  }

  return controller;
}
