// ---------------------------------------------------------------------------
// BRANCH 1: Live Chat Iframe Observer (YouTube Boost Chat + Standard Chat)
// ---------------------------------------------------------------------------

import { BATCH_FLUSH_INTERVAL_MS, MSG_FLAG, STORAGE_KEY } from '../shared/constants.js';
import {
  loadSettings,
  sanitizeSettings,
  saveSettings,
  shouldShowFlowMessage,
  writeVirtualChatModeHint,
} from '../shared/settings.js';
import { clamp, isEmbeddedInHolodex, isHolodexOriginUrl } from '../shared/utils.js';
import { createChatHeaderMenuController } from './chat-header-menu.js';
import { parseBoostEntry, parseStandardEntry } from './dom-parser.js';
import { createVirtualChatController } from './virtual-chat.js';

function isEmbeddedInSameOriginYouTube() {
  if (window.self === window.top) return false;
  try {
    const chatParams = new URLSearchParams(window.location.search);
    const embedDomain = chatParams.get('embed_domain');
    if (embedDomain && !/(^|\.)youtube\.com$/i.test(embedDomain)) return false;
  } catch {
    // ignore
  }
  try {
    const ancestors = window.location.ancestorOrigins;
    if (ancestors && ancestors.length > 0 && ancestors[0] !== window.location.origin) {
      return false;
    }
  } catch {
    // Firefox fallback: ignore if referrer is external
    if (document.referrer && !/^https:\/\/([^/]+\.)?youtube\.com(\/|$)/i.test(document.referrer)) {
      return false;
    }
  }
  return true;
}

export function handleHolodexProgress(event, parentWindow, virtualChat) {
  if (event.source !== parentWindow || !isHolodexOriginUrl(event.origin)) return;
  const seconds = event.data?.['yt-player-video-progress'];
  if (!Number.isFinite(seconds) || seconds < 0) return;
  virtualChat.syncPlaybackClock({ currentTimeMs: Math.round(seconds * 1000), progressOnly: true });
}

export function initChatFrame({ chatInterceptor = null, initialSettings = null } = {}) {
  const canBridgeToParent = isEmbeddedInSameOriginYouTube();
  const startSettings = initialSettings || loadSettings();
  const bootedWithVirtualChat = Boolean(chatInterceptor && chatInterceptor.isActive());

  let reloadingForMode = false;
  let activeVirtualChat = null;
  let currentOptVirtualChat = bootedWithVirtualChat;
  let headerMenu = null;

  function reloadIfVirtualModeChanged(nextOptVirtualChat) {
    const nextBool = Boolean(nextOptVirtualChat);
    currentOptVirtualChat = nextBool;
    headerMenu?.syncMenuState();
    if (reloadingForMode) return;
    if (nextBool === bootedWithVirtualChat) return;
    reloadingForMode = true;
    writeVirtualChatModeHint(nextBool);
    if (!nextBool) {
      // Immediately disable interceptor and unmount custom DOM so native chat is visible
      // even before or if reload is delayed.
      chatInterceptor?.setEnabled(false);
      activeVirtualChat?.destroy();
      activeVirtualChat = null;
    }
    setTimeout(() => {
      try {
        window.location.reload();
      } catch {
        reloadingForMode = false;
      }
    }, 60);
  }

  function toggleVirtualChatFromHeader(nextOptVirtualChat) {
    const nextBool = Boolean(nextOptVirtualChat);
    const latest = loadSettings();
    const nextSettings = sanitizeSettings(Object.assign({}, latest, { optVirtualChat: nextBool }));
    writeVirtualChatModeHint(nextBool);
    saveSettings(nextSettings);
    if (canBridgeToParent) {
      try {
        window.parent.postMessage(
          {
            [MSG_FLAG]: true,
            type: 'CHAT_VIRTUAL_MODE_CHANGED',
            optVirtualChat: nextBool,
          },
          window.location.origin,
        );
      } catch {
        // Ignore postMessage failure if parent navigated away
      }
    }
    reloadIfVirtualModeChanged(nextBool);
  }

  headerMenu = createChatHeaderMenuController({
    doc: document,
    win: window,
    getEnabled: () => currentOptVirtualChat,
    onToggle: toggleVirtualChatFromHeader,
  });
  headerMenu.start();

  // ---- FAST PATH: Virtual-Scroll Lightweight Chat + Zero-Copy Flow Bridge ----
  if (bootedWithVirtualChat) {
    let settingsEnabled = startSettings.enabled;
    let parentActive = true;
    let frameHidden = document.hidden;

    const shouldSendFlow = () =>
      canBridgeToParent && settingsEnabled && parentActive && !frameHidden;

    function sendVirtualBatchToParent(batch) {
      try {
        window.parent.postMessage(
          {
            [MSG_FLAG]: true,
            type: 'CHAT_BATCH',
            payload: batch,
          },
          window.location.origin,
        );
      } catch {
        // Ignore postMessage failure if parent navigated away
      }
    }

    const virtualChat = createVirtualChatController({
      doc: document,
      designSettings: startSettings,
      onFlowMessages: sendVirtualBatchToParent,
      shouldSendFlow,
    });
    activeVirtualChat = virtualChat;

    const embeddedReplay =
      window.self !== window.top && window.location.pathname.startsWith('/live_chat_replay');
    if (embeddedReplay && isEmbeddedInHolodex()) {
      // Hold the initial queue even if the player takes longer than the fallback timeout to load.
      virtualChat.syncPlaybackClock({ currentTimeMs: 0, progressOnly: true });
    }

    chatInterceptor.setConsumer((payload) => {
      virtualChat.handleInterceptedPayload(payload);
    });
    virtualChat.start();

    if (canBridgeToParent) {
      let hasAuthoritativeSync = false;
      let lastNativeProgressMs = -1;

      window.addEventListener('message', (event) => {
        if (event.source !== window.parent || event.origin !== window.location.origin) return;
        const data = event.data;
        if (!data) return;

        // Our own player <-> chat control channel
        if (data[MSG_FLAG] === true) {
          if (data.type === 'CHAT_CONTROL') {
            const nextActive = Boolean(data.active);
            const becameActive = !parentActive && nextActive;
            parentActive = nextActive;
            if (becameActive) {
              virtualChat.refreshViewport();
            }
            return;
          }
          if (data.type === 'CHAT_SEEK') {
            virtualChat.handleSeek(data.phase, data.currentTimeMs);
            return;
          }
          if (data.type === 'CHAT_PLAYBACK_SYNC') {
            hasAuthoritativeSync = true;
            virtualChat.syncPlaybackClock(data);
            return;
          }
          if (data.type === 'CHAT_DESIGN_SYNC' && data.settings) {
            const next = sanitizeSettings(data.settings);
            settingsEnabled = next.enabled;
            virtualChat.applyDesignSettings(next);
            return;
          }
          if (data.type === 'CHAT_RELOAD_FOR_MODE') {
            reloadIfVirtualModeChanged(data.optVirtualChat);
          }
          return;
        }

        // Backup clock sync from YouTube's native watch -> /live_chat_replay progress postMessage
        // (only used before CHAT_PLAYBACK_SYNC arrives; never overrides authoritative pause state!)
        if (
          !hasAuthoritativeSync &&
          typeof data === 'object' &&
          typeof data['yt-player-video-progress'] === 'number' &&
          Number.isFinite(data['yt-player-video-progress'])
        ) {
          const progressMs = Math.round(data['yt-player-video-progress'] * 1000);
          const isStalledOrPaused =
            lastNativeProgressMs >= 0 && progressMs === lastNativeProgressMs;
          lastNativeProgressMs = progressMs;
          virtualChat.syncPlaybackClock({
            currentTimeMs: progressMs,
            paused: isStalledOrPaused,
          });
        }
      });

      try {
        window.parent.postMessage(
          {
            [MSG_FLAG]: true,
            type: 'CHAT_FRAME_READY',
            isReplay: window.location.pathname.startsWith('/live_chat_replay'),
          },
          window.location.origin,
        );
      } catch {
        // Ignore if parent unavailable
      }
    }
    if (embeddedReplay) {
      // Holodex supplies progress, but must not receive chat batches or control settings.
      window.addEventListener('message', (event) => {
        handleHolodexProgress(event, window.parent, virtualChat);
      });
    }

    document.addEventListener('visibilitychange', () => {
      frameHidden = document.hidden;
    });

    if (typeof GM_addValueChangeListener === 'function') {
      GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal) => {
        const next = sanitizeSettings(newVal);
        settingsEnabled = next.enabled;
        reloadIfVirtualModeChanged(next.optVirtualChat);
        virtualChat.applyDesignSettings(next);
      });
    }

    return;
  }

  // ---- FALLBACK PATH: Standard / Boost Chat DOM Observer (when optVirtualChat is OFF) ----
  if (!canBridgeToParent) {
    // Still watch for optVirtualChat being turned ON in a popped-out standalone /live_chat window
    if (typeof GM_addValueChangeListener === 'function') {
      GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal) => {
        reloadIfVirtualModeChanged(sanitizeSettings(newVal).optVirtualChat);
      });
    }
    return;
  }

  let processedNodes = new WeakSet();
  const seenIds = new Set();
  const MAX_SEEN_IDS = 2000;
  const STANDARD_BOOST_GRACE_MS = 10000;

  let activeContainer = null;
  let activeMode = null; // 'boost' | 'standard'
  let everSawBoost = false;
  let listObserver = null;
  let detachObserver = null;
  let rootObserver = null;
  let rootObserverActive = false;
  let standardGraceTimer = null;
  let seekRescanTimers = [];
  let containerAttachedAt = 0;
  let ignoredInitialBurst = false;

  // Power-saving active gate: suspend all DOM observers when disabled, hidden, or video paused
  let flowSettings = startSettings;
  let parentActive = true;
  let frameHidden = document.hidden;
  let isObserving = false;

  // Throttled batch node parsing & postMessage queue (with arrival offsets for WAAPI delay)
  let pendingNodes = [];
  let pendingMode = null;
  let flushTimerId = null;
  let flushRafId = 0;
  let flushFallbackTimerId = null;
  let scanTimerId = null;

  function shouldObserve() {
    return flowSettings.enabled && parentActive && !frameHidden;
  }

  function isSeenId(id) {
    return Boolean(id && seenIds.has(id));
  }

  function rememberId(id) {
    if (!id) return true;
    if (seenIds.has(id)) return false;
    seenIds.add(id);
    if (seenIds.size > MAX_SEEN_IDS) {
      let count = 0;
      for (const key of seenIds) {
        seenIds.delete(key);
        if (++count >= 800) break;
      }
    }
    return true;
  }

  const dedupeHelpers = { isSeenId, rememberId };

  function sendBatchToParent(batch) {
    if (!batch || batch.length === 0) return;
    try {
      window.parent.postMessage(
        {
          [MSG_FLAG]: true,
          type: 'CHAT_BATCH',
          payload: batch,
        },
        window.location.origin,
      );
    } catch {
      // Ignore postMessage failure if parent navigated away
    }
  }

  function notifyParentReady() {
    try {
      window.parent.postMessage(
        {
          [MSG_FLAG]: true,
          type: 'CHAT_FRAME_READY',
          isReplay: window.location.pathname.startsWith('/live_chat_replay'),
        },
        window.location.origin,
      );
    } catch {
      // Ignore if parent unavailable
    }
  }

  function markExistingAsSeen(container, mode) {
    for (const child of container.children) {
      processedNodes.add(child);
      if (mode === 'boost') {
        const uid = child.getAttribute?.('message-uid') || '';
        const msgId = child.getAttribute?.('message-id') || '';
        if (uid || msgId) rememberId(`bst:${msgId || uid}`);
      } else {
        const msgId = child.getAttribute?.('id') || '';
        if (msgId) rememberId(`std:${msgId}`);
      }
    }
  }

  function clearSeekRescanTimers() {
    if (seekRescanTimers.length === 0) return;
    for (let i = 0; i < seekRescanTimers.length; i++) {
      clearTimeout(seekRescanTimers[i]);
    }
    seekRescanTimers = [];
  }

  function schedulePostSeekRescan() {
    clearSeekRescanTimers();
    if (!isObserving) return;
    const delays = [300, 1000];
    for (let i = 0; i < delays.length; i++) {
      const id = setTimeout(() => {
        seekRescanTimers = seekRescanTimers.filter((t) => t !== id);
        if (!isObserving) return;
        verifyContainerHealth();
      }, delays[i]);
      seekRescanTimers.push(id);
    }
  }

  function clearPendingFlush() {
    if (flushTimerId) {
      clearTimeout(flushTimerId);
      flushTimerId = null;
    }
    if (flushRafId) {
      cancelAnimationFrame(flushRafId);
      flushRafId = 0;
    }
    if (flushFallbackTimerId) {
      clearTimeout(flushFallbackTimerId);
      flushFallbackTimerId = null;
    }
    pendingNodes = [];
    pendingMode = null;
  }

  function flushPendingNodes() {
    if (flushRafId) {
      cancelAnimationFrame(flushRafId);
      flushRafId = 0;
    }
    if (flushFallbackTimerId) {
      clearTimeout(flushFallbackTimerId);
      flushFallbackTimerId = null;
    }
    const entries = pendingNodes;
    const mode = pendingMode;
    pendingNodes = [];
    pendingMode = null;

    if (!shouldObserve() || !isObserving || entries.length === 0) return;

    const baseTime = entries[0].arrivedAt;
    const batch = [];
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry.node.isConnected) continue;
      const parsed =
        mode === 'boost'
          ? parseBoostEntry(entry.node, dedupeHelpers)
          : parseStandardEntry(entry.node, dedupeHelpers);
      if (parsed && shouldShowFlowMessage(parsed.kind, flowSettings)) {
        parsed.delayMs = clamp(Math.round(entry.arrivedAt - baseTime), 0, BATCH_FLUSH_INTERVAL_MS);
        batch.push(parsed);
      }
    }

    if (batch.length > 0) {
      sendBatchToParent(batch);
    }
  }

  function queueNodesForFlush(nodes, mode) {
    if (pendingMode && pendingMode !== mode) {
      pendingNodes = [];
    }
    pendingMode = mode;

    const arrivedAt = performance.now();
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (processedNodes.has(node)) continue;
      processedNodes.add(node);
      pendingNodes.push({ node, arrivedAt });
    }

    // Accumulate messages across BATCH_FLUSH_INTERVAL_MS, then parse in a single rAF
    // (with a 50ms timeout fallback so fullscreen/offscreen iframes never stall) and post 1 batch.
    if (pendingNodes.length > 0 && !flushTimerId && !flushRafId && !flushFallbackTimerId) {
      flushTimerId = setTimeout(() => {
        flushTimerId = null;
        if (!shouldObserve() || !isObserving || pendingNodes.length === 0) {
          clearPendingFlush();
          return;
        }
        flushRafId = requestAnimationFrame(flushPendingNodes);
        flushFallbackTimerId = setTimeout(flushPendingNodes, 50);
      }, BATCH_FLUSH_INTERVAL_MS);
    }
  }

  function stopRootObserver() {
    if (standardGraceTimer) {
      clearTimeout(standardGraceTimer);
      standardGraceTimer = null;
    }
    if (scanTimerId) {
      clearTimeout(scanTimerId);
      scanTimerId = null;
    }
    if (rootObserver && rootObserverActive) {
      rootObserver.disconnect();
      rootObserverActive = false;
    }
  }

  function startRootObserver() {
    if (!isObserving || rootObserverActive) return;
    if (!rootObserver) {
      rootObserver = new MutationObserver((mutations) => {
        if (!isObserving) {
          stopRootObserver();
          return;
        }
        if (activeMode === 'boost' && activeContainer && activeContainer.isConnected) {
          stopRootObserver();
          return;
        }
        // Ignore normal message mutations occurring inside the already-attached chat list
        if (activeContainer && activeContainer.isConnected) {
          let hasExternalMutation = false;
          for (let i = 0; i < mutations.length; i++) {
            const target = mutations[i].target;
            if (target !== activeContainer && !activeContainer.contains(target)) {
              hasExternalMutation = true;
              break;
            }
          }
          if (!hasExternalMutation) return;
        }
        if (scanTimerId) return;
        scanTimerId = setTimeout(() => {
          scanTimerId = null;
          if (!isObserving) return;
          verifyContainerHealth();
        }, 50);
      });
    }
    rootObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
    rootObserverActive = true;
  }

  function findPreferredContainer(selector) {
    const nodes = document.querySelectorAll(selector);
    if (nodes.length === 0) return null;
    if (nodes.length === 1) return nodes[0];
    // Prefer the last non-hidden matching container (avoids stale hidden clones without forcing reflow)
    for (let i = nodes.length - 1; i >= 0; i--) {
      if (!nodes[i].closest('[hidden]')) {
        return nodes[i];
      }
    }
    return nodes[nodes.length - 1];
  }

  function verifyContainerHealth() {
    if (!isObserving) return;

    const detached = !activeContainer || !activeContainer.isConnected;
    const preferredBoost = findPreferredContainer('.bst-message-list');
    const boostAvailable = Boolean(preferredBoost);
    const boostSwitched =
      boostAvailable && (activeMode !== 'boost' || preferredBoost !== activeContainer);
    const preferredStd = !boostAvailable
      ? findPreferredContainer('yt-live-chat-item-list-renderer #items')
      : null;
    const stdSwitched =
      !boostAvailable && Boolean(preferredStd) && preferredStd !== activeContainer;

    if (!detached && !boostSwitched && !stdSwitched) return;

    if (detached) {
      if (listObserver) {
        listObserver.disconnect();
        listObserver = null;
      }
      activeContainer = null;
      activeMode = null;
    }

    scanForChatContainer();
    if (!activeContainer || (activeMode === 'standard' && everSawBoost)) {
      startRootObserver();
    }
  }

  function attachDetachWatcher(container) {
    if (detachObserver) {
      detachObserver.disconnect();
      detachObserver = null;
    }

    // Watch every ancestor with shallow childList (no subtree) so unmounting any wrapper
    // during a seek/reload is guaranteed to fire while chat message churn inside container never does.
    const targets = new Set();
    let ancestor = container.parentElement;
    while (ancestor) {
      targets.add(ancestor);
      ancestor = ancestor.parentElement;
    }
    const itemListHost = document.getElementById('item-list');
    if (itemListHost && itemListHost !== container) targets.add(itemListHost);
    const chatHost = document.getElementById('chat');
    if (chatHost && chatHost !== container) targets.add(chatHost);
    if (targets.size === 0) return;

    detachObserver = new MutationObserver(() => {
      verifyContainerHealth();
    });

    for (const t of targets) {
      detachObserver.observe(t, { childList: true });
    }
  }

  function attachToContainer(container, mode) {
    if (activeContainer === container && activeMode === mode) return;

    if (listObserver) {
      listObserver.disconnect();
      listObserver = null;
    }
    if (standardGraceTimer) {
      clearTimeout(standardGraceTimer);
      standardGraceTimer = null;
    }
    clearPendingFlush();

    activeContainer = container;
    activeMode = mode;
    if (mode === 'boost') {
      everSawBoost = true;
    }
    // Reset WeakSet so recycled DOM nodes from before detach/pause are never ignored
    processedNodes = new WeakSet();
    containerAttachedAt = performance.now();
    // Only suppress an initial history dump when attaching to an empty freshly-mounted container
    ignoredInitialBurst = container.children.length > 0;

    // Mark already-rendered backlog messages as seen so opening/resuming a stream doesn't flood
    markExistingAsSeen(container, mode);

    listObserver = new MutationObserver((mutations) => {
      if (!shouldObserve() || !isObserving) return;

      const addedElements = [];
      for (let i = 0; i < mutations.length; i++) {
        // Clear removed nodes from processedNodes so Polymer / virtual-list recycled nodes work after seek
        const removed = mutations[i].removedNodes;
        for (let j = 0; j < removed.length; j++) {
          const node = removed[j];
          if (node.nodeType === Node.ELEMENT_NODE) {
            processedNodes.delete(node);
          }
        }

        const added = mutations[i].addedNodes;
        for (let j = 0; j < added.length; j++) {
          const node = added[j];
          if (node.nodeType === Node.ELEMENT_NODE && !processedNodes.has(node)) {
            if (mode === 'boost') {
              if (node.classList.contains('bst-message-entry')) {
                addedElements.push(node);
              }
            } else if (node.tagName && node.tagName.includes('LIVE-CHAT')) {
              addedElements.push(node);
            }
          }
        }
      }

      if (addedElements.length === 0) return;

      // Suppress the very first bulk history load (e.g. Boost Chat's SolidJS initial batch)
      const elapsed = performance.now() - containerAttachedAt;
      if (!ignoredInitialBurst && elapsed < 2500 && addedElements.length >= 6) {
        ignoredInitialBurst = true;
        for (let i = 0; i < addedElements.length; i++) {
          const node = addedElements[i];
          processedNodes.add(node);
          if (mode === 'boost') {
            const uid = node.getAttribute('message-uid') || '';
            const msgId = node.getAttribute('message-id') || '';
            if (uid || msgId) rememberId(`bst:${msgId || uid}`);
          } else {
            const msgId = node.getAttribute('id') || '';
            if (msgId) rememberId(`std:${msgId}`);
          }
        }
        return;
      }

      queueNodesForFlush(addedElements, mode);
    });

    listObserver.observe(container, { childList: true });
    attachDetachWatcher(container);

    if (mode === 'boost') {
      // Boost Chat mounted -> disconnect document-wide observer immediately
      stopRootObserver();
    } else {
      // Standard chat: watch for Boost Chat mounting (or remounting after a seek)
      startRootObserver();
      if (!everSawBoost) {
        standardGraceTimer = setTimeout(() => {
          standardGraceTimer = null;
          if (
            activeMode === 'standard' &&
            !everSawBoost &&
            activeContainer &&
            activeContainer.isConnected
          ) {
            stopRootObserver();
          }
        }, STANDARD_BOOST_GRACE_MS);
      }
    }
  }

  function scanForChatContainer() {
    if (!isObserving) return;

    // Priority 1: YouTube Boost Chat container (.bst-message-list)
    const bstList = findPreferredContainer('.bst-message-list');
    if (bstList) {
      attachToContainer(bstList, 'boost');
      return;
    }

    // Priority 2: Standard YouTube Live Chat container
    const stdList = findPreferredContainer('yt-live-chat-item-list-renderer #items');
    if (stdList && (stdList !== activeContainer || activeMode !== 'standard')) {
      attachToContainer(stdList, 'standard');
    }
  }

  function stopObserving() {
    if (
      !isObserving &&
      !listObserver &&
      !detachObserver &&
      !rootObserverActive &&
      seekRescanTimers.length === 0
    ) {
      return;
    }
    isObserving = false;
    clearSeekRescanTimers();
    clearPendingFlush();
    stopRootObserver();
    if (listObserver) {
      listObserver.disconnect();
      listObserver = null;
    }
    if (detachObserver) {
      detachObserver.disconnect();
      detachObserver = null;
    }
    activeContainer = null;
    activeMode = null;
    processedNodes = new WeakSet();
  }

  function startObserving() {
    if (isObserving) return;
    isObserving = true;
    scanForChatContainer();
    if (activeMode !== 'boost') {
      startRootObserver();
    }
  }

  function syncActiveState() {
    if (shouldObserve()) {
      startObserving();
    } else {
      stopObserving();
    }
  }

  // Receive active/pause/seek control from top player frame
  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data[MSG_FLAG] !== true) return;
    if (data.type === 'CHAT_CONTROL') {
      parentActive = Boolean(data.active);
      syncActiveState();
      return;
    }
    if (data.type === 'CHAT_RELOAD_FOR_MODE') {
      reloadIfVirtualModeChanged(data.optVirtualChat);
      return;
    }
    if (data.type === 'CHAT_DESIGN_SYNC' && data.settings) {
      flowSettings = sanitizeSettings(data.settings);
      syncActiveState();
      return;
    }
    if (data.type === 'CHAT_SEEK') {
      // Clear deduplication cache so seeking back to an earlier timestamp replays comments
      seenIds.clear();
      clearPendingFlush();
      if (isObserving) {
        verifyContainerHealth();
        schedulePostSeekRescan();
      }
    }
  });

  document.addEventListener('visibilitychange', () => {
    frameHidden = document.hidden;
    syncActiveState();
  });

  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal) => {
      const next = sanitizeSettings(newVal);
      flowSettings = next;
      reloadIfVirtualModeChanged(next.optVirtualChat);
      syncActiveState();
    });
  }

  syncActiveState();
  notifyParentReady();
}
