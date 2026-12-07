import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vite-plus/test';

import {
  CHAT_HEADER_MENU_ITEM_ID,
  CHAT_HEADER_MENU_POPUP_CLASS,
  CHAT_HEADER_MENU_STYLE_ID,
  createChatHeaderMenuController,
  isHeaderOverflowTrigger,
} from '../src/chat/chat-header-menu.js';

function matchesSingleSelector(node, sel) {
  const trimmed = sel.trim();
  if (!trimmed) return false;
  if (trimmed.includes(' ')) {
    const parts = trimmed.split(/\s+/).filter(Boolean);
    if (!matchesSingleSelector(node, parts[parts.length - 1])) return false;
    let cursor = node.parentElement;
    for (let i = parts.length - 2; i >= 0; i--) {
      while (cursor && !matchesSingleSelector(cursor, parts[i])) {
        cursor = cursor.parentElement;
      }
      if (!cursor) return false;
      cursor = cursor.parentElement;
    }
    return true;
  }

  let rest = trimmed;
  const attrMatches = [];
  rest = rest.replace(/\[([^=\]]+)(?:="([^"]*)")?\]/g, (_m, k, v) => {
    attrMatches.push([k, v]);
    return '';
  });

  const classMatches = [];
  rest = rest.replace(/\.([a-zA-Z0-9_-]+)/g, (_m, cls) => {
    classMatches.push(cls);
    return '';
  });

  let idMatch = '';
  rest = rest.replace(/#([a-zA-Z0-9_-]+)/g, (_m, id) => {
    idMatch = id;
    return '';
  });

  const tagMatch = rest.trim().toUpperCase();
  if (tagMatch && node.tagName !== tagMatch) return false;
  if (idMatch && node.id !== idMatch) return false;
  for (const cls of classMatches) {
    if (!node.classList.contains(cls)) return false;
  }
  for (const [k, v] of attrMatches) {
    if (v === undefined) {
      if (!node.hasAttribute(k)) return false;
    } else if (node.getAttribute(k) !== v) {
      return false;
    }
  }
  return true;
}

function matchesSelector(node, selector) {
  return selector
    .split(',')
    .map((s) => s.trim())
    .some((part) => matchesSingleSelector(node, part));
}

function createMockNode(tagName = 'DIV') {
  const attrs = new Map();
  const classes = new Set();
  const listeners = new Map();
  const children = [];

  const node = {
    nodeType: 1,
    tagName: String(tagName).toUpperCase(),
    id: '',
    type: '',
    hidden: false,
    textContent: '',
    isConnected: false,
    parentElement: null,
    positionTarget: null,
    style: { display: '', visibility: '' },
    get className() {
      return Array.from(classes).join(' ');
    },
    set className(val) {
      classes.clear();
      String(val || '')
        .split(/\s+/)
        .filter(Boolean)
        .forEach((c) => classes.add(c));
    },
    get children() {
      return children;
    },
    get lastElementChild() {
      return children.length > 0 ? children[children.length - 1] : null;
    },
    classList: {
      add(...cls) {
        cls.forEach((c) => classes.add(c));
      },
      remove(...cls) {
        cls.forEach((c) => classes.delete(c));
      },
      contains(c) {
        return classes.has(c);
      },
    },
    setAttribute(k, v) {
      const str = String(v);
      attrs.set(k, str);
      if (k === 'id') node.id = str;
      if (k === 'class') node.className = str;
    },
    removeAttribute(k) {
      attrs.delete(k);
    },
    hasAttribute(k) {
      return attrs.has(k);
    },
    getAttribute(k) {
      if (k === 'id') return node.id || null;
      return attrs.has(k) ? attrs.get(k) : null;
    },
    appendChild(child) {
      if (child.parentElement) {
        child.remove();
      }
      child.parentElement = node;
      const syncConnected = (n, connected) => {
        n.isConnected = connected;
        for (const c of n.children) syncConnected(c, connected);
      };
      syncConnected(child, node.isConnected);
      children.push(child);
      return child;
    },
    remove() {
      if (node.parentElement) {
        const idx = node.parentElement.children.indexOf(node);
        if (idx >= 0) node.parentElement.children.splice(idx, 1);
        node.parentElement = null;
      }
      const syncDisconnected = (n) => {
        n.isConnected = false;
        for (const c of n.children) syncDisconnected(c);
      };
      syncDisconnected(node);
    },
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === node) return true;
        cur = cur.parentElement;
      }
      return false;
    },
    matches(sel) {
      return matchesSelector(node, sel);
    },
    closest(sel) {
      let cur = node;
      while (cur) {
        if (matchesSelector(cur, sel)) return cur;
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll(sel) {
      const results = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (matchesSelector(c, sel)) results.push(c);
          walk(c);
        }
      };
      walk(node);
      return results;
    },
    querySelector(sel) {
      return node.querySelectorAll(sel)[0] || null;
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
  };

  return node;
}

function createMockDoc() {
  const html = createMockNode('HTML');
  html.isConnected = true;
  const head = createMockNode('HEAD');
  const body = createMockNode('BODY');
  html.appendChild(head);
  html.appendChild(body);

  const docListeners = new Map();

  const doc = {
    documentElement: html,
    head,
    body,
    createElement(tag) {
      return createMockNode(tag);
    },
    createElementNS(_ns, tag) {
      return createMockNode(tag);
    },
    getElementById(id) {
      return html.querySelector(`#${id}`);
    },
    querySelector(sel) {
      return html.querySelector(sel);
    },
    querySelectorAll(sel) {
      return html.querySelectorAll(sel);
    },
    addEventListener(ev, fn) {
      if (!docListeners.has(ev)) docListeners.set(ev, new Set());
      docListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      docListeners.get(ev)?.delete(fn);
    },
    dispatchEvent(ev, payload = {}) {
      const set = docListeners.get(ev);
      if (!set) return;
      for (const fn of Array.from(set)) {
        fn(payload);
      }
    },
  };

  const win = {
    getComputedStyle(el) {
      return {
        display: el.style?.display || 'block',
        visibility: el.style?.visibility || 'visible',
      };
    },
  };

  return { doc, win, body, head };
}

function buildChatHeader(doc) {
  const header = doc.createElement('yt-live-chat-header-renderer');

  const primary = doc.createElement('div');
  primary.id = 'primary-content';
  const sortMenu = doc.createElement('yt-sort-filter-sub-menu-renderer');
  const sortBtn = doc.createElement('button');
  sortMenu.appendChild(sortBtn);
  const sortDropdown = doc.createElement('tp-yt-iron-dropdown');
  const sortList = doc.createElement('tp-yt-paper-listbox');
  sortList.setAttribute('role', 'listbox');
  const sortOpt = doc.createElement('a');
  sortOpt.setAttribute('role', 'option');
  sortList.appendChild(sortOpt);
  sortDropdown.appendChild(sortList);
  sortMenu.appendChild(sortDropdown);
  primary.appendChild(sortMenu);
  header.appendChild(primary);

  const overflowBtn = doc.createElement('yt-icon-button');
  overflowBtn.id = 'overflow';
  const overflowInner = doc.createElement('button');
  overflowBtn.appendChild(overflowInner);
  header.appendChild(overflowBtn);

  const closeBtn = doc.createElement('yt-icon-button');
  closeBtn.id = 'close-button';
  header.appendChild(closeBtn);

  return { header, sortBtn, sortDropdown, sortList, overflowBtn, overflowInner, closeBtn };
}

function buildPolymerPopup(doc, positionTarget) {
  const dropdown = doc.createElement('tp-yt-iron-dropdown');
  dropdown.positionTarget = positionTarget || null;
  const popup = doc.createElement('ytd-menu-popup-renderer');
  const list = doc.createElement('tp-yt-paper-listbox');
  list.id = 'items';
  list.setAttribute('role', 'listbox');

  const item1 = doc.createElement('ytd-menu-service-item-renderer');
  item1.setAttribute('role', 'option');
  const item2 = doc.createElement('ytd-menu-navigation-item-renderer');
  item2.setAttribute('role', 'option');
  list.appendChild(item1);
  list.appendChild(item2);

  popup.appendChild(list);
  dropdown.appendChild(popup);
  return { dropdown, popup, list };
}

describe('chat header three-dot menu toggle', () => {
  it('identifies only the chat header overflow trigger and excludes sort/close/message buttons', () => {
    const { doc, body } = createMockDoc();
    const { header, sortBtn, overflowBtn, overflowInner, closeBtn } = buildChatHeader(doc);
    body.appendChild(header);

    const msgRow = doc.createElement('yt-live-chat-text-message-renderer');
    const msgMenuBtn = doc.createElement('yt-icon-button');
    msgMenuBtn.id = 'menu-button';
    msgRow.appendChild(msgMenuBtn);
    body.appendChild(msgRow);

    expect(isHeaderOverflowTrigger(overflowBtn)).toBe(true);
    expect(isHeaderOverflowTrigger(overflowInner)).toBe(true);
    expect(isHeaderOverflowTrigger(sortBtn)).toBe(false);
    expect(isHeaderOverflowTrigger(closeBtn)).toBe(false);
    expect(isHeaderOverflowTrigger(msgMenuBtn)).toBe(false);
  });

  it('injects virtual chat toggle into Polymer header overflow menu and handles click/keyboard toggling', () => {
    const { doc, win, body, head } = createMockDoc();
    const { header, overflowBtn, overflowInner } = buildChatHeader(doc);
    body.appendChild(header);

    const { dropdown, list } = buildPolymerPopup(doc, overflowBtn);
    body.appendChild(dropdown);

    let virtualEnabled = true;
    const onToggle = vi.fn((next) => {
      virtualEnabled = next;
    });

    const controller = createChatHeaderMenuController({
      doc,
      win,
      getEnabled: () => virtualEnabled,
      onToggle,
    });
    controller.start();

    expect(head.querySelector(`#${CHAT_HEADER_MENU_STYLE_ID}`)).not.toBeNull();

    // Clicking the header three-dot button injects the toggle item
    doc.dispatchEvent('click', { target: overflowInner });

    const toggleEl = list.querySelector(`#${CHAT_HEADER_MENU_ITEM_ID}`);
    expect(toggleEl).not.toBeNull();
    expect(toggleEl.getAttribute('role')).toBe('menuitemcheckbox');
    expect(toggleEl.getAttribute('aria-checked')).toBe('true');

    // Clicking the injected item toggles virtual chat OFF and stops propagation
    const stopPropagation = vi.fn();
    const preventDefault = vi.fn();
    toggleEl.dispatchEvent('click', { preventDefault, stopPropagation });
    expect(onToggle).toHaveBeenCalledWith(false);
    expect(toggleEl.getAttribute('aria-checked')).toBe('false');
    expect(stopPropagation).toHaveBeenCalled();

    // Pressing Enter toggles virtual chat back ON
    toggleEl.dispatchEvent('keydown', { key: 'Enter', preventDefault, stopPropagation });
    expect(onToggle).toHaveBeenCalledWith(true);
    expect(toggleEl.getAttribute('aria-checked')).toBe('true');

    controller.destroy();
    expect(list.querySelector(`#${CHAT_HEADER_MENU_ITEM_ID}`)).toBeNull();
  });

  it('supports modern yt-sheet-view-model / yt-list-view-model menus when opened from header overflow', () => {
    const { doc, win, body } = createMockDoc();
    const { header, overflowBtn } = buildChatHeader(doc);
    body.appendChild(header);

    const sheet = doc.createElement('yt-sheet-view-model');
    const list = doc.createElement('yt-list-view-model');
    list.setAttribute('role', 'menu');
    const nativeItem = doc.createElement('yt-list-item-view-model');
    nativeItem.setAttribute('role', 'menuitem');
    list.appendChild(nativeItem);
    sheet.appendChild(list);
    body.appendChild(sheet);

    const onToggle = vi.fn();
    const controller = createChatHeaderMenuController({
      doc,
      win,
      getEnabled: () => false,
      onToggle,
    });
    controller.start();

    doc.dispatchEvent('click', { target: overflowBtn });

    const toggleEl = list.querySelector(`#${CHAT_HEADER_MENU_ITEM_ID}`);
    expect(toggleEl).not.toBeNull();
    expect(toggleEl.getAttribute('aria-checked')).toBe('false');

    toggleEl.dispatchEvent('click', { preventDefault() {}, stopPropagation() {} });
    expect(onToggle).toHaveBeenCalledWith(true);

    controller.destroy();
  });

  it('never injects into Top Chat sort dropdown or individual chat message three-dot menus', () => {
    const { doc, win, body } = createMockDoc();
    const { header, sortBtn, sortList, overflowBtn } = buildChatHeader(doc);
    body.appendChild(header);

    const msgRow = doc.createElement('yt-live-chat-text-message-renderer');
    const msgMenuBtn = doc.createElement('yt-icon-button');
    msgRow.appendChild(msgMenuBtn);
    body.appendChild(msgRow);

    // Shared dropdown initially opened for header overflow
    const { dropdown, list } = buildPolymerPopup(doc, overflowBtn);
    body.appendChild(dropdown);

    const controller = createChatHeaderMenuController({
      doc,
      win,
      getEnabled: () => true,
      onToggle: vi.fn(),
    });
    controller.start();

    // Open header overflow -> injected into shared popup, NOT into sort dropdown
    doc.dispatchEvent('click', { target: overflowBtn });
    expect(list.querySelector(`#${CHAT_HEADER_MENU_ITEM_ID}`)).not.toBeNull();
    expect(dropdown.classList.contains(CHAT_HEADER_MENU_POPUP_CLASS)).toBe(true);
    expect(sortList.querySelector(`#${CHAT_HEADER_MENU_ITEM_ID}`)).toBeNull();

    // Now YouTube reuses the same shared dropdown for a chat message's 3-dot menu
    dropdown.positionTarget = msgMenuBtn;
    doc.dispatchEvent('click', { target: msgMenuBtn });
    controller.syncOpenMenu();
    expect(list.querySelector(`#${CHAT_HEADER_MENU_ITEM_ID}`)).toBeNull();
    expect(dropdown.classList.contains(CHAT_HEADER_MENU_POPUP_CLASS)).toBe(false);

    // Clicking Top Chat sort button must never inject into sortList
    doc.dispatchEvent('click', { target: sortBtn });
    controller.syncOpenMenu();
    expect(sortList.querySelector(`#${CHAT_HEADER_MENU_ITEM_ID}`)).toBeNull();

    controller.destroy();
  });

  it('expands and clamps header overflow popup bounds so it stays inside the chat viewport', () => {
    const { doc, win, body } = createMockDoc();
    win.innerWidth = 360;
    win.innerHeight = 480;

    const { header, overflowBtn } = buildChatHeader(doc);
    body.appendChild(header);

    const { dropdown } = buildPolymerPopup(doc, overflowBtn);
    dropdown.style.left = '200px';
    dropdown.style.top = '48px';
    dropdown.getBoundingClientRect = () => ({
      left: 200,
      top: 48,
      right: 468,
      bottom: 240,
      width: 268,
      height: 192,
    });
    body.appendChild(dropdown);

    const controller = createChatHeaderMenuController({
      doc,
      win,
      getEnabled: () => true,
      onToggle: vi.fn(),
    });
    controller.start();

    doc.dispatchEvent('click', { target: overflowBtn });

    expect(dropdown.classList.contains(CHAT_HEADER_MENU_POPUP_CLASS)).toBe(true);
    // 360 - 8 (margin) - 268 (width) = 84px so right edge never clips outside iframe
    expect(dropdown.style.left).toBe('84px');
    expect(dropdown.style.right).toBe('auto');

    controller.destroy();
    expect(dropdown.classList.contains(CHAT_HEADER_MENU_POPUP_CLASS)).toBe(false);
  });

  it('includes light/dark theme, popup sizing, checked switch state, focus-visible, and reduced-motion CSS', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const css = readFileSync(resolve(dir, '../src/styles/chat-header-menu.css'), 'utf8');

    expect(css).toContain('html[dark]');
    expect(css).toContain('.ytvc-header-menu-popup');
    expect(css).toContain('min-width: min(268px, calc(100vw - 16px)) !important;');
    expect(css).toContain('max-height: calc(100vh - 56px) !important;');
    expect(css).toContain('min-height: 44px;');
    expect(css).toContain('.ytvc-header-menu-item:focus-visible');
    expect(css).toContain(".ytvc-header-menu-item[aria-checked='true']");
    expect(css).toContain('prefers-reduced-motion: reduce');
  });
});
