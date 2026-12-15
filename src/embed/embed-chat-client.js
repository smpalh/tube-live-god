// ---------------------------------------------------------------------------
// BRANCH 1B: Direct InnerTube Live Chat & Archive Replay Client
//            (Holodex Embeds + YouTube Watch Hidden-Chat Fallback)
// ---------------------------------------------------------------------------

import { getPageWindow } from '../optimizer/page-env.js';
import { EMBED_SLICE_INTERVAL_MS, MAX_WAAPI_DELAY_MS } from '../shared/constants.js';
import { createLivePollCadence } from '../shared/live-cadence.js';
import {
  clamp,
  createGenerationalSet,
  extractJsonObjectAfter,
  extractVideoIdFromUrl,
} from '../shared/utils.js';
import { parseInnerTubeChatItem, parseInnerTubeContinuations } from './innertube-parser.js';

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
let cachedRawCookie = '';
let cachedCookieMap = null;

function readCookie(name) {
  try {
    const raw = typeof document !== 'undefined' ? document.cookie : '';
    if (!raw) return '';
    if (raw !== cachedRawCookie || !cachedCookieMap) {
      cachedRawCookie = raw;
      cachedCookieMap = new Map();
      const parts = raw.split(';');
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i].trim();
        const eq = part.indexOf('=');
        if (eq > 0) {
          cachedCookieMap.set(part.slice(0, eq), part.slice(eq + 1));
        }
      }
    }
    return cachedCookieMap.get(name) || '';
  } catch {
    // ignore cookie access restrictions
  }
  return '';
}

async function buildSapisidHash(origin) {
  const sapisid = readCookie('SAPISID') || readCookie('__Secure-3PAPISID');
  if (!sapisid) return '';
  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function' || typeof TextEncoder !== 'function') {
    return '';
  }
  try {
    const ts = Math.floor(Date.now() / 1000);
    const data = new TextEncoder().encode(`${ts} ${sapisid} ${origin}`);
    const digest = await subtle.digest('SHA-1', data);
    const bytes = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < bytes.length; i++) {
      hex += bytes[i].toString(16).padStart(2, '0');
    }
    return `SAPISIDHASH ${ts}_${hex}`;
  } catch {
    return '';
  }
}

export function createEmbedChatClient({
  isEmbed = true,
  getVideoEl,
  getPlayerEl,
  isIngestionActive,
  onMessages,
}) {
  const seenIds = createGenerationalSet(10000);

  let currentVideoId = '';
  let noChatVideoId = '';
  let mode = null; // 'live' | 'replay' | null
  let running = false;
  let generation = 0;

  let apiKey = '';
  let clientVersion = '';
  let visitorData = '';
  let hl = '';
  let gl = '';
  let authUser = '';
  let delegatedSessionId = '';
  let cachedWebContext = null;

  let initialContinuation = '';
  let nextContinuation = '';
  let seekContinuation = '';
  let isFirstLivePoll = true;
  const liveCadence = createLivePollCadence();
  let pausedAtPerf = 0;
  let consecutiveErrors = 0;

  let replayQueue = [];
  let replayCursor = 0;
  let replayFetchedUntilMs = -Infinity;
  let replayEnded = false;
  let replayFetching = false;
  let replayEmptyStreak = 0;
  let lastReplayVideoMs = -1;

  let activeAbortController = null;
  let pollTimerId = null;
  let replayTickId = null;
  let pendingFlushRafId = 0;
  let pendingFlushQueue = [];
  const sliceTimerIds = new Set();

  function rememberId(id) {
    return seenIds.remember(id);
  }

  function normalizeWebClientVersion(ver) {
    if (typeof ver === 'string' && /^2\.\d{8}\.\d+\.\d+/.test(ver)) {
      return ver;
    }
    if (typeof ver === 'string' && /^1\.(\d{8}\.\d+\.\d+)/.test(ver)) {
      return `2.${ver.slice(2)}`;
    }
    const d = new Date();
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    return `2.${yyyy}${mm}${dd}.01.00`;
  }

  function readConfigFromText(text) {
    if (!text || typeof text !== 'string') return;
    if (!apiKey) {
      const m = text.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/);
      if (m) apiKey = m[1];
    }
    if (!clientVersion) {
      const m = text.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/);
      if (m) clientVersion = normalizeWebClientVersion(m[1]);
    }
    if (!visitorData) {
      const m = text.match(/"VISITOR_DATA"\s*:\s*"([^"]+)"/);
      if (m) visitorData = m[1];
    }
    if (!hl) {
      const m = text.match(/"HL"\s*:\s*"([^"]+)"/);
      if (m) hl = m[1];
    }
    if (!gl) {
      const m = text.match(/"GL"\s*:\s*"([^"]+)"/);
      if (m) gl = m[1];
    }
    if (!authUser) {
      const m = text.match(/"SESSION_INDEX"\s*:\s*"([^"]+)"/);
      if (m) authUser = m[1];
    }
    if (!delegatedSessionId) {
      const m = text.match(/"DELEGATED_SESSION_ID"\s*:\s*"([^"]+)"/);
      if (m) delegatedSessionId = m[1];
    }
  }

  function readConfigFromYtcfg(cfg) {
    if (!cfg || typeof cfg.get !== 'function') return;
    if (!apiKey) apiKey = cfg.get('INNERTUBE_API_KEY') || '';
    if (!clientVersion) {
      const rawVer = cfg.get('INNERTUBE_CLIENT_VERSION') || '';
      if (rawVer) clientVersion = normalizeWebClientVersion(rawVer);
    }
    if (!visitorData) visitorData = cfg.get('VISITOR_DATA') || '';
    if (!hl) hl = cfg.get('HL') || '';
    if (!gl) gl = cfg.get('GL') || '';
    if (!authUser) {
      const idx = cfg.get('SESSION_INDEX');
      if (idx !== undefined && idx !== null && idx !== '') {
        authUser = String(idx);
      }
    }
    if (!delegatedSessionId) {
      delegatedSessionId = cfg.get('DELEGATED_SESSION_ID') || '';
    }
  }

  function ensureClientConfig() {
    if (apiKey && clientVersion) return;

    // Try page-world ytcfg first (handles UserScript sandbox via unsafeWindow), then globalThis
    try {
      const pageWin = getPageWindow();
      if (pageWin && pageWin.ytcfg) {
        readConfigFromYtcfg(pageWin.ytcfg);
      }
    } catch {
      // ignore sandboxed ytcfg access error
    }
    if (!apiKey || !clientVersion) {
      try {
        readConfigFromYtcfg(globalThis.ytcfg);
      } catch {
        // ignore sandboxed ytcfg access error
      }
    }

    // Scan inline <script> elements (sandbox-safe fallback)
    if (!apiKey || !clientVersion) {
      const scripts = typeof document !== 'undefined' ? document.scripts : null;
      if (scripts) {
        for (let i = 0; i < scripts.length; i++) {
          const text = scripts[i].textContent;
          if (!text || !text.includes('INNERTUBE_API_KEY')) continue;
          readConfigFromText(text);
          if (apiKey && clientVersion) break;
        }
      }
    }

    if (!clientVersion) {
      clientVersion = normalizeWebClientVersion('');
    }
  }

  function buildWebContext() {
    ensureClientConfig();
    if (cachedWebContext && cachedWebContext.client.clientVersion === clientVersion) {
      return cachedWebContext;
    }
    const client = {
      clientName: 'WEB',
      clientVersion,
      hl: hl || document.documentElement?.lang || navigator.language || 'ja',
      gl: gl || 'JP',
    };
    if (visitorData) {
      client.visitorData = visitorData;
    }
    cachedWebContext = { client };
    return cachedWebContext;
  }

  function youtubeRequest(path, { method = 'GET', body = null, headers = {}, signal = null } = {}) {
    const fullUrl = `https://www.youtube.com${path}`;
    const isSameOrigin = window.location.origin === 'https://www.youtube.com';

    if (isSameOrigin) {
      const fetchOptions = {
        method,
        headers,
        credentials: 'same-origin',
        signal,
      };
      if (body !== null && body !== undefined) {
        fetchOptions.body = body;
      }
      return fetch(fullUrl, fetchOptions).then(async (res) => ({
        ok: res.ok,
        status: res.status,
        text: await res.text(),
      }));
    }

    if (typeof GM_xmlhttpRequest === 'function') {
      return new Promise((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        let settled = false;
        const req = GM_xmlhttpRequest({
          method,
          url: fullUrl,
          headers,
          data: body || undefined,
          onload: (res) => {
            if (settled) return;
            settled = true;
            resolve({
              ok: res.status >= 200 && res.status < 300,
              status: res.status,
              text: res.responseText || '',
            });
          },
          onerror: () => {
            if (settled) return;
            settled = true;
            reject(new Error('Network error'));
          },
          onabort: () => {
            if (settled) return;
            settled = true;
            reject(new DOMException('Aborted', 'AbortError'));
          },
          ontimeout: () => {
            if (settled) return;
            settled = true;
            reject(new Error('Timeout'));
          },
        });
        if (signal) {
          signal.addEventListener(
            'abort',
            () => {
              if (settled) return;
              settled = true;
              try {
                req?.abort?.();
              } catch {
                // ignore
              }
              reject(new DOMException('Aborted', 'AbortError'));
            },
            { once: true },
          );
        }
      });
    }

    const fetchOptions = {
      method,
      headers,
      credentials: 'same-origin',
      signal,
    };
    if (body !== null && body !== undefined) {
      fetchOptions.body = body;
    }
    return fetch(`${window.location.origin}${path}`, fetchOptions).then(async (res) => ({
      ok: res.ok,
      status: res.status,
      text: await res.text(),
    }));
  }

  async function postInnerTube(endpoint, payload, signal) {
    ensureClientConfig();
    const query = apiKey
      ? `?key=${encodeURIComponent(apiKey)}&prettyPrint=false`
      : '?prettyPrint=false';
    const headers = {
      'Content-Type': 'application/json',
      'X-YouTube-Client-Name': '1',
      'X-YouTube-Client-Version': clientVersion,
    };

    if (!isEmbed && window.location.origin === 'https://www.youtube.com') {
      const authHeader = await buildSapisidHash('https://www.youtube.com');
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      if (authHeader) {
        headers.Authorization = authHeader;
        headers['X-Origin'] = 'https://www.youtube.com';
        if (authUser) {
          headers['X-Goog-AuthUser'] = authUser;
        }
        if (delegatedSessionId) {
          headers['X-Goog-PageId'] = delegatedSessionId;
        }
      }
    }

    const res = await youtubeRequest(`/youtubei/v1/${endpoint}${query}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(Object.assign({ context: buildWebContext() }, payload)),
      signal,
    });
    if (!res.ok) {
      const err = new Error(`InnerTube HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return JSON.parse(res.text);
  }

  function clearSliceTimers() {
    for (const id of sliceTimerIds) {
      clearTimeout(id);
    }
    sliceTimerIds.clear();
    if (pendingFlushRafId) {
      cancelAnimationFrame(pendingFlushRafId);
      pendingFlushRafId = 0;
    }
    pendingFlushQueue = [];
  }

  function enqueueOnNextFrame(batch, gen) {
    if (!batch || batch.length === 0) return;
    for (let i = 0; i < batch.length; i++) {
      pendingFlushQueue.push(batch[i]);
    }
    if (pendingFlushRafId) return;
    const flush = () => {
      pendingFlushRafId = 0;
      const toEmit = pendingFlushQueue;
      pendingFlushQueue = [];
      if (!running || gen !== generation || !isIngestionActive() || toEmit.length === 0) return;
      onMessages(toEmit);
    };
    if (typeof requestAnimationFrame === 'function') {
      pendingFlushRafId = requestAnimationFrame(flush);
    } else {
      flush();
    }
  }

  function clearTimersAndAbort() {
    if (pollTimerId) {
      clearTimeout(pollTimerId);
      pollTimerId = null;
    }
    if (replayTickId) {
      clearInterval(replayTickId);
      replayTickId = null;
    }
    clearSliceTimers();
    if (activeAbortController) {
      try {
        activeAbortController.abort();
      } catch {
        // ignore
      }
      activeAbortController = null;
    }
    replayFetching = false;
  }

  function resetVideoState() {
    generation++;
    clearTimersAndAbort();
    mode = null;
    initialContinuation = '';
    nextContinuation = '';
    seekContinuation = '';
    isFirstLivePoll = true;
    liveCadence.reset();
    pausedAtPerf = 0;
    consecutiveErrors = 0;
    seenIds.clear();
    replayQueue = [];
    replayCursor = 0;
    replayFetchedUntilMs = -Infinity;
    replayEnded = false;
    replayEmptyStreak = 0;
    lastReplayVideoMs = -1;
  }

  function detectCurrentVideoId() {
    const player = getPlayerEl();

    if (!isEmbed) {
      const urlId = extractVideoIdFromUrl(window.location.href);
      if (urlId) return urlId;

      if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        const flexyId = document.querySelector('ytd-watch-flexy')?.getAttribute?.('video-id') || '';
        if (VIDEO_ID_RE.test(flexyId)) return flexyId;
      }

      try {
        const pagePlayer = getPageWindow()?.document?.getElementById?.('movie_player') || player;
        const playerVid = pagePlayer?.getVideoData?.()?.video_id || '';
        if (VIDEO_ID_RE.test(playerVid)) return playerVid;
      } catch {
        // ignore
      }

      if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
        const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute?.('href');
        const canonicalId = extractVideoIdFromUrl(canonical || '');
        if (canonicalId) return canonicalId;
      }
    }

    const selectors =
      'a.ytp-title-link, a.ytp-youtube-button, #player-controls a[href*="watch?v="], #player-controls a[href*="youtu.be/"]';
    const scope = document;
    if (player && typeof player.querySelectorAll === 'function') {
      const playerLinks = player.querySelectorAll('a.ytp-title-link, a.ytp-youtube-button');
      for (let i = 0; i < playerLinks.length; i++) {
        const id = extractVideoIdFromUrl(playerLinks[i].getAttribute('href') || '');
        if (id) return id;
      }
    }
    if (scope && typeof scope.querySelectorAll === 'function') {
      const links = scope.querySelectorAll(selectors);
      for (let i = 0; i < links.length; i++) {
        const id = extractVideoIdFromUrl(links[i].getAttribute('href') || '');
        if (id) return id;
      }
    }
    return extractVideoIdFromUrl(window.location.href);
  }

  function dispatchLiveItemsSmoothly(items, windowMs, gen) {
    if (!items || items.length === 0) return;

    // Single/small batch -> emit on next rAF immediately
    if (items.length <= 2) {
      enqueueOnNextFrame(
        items.map((it, idx) =>
          Object.assign({}, it.msg, {
            id: it.id || undefined,
            delayMs: idx * 90,
          }),
        ),
        gen,
      );
      return;
    }

    let minTs = Infinity;
    let maxTs = -Infinity;
    for (let i = 0; i < items.length; i++) {
      const ts = items[i].timestampUsec;
      if (ts > 0) {
        if (ts < minTs) minTs = ts;
        if (ts > maxTs) maxTs = ts;
      }
    }

    const spanMs = Number.isFinite(minTs) && maxTs > minTs ? (maxTs - minTs) / 1000 : 0;
    const targetSpreadMs = clamp(Math.min(spanMs || windowMs, windowMs, 3200), 0, 3200);
    if (targetSpreadMs <= EMBED_SLICE_INTERVAL_MS) {
      const batch = items.map((it, idx) => {
        const ratio =
          spanMs > 0 && it.timestampUsec > 0
            ? clamp((it.timestampUsec - minTs) / (maxTs - minTs), 0, 1)
            : idx / Math.max(1, items.length - 1);
        return Object.assign({}, it.msg, {
          id: it.id || undefined,
          delayMs: clamp(Math.round(ratio * targetSpreadMs), 0, MAX_WAAPI_DELAY_MS),
        });
      });
      enqueueOnNextFrame(batch, gen);
      return;
    }

    // Coarse 480ms rAF-aligned slices + sub-slice WAAPI compositor delay for minimal DOM churn
    const buckets = new Map();
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const ratio =
        spanMs > 0 && it.timestampUsec > 0
          ? clamp((it.timestampUsec - minTs) / (maxTs - minTs), 0, 1)
          : i / Math.max(1, items.length - 1);
      const relMs = ratio * targetSpreadMs;
      const bucketIdx = Math.floor(relMs / EMBED_SLICE_INTERVAL_MS);
      const withinBucketMs = Math.round(relMs - bucketIdx * EMBED_SLICE_INTERVAL_MS);
      const msg = Object.assign({}, it.msg, {
        id: it.id || undefined,
        delayMs: clamp(withinBucketMs, 0, MAX_WAAPI_DELAY_MS),
      });
      if (!buckets.has(bucketIdx)) {
        buckets.set(bucketIdx, [msg]);
      } else {
        buckets.get(bucketIdx).push(msg);
      }
    }

    for (const [bucketIdx, batch] of buckets.entries()) {
      const fireAt = bucketIdx * EMBED_SLICE_INTERVAL_MS;
      if (fireAt <= 0) {
        enqueueOnNextFrame(batch, gen);
      } else {
        const tid = setTimeout(() => {
          sliceTimerIds.delete(tid);
          if (!running || gen !== generation || !isIngestionActive()) return;
          enqueueOnNextFrame(batch, gen);
        }, fireAt);
        sliceTimerIds.add(tid);
      }
    }
  }

  function scheduleLivePoll(delayMs, gen) {
    if (pollTimerId) {
      clearTimeout(pollTimerId);
      pollTimerId = null;
    }
    if (!running || gen !== generation || !isIngestionActive()) return;
    pollTimerId = setTimeout(() => {
      pollTimerId = null;
      if (!running || gen !== generation || !isIngestionActive()) return;
      pollLiveChat(gen);
    }, delayMs);
  }

  async function pollLiveChat(gen) {
    if (!running || gen !== generation || !isIngestionActive() || !nextContinuation) return;

    const controller = new AbortController();
    activeAbortController = controller;

    try {
      const data = await postInnerTube(
        'live_chat/get_live_chat',
        { continuation: nextContinuation },
        controller.signal,
      );
      if (!running || gen !== generation) return;
      activeAbortController = null;
      consecutiveErrors = 0;

      const contRoot = data?.continuationContents?.liveChatContinuation;
      if (!contRoot) {
        // Stream may have ended or chat closed; try re-bootstrapping once after 10s
        scheduleRebootstrap(10000, gen);
        return;
      }

      const contInfo = parseInnerTubeContinuations(contRoot.continuations);
      if (contInfo.isReplay === true) {
        // Server signaled replay mode -> switch cleanly
        mode = 'replay';
        liveCadence.reset();
        nextContinuation = contInfo.next || nextContinuation;
        seekContinuation = contInfo.seek || seekContinuation;
        startReplayLoop(gen, true);
        return;
      }

      const actions = Array.isArray(contRoot.actions) ? contRoot.actions : [];
      const freshItems = [];
      for (let i = 0; i < actions.length; i++) {
        const item = actions[i]?.addChatItemAction?.item;
        if (!item) continue;
        const parsed = parseInnerTubeChatItem(item);
        if (!parsed) continue;
        const dedupeKey = parsed.id ? `api:${parsed.id}` : '';
        if (dedupeKey && !rememberId(dedupeKey)) continue;
        freshItems.push(parsed);
      }

      const normalDelayMs = contInfo.isInvalidation
        ? clamp(contInfo.timeoutMs, 1000, 3500)
        : clamp(contInfo.timeoutMs, 1000, 6000);

      let pollDelayMs = normalDelayMs;
      if (isFirstLivePoll || document.hidden || !isIngestionActive()) liveCadence.reset();
      else
        pollDelayMs =
          liveCadence.getPollMs(contRoot.continuations, freshItems.length) ?? normalDelayMs;
      if (isFirstLivePoll) {
        // Suppress initial historical backlog so opening/resuming doesn't flood the screen
        isFirstLivePoll = false;
      } else if (freshItems.length > 0 && isIngestionActive()) {
        dispatchLiveItemsSmoothly(freshItems, pollDelayMs, gen);
      }

      if (contInfo.next) {
        nextContinuation = contInfo.next;
        scheduleLivePoll(pollDelayMs, gen);
      } else {
        // Chat stream ended
        scheduleRebootstrap(15000, gen);
      }
    } catch (err) {
      if (err?.name === 'AbortError' || !running || gen !== generation) return;
      activeAbortController = null;
      liveCadence.reset();
      consecutiveErrors++;
      if (consecutiveErrors <= 5) {
        const backoff = Math.min(24000, 2500 * Math.pow(2, consecutiveErrors - 1));
        scheduleLivePoll(backoff, gen);
      } else {
        scheduleRebootstrap(30000, gen);
      }
    }
  }

  function scheduleRebootstrap(delayMs, gen) {
    if (pollTimerId) {
      clearTimeout(pollTimerId);
      pollTimerId = null;
    }
    if (!running || gen !== generation) return;
    pollTimerId = setTimeout(() => {
      pollTimerId = null;
      if (!running || gen !== generation || !isIngestionActive()) return;
      consecutiveErrors = 0;
      isFirstLivePoll = true;
      liveCadence.reset();
      bootstrapChat(currentVideoId, gen);
    }, delayMs);
  }

  function getCurrentVideoTimeMs() {
    const video = getVideoEl();
    if (!video || !Number.isFinite(video.currentTime)) return 0;
    return Math.max(0, Math.floor(video.currentTime * 1000));
  }

  async function fetchReplayChunk(
    gen,
    { isSeek = false, targetOffsetMs = 0, _retriedSeek = false } = {},
  ) {
    if (!running || gen !== generation || replayFetching) return;
    const usedSeekToken = Boolean(isSeek && seekContinuation);
    const token = isSeek ? seekContinuation || initialContinuation : nextContinuation;
    if (!token) {
      replayEnded = true;
      return;
    }

    replayFetching = true;
    const controller = new AbortController();
    activeAbortController = controller;

    try {
      const payload = { continuation: token };
      if (isSeek) {
        payload.currentPlayerState = {
          playerOffsetMs: String(Math.max(0, Math.floor(targetOffsetMs))),
        };
      }
      const data = await postInnerTube(
        'live_chat/get_live_chat_replay',
        payload,
        controller.signal,
      );
      if (!running || gen !== generation) return;
      activeAbortController = null;
      replayFetching = false;
      consecutiveErrors = 0;

      const contRoot = data?.continuationContents?.liveChatContinuation;
      if (!contRoot) {
        replayEnded = true;
        return;
      }

      const contInfo = parseInnerTubeContinuations(contRoot.continuations);
      if (contInfo.seek) seekContinuation = contInfo.seek;
      if (contInfo.next) {
        nextContinuation = contInfo.next;
      } else {
        nextContinuation = '';
        replayEnded = true;
      }

      const nowMs = getCurrentVideoTimeMs();
      const actions = Array.isArray(contRoot.actions) ? contRoot.actions : [];
      let maxOffsetInChunk = replayFetchedUntilMs;
      let addedFutureCount = 0;

      for (let i = 0; i < actions.length; i++) {
        const replayAction = actions[i]?.replayChatItemAction;
        if (!replayAction) continue;
        const offsetMs = Number(replayAction.videoOffsetTimeMsec);
        if (!Number.isFinite(offsetMs)) continue;
        if (offsetMs > maxOffsetInChunk) maxOffsetInChunk = offsetMs;

        const subActions = Array.isArray(replayAction.actions) ? replayAction.actions : [];
        for (let j = 0; j < subActions.length; j++) {
          const item = subActions[j]?.addChatItemAction?.item;
          if (!item) continue;
          const parsed = parseInnerTubeChatItem(item);
          if (!parsed) continue;
          const dedupeKey = parsed.id ? `api:${parsed.id}` : '';
          if (dedupeKey && !rememberId(dedupeKey)) continue;

          // Skip messages far behind current playback position (e.g. pre-seek history window)
          if (offsetMs < nowMs - 1500) continue;
          replayQueue.push({
            offsetMs,
            msg: Object.assign({}, parsed.msg, { id: parsed.id || undefined }),
          });
          addedFutureCount++;
        }
      }

      // Reload continuations often ignore playerOffsetMs and return the beginning of the VOD
      // along with the first playerSeekContinuationData token. Immediately jump to nowMs once we have it.
      if (
        !_retriedSeek &&
        seekContinuation &&
        nowMs > 5000 &&
        maxOffsetInChunk < nowMs - 5000 &&
        (!usedSeekToken || maxOffsetInChunk < nowMs - 15000)
      ) {
        seenIds.clear();
        replayQueue = [];
        replayCursor = 0;
        replayFetchedUntilMs = -Infinity;
        replayEnded = false;
        replayEmptyStreak = 0;
        fetchReplayChunk(gen, {
          isSeek: true,
          targetOffsetMs: nowMs,
          _retriedSeek: true,
        });
        return;
      }

      replayFetchedUntilMs = maxOffsetInChunk;
      if (replayQueue.length - replayCursor > 1) {
        if (replayCursor > 0) {
          replayQueue = replayQueue.slice(replayCursor);
          replayCursor = 0;
        }
        replayQueue.sort((a, b) => a.offsetMs - b.offsetMs);
      }

      if (addedFutureCount === 0) {
        replayEmptyStreak++;
      } else {
        replayEmptyStreak = 0;
      }

      // Immediately flush any due messages from this chunk
      tickReplay(gen);
    } catch (err) {
      if (err?.name === 'AbortError' || !running || gen !== generation) return;
      activeAbortController = null;
      replayFetching = false;
      consecutiveErrors++;
      if (consecutiveErrors <= 4) {
        const backoff = Math.min(16000, 2000 * Math.pow(2, consecutiveErrors - 1));
        pollTimerId = setTimeout(() => {
          pollTimerId = null;
          if (!running || gen !== generation || !isIngestionActive()) return;
          fetchReplayChunk(gen, { isSeek, targetOffsetMs: getCurrentVideoTimeMs() });
        }, backoff);
      }
    }
  }

  function tickReplay(gen) {
    if (!running || gen !== generation || mode !== 'replay' || !isIngestionActive()) return;

    const nowMs = getCurrentVideoTimeMs();
    if (lastReplayVideoMs >= 0 && Math.abs(nowMs - lastReplayVideoMs) > 4500) {
      // Detected out-of-band jump/seek
      lastReplayVideoMs = nowMs;
      seekReplay(nowMs);
      return;
    }
    lastReplayVideoMs = nowMs;

    // Drop stale items behind current playback & collect due items using O(1) cursor advance
    const due = [];
    while (replayCursor < replayQueue.length) {
      const entry = replayQueue[replayCursor];
      if (entry.offsetMs < nowMs - 2500) {
        replayCursor++;
        continue;
      }
      if (entry.offsetMs <= nowMs + 320) {
        const msg = Object.assign({}, entry.msg, {
          delayMs: clamp(Math.round(entry.offsetMs - nowMs), 0, MAX_WAAPI_DELAY_MS),
        });
        due.push(msg);
        replayCursor++;
      } else {
        break;
      }
    }
    if (replayCursor >= replayQueue.length) {
      replayQueue = [];
      replayCursor = 0;
    } else if (replayCursor > 256) {
      replayQueue = replayQueue.slice(replayCursor);
      replayCursor = 0;
    }

    if (due.length > 0) {
      enqueueOnNextFrame(due, gen);
    }

    // Prefetch next replay chunk when buffer runs low
    const remainingCount = replayQueue.length - replayCursor;
    const needsMore =
      !replayEnded &&
      !replayFetching &&
      !pollTimerId &&
      nextContinuation &&
      remainingCount < 30 &&
      replayFetchedUntilMs < nowMs + 18000;

    if (needsMore) {
      if (replayEmptyStreak >= 4) {
        // Pause briefly during long chat silences to avoid tight fetch loops
        replayEmptyStreak = 0;
        pollTimerId = setTimeout(() => {
          pollTimerId = null;
          if (!running || gen !== generation || !isIngestionActive()) return;
          fetchReplayChunk(gen, { isSeek: false });
        }, 1500);
      } else {
        fetchReplayChunk(gen, { isSeek: false });
      }
    }
  }

  function startReplayLoop(gen, doInitialSeek) {
    if (replayTickId) {
      clearInterval(replayTickId);
      replayTickId = null;
    }
    if (!running || gen !== generation || !isIngestionActive()) return;

    const nowMs = getCurrentVideoTimeMs();
    lastReplayVideoMs = nowMs;
    replayTickId = setInterval(() => tickReplay(gen), 220);

    if (doInitialSeek) {
      seenIds.clear();
      replayQueue = [];
      replayCursor = 0;
      replayFetchedUntilMs = -Infinity;
      replayEnded = false;
      replayEmptyStreak = 0;
      fetchReplayChunk(gen, { isSeek: true, targetOffsetMs: nowMs });
    } else {
      tickReplay(gen);
    }
  }

  function seekReplay(offsetMs) {
    if (!running || mode !== 'replay') return;
    const gen = ++generation;
    clearTimersAndAbort();
    seenIds.clear();
    replayQueue = [];
    replayCursor = 0;
    replayFetchedUntilMs = -Infinity;
    replayEnded = false;
    replayEmptyStreak = 0;
    lastReplayVideoMs = offsetMs;
    if (!isIngestionActive()) return;
    replayTickId = setInterval(() => tickReplay(gen), 220);
    fetchReplayChunk(gen, { isSeek: true, targetOffsetMs: offsetMs });
  }

  async function bootstrapFromLiveChatHtml(videoId, signal) {
    const res = await youtubeRequest(`/live_chat?is_popout=1&v=${encodeURIComponent(videoId)}`, {
      method: 'GET',
      signal,
    });
    if (!res.ok || !res.text) return null;
    readConfigFromText(res.text);
    const initData =
      extractJsonObjectAfter(res.text, 'window["ytInitialData"]') ||
      extractJsonObjectAfter(res.text, 'var ytInitialData');
    const contRoot = initData?.continuationContents?.liveChatContinuation;
    if (!contRoot) return null;
    const contInfo = parseInnerTubeContinuations(contRoot.continuations);
    if (!contInfo.next && !contInfo.seek) return null;
    return {
      continuation: contInfo.next || contInfo.seek,
      seekContinuation: contInfo.seek || '',
      isReplay: contInfo.isReplay === true,
    };
  }

  async function bootstrapChat(videoId, gen) {
    if (!running || gen !== generation || !videoId) return;
    const controller = new AbortController();
    activeAbortController = controller;

    try {
      let bootInfo = null;
      let nextSucceeded = false;

      try {
        const nextData = await postInnerTube('next', { videoId }, controller.signal);
        if (!running || gen !== generation) return;
        nextSucceeded = true;
        const liveChatRenderer =
          nextData?.contents?.twoColumnWatchNextResults?.conversationBar?.liveChatRenderer;

        if (liveChatRenderer) {
          const contInfo = parseInnerTubeContinuations(liveChatRenderer.continuations);
          let cont = contInfo.next || contInfo.seek || '';
          if (!cont) {
            const items =
              liveChatRenderer.header?.liveChatHeaderRenderer?.viewSelector
                ?.sortFilterSubMenuRenderer?.subMenuItems;
            if (Array.isArray(items) && items.length > 0) {
              const preferred = items[0];
              cont =
                preferred?.continuation?.reloadContinuationData?.continuation ||
                items[1]?.continuation?.reloadContinuationData?.continuation ||
                '';
            }
          }
          if (cont) {
            bootInfo = {
              continuation: cont,
              seekContinuation: contInfo.seek || '',
              isReplay: Boolean(liveChatRenderer.isReplay) || contInfo.isReplay === true,
            };
          }
        }
      } catch (err) {
        if (err?.name === 'AbortError' || !running || gen !== generation) return;
        // Fall through to HTML bootstrap
      }

      // Fallback to /live_chat HTML if /next failed or video appears live
      if (!bootInfo) {
        const video = getVideoEl();
        const maybeLive = Boolean(video && !Number.isFinite(video.duration));
        if (!nextSucceeded || maybeLive) {
          try {
            bootInfo = await bootstrapFromLiveChatHtml(videoId, controller.signal);
          } catch (err) {
            if (err?.name === 'AbortError' || !running || gen !== generation) return;
          }
        }
      }

      if (!running || gen !== generation) return;
      activeAbortController = null;

      if (!bootInfo || !bootInfo.continuation) {
        // Video has no live chat or chat replay
        noChatVideoId = videoId;
        mode = null;
        return;
      }

      initialContinuation = bootInfo.continuation;
      nextContinuation = bootInfo.continuation;
      seekContinuation = bootInfo.seekContinuation || '';
      mode = bootInfo.isReplay ? 'replay' : 'live';

      if (mode === 'replay') {
        startReplayLoop(gen, true);
      } else {
        isFirstLivePoll = true;
        liveCadence.reset();
        pollLiveChat(gen);
      }
    } catch (err) {
      if (err?.name === 'AbortError' || !running || gen !== generation) return;
      activeAbortController = null;
      consecutiveErrors++;
      if (consecutiveErrors <= 3) {
        scheduleRebootstrap(4000 * consecutiveErrors, gen);
      }
    }
  }

  function sync() {
    const videoId = detectCurrentVideoId();
    if (videoId && videoId !== currentVideoId) {
      currentVideoId = videoId;
      noChatVideoId = '';
      running = false;
      resetVideoState();
    }

    if (!currentVideoId || currentVideoId === noChatVideoId || !isIngestionActive()) {
      if (running) {
        running = false;
        pausedAtPerf = performance.now();
        liveCadence.reset();
        generation++;
        clearTimersAndAbort();
      }
      return;
    }

    if (running) return;
    running = true;
    const gen = ++generation;

    if (!mode) {
      bootstrapChat(currentVideoId, gen);
      return;
    }

    if (mode === 'replay') {
      startReplayLoop(gen, true);
    } else {
      // If paused for more than 12s on a live stream, re-bootstrap to jump straight to live edge
      if (pausedAtPerf > 0 && performance.now() - pausedAtPerf > 12000) {
        isFirstLivePoll = true;
        liveCadence.reset();
        bootstrapChat(currentVideoId, gen);
      } else {
        pollLiveChat(gen);
      }
    }
  }

  function handleSeek(phase) {
    if (phase === 'seeking') {
      clearSliceTimers();
      if (mode === 'replay') {
        replayQueue = [];
        replayCursor = 0;
        replayFetchedUntilMs = -Infinity;
      }
      return;
    }
    if (mode === 'replay' && running && isIngestionActive()) {
      seekReplay(getCurrentVideoTimeMs());
    }
  }

  function handleVideoChange() {
    const nextId = detectCurrentVideoId();
    let changed = false;
    if (nextId && nextId !== currentVideoId) {
      changed = Boolean(currentVideoId);
      currentVideoId = nextId;
      noChatVideoId = '';
      running = false;
      resetVideoState();
    }
    sync();
    return changed;
  }

  function destroy() {
    running = false;
    currentVideoId = '';
    noChatVideoId = '';
    resetVideoState();
  }

  return {
    sync,
    handleSeek,
    handleVideoChange,
    destroy,
  };
}
