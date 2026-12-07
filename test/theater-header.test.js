import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import {
  CHAT_WIDTH_CSS_VAR,
  CHAT_WIDTH_CUSTOM_CLASS,
  HIDE_SCROLLBAR_CLASS,
  THEATER_ACTIVE_CLASS,
  THEATER_HEADER_OPEN_CLASS,
  THEATER_TRIGGER_ID,
  createTheaterHeaderController,
  hasOpenHeaderOverlay,
  isPageDarkTheme,
  isWatchTheaterModeActive,
} from '../src/player/theater-header.js';

function createMockElement(tagName = 'DIV') {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  const children = [];
  const styleProps = new Map();

  const node = {
    tagName: String(tagName).toUpperCase(),
    id: '',
    hidden: false,
    isConnected: false,
    parentElement: null,
    style: {
      setProperty(k, v) {
        styleProps.set(k, String(v));
      },
      getPropertyValue(k) {
        return styleProps.get(k) || '';
      },
      removeProperty(k) {
        styleProps.delete(k);
      },
    },
    offsetHeight: 0,
    offsetWidth: 0,
    _hovered: false,
    _focusedWithin: false,
    _rect: { top: 0, bottom: 56, height: 56 },
    get children() {
      return children;
    },
    classList: {
      add(...cls) {
        cls.forEach((c) => classes.add(c));
      },
      remove(...cls) {
        cls.forEach((c) => classes.delete(c));
      },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) {
            classes.delete(c);
            return false;
          }
          classes.add(c);
          return true;
        }
        if (force) classes.add(c);
        else classes.delete(c);
        return Boolean(force);
      },
      contains(c) {
        return classes.has(c);
      },
    },
    setAttribute(k, v) {
      attrs.set(k, String(v));
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    hasAttribute(k) {
      return attrs.has(k);
    },
    getAttribute(k) {
      return attrs.has(k) ? attrs.get(k) : null;
    },
    appendChild(child) {
      child.parentElement = node;
      child.isConnected = true;
      children.push(child);
      return child;
    },
    remove() {
      if (node.parentElement) {
        const idx = node.parentElement.children.indexOf(node);
        if (idx >= 0) node.parentElement.children.splice(idx, 1);
        node.parentElement = null;
      }
      node.isConnected = false;
    },
    addEventListener(ev, fn) {
      if (!listeners.has(ev)) listeners.set(ev, new Set());
      listeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      listeners.get(ev)?.delete(fn);
    },
    dispatchEvent(ev, payload = {}) {
      const set = listeners.get(ev);
      if (!set) return;
      for (const fn of Array.from(set)) {
        fn(payload);
      }
    },
    matches(sel) {
      if (sel === ':hover') return node._hovered;
      if (sel === ':focus-within') return node._focusedWithin;
      return false;
    },
    contains(target) {
      return target === node || children.includes(target);
    },
    getBoundingClientRect() {
      return node._rect;
    },
  };
  return node;
}

function createMockWatchEnv({ theater = true } = {}) {
  const docEl = createMockElement('HTML');
  docEl.isConnected = true;
  const body = createMockElement('BODY');
  body.isConnected = true;
  const watchEl = createMockElement('YTD-WATCH-FLEXY');
  watchEl.isConnected = true;
  if (theater) watchEl.setAttribute('theater', '');

  const mastheadEl = createMockElement('DIV');
  mastheadEl.id = 'masthead-container';
  mastheadEl.isConnected = true;

  const mastheadTagEl = createMockElement('YTD-MASTHEAD');
  mastheadTagEl.id = 'masthead';
  mastheadTagEl.dark = false;
  mastheadTagEl.querySelectorAll = (sel) => {
    if (sel === '[dark]') {
      return mastheadTagEl.children.filter((c) => c.hasAttribute('dark'));
    }
    return [];
  };
  mastheadEl.appendChild(mastheadTagEl);
  mastheadEl.querySelector = (sel) => (sel === 'ytd-masthead' ? mastheadTagEl : null);

  let guideOpened = false;
  let visibleSuggestions = [];
  let visiblePopups = [];
  const docListeners = new Map();
  let resizeCount = 0;

  const doc = {
    documentElement: docEl,
    body,
    fullscreenElement: null,
    activeElement: null,
    createElement(tag) {
      return createMockElement(tag);
    },
    getElementById(id) {
      if (id === THEATER_TRIGGER_ID) {
        return body.children.find((c) => c.id === THEATER_TRIGGER_ID) || null;
      }
      return null;
    },
    querySelector(sel) {
      if (sel === 'ytd-watch-flexy, ytd-watch-grid') return watchEl;
      if (sel === '#masthead-container') return mastheadEl;
      if (sel === 'ytd-masthead') return mastheadTagEl;
      if (sel === 'tp-yt-app-drawer#guide[opened]') return guideOpened ? {} : null;
      return null;
    },
    querySelectorAll(sel) {
      if (sel.includes('ytSearchboxComponentSuggestionsContainer')) return visibleSuggestions;
      if (sel.includes('tp-yt-iron-dropdown')) return visiblePopups;
      return [];
    },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      docListeners.get(ev)?.delete(fn);
    },
    dispatch(ev, payload = {}) {
      const set = docListeners.get(ev);
      if (!set) return;
      for (const fn of Array.from(set)) {
        fn(payload);
      }
    },
  };

  const win = {
    dispatchEvent(ev) {
      if (ev && ev.type === 'resize') {
        resizeCount++;
      }
      return true;
    },
  };

  return {
    doc,
    win,
    docEl,
    body,
    watchEl,
    mastheadEl,
    mastheadTagEl,
    getResizeCount: () => resizeCount,
    setGuideOpened: (v) => {
      guideOpened = Boolean(v);
    },
    setVisibleSuggestions: (list) => {
      visibleSuggestions = list;
    },
    setVisiblePopups: (list) => {
      visiblePopups = list;
    },
  };
}

describe('theater mode auto-hide header', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('detects active non-fullscreen watch theater mode accurately', () => {
    const env = createMockWatchEnv({ theater: true });
    expect(isWatchTheaterModeActive({ doc: env.doc, isWatchPage: () => true })).toBe(true);
    expect(isWatchTheaterModeActive({ doc: env.doc, isWatchPage: () => false })).toBe(false);

    env.watchEl.setAttribute('fullscreen', '');
    expect(isWatchTheaterModeActive({ doc: env.doc, isWatchPage: () => true })).toBe(false);
    env.watchEl.removeAttribute('fullscreen');

    env.doc.fullscreenElement = env.watchEl;
    expect(isWatchTheaterModeActive({ doc: env.doc, isWatchPage: () => true })).toBe(false);
    env.doc.fullscreenElement = null;

    env.watchEl.setAttribute('hidden', '');
    expect(isWatchTheaterModeActive({ doc: env.doc, isWatchPage: () => true })).toBe(false);
    env.watchEl.removeAttribute('hidden');

    env.watchEl.removeAttribute('theater');
    expect(isWatchTheaterModeActive({ doc: env.doc, isWatchPage: () => true })).toBe(false);
  });

  it('activates in theater mode, reveals on top-edge hover, and auto-closes after leaving', () => {
    vi.useFakeTimers();
    const env = createMockWatchEnv({ theater: true });
    let enabled = true;
    let watchPage = true;

    const ctrl = createTheaterHeaderController({
      doc: env.doc,
      win: env.win,
      isWatchPage: () => watchPage,
      isEnabled: () => enabled,
    });

    expect(ctrl.sync()).toBe(true);
    expect(env.docEl.classList.contains(THEATER_ACTIVE_CLASS)).toBe(true);
    expect(env.docEl.classList.contains(THEATER_HEADER_OPEN_CLASS)).toBe(false);

    const trigger = env.doc.getElementById(THEATER_TRIGGER_ID);
    expect(trigger).toBeTruthy();

    vi.advanceTimersByTime(200);
    expect(env.getResizeCount()).toBeGreaterThanOrEqual(1);

    // Dragging across the top edge must not accidentally pop open the header
    trigger.dispatchEvent('pointerenter', { buttons: 1 });
    expect(ctrl.isHeaderOpen()).toBe(false);

    // Normal hover on top edge trigger reveals the masthead
    trigger.dispatchEvent('pointerenter', { buttons: 0 });
    expect(ctrl.isHeaderOpen()).toBe(true);
    expect(env.docEl.classList.contains(THEATER_HEADER_OPEN_CLASS)).toBe(true);

    // Moving pointer continuously below the masthead must still close after delay (no timer starvation)
    env.doc.dispatch('pointermove', { clientY: 120, buttons: 0 });
    vi.advanceTimersByTime(100);
    env.doc.dispatch('pointermove', { clientY: 160, buttons: 0 });
    vi.advanceTimersByTime(150);
    expect(ctrl.isHeaderOpen()).toBe(false);
    expect(env.docEl.classList.contains(THEATER_HEADER_OPEN_CLASS)).toBe(false);

    // Disabling the setting immediately restores default YouTube layout
    enabled = false;
    expect(ctrl.sync()).toBe(false);
    expect(env.docEl.classList.contains(THEATER_ACTIVE_CLASS)).toBe(false);

    // Navigating away from watch page keeps it inactive even if re-enabled
    enabled = true;
    watchPage = false;
    expect(ctrl.sync()).toBe(false);
    expect(env.docEl.classList.contains(THEATER_ACTIVE_CLASS)).toBe(false);

    ctrl.destroy();
    expect(env.doc.getElementById(THEATER_TRIGGER_ID)).toBeNull();
  });

  it('keeps header open while focused or while header overlays (guide/search/menu) are open', () => {
    vi.useFakeTimers();
    const env = createMockWatchEnv({ theater: true });
    const ctrl = createTheaterHeaderController({
      doc: env.doc,
      win: env.win,
      isWatchPage: () => true,
      isEnabled: () => true,
    });

    ctrl.sync();

    // Keyboard '/' focus into search input inside masthead opens header
    env.mastheadEl._focusedWithin = true;
    env.mastheadEl.dispatchEvent('focusin');
    expect(ctrl.isHeaderOpen()).toBe(true);

    // Leaving with mouse while focused keeps header open
    env.doc.dispatch('pointermove', { clientY: 300, buttons: 0 });
    vi.advanceTimersByTime(400);
    expect(ctrl.isHeaderOpen()).toBe(true);

    // Blurring while search suggestions dropdown is still visible keeps header open
    env.mastheadEl._focusedWithin = false;
    const suggestionBox = createMockElement('DIV');
    suggestionBox.offsetHeight = 180;
    suggestionBox.offsetWidth = 420;
    env.setVisibleSuggestions([suggestionBox]);
    expect(hasOpenHeaderOverlay(env.doc)).toBe(true);

    env.mastheadEl.dispatchEvent('focusout');
    vi.advanceTimersByTime(300);
    expect(ctrl.isHeaderOpen()).toBe(true);

    // Once suggestions close and user clicks outside or presses Escape, header closes cleanly
    env.setVisibleSuggestions([]);
    expect(hasOpenHeaderOverlay(env.doc)).toBe(false);
    env.doc.dispatch('keydown', { key: 'Escape' });
    vi.advanceTimersByTime(200);
    expect(ctrl.isHeaderOpen()).toBe(false);

    // Guide drawer opened also keeps header open
    ctrl.openHeader();
    env.setGuideOpened(true);
    env.doc.dispatch('pointermove', { clientY: 200, buttons: 0 });
    vi.advanceTimersByTime(400);
    expect(ctrl.isHeaderOpen()).toBe(true);

    env.setGuideOpened(false);
    env.doc.dispatch('click');
    vi.advanceTimersByTime(200);
    expect(ctrl.isHeaderOpen()).toBe(false);

    ctrl.destroy();
  });

  it('applies custom chat panel width independently of theater header toggle and cleans up cleanly', () => {
    vi.useFakeTimers();
    const env = createMockWatchEnv({ theater: false });
    let headerEnabled = false;
    let watchPage = true;
    let chatWidth = 402;

    const ctrl = createTheaterHeaderController({
      doc: env.doc,
      win: env.win,
      isWatchPage: () => watchPage,
      isEnabled: () => headerEnabled,
      getChatPanelWidth: () => chatWidth,
    });

    // Default 402px does not activate custom width override
    ctrl.sync();
    expect(env.docEl.classList.contains(CHAT_WIDTH_CUSTOM_CLASS)).toBe(false);
    expect(env.docEl.style.getPropertyValue(CHAT_WIDTH_CSS_VAR)).toBe('');
    expect(ctrl.getAppliedChatWidth()).toBeNull();

    // Custom width works even when theater header auto-hide is OFF
    chatWidth = 300;
    ctrl.sync();
    expect(env.docEl.classList.contains(THEATER_ACTIVE_CLASS)).toBe(false);
    expect(env.docEl.classList.contains(CHAT_WIDTH_CUSTOM_CLASS)).toBe(true);
    expect(env.docEl.style.getPropertyValue(CHAT_WIDTH_CSS_VAR)).toBe('300px');
    expect(ctrl.getAppliedChatWidth()).toBe(300);

    vi.advanceTimersByTime(200);
    expect(env.getResizeCount()).toBeGreaterThanOrEqual(1);

    // Leaving watch page clears custom chat width
    watchPage = false;
    ctrl.sync();
    expect(env.docEl.classList.contains(CHAT_WIDTH_CUSTOM_CLASS)).toBe(false);
    expect(env.docEl.style.getPropertyValue(CHAT_WIDTH_CSS_VAR)).toBe('');

    // Returning to watch page reapplies custom width, then resetting to 402px clears it
    watchPage = true;
    chatWidth = 520;
    ctrl.sync();
    expect(env.docEl.style.getPropertyValue(CHAT_WIDTH_CSS_VAR)).toBe('520px');

    chatWidth = 402;
    ctrl.sync();
    expect(env.docEl.classList.contains(CHAT_WIDTH_CUSTOM_CLASS)).toBe(false);
    expect(env.docEl.style.getPropertyValue(CHAT_WIDTH_CSS_VAR)).toBe('');

    // Destroy cleans up active width too
    chatWidth = 320;
    ctrl.sync();
    ctrl.destroy();
    expect(env.docEl.classList.contains(CHAT_WIDTH_CUSTOM_CLASS)).toBe(false);
    expect(env.docEl.style.getPropertyValue(CHAT_WIDTH_CSS_VAR)).toBe('');
  });

  it('toggles page scrollbar hiding only on watch pages and cleans up on disable/navigation/destroy', () => {
    vi.useFakeTimers();
    const env = createMockWatchEnv({ theater: false });
    let hideScrollbar = true;
    let watchPage = true;

    const ctrl = createTheaterHeaderController({
      doc: env.doc,
      win: env.win,
      isWatchPage: () => watchPage,
      isEnabled: () => false,
      isHideScrollbarEnabled: () => hideScrollbar,
    });

    ctrl.sync();
    expect(ctrl.isScrollbarHidden()).toBe(true);
    expect(env.docEl.classList.contains(HIDE_SCROLLBAR_CLASS)).toBe(true);

    vi.advanceTimersByTime(200);
    expect(env.getResizeCount()).toBeGreaterThanOrEqual(1);

    // Turning off removes scrollbar hiding immediately
    hideScrollbar = false;
    ctrl.sync();
    expect(ctrl.isScrollbarHidden()).toBe(false);
    expect(env.docEl.classList.contains(HIDE_SCROLLBAR_CLASS)).toBe(false);

    // Turning back on then leaving watch page restores browser scrollbar
    hideScrollbar = true;
    ctrl.sync();
    expect(env.docEl.classList.contains(HIDE_SCROLLBAR_CLASS)).toBe(true);

    watchPage = false;
    ctrl.sync();
    expect(env.docEl.classList.contains(HIDE_SCROLLBAR_CLASS)).toBe(false);

    watchPage = true;
    ctrl.sync();
    ctrl.destroy();
    expect(env.docEl.classList.contains(HIDE_SCROLLBAR_CLASS)).toBe(false);
  });

  it('strips temporary theater dark styling from masthead in light mode while preserving dark mode', () => {
    const env = createMockWatchEnv({ theater: true });
    const searchChild = createMockElement('YTD-SEARCHBOX');
    searchChild.setAttribute('dark', '');
    searchChild.dark = true;
    env.mastheadTagEl.appendChild(searchChild);

    // Light mode YouTube sets temporary `dark` on ytd-masthead in theater mode
    env.mastheadTagEl.setAttribute('dark', '');
    env.mastheadTagEl.setAttribute('theater', '');
    env.mastheadTagEl.dark = true;

    expect(isPageDarkTheme(env.doc)).toBe(false);

    let enabled = true;
    const ctrl = createTheaterHeaderController({
      doc: env.doc,
      win: env.win,
      isWatchPage: () => true,
      isEnabled: () => enabled,
    });

    ctrl.sync();
    expect(env.mastheadTagEl.hasAttribute('dark')).toBe(false);
    expect(env.mastheadTagEl.dark).toBe(false);
    expect(searchChild.hasAttribute('dark')).toBe(false);
    expect(searchChild.dark).toBe(false);

    // Turning feature OFF restores YouTube's native dark theater masthead
    enabled = false;
    ctrl.sync();
    expect(env.mastheadTagEl.hasAttribute('dark')).toBe(true);
    expect(env.mastheadTagEl.dark).toBe(true);

    // In true Dark Theme (html[dark]), masthead stays dark even when active
    env.docEl.setAttribute('dark', '');
    expect(isPageDarkTheme(env.doc)).toBe(true);
    enabled = true;
    ctrl.sync();
    expect(env.mastheadTagEl.hasAttribute('dark')).toBe(true);
    expect(env.mastheadTagEl.dark).toBe(true);

    ctrl.destroy();
  });

  it('includes CSS rules that pull both page-manager player and fixed live chat flush to top: 0', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const css = readFileSync(resolve(dir, '../src/styles/theater-header.css'), 'utf8');

    expect(css).toContain('--ytd-masthead-height-accounting-for-hidden: 0px !important;');
    expect(css).toContain('margin-top: 0 !important;');
    expect(css).toContain('ytd-live-chat-frame#chat');
    expect(css).toContain('top: 0 !important;');
    expect(css).toContain('--ytd-watch-flexy-sidebar-width:');
    expect(css).toContain('--ytfc-chat-width');
    expect(css).toContain('html.ytfc-hide-scrollbar');
    expect(css).toContain('--ytd-watch-flexy-scrollbar-width: 0px !important;');
    expect(css).not.toContain('#panels-full-bleed-container');
  });
});
