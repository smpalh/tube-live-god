// ---------------------------------------------------------------------------
// Optimizer 3: Render & Memory Optimizer (Ambient Mode Kill, Offscreen Defer,
// Image Decoding Relief & SPA Preview Media Cleanup)
// ---------------------------------------------------------------------------
// Inspired by YouTube JS Engine Tamer & RM3, using stable Web Platform hooks
// instead of fragile minified-symbol patching.

import { isWatchPagePath } from '../shared/utils.js';
import renderLiteCss from '../styles/render-lite.css?raw';
import { nativeClearInterval, nativeSetInterval } from './page-env.js';

const RENDER_LITE_STYLE_ID = 'ytfc-render-lite-styles';
const RENDER_LITE_CLASS = 'ytfc-render-lite';
const HIDE_TICKER_CLASS = 'ytfc-hide-ticker';
const TAB_HIDDEN_CLASS = 'ytfc-tab-hidden';
const MEMORY_SWEEP_INTERVAL_MS = 60000;
const MAX_TICKER_ITEMS = 12;
const PREVIEW_VIDEO_SELECTOR = 'ytd-video-preview video, #inline-preview-player video';

const cinematicsCanvasCache = typeof WeakMap === 'function' ? new WeakMap() : null;

function isCinematicsCanvas(canvas) {
  if (!canvas || typeof canvas !== 'object') return false;
  if (cinematicsCanvasCache) {
    const cached = cinematicsCanvasCache.get(canvas);
    if (cached !== undefined) return cached;
  }
  let matched = false;
  try {
    if (canvas.classList && canvas.classList.contains('ytp-cinematics-canvas')) {
      matched = true;
    } else if (
      typeof canvas.closest === 'function' &&
      canvas.closest('#cinematics, #cinematics-container')
    ) {
      matched = true;
    }
  } catch {
    // ignore
  }
  // YouTube can start drawing before mounting the ambient canvas in #cinematics.
  if (cinematicsCanvasCache && (matched || canvas.isConnected !== false)) {
    cinematicsCanvasCache.set(canvas, matched);
  }
  return matched;
}

/**
 * Installs lightweight rendering CSS, Ambient Mode canvas draw short-circuiting,
 * background animation suspension, and periodic safe DOM/media memory hygiene.
 */
export function installRenderLiteOptimizer(
  targetWin,
  { enabled = true, disableTicker = true } = {},
) {
  if (!targetWin || !targetWin.document) {
    return {
      setEnabled() {},
      setDisableTicker() {},
      runMemorySweep() {},
      getStats: () => ({ enabled: false, skippedCanvasDraws: 0 }),
      uninstall() {},
    };
  }

  if (targetWin.__ytfcRenderLiteController) {
    targetWin.__ytfcRenderLiteController.setEnabled(enabled);
    targetWin.__ytfcRenderLiteController.setDisableTicker(disableTicker);
    return targetWin.__ytfcRenderLiteController;
  }

  const doc = targetWin.document;
  const isLiveChatFrame = Boolean(
    targetWin.location &&
    typeof targetWin.location.pathname === 'string' &&
    targetWin.location.pathname.startsWith('/live_chat'),
  );
  const processedImgs = typeof WeakSet === 'function' ? new WeakSet() : null;
  let isEnabled = Boolean(enabled);
  let isTickerDisabled = Boolean(disableTicker);
  let skippedCanvasDraws = 0;
  let sweepTimerId = null;

  function ensureStyleInjected() {
    if (!doc.documentElement) return;
    if (doc.getElementById(RENDER_LITE_STYLE_ID)) return;
    try {
      const styleEl = doc.createElement('style');
      styleEl.id = RENDER_LITE_STYLE_ID;
      styleEl.textContent = renderLiteCss;
      (doc.head || doc.documentElement).appendChild(styleEl);
    } catch {
      // ignore if DOM not yet ready
    }
  }

  function syncRootClasses() {
    const root = doc.documentElement;
    if (!root) return;
    root.classList.toggle(RENDER_LITE_CLASS, isEnabled);
    root.classList.toggle(HIDE_TICKER_CLASS, isTickerDisabled);
    root.classList.toggle(TAB_HIDDEN_CLASS, isEnabled && Boolean(doc.hidden));
  }

  function clearNativeTickerItems() {
    if (!isLiveChatFrame || !isTickerDisabled || !doc.body) return;
    try {
      const tickerItems = doc.querySelector('yt-live-chat-ticker-renderer #items');
      if (tickerItems && tickerItems.children.length > 0) {
        tickerItems.textContent = '';
      }
    } catch {
      // ignore
    }
  }

  // ---- 1. Short-circuit Ambient Mode (#cinematics) canvas drawImage calls ----
  // Avoids per-frame GPU video->canvas copies & blur passes completely.
  let origDrawImage = null;
  const ctx2dProto =
    targetWin.CanvasRenderingContext2D && targetWin.CanvasRenderingContext2D.prototype;

  if (ctx2dProto && typeof ctx2dProto.drawImage === 'function') {
    origDrawImage = ctx2dProto.drawImage;
    try {
      ctx2dProto.drawImage = function patchedDrawImage(...args) {
        if (isEnabled && this && isCinematicsCanvas(this.canvas)) {
          skippedCanvasDraws++;
          return;
        }
        return origDrawImage.apply(this, args);
      };
    } catch {
      origDrawImage = null;
    }
  }

  function optimizeImagesInContainer(container) {
    if (!container || typeof container.getElementsByTagName !== 'function') return;
    const imgs = container.getElementsByTagName('img');
    for (let i = 0; i < imgs.length; i++) {
      const img = imgs[i];
      if (processedImgs && processedImgs.has(img)) continue;
      img.decoding = 'async';
      if (!img.getAttribute('loading')) {
        img.setAttribute('loading', 'lazy');
      }
      if (processedImgs) {
        processedImgs.add(img);
      }
    }
  }

  // ---- 2. Safe Memory Hygiene (lazy offscreen thumbnails, release preview videos, cap ticker) ----
  function runMemorySweep() {
    if (!isEnabled || !doc.body) return;

    try {
      // Only scan below-the-fold watch/browse containers on non-chat pages using fast scoped tag lookups
      if (!isLiveChatFrame && typeof doc.getElementById === 'function') {
        optimizeImagesInContainer(doc.getElementById('related'));
        optimizeImagesInContainer(doc.getElementById('comments'));
      }

      // Clear or cap ticker items in /live_chat to prevent Polymer ticker timer/repaint CPU spikes
      if (isLiveChatFrame) {
        const tickerItems = doc.querySelector('yt-live-chat-ticker-renderer #items');
        if (tickerItems) {
          if (isTickerDisabled) {
            if (tickerItems.children.length > 0) {
              tickerItems.textContent = '';
            }
          } else if (tickerItems.children.length > MAX_TICKER_ITEMS) {
            while (tickerItems.children.length > MAX_TICKER_ITEMS) {
              tickerItems.lastElementChild?.remove();
            }
          }
        }
      }
    } catch {
      // ignore DOM edge cases
    }
  }

  // Hiding a hover preview with CSS doesn't stop its media decoder. Capture
  // the non-bubbling play event so previews mounted after SPA navigation are covered.
  function onPreviewPlay(event) {
    const video = event.target;
    if (
      !isEnabled ||
      !isWatchPagePath(targetWin.location?.pathname || '') ||
      video?.tagName !== 'VIDEO' ||
      video.paused ||
      !video.matches(PREVIEW_VIDEO_SELECTOR) ||
      video.closest('#movie_player') ||
      video === doc.pictureInPictureElement
    )
      return;
    video.pause();
  }

  function releasePreviewVideos() {
    if (!isEnabled || !doc.body || isLiveChatFrame) return;
    try {
      const previews = doc.querySelectorAll(PREVIEW_VIDEO_SELECTOR);
      for (let i = 0; i < previews.length; i++) {
        const v = previews[i];
        if (v.closest('#movie_player') || v === doc.pictureInPictureElement) continue;
        if (!v.paused) v.pause();
        v.removeAttribute('src');
        v.load();
      }
    } catch {
      // ignore
    }
  }

  const onVisibilityChange = () => {
    syncRootClasses();
    if (isEnabled && doc.hidden) {
      releasePreviewVideos();
    }
  };

  const onDomReady = () => {
    ensureStyleInjected();
    syncRootClasses();
    runMemorySweep();
  };

  const onNavigateFinish = () => {
    if (!isEnabled) return;
    releasePreviewVideos();
    runMemorySweep();
  };

  if (doc.documentElement) {
    ensureStyleInjected();
    syncRootClasses();
  }
  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', onDomReady, { once: true });
  }
  if (!isLiveChatFrame) doc.addEventListener('play', onPreviewPlay, true);
  doc.addEventListener('visibilitychange', onVisibilityChange, { passive: true });
  if (typeof targetWin.addEventListener === 'function') {
    targetWin.addEventListener('yt-navigate-finish', onNavigateFinish, { passive: true });
  }

  function syncSweepTimer() {
    if (isEnabled && sweepTimerId === null) {
      sweepTimerId = nativeSetInterval(() => {
        if (!doc.hidden) {
          runMemorySweep();
        }
      }, MEMORY_SWEEP_INTERVAL_MS);
    } else if (!isEnabled && sweepTimerId !== null) {
      nativeClearInterval(sweepTimerId);
      sweepTimerId = null;
    }
  }
  syncSweepTimer();

  const controller = {
    setEnabled(next) {
      if (isEnabled === Boolean(next)) return;
      isEnabled = Boolean(next);
      ensureStyleInjected();
      syncRootClasses();
      syncSweepTimer();
      if (isEnabled) {
        runMemorySweep();
      }
    },
    setDisableTicker(next) {
      if (isTickerDisabled === Boolean(next)) return;
      isTickerDisabled = Boolean(next);
      ensureStyleInjected();
      syncRootClasses();
      if (isTickerDisabled) {
        clearNativeTickerItems();
      }
    },
    runMemorySweep,
    getStats() {
      return {
        enabled: isEnabled,
        skippedCanvasDraws,
      };
    },
    uninstall() {
      if (sweepTimerId !== null) {
        nativeClearInterval(sweepTimerId);
        sweepTimerId = null;
      }
      doc.removeEventListener('play', onPreviewPlay, true);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
      if (typeof targetWin.removeEventListener === 'function') {
        targetWin.removeEventListener('yt-navigate-finish', onNavigateFinish);
      }
      if (ctx2dProto && origDrawImage) {
        try {
          ctx2dProto.drawImage = origDrawImage;
        } catch {
          // ignore
        }
      }
      const root = doc.documentElement;
      if (root) {
        root.classList.remove(RENDER_LITE_CLASS, HIDE_TICKER_CLASS, TAB_HIDDEN_CLASS);
      }
      doc.getElementById(RENDER_LITE_STYLE_ID)?.remove();
      try {
        delete targetWin.__ytfcRenderLiteController;
      } catch {
        // ignore
      }
    },
  };

  try {
    targetWin.__ytfcRenderLiteController = controller;
  } catch {
    // ignore
  }

  return controller;
}
