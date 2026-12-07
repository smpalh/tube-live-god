// ---------------------------------------------------------------------------
// Chat Header Three-Dot Menu Integration (/live_chat & /live_chat_replay)
// ---------------------------------------------------------------------------
// Injects a native-looking toggle inside YouTube Live Chat's header overflow
// menu (`yt-live-chat-header-renderer` three-dot button) to switch custom
// virtual chat ON/OFF directly from the chat header, with zero idle observers.

import { SVG_NS } from '../shared/dom.js';
import chatHeaderMenuCss from '../styles/chat-header-menu.css?raw';

export const CHAT_HEADER_MENU_STYLE_ID = 'ytvc-header-menu-styles';
export const CHAT_HEADER_MENU_ITEM_ID = 'ytvc-header-menu-virtual-toggle';
export const CHAT_HEADER_MENU_POPUP_CLASS = 'ytvc-header-menu-popup';

const HEADER_SELECTOR = 'yt-live-chat-header-renderer';
const SORT_MENU_SELECTOR = 'yt-sort-filter-sub-menu-renderer';
const OVERFLOW_TRIGGER_SELECTOR = '#overflow, #live-chat-header-context-menu, #overflow-menu';
const NATIVE_MENU_ITEM_SELECTOR = [
  'ytd-menu-service-item-renderer',
  'ytd-menu-navigation-item-renderer',
  'ytd-toggle-menu-service-item-renderer',
  'yt-list-item-view-model',
  'tp-yt-paper-item',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="option"]',
].join(', ');

const MENU_LIST_SELECTORS = [
  'ytd-menu-popup-renderer tp-yt-paper-listbox#items',
  'ytd-menu-popup-renderer #items',
  'tp-yt-paper-listbox#items',
  'yt-list-view-model[role="menu"]',
  'yt-list-view-model',
  '[role="menu"]',
  '[role="listbox"]',
];

const HEADER_TRIGGER_GRACE_MS = 15000;
const POPUP_WATCH_IDLE_TIMEOUT_MS = 6000;

function getEventTargetElement(e) {
  if (!e) return null;
  if (typeof e.composedPath === 'function') {
    const path = e.composedPath();
    if (Array.isArray(path)) {
      for (let i = 0; i < path.length; i++) {
        const node = path[i];
        if (node && node.nodeType === 1) return node;
      }
    }
  }
  const target = e.target;
  if (!target) return null;
  if (target.nodeType === 1 || typeof target.closest === 'function') return target;
  return target.parentElement || null;
}

export function isHeaderOverflowTrigger(target) {
  if (!target || typeof target.closest !== 'function') return false;
  const header = target.closest(HEADER_SELECTOR);
  if (!header) return false;
  if (target.closest(`${SORT_MENU_SELECTOR}, #primary-content, #close-button`)) {
    return false;
  }
  if (target.closest(OVERFLOW_TRIGGER_SELECTOR)) {
    return true;
  }
  // Fallback if YouTube renames #overflow: allow a header button outside sort/action/close regions
  const hasKnownOverflow = Boolean(header.querySelector?.(OVERFLOW_TRIGGER_SELECTOR));
  if (!hasKnownOverflow && !target.closest('#action-buttons')) {
    return Boolean(target.closest('button, yt-icon-button, yt-button-shape, [role="button"]'));
  }
  return false;
}

export function isElementVisible(el, win = typeof window !== 'undefined' ? window : null) {
  if (!el) return false;
  if (el.hidden) return false;
  if (el.getAttribute?.('aria-hidden') === 'true') return false;
  if (el.style?.display === 'none' || el.style?.visibility === 'hidden') return false;
  if (win && typeof win.getComputedStyle === 'function') {
    try {
      const cs = win.getComputedStyle(el);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
    } catch {
      // Ignore detached or non-Element nodes
    }
  }
  return true;
}

function getLastElementChild(el) {
  if (!el) return null;
  if ('lastElementChild' in el) return el.lastElementChild;
  const children = el.children;
  return children && children.length > 0 ? children[children.length - 1] : null;
}

function findMenuListContainer(popup) {
  if (!popup || typeof popup.querySelector !== 'function') return null;
  for (let i = 0; i < MENU_LIST_SELECTORS.length; i++) {
    const found = popup.querySelector(MENU_LIST_SELECTORS[i]);
    if (found && !found.closest?.(SORT_MENU_SELECTOR)) {
      return found;
    }
  }
  return null;
}

function hasNativeMenuItems(listEl) {
  if (!listEl || typeof listEl.querySelectorAll !== 'function') return false;
  const candidates = listEl.querySelectorAll(NATIVE_MENU_ITEM_SELECTOR);
  for (let i = 0; i < candidates.length; i++) {
    const node = candidates[i];
    if (
      node &&
      node.id !== CHAT_HEADER_MENU_ITEM_ID &&
      !node.classList?.contains('ytvc-header-menu-item')
    ) {
      return true;
    }
  }
  return false;
}

function isPopupOwnedByHeaderOverflow(popup, lastTriggerKind, lastTriggerAt, now) {
  if (!popup) return false;
  if (popup.closest?.(SORT_MENU_SELECTOR)) return false;

  // Popup physically hosted inside yt-live-chat-header-renderer (outside sort filter)
  if (popup.closest?.(HEADER_SELECTOR)) {
    return true;
  }

  // Polymer tp-yt-iron-dropdown exposes the exact triggering element on `positionTarget`
  const posTarget = popup.positionTarget;
  if (posTarget && typeof posTarget.closest === 'function') {
    return isHeaderOverflowTrigger(posTarget);
  }

  // Fallback for ViewModel sheets / popups without `positionTarget`
  return lastTriggerKind === 'header-overflow' && now - lastTriggerAt <= HEADER_TRIGGER_GRACE_MS;
}

function createMenuIconElement(doc) {
  const wrap = doc.createElement('span');
  wrap.className = 'ytvc-header-menu-icon';
  wrap.setAttribute?.('aria-hidden', 'true');

  if (typeof doc.createElementNS === 'function') {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');

    // Chat bubble + lightning-fast lines
    const paths = [
      'M4 5.5C4 4.67 4.67 4 5.5 4h13c.83 0 1.5.67 1.5 1.5v10c0 .83-.67 1.5-1.5 1.5H10l-3.8 3.1c-.46.37-1.2.05-1.2-.55V17H5.5C4.67 17 4 16.33 4 15.5v-10zm1.8.3v9.4h1v1.85l2.55-2.05h8.85V5.8H5.8z',
      'M7.2 8.2h7.6v1.5H7.2z',
      'M9.6 11.4h7.2v1.5H9.6z',
    ];
    for (let i = 0; i < paths.length; i++) {
      const p = doc.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', paths[i]);
      svg.appendChild(p);
    }
    wrap.appendChild(svg);
  }

  return wrap;
}

export function createChatHeaderMenuController({
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null,
  getEnabled = () => false,
  onToggle = () => {},
} = {}) {
  let started = false;
  let menuItemEl = null;
  let activePopupEl = null;
  let popupObserver = null;
  let popupIdleTimerId = null;
  let retryTimers = [];
  let rafId = 0;
  let positionRafId = 0;
  let seenOpenHeaderMenu = false;
  let lastTriggerKind = 'none'; // 'none' | 'header-overflow' | 'other'
  let lastTriggerAt = 0;

  function ensureStyleInjected() {
    if (!doc || !doc.documentElement) return;
    if (doc.getElementById?.(CHAT_HEADER_MENU_STYLE_ID)) return;
    const styleEl = doc.createElement('style');
    styleEl.id = CHAT_HEADER_MENU_STYLE_ID;
    styleEl.textContent = chatHeaderMenuCss;
    (doc.head || doc.documentElement).appendChild(styleEl);
  }

  function clearRetryTimers() {
    for (let i = 0; i < retryTimers.length; i++) {
      clearTimeout(retryTimers[i]);
    }
    retryTimers = [];
    if (rafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (positionRafId && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(positionRafId);
      positionRafId = 0;
    }
  }

  function stopPopupWatch() {
    clearRetryTimers();
    if (popupIdleTimerId !== null) {
      clearTimeout(popupIdleTimerId);
      popupIdleTimerId = null;
    }
    if (popupObserver) {
      popupObserver.disconnect();
      popupObserver = null;
    }
    seenOpenHeaderMenu = false;
  }

  function clearActivePopupStyle() {
    if (activePopupEl) {
      activePopupEl.classList?.remove(CHAT_HEADER_MENU_POPUP_CLASS);
      activePopupEl = null;
    }
  }

  function removeMenuItem() {
    if (menuItemEl && menuItemEl.isConnected) {
      menuItemEl.remove();
    }
    clearActivePopupStyle();
  }

  function adjustHeaderPopupPosition(popup) {
    if (!popup || typeof popup.getBoundingClientRect !== 'function' || !popup.style) return;
    const vw = win?.innerWidth || doc?.documentElement?.clientWidth || 0;
    const vh = win?.innerHeight || doc?.documentElement?.clientHeight || 0;
    if (vw <= 0 || vh <= 0) return;

    const rect = popup.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;

    const margin = 8;
    const cs = typeof win?.getComputedStyle === 'function' ? win.getComputedStyle(popup) : null;

    let deltaX = 0;
    if (rect.right > vw - margin) {
      deltaX = vw - margin - rect.right;
    }
    if (rect.left + deltaX < margin) {
      deltaX = margin - rect.left;
    }
    if (Math.abs(deltaX) > 0.5) {
      const parsedLeft = parseFloat(popup.style.left || cs?.left || '');
      const baseLeft = Number.isFinite(parsedLeft) ? parsedLeft : rect.left;
      const nextLeft = `${Math.round(baseLeft + deltaX)}px`;
      if (popup.style.left !== nextLeft) {
        popup.style.left = nextLeft;
        popup.style.right = 'auto';
      }
    }

    let deltaY = 0;
    if (rect.bottom > vh - margin) {
      deltaY = vh - margin - rect.bottom;
    }
    if (rect.top + deltaY < margin) {
      deltaY = margin - rect.top;
    }
    if (Math.abs(deltaY) > 0.5) {
      const parsedTop = parseFloat(popup.style.top || cs?.top || '');
      const baseTop = Number.isFinite(parsedTop) ? parsedTop : rect.top;
      const nextTop = `${Math.round(baseTop + deltaY)}px`;
      if (popup.style.top !== nextTop) {
        popup.style.top = nextTop;
        popup.style.bottom = 'auto';
      }
    }
  }

  function syncMenuState() {
    if (!menuItemEl) return;
    const enabled = Boolean(getEnabled());
    menuItemEl.setAttribute('aria-checked', String(enabled));
  }

  function handleActivate(e) {
    if (e) {
      e.preventDefault?.();
      e.stopPropagation?.();
      e.stopImmediatePropagation?.();
    }
    const nextEnabled = !getEnabled();
    if (menuItemEl) {
      menuItemEl.setAttribute('aria-checked', String(nextEnabled));
    }
    onToggle(nextEnabled);
  }

  function buildMenuItem() {
    if (menuItemEl) return menuItemEl;
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.id = CHAT_HEADER_MENU_ITEM_ID;
    btn.className = 'ytvc-header-menu-item';
    btn.setAttribute('role', 'menuitemcheckbox');
    btn.setAttribute('aria-checked', String(Boolean(getEnabled())));

    const iconEl = createMenuIconElement(doc);

    const labelEl = doc.createElement('span');
    labelEl.className = 'ytvc-header-menu-label';
    labelEl.textContent = '軽量独自チャット';

    const switchTrackEl = doc.createElement('span');
    switchTrackEl.className = 'ytvc-header-menu-switch';
    switchTrackEl.setAttribute?.('aria-hidden', 'true');

    const switchThumbEl = doc.createElement('span');
    switchThumbEl.className = 'ytvc-header-menu-switch-thumb';
    switchTrackEl.appendChild(switchThumbEl);

    btn.appendChild(iconEl);
    btn.appendChild(labelEl);
    btn.appendChild(switchTrackEl);

    const stopBubble = (e) => {
      e.stopPropagation?.();
    };
    btn.addEventListener('pointerdown', stopBubble);
    btn.addEventListener('mousedown', stopBubble);
    btn.addEventListener('click', handleActivate);
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        handleActivate(e);
      }
    });

    menuItemEl = btn;
    return btn;
  }

  function collectPopupCandidates() {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];
    const seen = new Set();
    const out = [];
    const add = (node) => {
      if (!node || seen.has(node)) return;
      if (node.closest?.(SORT_MENU_SELECTOR)) return;
      seen.add(node);
      out.push(node);
    };

    const dropdowns = doc.querySelectorAll('tp-yt-iron-dropdown');
    for (let i = 0; i < dropdowns.length; i++) {
      add(dropdowns[i]);
    }

    // Also cover standalone menu renderers not wrapped in tp-yt-iron-dropdown
    const standalone = doc.querySelectorAll('ytd-menu-popup-renderer, yt-sheet-view-model');
    for (let i = 0; i < standalone.length; i++) {
      const node = standalone[i];
      if (!node.closest?.('tp-yt-iron-dropdown')) {
        add(node);
      }
    }

    return out;
  }

  function syncOpenMenu() {
    if (!doc) return false;
    const now = Date.now();
    const popups = collectPopupCandidates();
    let activeHeaderPopup = null;
    let activeHeaderList = null;

    for (let i = 0; i < popups.length; i++) {
      const popup = popups[i];
      if (!isElementVisible(popup, win)) continue;

      if (isPopupOwnedByHeaderOverflow(popup, lastTriggerKind, lastTriggerAt, now)) {
        const listEl = findMenuListContainer(popup);
        if (listEl && hasNativeMenuItems(listEl)) {
          activeHeaderPopup = popup;
          activeHeaderList = listEl;
          break;
        }
      } else if (
        (menuItemEl && popup.contains?.(menuItemEl)) ||
        popup.classList?.contains(CHAT_HEADER_MENU_POPUP_CLASS)
      ) {
        popup.classList?.remove(CHAT_HEADER_MENU_POPUP_CLASS);
        removeMenuItem();
      }
    }

    if (activeHeaderList && activeHeaderPopup) {
      ensureStyleInjected();
      if (activePopupEl && activePopupEl !== activeHeaderPopup) {
        activePopupEl.classList?.remove(CHAT_HEADER_MENU_POPUP_CLASS);
      }
      activePopupEl = activeHeaderPopup;
      activeHeaderPopup.classList?.add(CHAT_HEADER_MENU_POPUP_CLASS);

      const item = buildMenuItem();
      if (
        item.parentElement !== activeHeaderList ||
        getLastElementChild(activeHeaderList) !== item
      ) {
        activeHeaderList.appendChild(item);
      }
      syncMenuState();
      adjustHeaderPopupPosition(activeHeaderPopup);
      if (typeof requestAnimationFrame === 'function' && !positionRafId) {
        positionRafId = requestAnimationFrame(() => {
          positionRafId = 0;
          if (activePopupEl && isElementVisible(activePopupEl, win)) {
            adjustHeaderPopupPosition(activePopupEl);
          }
        });
      }
      seenOpenHeaderMenu = true;
      return true;
    }

    if ((menuItemEl && menuItemEl.isConnected) || activePopupEl) {
      removeMenuItem();
    }

    if (seenOpenHeaderMenu) {
      // Header menu closed -> immediately drop temporary observer so idle CPU stays 0
      stopPopupWatch();
    }

    return false;
  }

  function schedulePopupSync() {
    if (typeof requestAnimationFrame === 'function') {
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        syncOpenMenu();
      });
    } else {
      syncOpenMenu();
    }
  }

  function startPopupWatch() {
    if (!doc) return;
    clearRetryTimers();
    if (popupIdleTimerId !== null) {
      clearTimeout(popupIdleTimerId);
      popupIdleTimerId = null;
    }

    syncOpenMenu();

    const delays = [40, 120, 260];
    for (let i = 0; i < delays.length; i++) {
      const id = setTimeout(() => {
        retryTimers = retryTimers.filter((t) => t !== id);
        syncOpenMenu();
      }, delays[i]);
      retryTimers.push(id);
    }

    if (!popupObserver && typeof MutationObserver === 'function') {
      const observeRoot = doc.body || doc.documentElement;
      if (observeRoot) {
        popupObserver = new MutationObserver(() => {
          schedulePopupSync();
        });
        popupObserver.observe(observeRoot, {
          childList: true,
          subtree: true,
          attributes: true,
          attributeFilter: ['style', 'hidden', 'aria-hidden'],
        });
      }
    }

    popupIdleTimerId = setTimeout(() => {
      popupIdleTimerId = null;
      if (!seenOpenHeaderMenu) {
        stopPopupWatch();
      }
    }, POPUP_WATCH_IDLE_TIMEOUT_MS);
  }

  function onDocumentTrigger(e) {
    const target = getEventTargetElement(e);
    if (!target) return;

    // Ignore clicks/keys inside our own injected menu toggle
    if (
      target.id === CHAT_HEADER_MENU_ITEM_ID ||
      target.closest?.(`#${CHAT_HEADER_MENU_ITEM_ID}, .ytvc-header-menu-item`)
    ) {
      return;
    }

    if (isHeaderOverflowTrigger(target)) {
      lastTriggerKind = 'header-overflow';
      lastTriggerAt = Date.now();
      startPopupWatch();
      return;
    }

    // Any other trigger (e.g. individual message 3-dot menu or outside click)
    lastTriggerKind = 'other';
    lastTriggerAt = Date.now();
    removeMenuItem();
    stopPopupWatch();
  }

  function onDocumentKeydown(e) {
    if (!e || (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'ArrowDown')) return;
    const target = getEventTargetElement(e);
    if (!target || !isHeaderOverflowTrigger(target)) return;
    lastTriggerKind = 'header-overflow';
    lastTriggerAt = Date.now();
    startPopupWatch();
  }

  function start() {
    if (started || !doc) return;
    started = true;
    ensureStyleInjected();
    doc.addEventListener('click', onDocumentTrigger, true);
    doc.addEventListener('keydown', onDocumentKeydown, true);
  }

  function destroy() {
    if (!started) return;
    started = false;
    stopPopupWatch();
    removeMenuItem();
    doc?.removeEventListener('click', onDocumentTrigger, true);
    doc?.removeEventListener('keydown', onDocumentKeydown, true);
  }

  return {
    start,
    destroy,
    syncMenuState,
    syncOpenMenu,
  };
}
