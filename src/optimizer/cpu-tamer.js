// ---------------------------------------------------------------------------
// Optimizer 1: CPU Tamer (Coalesced AnimationFrame & Background Tab Throttler)
// ---------------------------------------------------------------------------
// Inspired by YouTube CPU Tamer by AnimationFrame, redesigned with a zero-idle-loop
// earliest-deadline wake timer + single rAF batch flush so nothing spins when idle.

const BG_MIN_INTERVAL_MS = 2000;
const BG_SPIN_THROTTLE_MS = 250;
const BG_HIDE_GRACE_MS = 3000;
const BG_SHORT_TIMEOUT_MS = 100;
const BG_SPIN_WINDOW_MS = 1000;
const BG_SPIN_THRESHOLD = 8;
const VISIBLE_MIN_INTERVAL_MS = 50;
const RAF_SAFETY_FALLBACK_MS = 120;
const COALESCE_WINDOW_MS = 16;
const PAGEHIDE_FLUSH_HORIZON_MS = 1500;

// Binary min-heap keyed by `dueAt` with lazy deletion (trades extra array entries
// for O(1) earliest-deadline lookup instead of O(N) full Map scans on every timer op).
function heapPush(heap, entry) {
  let idx = heap.length;
  heap.push(entry);
  while (idx > 0) {
    const parent = (idx - 1) >> 1;
    if (heap[parent].dueAt <= entry.dueAt) break;
    heap[idx] = heap[parent];
    idx = parent;
  }
  heap[idx] = entry;
}

function heapPop(heap) {
  const len = heap.length;
  if (len === 0) return null;
  const top = heap[0];
  const last = heap.pop();
  if (len > 1) {
    let idx = 0;
    const half = (len - 1) >> 1;
    while (idx < half) {
      let child = (idx << 1) + 1;
      const right = child + 1;
      if (right < len - 1 && heap[right].dueAt < heap[child].dueAt) {
        child = right;
      }
      if (last.dueAt <= heap[child].dueAt) break;
      heap[idx] = heap[child];
      idx = child;
    }
    heap[idx] = last;
  }
  return top;
}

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
  const isTopFrame = Boolean(targetWin.self && targetWin.top && targetWin.self === targetWin.top);

  let isEnabled = Boolean(enabled);
  let nextSyntheticId = 1_000_000;
  // Map<id, { id, fn, args, interval, dueAt, isInterval, version }>
  const tasks = new Map();
  // Min-heap of { id, dueAt, version } for O(1) earliest deadline lookup
  const deadlineHeap = [];
  // Reusable scratch buffer to avoid per-flush array allocations
  const dueList = [];
  let wakeTimerId = null;
  let wakeTargetAt = Infinity;
  let rafPendingId = 0;
  let rafFallbackId = null;
  let flushCount = 0;
  let hiddenSinceMs = isHidden() ? nowMs() : 0;
  let bgShortWindowStart = 0;
  let bgShortCount = 0;

  function peekEarliestDueAt() {
    while (deadlineHeap.length > 0) {
      const top = deadlineHeap[0];
      const live = tasks.get(top.id);
      if (live && live.version === top.version) {
        return top.dueAt;
      }
      heapPop(deadlineHeap);
    }
    return Infinity;
  }

  function pushTaskDeadline(task) {
    heapPush(deadlineHeap, { id: task.id, dueAt: task.dueAt, version: task.version });
    // Compact stale tombstones only if heap grows disproportionately large
    if (deadlineHeap.length > 256 && deadlineHeap.length > tasks.size * 4) {
      deadlineHeap.length = 0;
      for (const live of tasks.values()) {
        heapPush(deadlineHeap, { id: live.id, dueAt: live.dueAt, version: live.version });
      }
    }
  }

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
      deadlineHeap.length = 0;
      clearWakeSchedule();
      clearRafSchedule();
      return;
    }

    const earliest = peekEarliestDueAt();
    if (!Number.isFinite(earliest)) {
      clearWakeSchedule();
      clearRafSchedule();
      return;
    }

    const now = nowMs();
    const waitMs = Math.max(0, earliest - now);

    if (waitMs <= COALESCE_WINDOW_MS) {
      clearWakeSchedule();
      scheduleFrameFlush();
      return;
    }

    // Only reschedule wake timer if new deadline is meaningfully earlier or none is pending
    if (wakeTimerId === null || earliest + 4 < wakeTargetAt) {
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

    // Safety fallback only needed in iframes (occluded/offscreen iframes may pause rAF);
    // visible top-level frames never stall rAF, avoiding per-frame setTimeout/clearTimeout churn.
    if (!isTopFrame && rafFallbackId === null) {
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
    const cutoff = now + COALESCE_WINDOW_MS;
    const hidden = isHidden();
    dueList.length = 0;

    while (deadlineHeap.length > 0 && deadlineHeap[0].dueAt <= cutoff) {
      const entry = heapPop(deadlineHeap);
      const task = tasks.get(entry.id);
      if (task && task.version === entry.version) {
        dueList.push(task);
      }
    }

    const count = dueList.length;
    for (let i = 0; i < count; i++) {
      const task = dueList[i];
      dueList[i] = null;
      // Task might have been cleared by an earlier callback in this same batch
      if (!tasks.has(task.id)) continue;

      if (task.isInterval) {
        const effectiveInterval = hidden
          ? Math.max(task.interval, BG_MIN_INTERVAL_MS)
          : Math.max(task.interval, VISIBLE_MIN_INTERVAL_MS);
        task.dueAt = now + effectiveInterval;
        task.version++;
        pushTaskDeadline(task);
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
    dueList.length = 0;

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

    // Keep immediate 0ms micro-yields & event-driven saves (e.g. watchtime persistence)
    // completely unthrottled whether visible or hidden.
    if (rawDelay === 0) {
      return origSetTimeout(fn, 0, ...args);
    }

    const now = nowMs();
    const hidden = isHidden();
    let effectiveDelay = rawDelay;

    // Never delay normal one-shot timers (such as YouTube's /api/stats/watchtime progress saves)
    // in background tabs. Only throttle sustained tight short-timeout spin loops after a grace period.
    if (hidden && rawDelay < BG_SHORT_TIMEOUT_MS) {
      if (hiddenSinceMs === 0) {
        hiddenSinceMs = now;
      }
      if (now - hiddenSinceMs >= BG_HIDE_GRACE_MS) {
        if (now - bgShortWindowStart > BG_SPIN_WINDOW_MS) {
          bgShortWindowStart = now;
          bgShortCount = 1;
        } else {
          bgShortCount++;
          if (bgShortCount >= BG_SPIN_THRESHOLD) {
            effectiveDelay = BG_SPIN_THROTTLE_MS;
          }
        }
      }
    }

    const id = ++nextSyntheticId;
    const task = {
      id,
      fn,
      args,
      interval: 0,
      dueAt: now + effectiveDelay,
      isInterval: false,
      version: 1,
    };
    tasks.set(id, task);
    pushTaskDeadline(task);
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
    const task = {
      id,
      fn,
      args,
      interval: rawDelay,
      dueAt: nowMs() + effectiveDelay,
      isInterval: true,
      version: 1,
    };
    tasks.set(id, task);
    pushTaskDeadline(task);
    schedulePump();
    return id;
  }

  function patchedClearTimer(id) {
    if (tasks.delete(id)) {
      if (tasks.size === 0) {
        deadlineHeap.length = 0;
        clearWakeSchedule();
        clearRafSchedule();
      }
      return;
    }
    origClearTimeout(id);
    origClearInterval(id);
  }

  const onVisibilityChange = () => {
    const hidden = isHidden();
    if (!hidden) {
      hiddenSinceMs = 0;
      bgShortCount = 0;
      if (tasks.size === 0) return;
      // Tab became visible again: wake up promptly so UI catches up immediately
      clearRafSchedule();
      clearWakeSchedule();
      const now = nowMs();
      for (const task of tasks.values()) {
        if (task.isInterval) {
          const visibleMin = Math.max(task.interval, VISIBLE_MIN_INTERVAL_MS);
          if (task.dueAt > now + visibleMin) {
            task.dueAt = now + visibleMin;
            task.version++;
            pushTaskDeadline(task);
          }
        }
      }
      schedulePump();
    } else {
      hiddenSinceMs = nowMs();
      bgShortCount = 0;
      if (tasks.size === 0) return;
      // Tab hidden: drop pending rAF and reschedule via native background timer
      clearRafSchedule();
      schedulePump();
    }
  };

  // Flush any imminent one-shot timeouts immediately on page leave so watch-progress
  // saves (e.g. /api/stats/watchtime) are never stranded in the synthetic queue.
  const onPageLeave = () => {
    if (tasks.size === 0) return;
    const horizon = nowMs() + PAGEHIDE_FLUSH_HORIZON_MS;
    const toFlush = [];
    for (const task of tasks.values()) {
      if (!task.isInterval && task.dueAt <= horizon) {
        toFlush.push(task);
      }
    }
    for (let i = 0; i < toFlush.length; i++) {
      const task = toFlush[i];
      if (!tasks.has(task.id)) continue;
      tasks.delete(task.id);
      try {
        invokeTimerCallback(targetWin, task.fn, task.args);
      } catch {
        // ignore errors during teardown
      }
    }
  };

  if (targetWin.document && typeof targetWin.document.addEventListener === 'function') {
    targetWin.document.addEventListener('visibilitychange', onVisibilityChange, { passive: true });
  }
  if (typeof targetWin.addEventListener === 'function') {
    targetWin.addEventListener('pagehide', onPageLeave, { passive: true });
    targetWin.addEventListener('beforeunload', onPageLeave, { passive: true });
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
      deadlineHeap.length = 0;
      dueList.length = 0;
      if (targetWin.document && typeof targetWin.document.removeEventListener === 'function') {
        targetWin.document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof targetWin.removeEventListener === 'function') {
        targetWin.removeEventListener('pagehide', onPageLeave);
        targetWin.removeEventListener('beforeunload', onPageLeave);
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
