// ---------------------------------------------------------------------------
// Optimizer 2: Resource Locks Unholder (Web Locks + Idle IndexedDB Release)
// ---------------------------------------------------------------------------
// Prevents YouTube from holding navigator.locks and open IndexedDB handles indefinitely,
// allowing Chromium/Edge/Firefox to sleep/discard background YouTube tabs cleanly.

const IDB_IDLE_CLOSE_DELAY_MS = 4000;
const IDB_RECENT_TX_GRACE_MS = 2500;

/**
 * Installs Web Locks bypass & idle IndexedDB handle auto-closing on `targetWin`.
 * Returns a controller `{ setEnabled, releaseIdleDatabases, getStats, uninstall }`.
 */
export function installResourceLocksUnholder(targetWin, { enabled = true } = {}) {
  if (!targetWin) {
    return {
      setEnabled() {},
      releaseIdleDatabases() {},
      getStats: () => ({ enabled: false, trackedDbs: 0, releasedLocks: 0, closedDbs: 0 }),
      uninstall() {},
    };
  }

  if (targetWin.__ytfcResourceLocksController) {
    targetWin.__ytfcResourceLocksController.setEnabled(enabled);
    return targetWin.__ytfcResourceLocksController;
  }

  const origSetTimeout = targetWin.setTimeout.bind(targetWin);
  const origClearTimeout = targetWin.clearTimeout.bind(targetWin);

  let isEnabled = Boolean(enabled);
  let releasedLocksCount = 0;
  let closedDbsCount = 0;
  let hideCloseTimerId = null;

  // ---- 1. Web Locks API (navigator.locks) ----
  let origLocksRequest = null;
  let origLocksQuery = null;
  const locksObj = targetWin.navigator && targetWin.navigator.locks;

  if (locksObj && typeof locksObj.request === 'function') {
    origLocksRequest = locksObj.request.bind(locksObj);
    if (typeof locksObj.query === 'function') {
      origLocksQuery = locksObj.query.bind(locksObj);
    }

    const patchedRequest = function request(name, optionsOrCallback, maybeCallback) {
      if (!isEnabled) {
        return origLocksRequest(name, optionsOrCallback, maybeCallback);
      }

      let options = {};
      let callback = null;
      if (typeof optionsOrCallback === 'function') {
        callback = optionsOrCallback;
      } else {
        options =
          optionsOrCallback && typeof optionsOrCallback === 'object' ? optionsOrCallback : {};
        callback = maybeCallback;
      }

      if (typeof callback !== 'function') {
        return origLocksRequest(name, optionsOrCallback, maybeCallback);
      }

      // Respect aborted AbortSignal per Web Locks spec
      if (options.signal && options.signal.aborted) {
        const abortErr = options.signal.reason || new Error('The lock request is aborted.');
        return Promise.reject(abortErr);
      }

      releasedLocksCount++;
      const syntheticLock = Object.freeze({
        name: String(name),
        mode: options.mode === 'shared' ? 'shared' : 'exclusive',
      });

      return Promise.resolve().then(() => callback(syntheticLock));
    };

    const patchedQuery = function query() {
      if (!isEnabled && origLocksQuery) {
        return origLocksQuery();
      }
      return Promise.resolve({ held: [], pending: [] });
    };

    try {
      Object.defineProperty(locksObj, 'request', {
        value: patchedRequest,
        configurable: true,
        writable: true,
      });
      if (origLocksQuery) {
        Object.defineProperty(locksObj, 'query', {
          value: patchedQuery,
          configurable: true,
          writable: true,
        });
      }
    } catch {
      try {
        locksObj.request = patchedRequest;
        if (origLocksQuery) locksObj.query = patchedQuery;
      } catch {
        // Ignore if browser locks down navigator.locks completely
      }
    }
  }

  // ---- 2. IndexedDB Connection Tracking & Background Auto-Close ----
  // Track open IDBDatabase entries with WeakRef (when available) so closed handles GC cleanly
  const hasWeakRef = typeof WeakRef === 'function';
  const trackedDbs = new Set(); // Set<{ ref: WeakRef|IDBDatabase, lastActivityAt: number, closed: boolean }>
  const idbObj = targetWin.indexedDB;
  let origIdbOpen = null;

  function trackDatabase(db) {
    if (!db || typeof db.close !== 'function' || db.__ytfcTracked) return;
    const entry = {
      ref: hasWeakRef ? new WeakRef(db) : db,
      lastActivityAt: Date.now(),
      closed: false,
    };
    trackedDbs.add(entry);

    try {
      db.__ytfcTracked = true;
    } catch {
      // ignore
    }

    // Monitor transaction activity so we never close a DB mid-write
    if (typeof db.transaction === 'function') {
      const origTx = db.transaction.bind(db);
      try {
        db.transaction = function patchedTransaction(...args) {
          entry.lastActivityAt = Date.now();
          return origTx(...args);
        };
      } catch {
        // ignore
      }
    }

    if (typeof db.addEventListener === 'function') {
      db.addEventListener(
        'close',
        () => {
          entry.closed = true;
          trackedDbs.delete(entry);
        },
        { once: true },
      );
    }
  }

  if (idbObj && typeof idbObj.open === 'function') {
    origIdbOpen = idbObj.open.bind(idbObj);
    const patchedOpen = function open(...args) {
      const req = origIdbOpen(...args);
      if (req && typeof req.addEventListener === 'function') {
        req.addEventListener(
          'success',
          () => {
            if (req.result) {
              trackDatabase(req.result);
            }
          },
          { once: true },
        );
      }
      return req;
    };

    try {
      Object.defineProperty(idbObj, 'open', {
        value: patchedOpen,
        configurable: true,
        writable: true,
      });
    } catch {
      try {
        idbObj.open = patchedOpen;
      } catch {
        // ignore
      }
    }
  }

  function releaseIdleDatabases(force = false) {
    if (!isEnabled) return 0;
    const now = Date.now();
    let closedNow = 0;

    for (const entry of Array.from(trackedDbs)) {
      const db = hasWeakRef ? entry.ref.deref() : entry.ref;
      if (!db || entry.closed) {
        trackedDbs.delete(entry);
        continue;
      }
      if (!force && now - entry.lastActivityAt < IDB_RECENT_TX_GRACE_MS) {
        continue;
      }
      try {
        db.close();
        entry.closed = true;
        trackedDbs.delete(entry);
        closedDbsCount++;
        closedNow++;
      } catch {
        trackedDbs.delete(entry);
      }
    }

    return closedNow;
  }

  function clearHideTimer() {
    if (hideCloseTimerId !== null) {
      origClearTimeout(hideCloseTimerId);
      hideCloseTimerId = null;
    }
  }

  const onVisibilityChange = () => {
    clearHideTimer();
    if (!isEnabled) return;
    if (targetWin.document && targetWin.document.hidden) {
      hideCloseTimerId = origSetTimeout(() => {
        hideCloseTimerId = null;
        if (targetWin.document && targetWin.document.hidden) {
          releaseIdleDatabases(false);
        }
      }, IDB_IDLE_CLOSE_DELAY_MS);
    }
  };

  const onPageHide = () => {
    clearHideTimer();
    // Respect recent-transaction grace on pagehide so in-flight progress saves finish cleanly
    releaseIdleDatabases(false);
  };

  const onFreeze = () => {
    clearHideTimer();
    releaseIdleDatabases(true);
  };

  if (targetWin.document && typeof targetWin.document.addEventListener === 'function') {
    targetWin.document.addEventListener('visibilitychange', onVisibilityChange, { passive: true });
    targetWin.document.addEventListener('freeze', onFreeze, { passive: true });
  }
  if (typeof targetWin.addEventListener === 'function') {
    targetWin.addEventListener('pagehide', onPageHide, { passive: true });
  }

  const controller = {
    setEnabled(next) {
      isEnabled = Boolean(next);
      if (!isEnabled) {
        clearHideTimer();
      }
    },
    releaseIdleDatabases,
    getStats() {
      return {
        enabled: isEnabled,
        trackedDbs: trackedDbs.size,
        releasedLocks: releasedLocksCount,
        closedDbs: closedDbsCount,
      };
    },
    uninstall() {
      clearHideTimer();
      if (targetWin.document && typeof targetWin.document.removeEventListener === 'function') {
        targetWin.document.removeEventListener('visibilitychange', onVisibilityChange);
        targetWin.document.removeEventListener('freeze', onFreeze);
      }
      if (typeof targetWin.removeEventListener === 'function') {
        targetWin.removeEventListener('pagehide', onPageHide);
      }
      if (locksObj && origLocksRequest) {
        try {
          locksObj.request = origLocksRequest;
          if (origLocksQuery) locksObj.query = origLocksQuery;
        } catch {
          // ignore
        }
      }
      if (idbObj && origIdbOpen) {
        try {
          idbObj.open = origIdbOpen;
        } catch {
          // ignore
        }
      }
      try {
        delete targetWin.__ytfcResourceLocksController;
      } catch {
        // ignore
      }
    },
  };

  try {
    targetWin.__ytfcResourceLocksController = controller;
  } catch {
    // ignore
  }

  return controller;
}
