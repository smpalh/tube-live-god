// ---------------------------------------------------------------------------
// YouTube Watch Page Chat Visibility Inspector & Lightweight State Monitor
// ---------------------------------------------------------------------------
// Detects whether the official YouTube watch page has an active /live_chat*
// iframe or whether chat is hidden/collapsed so Flow Chat can seamlessly switch
// to the direct InnerTube client with zero duplicate polling or wasted requests
// on regular non-chat videos.

import { getPageWindow } from '../optimizer/page-env.js';

const LIVE_CHAT_SRC_RE = /\/live_chat(?:_replay)?(?:[?#]|$)/i;
const CHAT_CONTAINER_SELECTORS = [
  '#chat-container',
  '#panels-full-bleed-container',
  '#secondary-inner',
];
const PENDING_FALLBACK_DELAY_MS = 2000;
const NAV_RECHECK_DELAYS_MS = [250, 900, 2200];

function queryAll(root, selector) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  try {
    return Array.from(root.querySelectorAll(selector));
  } catch {
    return [];
  }
}

function isElementHiddenInline(el) {
  if (!el) return true;
  if (el.hidden === true || (typeof el.hasAttribute === 'function' && el.hasAttribute('hidden'))) {
    return true;
  }
  if (el.style && el.style.display === 'none') {
    return true;
  }
  return false;
}

function isHostCollapsed(host) {
  if (!host) return false;
  if (typeof host.hasAttribute === 'function' && host.hasAttribute('collapsed')) {
    return true;
  }
  return Boolean(host.collapsed === true);
}

function hasShowHideControl(host) {
  if (!host || typeof host.querySelector !== 'function') return false;
  return Boolean(
    host.querySelector(
      '#show-hide-button button, #show-hide-button yt-button-shape, #show-hide-button a',
    ),
  );
}

function getLiveChatRendererFromWatchData(data, expectedVideoId) {
  if (!data || typeof data !== 'object') return null;
  if (expectedVideoId) {
    const dataVid =
      data.currentVideoEndpoint?.watchEndpoint?.videoId || data.videoDetails?.videoId || '';
    if (dataVid && dataVid !== expectedVideoId) {
      return null;
    }
  }
  return data.contents?.twoColumnWatchNextResults?.conversationBar?.liveChatRenderer || null;
}

export function hasPageLiveChatData({ doc = document, pageWin = null, videoId = '' } = {}) {
  const win = pageWin || getPageWindow();

  // 1. Check live watch-flexy Polymer component data (updated across SPA navigations)
  if (doc && typeof doc.querySelector === 'function') {
    try {
      const flexy = doc.querySelector('ytd-watch-flexy');
      if (flexy) {
        const flexyVid = flexy.getAttribute?.('video-id') || '';
        const vidMatches = !videoId || !flexyVid || flexyVid === videoId;
        if (vidMatches) {
          const candidates = [flexy.data, flexy.__data?.watchNextData, flexy.__data?.data];
          for (let i = 0; i < candidates.length; i++) {
            if (getLiveChatRendererFromWatchData(candidates[i], videoId)) {
              return true;
            }
          }
        }
      }
    } catch {
      // ignore sandbox/Polymer access errors
    }

    // 2. Check ytd-live-chat-frame component data
    const hosts = queryAll(doc, 'ytd-live-chat-frame');
    for (let i = 0; i < hosts.length; i++) {
      try {
        const hostData = hosts[i].data || hosts[i].__data?.data || null;
        if (hostData && typeof hostData === 'object') {
          if (
            hostData.continuations ||
            hostData.header ||
            hostData.isReplay !== undefined ||
            hostData.liveChatRenderer
          ) {
            return true;
          }
        }
      } catch {
        // ignore
      }
    }
  }

  // 3. Check page ytInitialData (only when its videoId matches the current video!)
  try {
    const initial = win?.ytInitialData;
    if (initial && typeof initial === 'object') {
      const initVid = initial.currentVideoEndpoint?.watchEndpoint?.videoId || '';
      if ((!videoId || initVid === videoId) && getLiveChatRendererFromWatchData(initial, videoId)) {
        return true;
      }
    }
  } catch {
    // ignore
  }

  return false;
}

export function isLiveChatIframeActive(iframe) {
  if (!iframe || iframe.isConnected === false) return false;
  if (isElementHiddenInline(iframe)) return false;

  const src =
    (typeof iframe.getAttribute === 'function' ? iframe.getAttribute('src') : '') ||
    iframe.src ||
    '';
  if (!LIVE_CHAT_SRC_RE.test(src)) return false;

  try {
    if ('contentWindow' in iframe) {
      const cw = iframe.contentWindow;
      if (!cw || cw.closed) return false;
    }
  } catch {
    // Cross-origin or detached iframe
    return false;
  }

  const host = typeof iframe.closest === 'function' ? iframe.closest('ytd-live-chat-frame') : null;
  if (host) {
    if (isHostCollapsed(host) || isElementHiddenInline(host)) {
      return false;
    }
  }

  const panel =
    typeof iframe.closest === 'function'
      ? iframe.closest('ytd-engagement-panel-section-list-renderer')
      : null;
  if (panel) {
    const vis = typeof panel.getAttribute === 'function' ? panel.getAttribute('visibility') : '';
    if (vis === 'ENGAGEMENT_PANEL_VISIBILITY_HIDDEN' || isElementHiddenInline(panel)) {
      return false;
    }
  }

  return true;
}

export function isLiveBroadcastIndicatorActive({
  playerEl = null,
  videoEl = null,
  pathname = '',
} = {}) {
  if (
    typeof pathname === 'string' &&
    (pathname.startsWith('/live/') || pathname.endsWith('/live'))
  ) {
    return true;
  }

  if (playerEl && typeof playerEl.querySelector === 'function') {
    const badge = playerEl.querySelector('.ytp-live-badge');
    if (badge && !isElementHiddenInline(badge) && !badge.disabled) {
      try {
        if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
          const disp = window.getComputedStyle(badge).display;
          if (disp && disp !== 'none') return true;
        } else {
          return true;
        }
      } catch {
        return true;
      }
    }
  }

  if (videoEl && videoEl.readyState >= 1 && !Number.isFinite(videoEl.duration)) {
    return true;
  }

  return false;
}

/**
 * Pure inspector returning the current watch page chat state:
 * - 'iframe-active': visible /live_chat* iframe is active -> use existing chat-frame bridge
 * - 'hidden-with-chat': chat is explicitly collapsed/hidden on a chat-capable video -> start direct fallback now
 * - 'pending': chat frame is expanded/loading or chat-capable page hasn't mounted chat iframe yet -> wait briefly
 * - 'no-chat': regular video without chat -> do nothing (zero requests)
 */
export function inspectWatchChatState({
  doc = document,
  pageWin = null,
  playerEl = null,
  videoEl = null,
  videoId = '',
  pathname = typeof window !== 'undefined' ? window.location.pathname : '',
} = {}) {
  const iframes = queryAll(doc, 'iframe#chatframe');
  for (let i = 0; i < iframes.length; i++) {
    if (isLiveChatIframeActive(iframes[i])) {
      return { state: 'iframe-active', chatHosts: queryAll(doc, 'ytd-live-chat-frame'), iframes };
    }
  }

  const chatHosts = queryAll(doc, 'ytd-live-chat-frame');
  const isFullscreen = Boolean(doc && doc.fullscreenElement);
  let cachedPageHasChat = null;
  const checkPageHasChat = () => {
    if (cachedPageHasChat === null) {
      cachedPageHasChat = hasPageLiveChatData({ doc, pageWin, videoId });
    }
    return cachedPageHasChat;
  };

  let hasCollapsedHost = false;
  let hasExpandedHost = false;

  for (let i = 0; i < chatHosts.length; i++) {
    const host = chatHosts[i];
    const hidden = isElementHiddenInline(host);
    const collapsed = isHostCollapsed(host);
    const panel =
      typeof host.closest === 'function'
        ? host.closest('ytd-engagement-panel-section-list-renderer')
        : null;
    const panelHidden = Boolean(
      panel &&
      ((typeof panel.getAttribute === 'function' &&
        panel.getAttribute('visibility') === 'ENGAGEMENT_PANEL_VISIBILITY_HIDDEN') ||
        isElementHiddenInline(panel)),
    );

    if (collapsed || panelHidden) {
      if (!hidden || checkPageHasChat() || (isFullscreen && hasShowHideControl(host))) {
        hasCollapsedHost = true;
      }
    } else if (!hidden) {
      hasExpandedHost = true;
    }
  }

  if (hasCollapsedHost) {
    return { state: 'hidden-with-chat', chatHosts, iframes };
  }

  if (hasExpandedHost) {
    // Chat host is expanded but iframe#chatframe hasn't loaded /live_chat yet
    return { state: 'pending', chatHosts, iframes };
  }

  // No active or collapsed ytd-live-chat-frame in DOM yet; check page metadata or live indicators
  if (checkPageHasChat() || isLiveBroadcastIndicatorActive({ playerEl, videoEl, pathname })) {
    return { state: 'pending', chatHosts, iframes };
  }

  return { state: 'no-chat', chatHosts, iframes };
}

/**
 * Lightweight event/MutationObserver monitor for official YouTube watch pages.
 * Watches only chat host containers & `ytd-live-chat-frame` attributes (zero subtree churn).
 */
export function createWatchChatMonitor({
  doc = document,
  pageWin = null,
  getPlayerEl = () => null,
  getVideoEl = () => null,
  getVideoId = () => '',
  isWatchPage = () => true,
  pendingDelayMs = PENDING_FALLBACK_DELAY_MS,
  onFallbackChange = () => {},
} = {}) {
  let active = false;
  let useDirectFallback = false;
  let pendingTimerId = null;
  let evalRafId = 0;
  let navTimers = [];

  let containerObserver = null;
  let hostObserver = null;
  let observedContainers = new Set();
  let observedHosts = new Set();
  let observedIframes = new Set();

  function clearPendingTimer() {
    if (pendingTimerId !== null) {
      clearTimeout(pendingTimerId);
      pendingTimerId = null;
    }
  }

  function clearNavTimers() {
    for (let i = 0; i < navTimers.length; i++) {
      clearTimeout(navTimers[i]);
    }
    navTimers = [];
  }

  function setFallback(next) {
    const boolNext = Boolean(next);
    if (useDirectFallback === boolNext) return;
    useDirectFallback = boolNext;
    onFallbackChange(useDirectFallback);
  }

  function sameElementSet(prevSet, nextList) {
    if (prevSet.size !== nextList.length) return false;
    for (let i = 0; i < nextList.length; i++) {
      if (!prevSet.has(nextList[i])) return false;
    }
    return true;
  }

  function syncObservers(chatHosts, iframes) {
    if (!active || typeof MutationObserver !== 'function') return;

    // 1. Shallow childList watchers on chat host containers (detects ytd-live-chat-frame mount/unmount)
    const containers = [];
    for (let i = 0; i < CHAT_CONTAINER_SELECTORS.length; i++) {
      const el = doc?.querySelector?.(CHAT_CONTAINER_SELECTORS[i]);
      if (el) containers.push(el);
    }

    if (!sameElementSet(observedContainers, containers)) {
      if (containerObserver) {
        containerObserver.disconnect();
        containerObserver = null;
      }
      observedContainers = new Set(containers);
      if (containers.length > 0) {
        containerObserver = new MutationObserver(scheduleEvaluate);
        for (let i = 0; i < containers.length; i++) {
          containerObserver.observe(containers[i], { childList: true });
        }
      }
    }

    // 2. Targeted attribute + shallow childList watchers on ytd-live-chat-frame & iframe#chatframe
    const hostsChanged = !sameElementSet(observedHosts, chatHosts);
    const iframesChanged = !sameElementSet(observedIframes, iframes);
    if (hostsChanged || iframesChanged) {
      if (hostObserver) {
        hostObserver.disconnect();
        hostObserver = null;
      }
      observedHosts = new Set(chatHosts);
      observedIframes = new Set(iframes);

      if (chatHosts.length > 0 || iframes.length > 0) {
        hostObserver = new MutationObserver(scheduleEvaluate);
        const observedPanels = new Set();
        for (let i = 0; i < chatHosts.length; i++) {
          hostObserver.observe(chatHosts[i], {
            attributes: true,
            attributeFilter: ['collapsed', 'hidden', 'style'],
            childList: true,
            subtree: true,
          });
          const panel =
            typeof chatHosts[i].closest === 'function'
              ? chatHosts[i].closest('ytd-engagement-panel-section-list-renderer')
              : null;
          if (panel && !observedPanels.has(panel)) {
            observedPanels.add(panel);
            hostObserver.observe(panel, {
              attributes: true,
              attributeFilter: ['visibility', 'hidden', 'style'],
            });
          }
        }
        for (let i = 0; i < iframes.length; i++) {
          hostObserver.observe(iframes[i], {
            attributes: true,
            attributeFilter: ['src', 'hidden', 'style'],
          });
          const parent = iframes[i].parentElement;
          if (parent && !observedHosts.has(parent) && !observedContainers.has(parent)) {
            hostObserver.observe(parent, { childList: true });
          }
        }
      }
    }
  }

  function evaluateNow() {
    if (!active || !isWatchPage()) {
      clearPendingTimer();
      setFallback(false);
      return;
    }

    const result = inspectWatchChatState({
      doc,
      pageWin,
      playerEl: getPlayerEl(),
      videoEl: getVideoEl(),
      videoId: getVideoId(),
      pathname: typeof window !== 'undefined' ? window.location.pathname : '',
    });

    syncObservers(result.chatHosts, result.iframes);

    if (result.state === 'iframe-active') {
      clearPendingTimer();
      setFallback(false);
      return;
    }

    if (result.state === 'hidden-with-chat') {
      clearPendingTimer();
      setFallback(true);
      return;
    }

    if (result.state === 'pending') {
      // Wait briefly before assuming iframe won't appear (avoids wasted /next call during normal load)
      if (!useDirectFallback && pendingTimerId === null) {
        pendingTimerId = setTimeout(() => {
          pendingTimerId = null;
          if (!active || !isWatchPage()) return;
          const recheck = inspectWatchChatState({
            doc,
            pageWin,
            playerEl: getPlayerEl(),
            videoEl: getVideoEl(),
            videoId: getVideoId(),
            pathname: typeof window !== 'undefined' ? window.location.pathname : '',
          });
          syncObservers(recheck.chatHosts, recheck.iframes);
          if (recheck.state === 'iframe-active' || recheck.state === 'no-chat') {
            setFallback(false);
          } else {
            // Still pending or collapsed after grace period -> activate direct fallback
            setFallback(true);
          }
        }, pendingDelayMs);
      }
      return;
    }

    // 'no-chat'
    clearPendingTimer();
    setFallback(false);
  }

  function scheduleEvaluate() {
    if (!active) return;
    if (evalRafId) return;
    if (typeof requestAnimationFrame === 'function') {
      evalRafId = requestAnimationFrame(() => {
        evalRafId = 0;
        evaluateNow();
      });
    } else {
      evaluateNow();
    }
  }

  function onFullscreenChange() {
    scheduleEvaluate();
  }

  function scheduleNavRechecks() {
    clearNavTimers();
    for (let i = 0; i < NAV_RECHECK_DELAYS_MS.length; i++) {
      const id = setTimeout(() => {
        navTimers = navTimers.filter((t) => t !== id);
        evaluateNow();
      }, NAV_RECHECK_DELAYS_MS[i]);
      navTimers.push(id);
    }
  }

  function start() {
    if (!active) {
      active = true;
      doc?.addEventListener?.('fullscreenchange', onFullscreenChange);
      scheduleNavRechecks();
    }
    evaluateNow();
  }

  function resetForNavigation() {
    clearPendingTimer();
    clearNavTimers();
    setFallback(false);
    if (active) {
      scheduleNavRechecks();
    }
  }

  function notifyChatFrameReady() {
    clearPendingTimer();
    if (!active) return;
    const result = inspectWatchChatState({
      doc,
      pageWin,
      playerEl: getPlayerEl(),
      videoEl: getVideoEl(),
      videoId: getVideoId(),
      pathname: typeof window !== 'undefined' ? window.location.pathname : '',
    });
    syncObservers(result.chatHosts, result.iframes);
    if (result.state === 'hidden-with-chat') {
      setFallback(true);
    } else {
      setFallback(false);
    }
  }

  function stop() {
    active = false;
    clearPendingTimer();
    clearNavTimers();
    if (evalRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(evalRafId);
      evalRafId = 0;
    }
    if (containerObserver) {
      containerObserver.disconnect();
      containerObserver = null;
    }
    if (hostObserver) {
      hostObserver.disconnect();
      hostObserver = null;
    }
    observedContainers.clear();
    observedHosts.clear();
    observedIframes.clear();
    doc?.removeEventListener?.('fullscreenchange', onFullscreenChange);
    setFallback(false);
  }

  return {
    start,
    stop,
    evaluateNow,
    resetForNavigation,
    notifyChatFrameReady,
    isFallbackActive: () => useDirectFallback,
  };
}
