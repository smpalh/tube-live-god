// ---------------------------------------------------------------------------
// BRANCH 2: Top Frame / Holodex Embed (Video Overlay, Danmaku Engine & Settings)
// ---------------------------------------------------------------------------

import { createEmbedChatClient } from '../embed/embed-chat-client.js';
import { MSG_FLAG, STORAGE_KEY } from '../shared/constants.js';
import { el } from '../shared/dom.js';
import {
  buildNiconicoTextShadow,
  computeFontFamily,
  loadSettings,
  sanitizeSettings,
  saveSettings,
  writeVirtualChatModeHint,
} from '../shared/settings.js';
import { createGenerationalSet, extractVideoIdFromUrl, isWatchPagePath } from '../shared/utils.js';
import { injectStyles } from '../styles/inject.js';
import { createAutoLikeController } from './auto-like.js';
import { createDanmakuEngine, getVideoBounds } from './danmaku-engine.js';
import { bindEmbedAutoHide } from './embed-auto-hide.js';
import { createMetricsCache } from './metrics-cache.js';
import { createPlayerUIController } from './player-ui.js';
import { createSettingsPanelController } from './settings-panel.js';
import { createTheaterHeaderController } from './theater-header.js';
import { createWatchChatMonitor, isLiveChatIframeActive } from './watch-chat-state.js';

const MICRO_SEEK_TOLERANCE_SEC = 2.5;
const MICRO_SEEK_EXTRAPOLATION_MAX_MS = 3000;

/**
 * Returns true when a `<video>` `seeking` event targets essentially the same playback
 * position as the ongoing stream (e.g. YouTube MSE resolution/quality switch or buffer
 * flush), so Flow Chat & Virtual Chat do not wipe buffered replay messages.
 */
export function isInPlaceMicroSeek(targetSec, snapshot, nowMs = performance.now()) {
  if (!Number.isFinite(targetSec) || !snapshot || !Number.isFinite(snapshot.timeSec)) {
    return false;
  }
  if (Math.abs(targetSec - snapshot.timeSec) < MICRO_SEEK_TOLERANCE_SEC) {
    return true;
  }
  if (snapshot.paused) {
    return false;
  }
  const elapsedMs = Math.max(0, nowMs - snapshot.perfMs);
  if (elapsedMs > MICRO_SEEK_EXTRAPOLATION_MAX_MS) {
    return false;
  }
  const rate = Number.isFinite(snapshot.rate) && snapshot.rate > 0 ? snapshot.rate : 1;
  const expectedSec = snapshot.timeSec + (elapsedMs / 1000) * rate;
  return Math.abs(targetSec - expectedSec) < MICRO_SEEK_TOLERANCE_SEC;
}

export function initPlayerFrame({ isEmbed = false, onOptimizerSettingsChange = null } = {}) {
  let settings = loadSettings();
  // In Holodex embeds (including Multiview), default to OFF and keep ON/OFF independent per iframe window
  // while continuing to share visual/filter settings globally.
  let persistedEnabled = settings.enabled;
  if (isEmbed) {
    settings = Object.assign({}, settings, { enabled: false });
  }

  let playerEl = null;
  let videoEl = null;
  let unbindAutoHide = null;

  function syncAutoHide() {
    if (isEmbed && settings.holodexAutoHide && videoEl) {
      unbindAutoHide ??= bindEmbedAutoHide(videoEl);
    } else {
      unbindAutoHide?.();
      unbindAutoHide = null;
    }
  }
  let overlayEl = null;
  let resizeObserver = null;
  let bootstrapObserver = null;
  let bootstrapTimeoutId = null;
  let titleLinkObserver = null;
  let videoChangeRecheckTimer = null;

  let playerWidth = 0;
  let playerHeight = 0;
  let videoBounds = null;
  let chatFrameEl = null;
  let chatFrameWindow = null;
  let chatFrameIsReplay = null;
  let lastSentChatActive = null;
  let lastPlaybackSyncPerf = 0;
  let lastPlaybackSnapshot = null;
  let suppressedCurrentSeek = false;
  let overlayStyleCache = null;
  const seenFlowMsgIds = createGenerationalSet(10000);

  function filterUniqueFlowMessages(batch) {
    if (!Array.isArray(batch) || batch.length === 0) return [];
    const out = [];
    for (let i = 0; i < batch.length; i++) {
      const msg = batch[i];
      if (!msg) continue;
      if (msg.id && !seenFlowMsgIds.remember(msg.id)) continue;
      out.push(msg);
    }
    return out;
  }

  const metricsCache = createMetricsCache();

  // -------------------------------------------------------------------------
  // Computed Visual Metrics & Overlay Style Sync
  // -------------------------------------------------------------------------

  function getComputedFontSizePx() {
    if (settings.sizeMode === 'fixed') {
      return settings.fontSize;
    }
    const h = videoBounds?.height || 720;
    return Math.max(12, Math.round(h * (settings.fontSize / 720)));
  }

  function applyOverlayStyles(force = false) {
    if (!overlayEl) return;
    // Holodex embed controls can sit outside #movie_player.
    document.documentElement.classList.toggle(
      'ytfc-no-hover-dimming',
      settings.disableHoverDimming,
    );
    const bounds = getVideoBounds(playerWidth, playerHeight, videoEl);
    const inset = `${(playerHeight - bounds.height) / 2}px ${(playerWidth - bounds.width) / 2}px`;
    videoBounds = bounds;
    if (force || !overlayStyleCache || overlayStyleCache.el !== overlayEl) {
      overlayStyleCache = {
        el: overlayEl,
        inset: null,
        flowAlign: settings.flowAlign,
        enabled: null,
        fontFamily: null,
        fontSize: null,
        textColor: null,
        opacity: null,
        stdEmojiOpacity: null,
        customEmojiOpacity: null,
        shadowSize: null,
      };
    }

    const c = overlayStyleCache;
    if (c.inset !== inset) {
      c.inset = inset;
      overlayEl.style.inset = inset;
    }
    if (c.flowAlign !== settings.flowAlign) {
      c.flowAlign = settings.flowAlign;
      danmaku.clearAllComments();
    }
    if (c.enabled !== settings.enabled) {
      c.enabled = settings.enabled;
      overlayEl.classList.toggle('ytfc-hidden', !settings.enabled);
    }

    const fontFamily = computeFontFamily(settings);
    let fontChanged = false;
    if (c.fontFamily !== fontFamily) {
      c.fontFamily = fontFamily;
      overlayEl.style.setProperty('--ytfc-font-family', fontFamily);
      fontChanged = true;
    }

    const fontSizePx = getComputedFontSizePx();
    const fontSizeCss = `${fontSizePx}px`;
    if (c.fontSize !== fontSizeCss) {
      c.fontSize = fontSizeCss;
      overlayEl.style.setProperty('--ytfc-font-size', fontSizeCss);
      fontChanged = true;
    }

    if (fontChanged) {
      metricsCache.syncWidthCacheFont(fontSizePx, fontFamily);
    }

    if (c.textColor !== settings.textColor) {
      c.textColor = settings.textColor;
      overlayEl.style.setProperty('--ytfc-text-color', settings.textColor);
    }

    if (c.opacity !== settings.opacity) {
      c.opacity = settings.opacity;
      overlayEl.style.setProperty('--ytfc-opacity', String(settings.opacity));
    }

    if (c.stdEmojiOpacity !== settings.standardEmojiOpacity) {
      c.stdEmojiOpacity = settings.standardEmojiOpacity;
      overlayEl.style.setProperty(
        '--ytfc-standard-emoji-opacity',
        String(settings.standardEmojiOpacity),
      );
    }

    if (c.customEmojiOpacity !== settings.customEmojiOpacity) {
      c.customEmojiOpacity = settings.customEmojiOpacity;
      overlayEl.style.setProperty(
        '--ytfc-custom-emoji-opacity',
        String(settings.customEmojiOpacity),
      );
    }

    if (c.shadowSize !== settings.shadowSize) {
      c.shadowSize = settings.shadowSize;
      overlayEl.style.setProperty(
        '--ytfc-text-shadow',
        buildNiconicoTextShadow(settings.shadowSize),
      );
    }
  }

  function ensurePlayerDimensions() {
    if (!playerEl) return null;
    if (playerWidth <= 0 || playerHeight <= 0) {
      playerWidth = Math.round(playerEl.clientWidth);
      playerHeight = Math.round(playerEl.clientHeight);
      if (playerWidth <= 0 || playerHeight <= 0) return null;
      applyOverlayStyles();
    }
    return videoBounds;
  }

  const danmaku = createDanmakuEngine({
    getSettings: () => settings,
    getPlayerEl: () => playerEl,
    getVideoEl: () => videoEl,
    getOverlayEl: () => overlayEl,
    ensurePlayerDimensions,
    getComputedFontSizePx,
    metricsCache,
  });

  let playerUI = null;

  const settingsPanel = createSettingsPanelController({
    isEmbed,
    getSettings: () => settings,
    getComputedFontSizePx,
    updateSettings,
    onTriggerDemo: () => danmaku.triggerFullDemoComments(),
    onRequestCloseClassic: () => playerUI?.closeCustomSettingsPanel(false),
  });

  playerUI = createPlayerUIController({
    isEmbed,
    getSettings: () => settings,
    getPlayerEl: () => playerEl,
    getPlayerHeight: () => playerHeight,
    updateSettings,
    settingsPanel,
  });

  // -------------------------------------------------------------------------
  // Settings Update Helper
  // -------------------------------------------------------------------------

  function reloadChatFrameForMode(nextOptVirtualChat) {
    if (isEmbed) return;
    // Synchronously mirror mode into same-origin sessionStorage so /live_chat sees the new
    // mode immediately at document-start even before async GM_setValue propagates across frames.
    writeVirtualChatModeHint(nextOptVirtualChat);
    // Prefer postMessage so chat-frame tears down cleanly & deduplicates reloads;
    // fall back to direct iframe reload if chat-frame window is not yet linked.
    if (postToChatFrame({ type: 'CHAT_RELOAD_FOR_MODE', optVirtualChat: nextOptVirtualChat })) {
      return;
    }
    setTimeout(() => {
      try {
        const iframe = document.querySelector('iframe#chatframe');
        if (iframe?.contentWindow) {
          iframe.contentWindow.location.reload();
        }
      } catch {
        // ignore
      }
    }, 60);
  }

  function updateSettings(patch, options = {}) {
    const prevOptVirtualChat = settings.optVirtualChat;
    const next = sanitizeSettings(Object.assign({}, settings, patch));
    settings = next;
    if (isEmbed) {
      const hasSharedChanges = Object.keys(patch || {}).some((k) => k !== 'enabled');
      if (hasSharedChanges) {
        // Persist shared visual/filter settings without overwriting global default `enabled`
        // or toggling other Multiview windows.
        saveSettings(Object.assign({}, settings, { enabled: persistedEnabled }));
      }
    } else {
      persistedEnabled = settings.enabled;
      saveSettings(settings);
    }
    if (typeof onOptimizerSettingsChange === 'function') {
      onOptimizerSettingsChange(settings);
    }
    if (prevOptVirtualChat !== settings.optVirtualChat) {
      reloadChatFrameForMode(settings.optVirtualChat);
    } else {
      postToChatFrame({ type: 'CHAT_DESIGN_SYNC', settings });
    }
    applyOverlayStyles();
    syncAutoHide();
    theaterHeader?.sync();
    autoLike?.sync();
    playerUI.updateControlIndicators();
    danmaku.enforceCommentLimit();
    if (!settings.enabled) {
      danmaku.clearAllComments();
    } else {
      if (!settings.showSuperChat) {
        danmaku.clearCommentsByKind(['superchat', 'supersticker']);
      }
      if (!settings.showMembership) {
        danmaku.clearCommentsByKind(['membership']);
      }
    }
    syncChatFrameState();
    if (options.preview && settings.enabled) {
      danmaku.triggerPreviewComment(true);
    }
    if (options.refreshPanel) {
      settingsPanel.syncSettingsPanelUI();
    }
  }

  // -------------------------------------------------------------------------
  // Video & Player Binding (Normal / Theater / Fullscreen / SPA)
  // -------------------------------------------------------------------------

  function isWatchLikePage() {
    const p = window.location.pathname;
    if (isEmbed) {
      return p.startsWith('/embed/');
    }
    return isWatchPagePath(p);
  }

  function isChatIngestionActive() {
    if (!settings.enabled) return false;
    if (document.hidden) return false;
    if (videoEl && videoEl.paused) return false;
    return true;
  }

  function getCurrentWatchVideoId() {
    const fromUrl = extractVideoIdFromUrl(window.location.href);
    if (fromUrl) return fromUrl;
    const flexyId =
      document.querySelector('ytd-watch-flexy, ytd-watch-grid')?.getAttribute('video-id') || '';
    if (flexyId) return flexyId;
    return '';
  }

  let watchChatMonitor = null;
  let theaterHeader = null;
  let autoLike = null;

  const directChatClient = createEmbedChatClient({
    isEmbed,
    getVideoEl: () => videoEl,
    getPlayerEl: () => playerEl,
    isIngestionActive: () =>
      isChatIngestionActive() && (isEmbed || Boolean(watchChatMonitor?.isFallbackActive())),
    onMessages: (batch) => {
      ensurePlayerAttached();
      const uniqueBatch = filterUniqueFlowMessages(batch);
      if (uniqueBatch.length > 0) {
        danmaku.enqueueComments(uniqueBatch, false);
      }
    },
  });

  if (!isEmbed) {
    watchChatMonitor = createWatchChatMonitor({
      getPlayerEl: () => playerEl,
      getVideoEl: () => videoEl,
      getVideoId: getCurrentWatchVideoId,
      isWatchPage: isWatchLikePage,
      onFallbackChange: () => {
        syncChatFrameState(true);
      },
    });
    theaterHeader = createTheaterHeaderController({
      isWatchPage: isWatchLikePage,
      isEnabled: () => settings.theaterHideHeader,
      isHideScrollbarEnabled: () => settings.hideScrollbar,
      getChatPanelWidth: () => settings.chatPanelWidth,
    });
    autoLike = createAutoLikeController({
      isWatchPage: isWatchLikePage,
      isEnabled: () => settings.autoLikeSubscribed,
      getVideoId: getCurrentWatchVideoId,
    });
  }

  function resolveChatFrameWindow() {
    // Fast path: reuse cached connected chat iframe without querying the full DOM
    if (chatFrameEl && chatFrameEl.isConnected && isLiveChatIframeActive(chatFrameEl)) {
      const cw = chatFrameEl.contentWindow;
      if (cw && !cw.closed) {
        if (chatFrameWindow !== cw) {
          chatFrameWindow = cw;
          lastSentChatActive = null;
        }
        return cw;
      }
    }

    let domWin = null;
    let domEl = null;
    try {
      const iframes = document.querySelectorAll('iframe#chatframe');
      for (let i = 0; i < iframes.length; i++) {
        if (isLiveChatIframeActive(iframes[i]) && iframes[i].contentWindow) {
          domEl = iframes[i];
          domWin = iframes[i].contentWindow;
          break;
        }
      }
      if (!domWin) {
        for (let i = 0; i < iframes.length; i++) {
          const cw = iframes[i].contentWindow;
          if (cw && !cw.closed) {
            domEl = iframes[i];
            domWin = cw;
            break;
          }
        }
      }
    } catch {
      domWin = null;
      domEl = null;
    }
    if (domWin) {
      chatFrameEl = domEl;
      if (chatFrameWindow !== domWin) {
        chatFrameWindow = domWin;
        lastSentChatActive = null;
      }
      return domWin;
    }
    chatFrameEl = null;
    try {
      if (chatFrameWindow && !chatFrameWindow.closed) {
        return chatFrameWindow;
      }
    } catch {
      // Ignore cross-frame error on detached window
    }
    chatFrameWindow = null;
    chatFrameIsReplay = null;
    lastSentChatActive = null;
    return null;
  }

  function postToChatFrame(message) {
    const targetWin = resolveChatFrameWindow();
    if (!targetWin) return false;
    try {
      targetWin.postMessage(Object.assign({ [MSG_FLAG]: true }, message), window.location.origin);
      return true;
    } catch {
      // Ignore if iframe is navigating or detached
      return false;
    }
  }

  function postPlaybackSync(force = false) {
    if (isEmbed || !videoEl) return;
    // Live (non-replay) chats do not run a video-offset scheduler, so skip periodic timeupdate IPC
    if (!force && chatFrameIsReplay === false) return;
    const now = performance.now();
    if (!force && now - lastPlaybackSyncPerf < 1500) return;
    const currentTimeMs = Math.round((Number(videoEl.currentTime) || 0) * 1000);
    if (
      postToChatFrame({
        type: 'CHAT_PLAYBACK_SYNC',
        currentTimeMs,
        playbackRate: videoEl.playbackRate || 1,
        paused: Boolean(videoEl.paused || videoEl.ended),
      })
    ) {
      lastPlaybackSyncPerf = now;
    }
  }

  function syncChatFrameState(force = false) {
    if (isEmbed) {
      directChatClient.sync();
      return;
    }

    const useDirect = Boolean(watchChatMonitor?.isFallbackActive());
    const active = isChatIngestionActive();

    directChatClient.sync();

    const iframeActive = active && !useDirect;
    const targetWin = resolveChatFrameWindow();
    if (!targetWin) return;
    if (!force && iframeActive === lastSentChatActive) return;

    if (postToChatFrame({ type: 'CHAT_CONTROL', active: iframeActive })) {
      lastSentChatActive = iframeActive;
    }
    if (force) {
      postPlaybackSync(true);
    }
  }

  function notifyChatFrameSeek(phase, currentTimeMs = null) {
    if (isEmbed) {
      directChatClient.handleSeek(phase, currentTimeMs);
      return;
    }
    if (watchChatMonitor?.isFallbackActive()) {
      directChatClient.handleSeek(phase, currentTimeMs);
    }
    // Always forward seek to iframe#chatframe too if still mounted (keeps hidden chat panel in sync)
    postToChatFrame({ type: 'CHAT_SEEK', phase, currentTimeMs });
  }

  function onEmbedVideoMetaChange() {
    if (!isEmbed) return;
    if (directChatClient.handleVideoChange()) {
      danmaku.clearAllComments();
      danmaku.suppressFor(600);
    }
    if (videoChangeRecheckTimer) {
      clearTimeout(videoChangeRecheckTimer);
    }
    videoChangeRecheckTimer = setTimeout(() => {
      videoChangeRecheckTimer = null;
      if (directChatClient.handleVideoChange()) {
        danmaku.clearAllComments();
        danmaku.suppressFor(600);
      }
    }, 450);
  }

  function observeEmbedTitleLinks(player) {
    if (!isEmbed) return;
    if (titleLinkObserver) {
      titleLinkObserver.disconnect();
      titleLinkObserver = null;
    }
    const targets = new Set();
    if (player) {
      for (const elLink of player.querySelectorAll('a.ytp-title-link, a.ytp-youtube-button')) {
        targets.add(elLink);
      }
    }
    for (const elLink of document.querySelectorAll(
      '#player-controls a[href*="watch?v="], #player-controls a[href*="youtu.be/"]',
    )) {
      targets.add(elLink);
    }
    if (targets.size === 0) return;
    titleLinkObserver = new MutationObserver(() => {
      if (directChatClient.handleVideoChange()) {
        danmaku.clearAllComments();
        danmaku.suppressFor(600);
      }
    });
    for (const t of targets) {
      titleLinkObserver.observe(t, { attributes: true, attributeFilter: ['href'] });
    }
  }

  function recordVideoPlaybackSnapshot() {
    if (!videoEl) {
      lastPlaybackSnapshot = null;
      return;
    }
    const timeSec = Number(videoEl.currentTime);
    if (!Number.isFinite(timeSec)) return;
    lastPlaybackSnapshot = {
      timeSec,
      perfMs: performance.now(),
      rate: Number(videoEl.playbackRate) || 1,
      paused: Boolean(videoEl.paused || videoEl.ended),
    };
  }

  function onVideoPause() {
    recordVideoPlaybackSnapshot();
    danmaku.syncPlaybackState();
    syncChatFrameState();
    postPlaybackSync(true);
  }

  function onVideoPlay() {
    recordVideoPlaybackSnapshot();
    danmaku.syncPlaybackState();
    syncChatFrameState();
    postPlaybackSync(true);
    if (isEmbed && !playerUI.isControlBarButtonConnected()) {
      try {
        playerUI.ensureControlBarButton();
        playerUI.ensureEmbedBottomSheetIntegration();
      } catch {
        // ignore
      }
    }
  }

  function onVideoRateChange() {
    recordVideoPlaybackSnapshot();
    danmaku.syncPlaybackState();
    postPlaybackSync(true);
  }

  function onVideoTimeUpdate() {
    recordVideoPlaybackSnapshot();
    postPlaybackSync(false);
  }

  function onVideoSeeking() {
    const targetSec = videoEl ? Number(videoEl.currentTime) : NaN;
    if (isInPlaceMicroSeek(targetSec, lastPlaybackSnapshot, performance.now())) {
      // YouTube MSE quality/resolution switches fire an in-place `seeking` event at the
      // same timestamp without re-fetching `/live_chat_replay`; preserve active chat & queue.
      suppressedCurrentSeek = true;
      return;
    }
    suppressedCurrentSeek = false;
    seenFlowMsgIds.clear();
    danmaku.clearAllComments();
    // Suppress replay chat dump for a short window after seek
    danmaku.suppressFor(450);
    const targetTimeMs = Number.isFinite(targetSec) ? Math.round(targetSec * 1000) : null;
    notifyChatFrameSeek('seeking', targetTimeMs);
  }

  function onVideoSeeked() {
    const targetSec = videoEl ? Number(videoEl.currentTime) : NaN;
    const wasSuppressed = suppressedCurrentSeek;
    suppressedCurrentSeek = false;
    recordVideoPlaybackSnapshot();
    danmaku.syncPlaybackState();
    syncChatFrameState();
    if (!wasSuppressed) {
      const targetTimeMs = Number.isFinite(targetSec) ? Math.round(targetSec * 1000) : null;
      notifyChatFrameSeek('seeked', targetTimeMs);
    }
    postPlaybackSync(true);
  }

  function onVideoResize() {
    applyOverlayStyles();
  }

  function bindVideoEvents(video) {
    if (videoEl === video) return;
    if (videoEl) {
      videoEl.removeEventListener('pause', onVideoPause);
      videoEl.removeEventListener('ended', onVideoPause);
      videoEl.removeEventListener('play', onVideoPlay);
      videoEl.removeEventListener('playing', onVideoPlay);
      videoEl.removeEventListener('ratechange', onVideoRateChange);
      videoEl.removeEventListener('timeupdate', onVideoTimeUpdate);
      videoEl.removeEventListener('seeking', onVideoSeeking);
      videoEl.removeEventListener('seeked', onVideoSeeked);
      videoEl.removeEventListener('resize', onVideoResize);
      videoEl.removeEventListener('loadedmetadata', onVideoResize);
      if (isEmbed) {
        videoEl.removeEventListener('emptied', onEmbedVideoMetaChange);
        videoEl.removeEventListener('loadedmetadata', onEmbedVideoMetaChange);
        videoEl.removeEventListener('durationchange', onEmbedVideoMetaChange);
      }
    }
    unbindAutoHide?.();
    unbindAutoHide = null;
    videoEl = video;
    syncAutoHide();
    lastPlaybackSnapshot = null;
    suppressedCurrentSeek = false;
    if (!videoEl) return;

    videoEl.addEventListener('pause', onVideoPause);
    videoEl.addEventListener('ended', onVideoPause);
    videoEl.addEventListener('play', onVideoPlay);
    videoEl.addEventListener('playing', onVideoPlay);
    videoEl.addEventListener('ratechange', onVideoRateChange);
    videoEl.addEventListener('timeupdate', onVideoTimeUpdate);
    videoEl.addEventListener('seeking', onVideoSeeking);
    videoEl.addEventListener('seeked', onVideoSeeked);
    videoEl.addEventListener('resize', onVideoResize);
    videoEl.addEventListener('loadedmetadata', onVideoResize);
    if (isEmbed) {
      videoEl.addEventListener('emptied', onEmbedVideoMetaChange);
      videoEl.addEventListener('loadedmetadata', onEmbedVideoMetaChange);
      videoEl.addEventListener('durationchange', onEmbedVideoMetaChange);
    }
    recordVideoPlaybackSnapshot();
    danmaku.syncPlaybackState();
    syncChatFrameState();
    postPlaybackSync(true);
  }

  function stopBootstrapObserver() {
    if (bootstrapObserver) {
      bootstrapObserver.disconnect();
      bootstrapObserver = null;
    }
    if (bootstrapTimeoutId) {
      clearTimeout(bootstrapTimeoutId);
      bootstrapTimeoutId = null;
    }
  }

  function detachFromPlayer() {
    stopBootstrapObserver();
    danmaku.clearAllComments();
    if (videoChangeRecheckTimer) {
      clearTimeout(videoChangeRecheckTimer);
      videoChangeRecheckTimer = null;
    }
    if (titleLinkObserver) {
      titleLinkObserver.disconnect();
      titleLinkObserver = null;
    }
    if (watchChatMonitor) {
      watchChatMonitor.stop();
    }
    theaterHeader?.sync();
    autoLike?.stopForNavigation();
    directChatClient.destroy();
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    playerUI.detach();
    bindVideoEvents(null);
    document.documentElement.classList.remove('ytfc-no-hover-dimming');
    playerEl = null;
    overlayEl = null;
    overlayStyleCache = null;
    playerWidth = 0;
    playerHeight = 0;
    chatFrameEl = null;
    chatFrameWindow = null;
    chatFrameIsReplay = null;
    lastSentChatActive = null;
  }

  function ensureOverlayElement(player) {
    if (overlayEl && overlayEl.isConnected && overlayEl.parentElement === player) {
      return overlayEl;
    }
    let existingOverlay = player.querySelector('#ytfc-overlay');
    if (existingOverlay && existingOverlay.tagName !== 'DIV') {
      existingOverlay.remove();
      existingOverlay = null;
    }
    if (!existingOverlay) {
      existingOverlay = el('div', { id: 'ytfc-overlay', 'aria-hidden': 'true' });
      player.appendChild(existingOverlay);
    }
    overlayEl = existingOverlay;
    overlayStyleCache = null;
    return overlayEl;
  }

  function attachToPlayer() {
    const player = document.getElementById('movie_player');
    if (!player) return false;

    injectStyles();
    theaterHeader?.sync();
    autoLike?.sync();

    if (playerEl !== player) {
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      playerUI.handlePlayerChanged();
      overlayStyleCache = null;
      playerEl = player;

      ensureOverlayElement(player);

      playerWidth = Math.round(playerEl.clientWidth);
      playerHeight = Math.round(playerEl.clientHeight);
      applyOverlayStyles(true);

      resizeObserver = new ResizeObserver((entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        const nextW = Math.round(entry.contentRect.width);
        const nextH = Math.round(entry.contentRect.height);
        if (nextW === playerWidth && nextH === playerHeight) return;
        playerWidth = nextW;
        playerHeight = nextH;
        applyOverlayStyles();
        playerUI.handleResize();
      });
      resizeObserver.observe(playerEl);
    } else if (!overlayEl || !overlayEl.isConnected) {
      ensureOverlayElement(player);
      applyOverlayStyles(true);
    }

    const video =
      playerEl.querySelector('video.html5-main-video') || playerEl.querySelector('video');
    if (video) bindVideoEvents(video);
    if (isEmbed) {
      observeEmbedTitleLinks(playerEl);
      syncChatFrameState();
    } else if (watchChatMonitor) {
      watchChatMonitor.start();
    }

    let controlBarReady = false;
    try {
      controlBarReady = playerUI.ensureControlBarButton();
    } catch {
      // Isolate control bar injection from gear menu integration
    }
    try {
      playerUI.ensureGearMenuIntegration();
    } catch {
      // Retry lazily when user opens gear menu
    }
    if (isEmbed) {
      try {
        playerUI.ensureEmbedBottomSheetIntegration();
      } catch {
        // Retry lazily when user opens gear menu
      }
    }
    applyOverlayStyles();
    return Boolean(playerEl && videoEl && controlBarReady);
  }

  function startPlayerBootstrap() {
    stopBootstrapObserver();
    if (!isWatchLikePage()) {
      detachFromPlayer();
      return;
    }

    if (attachToPlayer()) {
      return;
    }

    // Bounded temporary observer only until #movie_player, <video>, and control bar mount
    let checkScheduled = false;
    bootstrapObserver = new MutationObserver(() => {
      if (checkScheduled) return;
      checkScheduled = true;
      requestAnimationFrame(() => {
        checkScheduled = false;
        if (!isWatchLikePage()) {
          detachFromPlayer();
          return;
        }
        if (attachToPlayer()) {
          stopBootstrapObserver();
        }
      });
    });

    const root =
      document.getElementById('page-manager') || document.body || document.documentElement;
    bootstrapObserver.observe(root, { childList: true, subtree: true });
    bootstrapTimeoutId = setTimeout(stopBootstrapObserver, 12000);
  }

  // -------------------------------------------------------------------------
  // Cross-Frame Message Receiver & Storage Sync
  // -------------------------------------------------------------------------

  function ensurePlayerAttached() {
    if (
      !playerEl ||
      !playerEl.isConnected ||
      !overlayEl ||
      !overlayEl.isConnected ||
      !videoEl ||
      !videoEl.isConnected
    ) {
      attachToPlayer();
    }
  }

  if (!isEmbed) {
    window.addEventListener('message', (event) => {
      if (event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data[MSG_FLAG] !== true) return;

      if (event.source && event.source !== window) {
        if (chatFrameWindow !== event.source) {
          chatFrameWindow = event.source;
          lastSentChatActive = null;
        }
      }

      if (data.type === 'CHAT_FRAME_READY') {
        if (typeof data.isReplay === 'boolean') {
          chatFrameIsReplay = data.isReplay;
        }
        watchChatMonitor?.notifyChatFrameReady();
        ensurePlayerAttached();
        syncChatFrameState(true);
        return;
      }

      if (data.type === 'CHAT_VIRTUAL_MODE_CHANGED' && typeof data.optVirtualChat === 'boolean') {
        if (settings.optVirtualChat !== data.optVirtualChat) {
          settings = sanitizeSettings(
            Object.assign({}, settings, { optVirtualChat: data.optVirtualChat }),
          );
          settingsPanel.syncSettingsPanelUI();
        }
        return;
      }

      if (data.type === 'CHAT_BATCH' && Array.isArray(data.payload)) {
        ensurePlayerAttached();
        const uniqueBatch = filterUniqueFlowMessages(data.payload);
        if (uniqueBatch.length > 0) {
          danmaku.enqueueComments(uniqueBatch, false);
        }
        return;
      }

      if (data.type === 'CHAT_MESSAGE' && data.payload) {
        ensurePlayerAttached();
        const unique = filterUniqueFlowMessages([data.payload]);
        if (unique.length > 0) {
          danmaku.enqueueComments(unique, false);
        }
      }
    });
  } else {
    window.addEventListener('pagehide', () => {
      detachFromPlayer();
    });
  }

  document.addEventListener('visibilitychange', () => {
    syncChatFrameState();
    autoLike?.sync();
  });

  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal, remote) => {
      if (!remote) return;
      const incoming = sanitizeSettings(newVal);
      persistedEnabled = incoming.enabled;
      if (isEmbed) {
        // Preserve this Multiview/embed window's independent ON/OFF toggle
        settings = Object.assign(incoming, { enabled: settings.enabled });
      } else {
        settings = incoming;
      }
      applyOverlayStyles();
      syncAutoHide();
      theaterHeader?.sync();
      autoLike?.sync();
      playerUI.updateControlIndicators();
      danmaku.enforceCommentLimit();
      if (!settings.enabled) {
        danmaku.clearAllComments();
      } else {
        if (!settings.showSuperChat) {
          danmaku.clearCommentsByKind(['superchat', 'supersticker']);
        }
        if (!settings.showMembership) {
          danmaku.clearCommentsByKind(['membership']);
        }
      }
      syncChatFrameState();
      settingsPanel.syncSettingsPanelUI();
    });
  }

  if (!isEmbed) {
    window.addEventListener('yt-navigate-start', () => {
      watchChatMonitor?.resetForNavigation();
      theaterHeader?.sync();
      autoLike?.stopForNavigation();
      directChatClient.sync();
    });
    window.addEventListener('yt-page-data-updated', () => {
      autoLike?.sync();
    });
  }

  // Clear stale comments & re-scope observers on YouTube SPA navigation
  window.addEventListener('yt-navigate-finish', () => {
    seenFlowMsgIds.clear();
    danmaku.clearAllComments();
    chatFrameWindow = null;
    lastSentChatActive = null;
    lastPlaybackSnapshot = null;
    suppressedCurrentSeek = false;
    danmaku.suppressFor(800);
    if (isWatchLikePage()) {
      injectStyles();
      theaterHeader?.sync();
      watchChatMonitor?.resetForNavigation();
      autoLike?.resetForNavigation();
      directChatClient.handleVideoChange();
      startPlayerBootstrap();
      setTimeout(() => {
        if (isWatchLikePage()) {
          attachToPlayer();
          watchChatMonitor?.evaluateNow();
          autoLike?.sync();
          syncChatFrameState(true);
        }
      }, 250);
    } else {
      detachFromPlayer();
    }
  });

  // Lazily ensure gear menu item is injected & visible whenever user clicks the gear button
  document.addEventListener(
    'click',
    (e) => {
      const target = e.target;
      if (!target || typeof target.closest !== 'function') return;
      const clickedClassicGear = Boolean(target.closest('.ytp-settings-button'));
      const clickedEmbedGear = Boolean(isEmbed && target.closest('.player-settings-icon'));
      if (clickedClassicGear || clickedEmbedGear) {
        if (!playerEl || !playerEl.isConnected) {
          attachToPlayer();
        }
        const retry = () => {
          try {
            if (clickedClassicGear) {
              playerUI.ensureGearMenuIntegration();
            }
            if (clickedEmbedGear) {
              playerUI.ensureEmbedBottomSheetIntegration();
            }
          } catch {
            // ignore
          }
        };
        retry();
        setTimeout(retry, 50);
        setTimeout(retry, 180);
        setTimeout(retry, 350);
      }
    },
    true,
  );

  if (isEmbed) {
    document.addEventListener('keydown', (e) => {
      playerUI.handleEscapeKey(e);
    });
  }

  // Activate only on watch/live pages (0 observers on Home / Search / Shorts / Feeds)
  if (isWatchLikePage()) {
    injectStyles();
    theaterHeader?.sync();
    autoLike?.sync();
    startPlayerBootstrap();
  }
}
