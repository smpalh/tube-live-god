// ---------------------------------------------------------------------------
// Shared Utility Helpers
// ---------------------------------------------------------------------------

export function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

/**
 * Two-generation Map cache: O(1) read-only hit path (zero delete+set LRU churn)
 * and O(1) bulk rotation when full, trading extra memory for minimal CPU overhead.
 */
export function createGenerationalMap(maxEntries) {
  let curr = new Map();
  let prev = new Map();

  return {
    get(key) {
      let val = curr.get(key);
      if (val !== undefined || curr.has(key)) return val;
      if (prev.size > 0) {
        val = prev.get(key);
        if (val !== undefined || prev.has(key)) {
          if (curr.size >= maxEntries) {
            prev = curr;
            curr = new Map();
          }
          curr.set(key, val);
          return val;
        }
      }
      return undefined;
    },
    set(key, val) {
      if (curr.size >= maxEntries && !curr.has(key)) {
        prev = curr;
        curr = new Map();
      }
      curr.set(key, val);
    },
    clear() {
      curr.clear();
      prev.clear();
    },
    get size() {
      return curr.size + prev.size;
    },
  };
}

/**
 * Two-generation Set cache for high-frequency deduplication without O(K) eviction loops.
 */
export function createGenerationalSet(maxEntries) {
  let curr = new Set();
  let prev = new Set();

  return {
    has(key) {
      return curr.has(key) || prev.has(key);
    },
    add(key) {
      if (curr.has(key)) return;
      if (curr.size >= maxEntries) {
        prev = curr;
        curr = new Set();
      }
      curr.add(key);
    },
    remember(key) {
      if (!key) return true;
      if (curr.has(key) || prev.has(key)) return false;
      if (curr.size >= maxEntries) {
        prev = curr;
        curr = new Set();
      }
      curr.add(key);
      return true;
    },
    clear() {
      curr.clear();
      prev.clear();
    },
    get size() {
      return curr.size + prev.size;
    },
  };
}

export function isWatchPagePath(path) {
  return (
    path === '/watch' ||
    path.startsWith('/watch/') ||
    path === '/live' ||
    path.startsWith('/live/') ||
    path.endsWith('/live')
  );
}

export function isHolodexOriginUrl(raw) {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return host === 'holodex.net' || host.endsWith('.holodex.net');
  } catch {
    return false;
  }
}

export function isEmbeddedInHolodex() {
  if (window.self === window.top) return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (
      isHolodexOriginUrl(params.get('origin')) ||
      isHolodexOriginUrl(params.get('widget_referrer'))
    ) {
      return true;
    }
  } catch {
    // ignore
  }
  if (isHolodexOriginUrl(document.referrer)) {
    return true;
  }
  try {
    const ancestors = window.location.ancestorOrigins;
    if (ancestors) {
      for (let i = 0; i < ancestors.length; i++) {
        if (isHolodexOriginUrl(ancestors[i])) return true;
      }
    }
  } catch {
    // Firefox does not support ancestorOrigins
  }
  return false;
}

export function normalizeRuns(runs) {
  const len = runs.length;
  if (len === 0) return [];
  // Fast path: majority of chat messages are a single plain-text run
  if (len === 1) {
    const first = runs[0];
    if (!first) return [];
    if (first.t === 'text') {
      const trimmed = first.v ? first.v.trim() : '';
      return trimmed ? [{ t: 'text', v: trimmed }] : [];
    }
    return [first];
  }

  const merged = [];
  for (let i = 0; i < len; i++) {
    const r = runs[i];
    if (!r) continue;
    if (r.t === 'text') {
      if (!r.v) continue;
      if (merged.length > 0 && merged[merged.length - 1].t === 'text') {
        merged[merged.length - 1].v += r.v;
      } else {
        merged.push({ t: 'text', v: r.v });
      }
    } else {
      merged.push(r);
    }
  }

  if (merged.length > 0 && merged[0].t === 'text') {
    merged[0].v = merged[0].v.trimStart();
    if (!merged[0].v) merged.shift();
  }
  if (merged.length > 0 && merged[merged.length - 1].t === 'text') {
    merged[merged.length - 1].v = merged[merged.length - 1].v.trimEnd();
    if (!merged[merged.length - 1].v) merged.pop();
  }

  return merged;
}

export function hasVisibleRuns(runs) {
  return (
    Array.isArray(runs) &&
    runs.some((r) => (r.t === 'emoji' && r.src) || (r.t === 'text' && r.v.trim().length > 0))
  );
}

export function normalizeHttpsUrl(url) {
  if (!url || typeof url !== 'string') return '';
  return url.startsWith('//') ? `https:${url}` : url;
}

export function extractVideoIdFromUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const baseOrigin =
    typeof window !== 'undefined' && window.location
      ? window.location.origin
      : 'https://www.youtube.com';
  try {
    const u = new URL(raw, baseOrigin);
    const v = u.searchParams.get('v');
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
    const m = u.pathname.match(/^\/(?:embed|live|shorts)\/([A-Za-z0-9_-]{11})(?:$|[/?#])/);
    if (m) return m[1];
    if (u.hostname === 'youtu.be') {
      const ym = u.pathname.match(/^\/([A-Za-z0-9_-]{11})(?:$|[/?#])/);
      if (ym) return ym[1];
    }
  } catch {
    const m = raw.match(/(?:[?&]v=|\/embed\/|\/live\/)([A-Za-z0-9_-]{11})/);
    if (m) return m[1];
  }
  return '';
}

export function extractJsonObjectAfter(text, marker) {
  if (!text || !marker) return null;
  const idx = text.indexOf(marker);
  if (idx === -1) return null;
  const start = text.indexOf('{', idx + marker.length);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}
