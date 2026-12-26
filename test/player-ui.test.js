import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import {
  createPlayerUIController,
  findMainSettingsPanel,
  isNativeMainSettingsPanel,
  isNativeSubPanel,
} from '../src/player/player-ui.js';
import { DEFAULT_SETTINGS } from '../src/shared/constants.js';
import { bindEmbedAutoHide } from '../src/player/embed-auto-hide.js';
import { createSettingsPanelController } from '../src/player/settings-panel.js';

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
  const customProps = new Map();

  let styleHeight = '';
  let styleWidth = '';
  let styleDisplay = '';
  let styleVisibility = '';

  const style = {
    get display() {
      return styleDisplay;
    },
    set display(v) {
      styleDisplay = String(v ?? '');
    },
    get visibility() {
      return styleVisibility;
    },
    set visibility(v) {
      styleVisibility = String(v ?? '');
    },
    get width() {
      return styleWidth;
    },
    set width(v) {
      styleWidth = String(v ?? '');
    },
    get height() {
      return styleHeight;
    },
    set height(v) {
      styleHeight = String(v ?? '');
    },
    paddingTop: '8px',
    paddingBottom: '8px',
    setProperty(name, value) {
      customProps.set(name, String(value));
    },
    removeProperty(name) {
      customProps.delete(name);
    },
    getPropertyValue(name) {
      return customProps.get(name) || '';
    },
  };

  function setConnectedTree(target, flag) {
    target.isConnected = flag;
    for (const child of target.children) {
      setConnectedTree(child, flag);
    }
  }

  const node = {
    nodeType: 1,
    dataset: {},
    tagName: String(tagName).toUpperCase(),
    id: '',
    type: '',
    hidden: false,
    textContent: '',
    isConnected: false,
    parentElement: null,
    offsetHeight: 40,
    style,
    get clientHeight() {
      const parsed = parseFloat(styleHeight);
      return Number.isFinite(parsed) ? parsed : 0;
    },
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
    get firstElementChild() {
      return children[0] || null;
    },
    get lastElementChild() {
      return children[children.length - 1] || null;
    },
    classList: {
      add(...items) {
        items.forEach((c) => classes.add(c));
      },
      remove(...items) {
        items.forEach((c) => classes.delete(c));
      },
      toggle(c, force) {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
          return classes.has(c);
        }
        if (force) classes.add(c);
        else classes.delete(c);
        return Boolean(force);
      },
      contains(c) {
        return classes.has(c);
      },
    },
    setAttribute(name, value) {
      const str = String(value);
      attrs.set(name, str);
      if (name === 'id') node.id = str;
      if (name === 'class') node.className = str;
      if (name === 'hidden') node.hidden = true;
    },
    getAttribute(name) {
      if (name === 'id') return node.id || null;
      return attrs.has(name) ? attrs.get(name) : null;
    },
    hasAttribute(name) {
      if (name === 'hidden') return node.hidden || attrs.has('hidden');
      return attrs.has(name);
    },
    removeAttribute(name) {
      attrs.delete(name);
      if (name === 'hidden') node.hidden = false;
    },
    appendChild(child) {
      if (typeof child === 'string' || child.nodeType === 3) {
        node.textContent += child.textContent || String(child);
        return child;
      }
      if (child.parentElement) {
        child.remove();
      }
      child.parentElement = node;
      children.push(child);
      if (node.isConnected) setConnectedTree(child, true);
      return child;
    },
    remove() {
      if (!node.parentElement) return;
      const siblings = node.parentElement.children;
      const idx = siblings.indexOf(node);
      if (idx !== -1) siblings.splice(idx, 1);
      node.parentElement = null;
      setConnectedTree(node, false);
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event) {
      const set = listeners.get(event.type);
      if (!set) return;
      for (const fn of set) fn(event);
    },
    querySelectorAll(selector) {
      const results = [];
      const walk = (curr) => {
        for (const child of curr.children) {
          if (matchesSelector(child, selector)) results.push(child);
          walk(child);
        }
      };
      walk(node);
      return results;
    },
    querySelector(selector) {
      return node.querySelectorAll(selector)[0] || null;
    },
  };

  return node;
}

function createMenuItem({ role = 'menuitem', label = 'Item', height = 40 } = {}) {
  const item = createMockNode('DIV');
  item.className = 'ytp-menuitem';
  item.setAttribute('role', role);
  item.offsetHeight = height;
  item.textContent = label;
  return item;
}

function createMainPanel(itemLabels = ['安定した音量', '再生速度', '字幕', '画質']) {
  const panel = createMockNode('DIV');
  panel.className = 'ytp-panel';
  panel.style.width = '251px';
  panel.style.height = `${itemLabels.length * 40 + 16}px`;

  const panelMenu = createMockNode('DIV');
  panelMenu.className = 'ytp-panel-menu';
  panelMenu.setAttribute('role', 'menu');
  for (const label of itemLabels) {
    panelMenu.appendChild(createMenuItem({ label }));
  }
  panel.appendChild(panelMenu);
  return { panel, panelMenu };
}

function createQualitySubPanel(qualities = ['1080p60 HD', '720p60 HD', '480p', '360p', '自動']) {
  const panel = createMockNode('DIV');
  panel.className = 'ytp-panel ytp-quality-menu';
  panel.style.width = '251px';
  panel.style.height = `${qualities.length * 40 + 56}px`;

  const header = createMockNode('DIV');
  header.className = 'ytp-panel-header';
  const backBtn = createMockNode('BUTTON');
  backBtn.className = 'ytp-button ytp-panel-back-button';
  backBtn.textContent = '画質';
  header.appendChild(backBtn);

  const panelMenu = createMockNode('DIV');
  panelMenu.className = 'ytp-panel-menu';
  panelMenu.setAttribute('role', 'menu');
  for (const q of qualities) {
    panelMenu.appendChild(createMenuItem({ role: 'menuitemradio', label: q }));
  }

  panel.appendChild(header);
  panel.appendChild(panelMenu);
  return { panel, panelMenu };
}

describe('player-ui gear settings menu integration', () => {
  const savedGlobals = {};
  let observers = [];
  let rafQueue = [];

  beforeEach(() => {
    observers = [];
    rafQueue = [];

    savedGlobals.document = globalThis.document;
    savedGlobals.window = globalThis.window;
    savedGlobals.MutationObserver = globalThis.MutationObserver;
    savedGlobals.requestAnimationFrame = globalThis.requestAnimationFrame;

    const rootDoc = createMockNode('DOCUMENT');
    rootDoc.isConnected = true;

    const mockDoc = {
      createElement: (tag) => createMockNode(tag),
      createElementNS: (_ns, tag) => createMockNode(tag),
      createTextNode: (text) => ({ nodeType: 3, textContent: String(text) }),
      getElementById: (id) => rootDoc.querySelector(`#${id}`),
      querySelector: (sel) => rootDoc.querySelector(sel),
      querySelectorAll: (sel) => rootDoc.querySelectorAll(sel),
      rootDoc,
    };

    const mockWin = {
      getComputedStyle: (el) => ({
        display: el.style?.display || 'block',
        visibility: el.style?.visibility || 'visible',
        paddingTop: el.style?.paddingTop || '8px',
        paddingBottom: el.style?.paddingBottom || '8px',
      }),
    };

    class MockMutationObserver {
      constructor(cb) {
        this.cb = cb;
        this.target = null;
        this.disconnected = false;
        observers.push(this);
      }
      observe(target) {
        this.target = target;
      }
      disconnect() {
        this.disconnected = true;
      }
      trigger(records = []) {
        if (!this.disconnected) this.cb(records);
      }
    }

    globalThis.document = mockDoc;
    globalThis.window = mockWin;
    globalThis.MutationObserver = MockMutationObserver;
    globalThis.requestAnimationFrame = (cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    };
  });

  afterEach(() => {
    globalThis.document = savedGlobals.document;
    globalThis.window = savedGlobals.window;
    globalThis.MutationObserver = savedGlobals.MutationObserver;
    globalThis.requestAnimationFrame = savedGlobals.requestAnimationFrame;
  });

  function flushRaf() {
    const batch = rafQueue.splice(0, rafQueue.length);
    for (const cb of batch) cb();
  }

  function buildPlayerWithSettingsMenu() {
    const player = createMockNode('DIV');
    player.id = 'movie_player';
    globalThis.document.rootDoc.appendChild(player);

    const gearBtn = createMockNode('BUTTON');
    gearBtn.className = 'ytp-button ytp-settings-button';
    gearBtn.setAttribute('aria-controls', 'ytp-id-18');
    player.appendChild(gearBtn);

    const menu = createMockNode('DIV');
    menu.id = 'ytp-id-18';
    menu.className = 'ytp-popup ytp-settings-menu';
    menu.style.width = '251px';
    menu.style.height = '176px';
    player.appendChild(menu);

    const { panel: mainPanel, panelMenu: mainPanelMenu } = createMainPanel();
    menu.appendChild(mainPanel);

    const syncSettingsPanelUI = vi.fn();
    const customPanel = createMockNode('DIV');
    customPanel.className = 'ytp-panel ytfc-settings-panel';
    customPanel.setAttribute('hidden', '');

    const ui = createPlayerUIController({
      isEmbed: false,
      getSettings: () => DEFAULT_SETTINGS,
      getPlayerEl: () => player,
      getPlayerHeight: () => 720,
      updateSettings: vi.fn(),
      settingsPanel: {
        buildCustomSettingsPanel: vi.fn(() => customPanel),
        syncSettingsPanelUI,
      },
    });

    return { player, menu, mainPanel, mainPanelMenu, customPanel, syncSettingsPanelUI, ui };
  }

  it('hides after three idle seconds or immediately on leaving the embed', () => {
    vi.useFakeTimers();
    const root = Object.assign(new EventTarget(), { classList: createMockNode().classList });
    globalThis.document = Object.assign(new EventTarget(), {
      documentElement: root,
      querySelector: () => null,
    });
    const video = new EventTarget();
    const hidden = () => root.classList.contains('ytfc-controls-idle');
    const detach = bindEmbedAutoHide(video);
    try {
      document.dispatchEvent(new Event('mousemove'));
      vi.advanceTimersByTime(2000);
      document.dispatchEvent(new Event('mousemove'));
      vi.advanceTimersByTime(2999);
      expect(hidden()).toBe(false);
      vi.advanceTimersByTime(1);
      expect(hidden()).toBe(true);
      document.dispatchEvent(new Event('mousemove'));
      expect(hidden()).toBe(false);
      root.dispatchEvent(new Event('mouseleave'));
      expect(hidden()).toBe(true);
      root.dispatchEvent(new Event('mouseenter'));
      expect(hidden()).toBe(false);
      video.paused = true;
      video.dispatchEvent(new Event('pause'));
      root.dispatchEvent(new Event('mouseleave'));
      expect(hidden()).toBe(false);
      video.paused = false;
      document.dispatchEvent(new Event('mousemove'));
      detach();
      vi.advanceTimersByTime(3000);
      root.dispatchEvent(new Event('mouseleave'));
      expect(hidden()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets Holodex embeds toggle dimming and auto-hide without exposing watch-page settings', () => {
    const updateSettings = vi.fn();
    const panel = createSettingsPanelController({
      isEmbed: true,
      getSettings: () => DEFAULT_SETTINGS,
      getComputedFontSizePx: () => 24,
      updateSettings,
    }).buildCustomSettingsPanel();
    const tab = panel.querySelectorAll('[role="tab"]').find((btn) => btn.textContent === '表示');
    expect(tab.hasAttribute('hidden')).toBe(false);
    tab.dispatchEvent({ type: 'click', stopPropagation() {} });
    const pane = panel.querySelectorAll('[role="tabpanel"]').find((item) => !item.hidden);
    expect(pane.querySelectorAll('[role="switch"]')).toHaveLength(2);
    pane.querySelector('[aria-label="操作バーの非表示をYouTubeに合わせる"]').dispatchEvent({
      type: 'click',
      stopPropagation() {},
    });
    expect(updateSettings).toHaveBeenCalledWith({ holodexAutoHide: true }, { refreshPanel: true });
    pane.querySelector('[aria-label="ホバー時の暗転を無効化"]').dispatchEvent({
      type: 'click',
      stopPropagation() {},
    });
    expect(updateSettings).toHaveBeenCalledWith(
      { disableHoverDimming: true },
      { refreshPanel: true },
    );
  });

  it('strictly distinguishes main panel from Quality / Speed sub-panels', () => {
    const menu = createMockNode('DIV');
    const { panel: mainPanel } = createMainPanel();
    const { panel: qualityPanel } = createQualitySubPanel();
    const radioOnlyPanel = createMockNode('DIV');
    radioOnlyPanel.className = 'ytp-panel';
    const radioMenu = createMockNode('DIV');
    radioMenu.className = 'ytp-panel-menu';
    radioMenu.appendChild(createMenuItem({ role: 'menuitemradio', label: '1.5x' }));
    radioOnlyPanel.appendChild(radioMenu);

    expect(isNativeMainSettingsPanel(mainPanel)).toBe(true);
    expect(isNativeSubPanel(mainPanel)).toBe(false);

    expect(isNativeSubPanel(qualityPanel)).toBe(true);
    expect(isNativeMainSettingsPanel(qualityPanel)).toBe(false);

    expect(isNativeSubPanel(radioOnlyPanel)).toBe(true);
    expect(isNativeMainSettingsPanel(radioOnlyPanel)).toBe(false);

    // When ONLY the Quality sub-panel is in the menu, findMainSettingsPanel MUST return null
    menu.appendChild(qualityPanel);
    expect(findMainSettingsPanel(menu, globalThis.window)).toBeNull();

    // When Main panel is present alongside Quality sub-panel, it returns only the Main panel
    menu.appendChild(mainPanel);
    expect(findMainSettingsPanel(menu, globalThis.window)).toBe(mainPanel);
  });

  it('does not inject into Quality sub-panel or corrupt menu height/panels during resolution change', () => {
    const { menu, mainPanel, mainPanelMenu, customPanel, ui } = buildPlayerWithSettingsMenu();

    // 1. User opens gear menu -> item is injected into main panel and menu expands for +40px item
    ui.ensureGearMenuIntegration();
    expect(mainPanelMenu.querySelectorAll('.ytfc-menu-item')).toHaveLength(1);
    expect(menu.style.height).toBe('216px');
    expect(mainPanel.style.height).toBe('216px');
    // Custom panel MUST NOT be mounted in .ytp-settings-menu while closed
    expect(menu.querySelector('.ytfc-settings-panel')).toBeNull();
    expect(customPanel.isConnected).toBe(false);

    const menuObserver = observers.find((o) => o.target === menu);
    expect(menuObserver).toBeDefined();

    // 2. User clicks Quality -> YouTube slides in Quality sub-panel while main panel animates out
    const { panel: qualityPanel, panelMenu: qualityMenu } = createQualitySubPanel();
    menu.classList.add('ytp-panel-animate-forward');
    menu.style.height = '256px';
    menu.appendChild(qualityPanel);
    menuObserver.trigger([{ target: menu }]);
    flushRaf();
    // Height must not be overwritten back to main panel height during transition
    expect(menu.style.height).toBe('256px');

    // 3. Transition finishes -> YouTube removes mainPanel, leaving ONLY Quality sub-panel
    mainPanel.remove();
    menu.classList.remove('ytp-panel-animate-forward');
    menuObserver.trigger([{ target: menu }]);
    flushRaf();

    // Delayed retry from gear-button click handler must also be safe while Quality sub-panel is open
    ui.ensureGearMenuIntegration();

    expect(qualityMenu.querySelector('.ytfc-menu-item')).toBeNull();
    expect(menu.querySelector('.ytfc-settings-panel')).toBeNull();
    expect(menu.style.height).toBe('256px');
    expect(menu.children).toEqual([qualityPanel]);

    // 4. User selects 1080p60 -> YouTube closes settings menu & resets back to main panel
    menu.style.display = 'none';
    menuObserver.trigger([{ target: menu }]);
    qualityPanel.remove();

    // Reopen gear menu: YouTube resets menu.style.height to native 176px while mainPanel still has 216px
    menu.appendChild(mainPanel);
    menu.style.height = '176px';
    menu.style.display = '';
    menuObserver.trigger([{ target: menu }]);
    flushRaf();

    // Menu must expand cleanly to 216px instead of staying clipped at 176px!
    expect(mainPanelMenu.querySelectorAll('.ytfc-menu-item')).toHaveLength(1);
    expect(mainPanelMenu.lastElementChild.classList.contains('ytfc-menu-item')).toBe(true);
    expect(menu.style.height).toBe('216px');
    expect(mainPanel.style.height).toBe('216px');
  });

  it('removes stray injected item if YouTube recycles the same panel node into a sub-panel', () => {
    const { menu, mainPanel, mainPanelMenu, ui } = buildPlayerWithSettingsMenu();
    ui.ensureGearMenuIntegration();
    expect(mainPanelMenu.querySelectorAll('.ytfc-menu-item')).toHaveLength(1);

    const menuObserver = observers.find((o) => o.target === menu);

    // Simulate YouTube mutating the same .ytp-panel node in-place into the Quality sub-panel
    const header = createMockNode('DIV');
    header.className = 'ytp-panel-header';
    mainPanel.appendChild(header);
    mainPanelMenu.appendChild(createMenuItem({ role: 'menuitemradio', label: '1080p60' }));

    menuObserver.trigger([{ target: mainPanel }]);
    flushRaf();

    expect(mainPanelMenu.querySelector('.ytfc-menu-item')).toBeNull();
  });

  it('mounts custom panel only while open and restores menu dimensions & detached panels on close', () => {
    const { menu, mainPanel, mainPanelMenu, customPanel, ui } = buildPlayerWithSettingsMenu();
    ui.ensureGearMenuIntegration();

    const item = mainPanelMenu.querySelector('.ytfc-menu-item');
    expect(item).not.toBeNull();

    // Open custom panel
    item.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} });
    expect(menu.classList.contains('ytfc-custom-open')).toBe(true);
    expect(menu.style.width).toBe('316px');
    expect(mainPanel.style.display).toBe('none');
    expect(customPanel.parentElement).toBe(menu);
    expect(customPanel.hidden).toBe(false);

    // Simulate YouTube closing the menu externally AND detaching mainPanel before observer runs
    mainPanel.remove();
    menu.style.display = 'none';
    const menuObserver = observers.find((o) => o.target === menu);
    menuObserver.trigger([{ target: menu }]);

    // Custom panel must be unmounted, inline styles restored, and detached mainPanel unhidden!
    expect(customPanel.parentElement).toBeNull();
    expect(customPanel.hidden).toBe(true);
    expect(menu.classList.contains('ytfc-custom-open')).toBe(false);
    expect(menu.style.width).toBe('251px');
    expect(menu.style.height).toBe('216px');
    expect(mainPanel.style.display).toBe('');
  });
});
