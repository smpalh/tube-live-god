// ---------------------------------------------------------------------------
// YouTube Theater Mode Auto-Hide Header Controller
// ---------------------------------------------------------------------------
// Hides YouTube's top masthead while watching in theater mode (not fullscreen)
// so both the video player and live chat expand into the reclaimed viewport
// height, and smoothly reveals the masthead as an overlay when the pointer
// moves to the top edge or keyboard focus enters the header (e.g. '/' search).

import {
  DEFAULT_CHAT_PANEL_WIDTH,
  MAX_CHAT_PANEL_WIDTH,
  MIN_CHAT_PANEL_WIDTH,
} from '../shared/constants.js';
import { clamp } from '../shared/utils.js';

export const THEATER_ACTIVE_CLASS = 'ytfc-theater-active';
export const THEATER_HEADER_OPEN_CLASS = 'ytfc-theater-header-open';
export const THEATER_TRIGGER_ID = 'ytfc-theater-header-trigger';
export const CHAT_WIDTH_CUSTOM_CLASS = 'ytfc-chat-width-custom';
export const CHAT_WIDTH_CSS_VAR = '--ytfc-chat-width';
export const HIDE_SCROLLBAR_CLASS = 'ytfc-hide-scrollbar';

const WATCH_HOST_SELECTOR = 'ytd-watch-flexy, ytd-watch-grid';
const TOP_EDGE_TRIGGER_PX = 8;
const DEFAULT_MASTHEAD_HEIGHT_PX = 56;
const CLOSE_DELAY_MS = 240;
const FAST_CLOSE_DELAY_MS = 140;

function isElementVisible(node) {
  if (!node) return false;
  if (node.hidden === true || node.getAttribute?.('hidden') !== null) return false;
  if (node.getAttribute?.('aria-hidden') === 'true') return false;
  if (node.style && (node.style.display === 'none' || node.style.visibility === 'hidden')) {
    return false;
  }
  if (typeof node.offsetHeight === 'number' && typeof node.offsetWidth === 'number') {
    return node.offsetHeight > 0 && node.offsetWidth > 0;
  }
  return true;
}

/**
 * Checks whether a header-associated overlay (guide drawer, search suggestions,
 * or topbar popup dropdown such as notifications/account menu) is currently open.
 */
export function hasOpenHeaderOverlay(doc = document) {
  if (!doc || typeof doc.querySelector !== 'function') return false;

  try {
    // 1. Left navigation guide drawer opened from masthead menu button
    if (doc.querySelector('tp-yt-app-drawer#guide[opened]')) {
      return true;
    }

    // 2. Search autocomplete suggestions popup (modern & legacy YouTube searchbox)
    if (typeof doc.querySelectorAll === 'function') {
      const suggestionContainers = doc.querySelectorAll(
        '.ytSearchboxComponentSuggestionsContainer, .gstl_50 .sbdd_b, ytd-searchbox [role="listbox"]',
      );
      for (let i = 0; i < suggestionContainers.length; i++) {
        if (isElementVisible(suggestionContainers[i])) {
          return true;
        }
      }

      // 3. Open dropdown menus inside ytd-popup-container (notifications, create, account menu)
      const popups = doc.querySelectorAll(
        'ytd-popup-container tp-yt-iron-dropdown:not([aria-hidden="true"])',
      );
      for (let i = 0; i < popups.length; i++) {
        if (isElementVisible(popups[i])) {
          return true;
        }
      }
    }
  } catch {
    // ignore DOM selector errors
  }

  return false;
}

/**
 * Returns true when the YouTube page itself is using Dark Theme (not merely
 * the temporary dark masthead YouTube applies in light-mode theater view).
 */
export function isPageDarkTheme(doc = document) {
  if (!doc) return false;
  if (doc.documentElement?.hasAttribute?.('dark')) return true;
  if (typeof doc.querySelector === 'function') {
    const watchEl = doc.querySelector(WATCH_HOST_SELECTOR);
    if (watchEl?.hasAttribute?.('is-dark-theme')) return true;
    const mastheadTag = doc.querySelector('ytd-masthead');
    if (mastheadTag?.hasAttribute?.('page-dark-theme')) return true;
  }
  return false;
}

/**
 * Pure check for whether YouTube is currently displaying a watch page in
 * non-fullscreen theater mode.
 */
export function isWatchTheaterModeActive({ doc = document, isWatchPage = () => true } = {}) {
  if (!doc || !isWatchPage()) return false;
  if (doc.fullscreenElement) return false;
  if (typeof doc.querySelector !== 'function') return false;

  const watchEl = doc.querySelector(WATCH_HOST_SELECTOR);
  if (!watchEl) return false;
  if (watchEl.hidden === true || watchEl.hasAttribute?.('hidden')) return false;
  if (watchEl.hasAttribute?.('fullscreen')) return false;
  return Boolean(watchEl.hasAttribute?.('theater'));
}

export function createTheaterHeaderController({
  doc = document,
  win = window,
  isWatchPage = () => true,
  isEnabled = () => true,
  isHideScrollbarEnabled = () => true,
  getChatPanelWidth = () => DEFAULT_CHAT_PANEL_WIDTH,
} = {}) {
  let isActive = false;
  let isHeaderOpen = false;
  let isPointerOverMasthead = false;
  let activeListenersBound = false;
  let appliedChatWidth = null;
  let appliedHideScrollbar = false;
  let closeTimerId = null;
  let resizeTimerId = null;
  let resizeRafId = 0;

  let triggerEl = null;
  let watchHostEl = null;
  let watchHostObserver = null;
  let mastheadEl = null;
  let mastheadTagEl = null;
  let mastheadThemeObserver = null;
  let rootThemeObserver = null;
  let forcedLightOnMasthead = false;
  let isSyncingMastheadTheme = false;

  function cancelCloseTimer() {
    if (closeTimerId !== null) {
      clearTimeout(closeTimerId);
      closeTimerId = null;
    }
  }

  function clearResizeTriggers() {
    if (resizeTimerId !== null) {
      clearTimeout(resizeTimerId);
      resizeTimerId = null;
    }
    if (resizeRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(resizeRafId);
      resizeRafId = 0;
    }
  }

  function dispatchViewportResize() {
    if (!win || typeof win.dispatchEvent !== 'function' || typeof Event !== 'function') return;
    try {
      win.dispatchEvent(new Event('resize'));
    } catch {
      // ignore
    }
  }

  function schedulePlayerResizeSync() {
    clearResizeTriggers();
    if (typeof requestAnimationFrame === 'function') {
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        dispatchViewportResize();
      });
    } else {
      dispatchViewportResize();
    }
    resizeTimerId = setTimeout(() => {
      resizeTimerId = null;
      dispatchViewportResize();
    }, 150);
  }

  function getMastheadBottom() {
    if (mastheadEl && typeof mastheadEl.getBoundingClientRect === 'function') {
      const rect = mastheadEl.getBoundingClientRect();
      if (rect && rect.height > 0) {
        return Math.max(rect.bottom, rect.height);
      }
    }
    return DEFAULT_MASTHEAD_HEIGHT_PX;
  }

  function isMastheadHoveredOrFocused() {
    if (!mastheadEl) return false;
    try {
      if (mastheadEl.matches?.(':hover') || mastheadEl.matches?.(':focus-within')) {
        return true;
      }
    } catch {
      // ignore unsupported pseudo-class in non-browser test stubs
    }
    if (doc.activeElement && typeof mastheadEl.contains === 'function') {
      try {
        if (mastheadEl.contains(doc.activeElement)) return true;
      } catch {
        // ignore
      }
    }
    return false;
  }

  function shouldKeepHeaderOpen() {
    if (!isActive) return false;
    if (isPointerOverMasthead) return true;
    if (isMastheadHoveredOrFocused()) return true;
    if (hasOpenHeaderOverlay(doc)) return true;
    return false;
  }

  function setHeaderOpen(next) {
    const boolNext = Boolean(next) && isActive;
    if (isHeaderOpen === boolNext) return;
    isHeaderOpen = boolNext;
    doc.documentElement?.classList?.toggle(THEATER_HEADER_OPEN_CLASS, isHeaderOpen);
  }

  function openHeader() {
    if (!isActive) return;
    cancelCloseTimer();
    syncMastheadTheme();
    setHeaderOpen(true);
  }

  function closeHeaderImmediate() {
    cancelCloseTimer();
    isPointerOverMasthead = false;
    setHeaderOpen(false);
  }

  function scheduleClose(delayMs = CLOSE_DELAY_MS, { forceRestart = false } = {}) {
    if (!isHeaderOpen) return;
    if (closeTimerId !== null && !forceRestart) return;
    cancelCloseTimer();
    closeTimerId = setTimeout(() => {
      closeTimerId = null;
      if (!isHeaderOpen) return;
      if (shouldKeepHeaderOpen()) return;
      setHeaderOpen(false);
    }, delayMs);
  }

  // ---- Event Handlers ----

  function onTriggerPointerEnter(e) {
    if (!isActive) return;
    if (e && typeof e.buttons === 'number' && e.buttons !== 0) return;
    openHeader();
  }

  function onMastheadPointerEnter() {
    isPointerOverMasthead = true;
    cancelCloseTimer();
    if (isActive && isHeaderOpen) {
      setHeaderOpen(true);
    }
  }

  function onMastheadPointerLeave() {
    isPointerOverMasthead = false;
    if (isActive && isHeaderOpen) {
      scheduleClose(CLOSE_DELAY_MS);
    }
  }

  function onMastheadFocusIn() {
    if (isActive) {
      openHeader();
    }
  }

  function onMastheadFocusOut() {
    if (isActive && isHeaderOpen) {
      scheduleClose(FAST_CLOSE_DELAY_MS, { forceRestart: true });
    }
  }

  function onDocumentPointerMove(e) {
    if (!isActive || !e) return;
    const y = typeof e.clientY === 'number' ? e.clientY : 9999;
    const buttons = typeof e.buttons === 'number' ? e.buttons : 0;

    if (!isHeaderOpen) {
      if (y <= TOP_EDGE_TRIGGER_PX && buttons === 0) {
        openHeader();
      }
      return;
    }

    const bottom = getMastheadBottom();
    if (y <= bottom) {
      cancelCloseTimer();
      return;
    }

    if (!isPointerOverMasthead && y > bottom + 8) {
      scheduleClose(CLOSE_DELAY_MS);
    }
  }

  function onRootMouseLeave() {
    if (!isActive || !isHeaderOpen) return;
    isPointerOverMasthead = false;
    scheduleClose(FAST_CLOSE_DELAY_MS, { forceRestart: true });
  }

  function onDocumentClick() {
    if (!isActive || !isHeaderOpen) return;
    if (!isPointerOverMasthead) {
      scheduleClose(FAST_CLOSE_DELAY_MS, { forceRestart: true });
    }
  }

  function onDocumentKeyDown(e) {
    if (!isActive || !isHeaderOpen) return;
    if (e && e.key === 'Escape') {
      scheduleClose(FAST_CLOSE_DELAY_MS, { forceRestart: true });
    }
  }

  function onFullscreenChange() {
    sync();
  }

  // ---- DOM Binding Helpers ----

  function ensureTriggerElement() {
    if (triggerEl && triggerEl.isConnected) return triggerEl;
    if (!doc || typeof doc.getElementById !== 'function') return null;

    let existing = doc.getElementById(THEATER_TRIGGER_ID);
    if (!existing && typeof doc.createElement === 'function') {
      existing = doc.createElement('div');
      existing.id = THEATER_TRIGGER_ID;
      existing.setAttribute?.('aria-hidden', 'true');
      (doc.body || doc.documentElement)?.appendChild?.(existing);
    }
    if (existing && existing !== triggerEl) {
      if (triggerEl) {
        triggerEl.removeEventListener?.('pointerenter', onTriggerPointerEnter);
      }
      triggerEl = existing;
      triggerEl.addEventListener?.('pointerenter', onTriggerPointerEnter, { passive: true });
    }
    return triggerEl;
  }

  function getMastheadTagElement() {
    if (mastheadTagEl && mastheadTagEl.isConnected) return mastheadTagEl;
    const found =
      mastheadEl?.querySelector?.('ytd-masthead') || doc?.querySelector?.('ytd-masthead') || null;
    mastheadTagEl = found;
    return mastheadTagEl;
  }

  function setElementDarkProp(el, value) {
    const targets = el?.wrappedJSObject ? [el.wrappedJSObject, el] : [el];
    for (let i = 0; i < targets.length; i++) {
      const target = targets[i];
      if (!target) continue;
      try {
        if ('dark' in target && Boolean(target.dark) !== Boolean(value)) {
          target.dark = Boolean(value);
        }
      } catch {
        // ignore read-only Polymer property wrappers
      }
    }
  }

  function applyLightModeToMasthead(mastheadTag) {
    if (!mastheadTag) return;
    const darkDescendants =
      typeof mastheadTag.querySelectorAll === 'function'
        ? mastheadTag.querySelectorAll('[dark]')
        : [];
    const hasOwnDark =
      Boolean(mastheadTag.hasAttribute?.('dark')) ||
      Boolean((mastheadTag.wrappedJSObject || mastheadTag).dark);
    if (!hasOwnDark && darkDescendants.length === 0) {
      return;
    }

    isSyncingMastheadTheme = true;
    try {
      forcedLightOnMasthead = true;
      setElementDarkProp(mastheadTag, false);
      if (mastheadTag.hasAttribute?.('dark')) {
        mastheadTag.removeAttribute('dark');
      }
      for (let i = 0; i < darkDescendants.length; i++) {
        const child = darkDescendants[i];
        setElementDarkProp(child, false);
        child.removeAttribute?.('dark');
      }
    } finally {
      isSyncingMastheadTheme = false;
    }
  }

  function restoreMastheadThemeIfForced() {
    if (!forcedLightOnMasthead) return;
    forcedLightOnMasthead = false;
    const mastheadTag = getMastheadTagElement();
    if (!mastheadTag) return;
    // Restore YouTube's native dark theater masthead only if still in light-mode theater view
    if (!isPageDarkTheme(doc) && isWatchTheaterModeActive({ doc, isWatchPage })) {
      isSyncingMastheadTheme = true;
      try {
        setElementDarkProp(mastheadTag, true);
        mastheadTag.setAttribute?.('dark', '');
      } finally {
        isSyncingMastheadTheme = false;
      }
    }
  }

  function syncMastheadTheme() {
    if (isSyncingMastheadTheme) return;
    const mastheadTag = getMastheadTagElement();
    if (!mastheadTag) return;
    if (isActive && !isPageDarkTheme(doc)) {
      applyLightModeToMasthead(mastheadTag);
    } else if (!isActive) {
      restoreMastheadThemeIfForced();
    }
  }

  function setMastheadThemeObservers(shouldObserve) {
    if (!shouldObserve) {
      if (mastheadThemeObserver) {
        mastheadThemeObserver.disconnect();
        mastheadThemeObserver = null;
      }
      if (rootThemeObserver) {
        rootThemeObserver.disconnect();
        rootThemeObserver = null;
      }
      return;
    }

    if (typeof MutationObserver !== 'function') return;

    const mastheadTag = getMastheadTagElement();
    if (mastheadTag && !mastheadThemeObserver) {
      mastheadThemeObserver = new MutationObserver(() => {
        if (!isSyncingMastheadTheme) {
          syncMastheadTheme();
        }
      });
      mastheadThemeObserver.observe(mastheadTag, {
        attributes: true,
        attributeFilter: ['dark', 'page-dark-theme', 'theater'],
      });
    }

    if (doc.documentElement && !rootThemeObserver) {
      rootThemeObserver = new MutationObserver(() => {
        if (!isSyncingMastheadTheme) {
          syncMastheadTheme();
        }
      });
      rootThemeObserver.observe(doc.documentElement, {
        attributes: true,
        attributeFilter: ['dark'],
      });
    }
  }

  function bindMasthead() {
    const nextMasthead = doc?.querySelector?.('#masthead-container') || null;
    if (nextMasthead === mastheadEl) return;
    if (mastheadEl) {
      mastheadEl.removeEventListener?.('pointerenter', onMastheadPointerEnter);
      mastheadEl.removeEventListener?.('pointerleave', onMastheadPointerLeave);
      mastheadEl.removeEventListener?.('focusin', onMastheadFocusIn);
      mastheadEl.removeEventListener?.('focusout', onMastheadFocusOut);
    }
    mastheadEl = nextMasthead;
    if (mastheadEl) {
      mastheadEl.addEventListener?.('pointerenter', onMastheadPointerEnter, { passive: true });
      mastheadEl.addEventListener?.('pointerleave', onMastheadPointerLeave, { passive: true });
      mastheadEl.addEventListener?.('focusin', onMastheadFocusIn);
      mastheadEl.addEventListener?.('focusout', onMastheadFocusOut);
    }
  }

  function bindWatchHostObserver() {
    const nextHost = doc?.querySelector?.(WATCH_HOST_SELECTOR) || null;
    if (nextHost === watchHostEl) return;
    if (watchHostObserver) {
      watchHostObserver.disconnect();
      watchHostObserver = null;
    }
    watchHostEl = nextHost;
    if (watchHostEl && typeof MutationObserver === 'function') {
      watchHostObserver = new MutationObserver((records) => {
        const prevActive = isActive;
        const nextActive = sync();
        if (
          Array.isArray(records) &&
          records.some(
            (r) =>
              ((prevActive && nextActive) || appliedChatWidth !== null) &&
              (r.attributeName === 'fixed-panels' ||
                r.attributeName === 'full-bleed-player' ||
                r.attributeName === 'live-chat-present-and-expanded'),
          )
        ) {
          schedulePlayerResizeSync();
        }
      });
      watchHostObserver.observe(watchHostEl, {
        attributes: true,
        attributeFilter: [
          'theater',
          'fullscreen',
          'hidden',
          'fixed-panels',
          'full-bleed-player',
          'live-chat-present-and-expanded',
        ],
      });
    }
  }

  function setActiveInteractionListeners(shouldBind) {
    if (activeListenersBound === shouldBind) return;
    activeListenersBound = shouldBind;
    if (shouldBind) {
      doc.addEventListener?.('pointermove', onDocumentPointerMove, { passive: true });
      doc.addEventListener?.('click', onDocumentClick, { passive: true });
      doc.addEventListener?.('keydown', onDocumentKeyDown, { passive: true });
      doc.documentElement?.addEventListener?.('mouseleave', onRootMouseLeave, { passive: true });
    } else {
      doc.removeEventListener?.('pointermove', onDocumentPointerMove);
      doc.removeEventListener?.('click', onDocumentClick);
      doc.removeEventListener?.('keydown', onDocumentKeyDown);
      doc.documentElement?.removeEventListener?.('mouseleave', onRootMouseLeave);
    }
  }

  function syncChatPanelWidth(onWatchPage) {
    const rawWidth = Number(getChatPanelWidth());
    const clampedWidth = Number.isFinite(rawWidth)
      ? Math.round(clamp(rawWidth, MIN_CHAT_PANEL_WIDTH, MAX_CHAT_PANEL_WIDTH))
      : DEFAULT_CHAT_PANEL_WIDTH;
    const nextWidth =
      onWatchPage && clampedWidth !== DEFAULT_CHAT_PANEL_WIDTH ? clampedWidth : null;

    if (nextWidth === appliedChatWidth) {
      return false;
    }

    appliedChatWidth = nextWidth;
    const root = doc.documentElement;
    if (root) {
      if (nextWidth !== null) {
        root.classList?.add(CHAT_WIDTH_CUSTOM_CLASS);
        root.style?.setProperty?.(CHAT_WIDTH_CSS_VAR, `${nextWidth}px`);
      } else {
        root.classList?.remove(CHAT_WIDTH_CUSTOM_CLASS);
        root.style?.removeProperty?.(CHAT_WIDTH_CSS_VAR);
      }
    }
    return true;
  }

  function syncHideScrollbar(onWatchPage) {
    const nextHidden = Boolean(onWatchPage && isHideScrollbarEnabled());
    if (nextHidden === appliedHideScrollbar) {
      return false;
    }
    appliedHideScrollbar = nextHidden;
    doc.documentElement?.classList?.toggle(HIDE_SCROLLBAR_CLASS, appliedHideScrollbar);
    return true;
  }

  function sync() {
    const enabled = Boolean(isEnabled());
    const onWatchPage = Boolean(isWatchPage());
    const chatWidthChanged = syncChatPanelWidth(onWatchPage);
    const scrollbarChanged = syncHideScrollbar(onWatchPage);

    if (onWatchPage && (enabled || appliedChatWidth !== null)) {
      bindWatchHostObserver();
      if (enabled) {
        bindMasthead();
      }
    } else if (watchHostObserver) {
      watchHostObserver.disconnect();
      watchHostObserver = null;
      watchHostEl = null;
    }

    const nextActive = enabled && isWatchTheaterModeActive({ doc, isWatchPage: () => onWatchPage });

    if (nextActive) {
      ensureTriggerElement();
    }

    const activeChanged = nextActive !== isActive;
    if (activeChanged) {
      isActive = nextActive;
      doc.documentElement?.classList?.toggle(THEATER_ACTIVE_CLASS, isActive);
      setActiveInteractionListeners(isActive);
      setMastheadThemeObservers(isActive);

      if (!isActive) {
        closeHeaderImmediate();
      }
    } else if (isActive) {
      setMastheadThemeObservers(true);
    }

    syncMastheadTheme();

    if (activeChanged || chatWidthChanged || scrollbarChanged) {
      schedulePlayerResizeSync();
    }

    return isActive;
  }

  function destroy() {
    cancelCloseTimer();
    clearResizeTriggers();
    setActiveInteractionListeners(false);
    setMastheadThemeObservers(false);
    doc.removeEventListener?.('fullscreenchange', onFullscreenChange);

    if (watchHostObserver) {
      watchHostObserver.disconnect();
      watchHostObserver = null;
    }
    watchHostEl = null;

    restoreMastheadThemeIfForced();

    if (mastheadEl) {
      mastheadEl.removeEventListener?.('pointerenter', onMastheadPointerEnter);
      mastheadEl.removeEventListener?.('pointerleave', onMastheadPointerLeave);
      mastheadEl.removeEventListener?.('focusin', onMastheadFocusIn);
      mastheadEl.removeEventListener?.('focusout', onMastheadFocusOut);
      mastheadEl = null;
    }
    mastheadTagEl = null;

    if (triggerEl) {
      triggerEl.removeEventListener?.('pointerenter', onTriggerPointerEnter);
      triggerEl.remove?.();
      triggerEl = null;
    }

    isActive = false;
    isHeaderOpen = false;
    isPointerOverMasthead = false;
    appliedChatWidth = null;
    appliedHideScrollbar = false;
    doc.documentElement?.classList?.remove(
      THEATER_ACTIVE_CLASS,
      THEATER_HEADER_OPEN_CLASS,
      CHAT_WIDTH_CUSTOM_CLASS,
      HIDE_SCROLLBAR_CLASS,
    );
    doc.documentElement?.style?.removeProperty?.(CHAT_WIDTH_CSS_VAR);
  }

  doc.addEventListener?.('fullscreenchange', onFullscreenChange, { passive: true });

  return {
    sync,
    openHeader,
    closeHeader: closeHeaderImmediate,
    destroy,
    isActive: () => isActive,
    isHeaderOpen: () => isHeaderOpen,
    getAppliedChatWidth: () => appliedChatWidth,
    isScrollbarHidden: () => appliedHideScrollbar,
  };
}
