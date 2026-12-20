import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import {
  createAutoLikeController,
  findLikeDislikeButtons,
  findWatchMetadataRoot,
  getButtonPressedState,
  getChannelSubscriptionState,
} from '../src/player/auto-like.js';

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
  const children = [];

  const node = {
    tagName: String(tagName).toUpperCase(),
    id: '',
    hidden: false,
    disabled: false,
    textContent: '',
    isConnected: false,
    parentElement: null,
    style: { display: '', visibility: '' },
    clickCount: 0,
    onClick: null,
    get children() {
      return children;
    },
    classList: {
      add(...items) {
        items.forEach((c) => classes.add(c));
      },
      remove(...items) {
        items.forEach((c) => classes.delete(c));
      },
      contains(c) {
        return classes.has(c);
      },
    },
    setAttribute(name, value) {
      const str = String(value);
      attrs.set(name, str);
      if (name === 'id') node.id = str;
      if (name === 'hidden') node.hidden = true;
      if (name === 'disabled') node.disabled = true;
    },
    getAttribute(name) {
      if (name === 'id') return node.id || null;
      return attrs.has(name) ? attrs.get(name) : null;
    },
    hasAttribute(name) {
      if (name === 'hidden') return node.hidden || attrs.has('hidden');
      if (name === 'disabled') return node.disabled || attrs.has('disabled');
      return attrs.has(name);
    },
    removeAttribute(name) {
      attrs.delete(name);
      if (name === 'hidden') node.hidden = false;
      if (name === 'disabled') node.disabled = false;
    },
    appendChild(child) {
      if (child.parentElement) child.remove();
      child.parentElement = node;
      child.isConnected = node.isConnected;
      children.push(child);
      return child;
    },
    remove() {
      if (!node.parentElement) return;
      const idx = node.parentElement.children.indexOf(node);
      if (idx >= 0) node.parentElement.children.splice(idx, 1);
      node.parentElement = null;
      node.isConnected = false;
    },
    click() {
      node.clickCount += 1;
      if (typeof node.onClick === 'function') {
        node.onClick(node);
      }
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

function createMockWatchPage({
  videoId = 'abc12345678',
  metadataVideoId = videoId,
  layout = 'viewmodel', // 'viewmodel' | 'segmented' | 'legacy'
  subscribed = true,
  likePressed = 'false',
  dislikePressed = 'false',
  likeDisabled = false,
  hidden = false,
} = {}) {
  const root = createMockNode('DOCUMENT');
  root.isConnected = true;

  const watchHost = createMockNode('YTD-WATCH-FLEXY');
  if (videoId) watchHost.setAttribute('video-id', videoId);
  root.appendChild(watchHost);

  const metadata = createMockNode('YTD-WATCH-METADATA');
  if (metadataVideoId !== null) metadata.setAttribute('video-id', metadataVideoId);
  watchHost.appendChild(metadata);

  const owner = createMockNode('DIV');
  owner.setAttribute('id', 'owner');
  metadata.appendChild(owner);

  const subWrap = createMockNode('DIV');
  subWrap.setAttribute('id', 'subscribe-button');
  owner.appendChild(subWrap);

  const subRenderer = createMockNode('YTD-SUBSCRIBE-BUTTON-RENDERER');
  subWrap.appendChild(subRenderer);

  let subBtn = null;
  let notifHost = null;

  if (layout === 'viewmodel') {
    const vm = createMockNode('YT-SUBSCRIBE-BUTTON-VIEW-MODEL');
    subRenderer.appendChild(vm);
    if (subscribed) {
      notifHost = createMockNode('YTD-SUBSCRIPTION-NOTIFICATION-TOGGLE-BUTTON-RENDERER-NEXT');
      subBtn = createMockNode('BUTTON');
      subBtn.textContent = '登録済み';
      subBtn.setAttribute(
        'aria-label',
        '現在の設定はカスタマイズされた通知です。タップして通知設定を変更してください。',
      );
      notifHost.appendChild(subBtn);
      vm.appendChild(notifHost);
    } else {
      subBtn = createMockNode('BUTTON');
      subBtn.textContent = 'チャンネル登録';
      subBtn.setAttribute('aria-label', 'テストチャンネル をチャンネル登録');
      vm.appendChild(subBtn);
    }
  } else {
    if (subscribed) {
      subRenderer.setAttribute('subscribed', '');
    }
    const shapeWrap = createMockNode('DIV');
    shapeWrap.setAttribute('id', 'subscribe-button-shape');
    if (subscribed) shapeWrap.setAttribute('hidden', '');
    subBtn = createMockNode('BUTTON');
    subBtn.textContent = 'チャンネル登録';
    shapeWrap.appendChild(subBtn);
    subRenderer.appendChild(shapeWrap);

    notifHost = createMockNode('DIV');
    notifHost.setAttribute('id', 'notification-preference-button');
    if (!subscribed) notifHost.setAttribute('hidden', '');
    const notifBtn = createMockNode('BUTTON');
    notifBtn.textContent = '登録済み';
    notifHost.appendChild(notifBtn);
    subRenderer.appendChild(notifHost);
  }

  const actions = createMockNode('YTD-MENU-RENDERER');
  actions.setAttribute('id', 'actions');
  metadata.appendChild(actions);

  const topButtons = createMockNode('DIV');
  topButtons.setAttribute('id', 'top-level-buttons-computed');
  actions.appendChild(topButtons);

  const likeBtn = createMockNode('BUTTON');
  if (likePressed !== null) likeBtn.setAttribute('aria-pressed', likePressed);
  if (likeDisabled) likeBtn.disabled = true;
  likeBtn.onClick = (btn) => {
    const next = btn.getAttribute('aria-pressed') === 'true' ? 'false' : 'true';
    btn.setAttribute('aria-pressed', next);
  };

  const dislikeBtn = createMockNode('BUTTON');
  if (dislikePressed !== null) dislikeBtn.setAttribute('aria-pressed', dislikePressed);

  if (layout === 'viewmodel') {
    const segVm = createMockNode('SEGMENTED-LIKE-DISLIKE-BUTTON-VIEW-MODEL');
    const likeVm = createMockNode('LIKE-BUTTON-VIEW-MODEL');
    const dislikeVm = createMockNode('DISLIKE-BUTTON-VIEW-MODEL');
    likeVm.appendChild(likeBtn);
    dislikeVm.appendChild(dislikeBtn);
    segVm.appendChild(likeVm);
    segVm.appendChild(dislikeVm);
    topButtons.appendChild(segVm);
  } else if (layout === 'segmented') {
    const segRenderer = createMockNode('YTD-SEGMENTED-LIKE-DISLIKE-BUTTON-RENDERER');
    const likeHost = createMockNode('DIV');
    likeHost.setAttribute('id', 'segmented-like-button');
    likeHost.appendChild(likeBtn);
    const dislikeHost = createMockNode('DIV');
    dislikeHost.setAttribute('id', 'segmented-dislike-button');
    dislikeHost.appendChild(dislikeBtn);
    segRenderer.appendChild(likeHost);
    segRenderer.appendChild(dislikeHost);
    topButtons.appendChild(segRenderer);
  } else {
    const likeToggle = createMockNode('YTD-TOGGLE-BUTTON-RENDERER');
    likeToggle.appendChild(likeBtn);
    const dislikeToggle = createMockNode('YTD-TOGGLE-BUTTON-RENDERER');
    dislikeToggle.appendChild(dislikeBtn);
    topButtons.appendChild(likeToggle);
    topButtons.appendChild(dislikeToggle);
  }

  const doc = {
    hidden,
    querySelector: (sel) => root.querySelector(sel),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
  };

  const win = {
    getComputedStyle: (el) => ({
      display: el.style?.display || 'block',
      visibility: el.style?.visibility || 'visible',
    }),
  };

  return { root, watchHost, metadata, subWrap, subRenderer, subBtn, likeBtn, dislikeBtn, doc, win };
}

describe('auto-like DOM helpers', () => {
  it('detects subscribed state across ViewModel, Polymer attribute, Japanese unsubscribe aria-label, and JS data fallback', () => {
    const vmEnv = createMockWatchPage({ layout: 'viewmodel', subscribed: true });
    expect(getChannelSubscriptionState(vmEnv.metadata, vmEnv.win)).toBe('subscribed');

    const unsubEnv = createMockWatchPage({ layout: 'viewmodel', subscribed: false });
    expect(getChannelSubscriptionState(unsubEnv.metadata, unsubEnv.win)).toBe('unsubscribed');

    const segEnv = createMockWatchPage({ layout: 'segmented', subscribed: true });
    expect(getChannelSubscriptionState(segEnv.metadata, segEnv.win)).toBe('subscribed');

    // Japanese unsubscribe aria-label must be treated as subscribed, not unsubscribed
    const jpUnsubAriaEnv = createMockWatchPage({ layout: 'viewmodel', subscribed: false });
    jpUnsubAriaEnv.subBtn.textContent = '';
    jpUnsubAriaEnv.subBtn.setAttribute(
      'aria-label',
      'テストチャンネル のチャンネル登録を解除します。',
    );
    expect(getChannelSubscriptionState(jpUnsubAriaEnv.metadata, jpUnsubAriaEnv.win)).toBe(
      'subscribed',
    );

    // Unknown locale button text falls back to Polymer/ViewModel JS data
    const localeEnv = createMockWatchPage({ layout: 'viewmodel', subscribed: false });
    localeEnv.subBtn.textContent = 'CustomLocale';
    localeEnv.subBtn.removeAttribute('aria-label');
    localeEnv.subRenderer.data = { subscribed: true };
    expect(getChannelSubscriptionState(localeEnv.metadata, localeEnv.win)).toBe('subscribed');
  });

  it('finds Like and Dislike buttons across all layouts and ignores buttons outside metadata', () => {
    for (const layout of ['viewmodel', 'segmented', 'legacy']) {
      const env = createMockWatchPage({ layout });
      const { likeBtn, dislikeBtn } = findLikeDislikeButtons(env.metadata, env.win);
      expect(likeBtn).toBe(env.likeBtn);
      expect(dislikeBtn).toBe(env.dislikeBtn);
      expect(getButtonPressedState(likeBtn)).toBe(false);
    }

    // Comment like button placed outside ytd-watch-metadata must never be selected
    const env = createMockWatchPage({ layout: 'viewmodel' });
    env.likeBtn.remove();
    const commentSection = createMockNode('YTD-COMMENTS');
    const commentLikeVm = createMockNode('LIKE-BUTTON-VIEW-MODEL');
    const commentLikeBtn = createMockNode('BUTTON');
    commentLikeBtn.setAttribute('aria-pressed', 'false');
    commentLikeVm.appendChild(commentLikeBtn);
    commentSection.appendChild(commentLikeVm);
    env.watchHost.appendChild(commentSection);

    const meta = findWatchMetadataRoot(env.doc, 'abc12345678', env.win);
    expect(findLikeDislikeButtons(meta, env.win).likeBtn).toBeNull();
  });
});

describe('createAutoLikeController', () => {
  const savedGlobals = {};
  let observers = [];

  beforeEach(() => {
    vi.useFakeTimers();
    observers = [];
    savedGlobals.MutationObserver = globalThis.MutationObserver;
    savedGlobals.requestAnimationFrame = globalThis.requestAnimationFrame;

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

    globalThis.MutationObserver = MockMutationObserver;
    globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  });

  afterEach(() => {
    vi.useRealTimers();
    globalThis.MutationObserver = savedGlobals.MutationObserver;
    globalThis.requestAnimationFrame = savedGlobals.requestAnimationFrame;
  });

  it('auto-likes a subscribed channel video/live stream once after the stability delay', () => {
    const env = createMockWatchPage({
      videoId: 'live1234567',
      subscribed: true,
      likePressed: 'false',
    });

    const controller = createAutoLikeController({
      doc: env.doc,
      win: env.win,
      isWatchPage: () => true,
      isEnabled: () => true,
      getVideoId: () => 'live1234567',
      delayMs: 2000,
    });

    controller.sync();
    expect(env.likeBtn.clickCount).toBe(0);

    vi.advanceTimersByTime(1999);
    expect(env.likeBtn.clickCount).toBe(0);

    vi.advanceTimersByTime(1);
    expect(env.likeBtn.clickCount).toBe(1);
    expect(env.likeBtn.getAttribute('aria-pressed')).toBe('true');
    expect(controller.hasHandledVideo('live1234567')).toBe(true);

    // Even if user manually unlikes afterwards, the controller must NOT re-like the same video
    env.likeBtn.setAttribute('aria-pressed', 'false');
    controller.sync();
    vi.advanceTimersByTime(5000);
    expect(env.likeBtn.clickCount).toBe(1);

    controller.destroy();
  });

  it('does not click when already liked, already disliked, disabled, or unsubscribed', () => {
    // 1. Already liked
    const likedEnv = createMockWatchPage({ videoId: 'vidLiked001', likePressed: 'true' });
    const c1 = createAutoLikeController({
      doc: likedEnv.doc,
      win: likedEnv.win,
      getVideoId: () => 'vidLiked001',
      delayMs: 1000,
    });
    c1.sync();
    vi.advanceTimersByTime(5000);
    expect(likedEnv.likeBtn.clickCount).toBe(0);
    expect(c1.hasHandledVideo('vidLiked001')).toBe(true);
    c1.destroy();

    // 2. Already disliked
    const dislikedEnv = createMockWatchPage({
      videoId: 'vidDislike1',
      likePressed: 'false',
      dislikePressed: 'true',
    });
    const c2 = createAutoLikeController({
      doc: dislikedEnv.doc,
      win: dislikedEnv.win,
      getVideoId: () => 'vidDislike1',
      delayMs: 1000,
    });
    c2.sync();
    vi.advanceTimersByTime(5000);
    expect(dislikedEnv.likeBtn.clickCount).toBe(0);
    expect(c2.hasHandledVideo('vidDislike1')).toBe(true);
    c2.destroy();

    // 3. Unsubscribed channel
    const unsubEnv = createMockWatchPage({
      videoId: 'vidUnsub001',
      subscribed: false,
      likePressed: 'false',
    });
    const c3 = createAutoLikeController({
      doc: unsubEnv.doc,
      win: unsubEnv.win,
      getVideoId: () => 'vidUnsub001',
      delayMs: 1000,
    });
    c3.sync();
    vi.advanceTimersByTime(5000);
    expect(unsubEnv.likeBtn.clickCount).toBe(0);
    expect(c3.hasHandledVideo('vidUnsub001')).toBe(false);
    c3.destroy();

    // 4. Disabled like button
    const disabledEnv = createMockWatchPage({
      videoId: 'vidDisable1',
      subscribed: true,
      likeDisabled: true,
    });
    const c4 = createAutoLikeController({
      doc: disabledEnv.doc,
      win: disabledEnv.win,
      getVideoId: () => 'vidDisable1',
      delayMs: 1000,
    });
    c4.sync();
    vi.advanceTimersByTime(5000);
    expect(disabledEnv.likeBtn.clickCount).toBe(0);
    c4.destroy();
  });

  it('auto-likes if the user subscribes to the channel while watching', () => {
    const env = createMockWatchPage({
      videoId: 'vidSubLater',
      layout: 'segmented',
      subscribed: false,
      likePressed: 'false',
    });

    const controller = createAutoLikeController({
      doc: env.doc,
      win: env.win,
      getVideoId: () => 'vidSubLater',
      delayMs: 1000,
    });

    controller.sync();
    vi.advanceTimersByTime(3000);
    expect(env.likeBtn.clickCount).toBe(0);

    // User clicks Subscribe -> renderer gains `subscribed` attribute and hides shape button
    env.subRenderer.setAttribute('subscribed', '');
    env.subBtn.parentElement.setAttribute('hidden', '');
    const activeObserver = observers.find((o) => !o.disconnected);
    expect(activeObserver).toBeDefined();
    activeObserver.trigger([]);

    vi.advanceTimersByTime(1000);
    expect(env.likeBtn.clickCount).toBe(1);
    controller.destroy();
  });

  it('ignores stale metadata from the previous video during SPA navigation', () => {
    let currentVideoId = 'newVideo002';
    const env = createMockWatchPage({
      videoId: 'oldVideo001',
      metadataVideoId: 'oldVideo001',
      subscribed: true,
      likePressed: 'false',
    });

    const controller = createAutoLikeController({
      doc: env.doc,
      win: env.win,
      getVideoId: () => currentVideoId,
      delayMs: 1000,
    });

    controller.sync();
    vi.advanceTimersByTime(3000);
    // Must NOT click while metadata still belongs to oldVideo001
    expect(env.likeBtn.clickCount).toBe(0);

    // Now SPA finishes updating metadata to newVideo002 (still subscribed)
    env.watchHost.setAttribute('video-id', 'newVideo002');
    env.metadata.setAttribute('video-id', 'newVideo002');
    controller.sync();

    vi.advanceTimersByTime(1000);
    expect(env.likeBtn.clickCount).toBe(1);
    expect(controller.hasHandledVideo('newVideo002')).toBe(true);
    controller.destroy();
  });

  it('waits until a background tab becomes visible and respects setting toggles & navigation cancels', () => {
    let enabled = true;
    const env = createMockWatchPage({
      videoId: 'bgTabVid001',
      subscribed: true,
      likePressed: 'false',
      hidden: true,
    });

    const controller = createAutoLikeController({
      doc: env.doc,
      win: env.win,
      isEnabled: () => enabled,
      getVideoId: () => 'bgTabVid001',
      delayMs: 1500,
    });

    controller.sync();
    vi.advanceTimersByTime(5000);
    expect(env.likeBtn.clickCount).toBe(0);

    // Tab becomes visible -> delay starts
    env.doc.hidden = false;
    controller.sync();
    vi.advanceTimersByTime(1000);
    expect(env.likeBtn.clickCount).toBe(0);

    // Disable setting before delay finishes -> cancels pending like
    enabled = false;
    controller.sync();
    vi.advanceTimersByTime(2000);
    expect(env.likeBtn.clickCount).toBe(0);

    // Re-enable setting -> starts fresh and succeeds
    enabled = true;
    controller.sync();
    vi.advanceTimersByTime(1500);
    expect(env.likeBtn.clickCount).toBe(1);

    controller.destroy();
  });

  it('cancels pending like when yt-navigate-start triggers stopForNavigation', () => {
    const env = createMockWatchPage({
      videoId: 'quickSkip01',
      subscribed: true,
      likePressed: 'false',
    });

    const controller = createAutoLikeController({
      doc: env.doc,
      win: env.win,
      getVideoId: () => 'quickSkip01',
      delayMs: 2000,
    });

    controller.sync();
    vi.advanceTimersByTime(1000);
    controller.stopForNavigation();
    vi.advanceTimersByTime(5000);
    expect(env.likeBtn.clickCount).toBe(0);
    expect(controller.hasHandledVideo('quickSkip01')).toBe(false);
    controller.destroy();
  });
});
