// ---------------------------------------------------------------------------
// Virtual-Scroll Live Chat Engine (Zero-Leak Ring Buffer + Pooled DOM Rows)
// ---------------------------------------------------------------------------
// Renders at most ~20–35 visible DOM nodes regardless of chat velocity or history
// length, eliminates Polymer per-message allocations, and forwards messages directly
// to Flow Chat with zero DOM re-parsing.

import {
  nativeCancelRAF,
  nativeClearTimeout,
  nativeRAF,
  nativeSetTimeout,
} from '../optimizer/page-env.js';
import { VIRTUAL_CHAT_MAX_HISTORY } from '../shared/constants.js';
import { computeFontFamily } from '../shared/settings.js';
import virtualChatCss from '../styles/virtual-chat.css?raw';

const VIRTUAL_CHAT_STYLE_ID = 'ytvc-styles';
const OVERSCAN_PX = 240;
const BOTTOM_CLAMP_TOLERANCE_PX = 3;
const REENGAGE_BOTTOM_THRESHOLD_PX = 10;
const RESIZE_SCROLL_GRACE_MS = 300;
const FLOOD_THROTTLE_THRESHOLD = 18;
const FLOOD_BATCH_MS = 64;
const MAX_REPLAY_QUEUE = 4000;

// ---------------------------------------------------------------------------
// Pure Virtual Scroll Geometry & Ring Buffer Model (100% unit-testable)
// ---------------------------------------------------------------------------

export function createVirtualScrollModel({
  maxHistory = VIRTUAL_CHAT_MAX_HISTORY,
  overscanPx = OVERSCAN_PX,
} = {}) {
  let nextUid = 1;
  const items = [];
  const idToUid = new Map();
  let offsets = [0]; // length === items.length + 1
  let dirtyOffsetFrom = 0;

  function ensureOffsets() {
    if (dirtyOffsetFrom > items.length) return;
    if (offsets.length !== items.length + 1) {
      offsets.length = items.length + 1;
    }
    if (dirtyOffsetFrom === 0) {
      offsets[0] = 0;
    }
    for (let i = dirtyOffsetFrom; i < items.length; i++) {
      offsets[i + 1] = offsets[i] + items[i].estHeight;
    }
    dirtyOffsetFrom = items.length + 1;
  }

  function appendItems(newItems) {
    if (!Array.isArray(newItems) || newItems.length === 0) {
      return { added: [], evictedHeight: 0 };
    }

    const added = [];
    const appendStartIdx = items.length;

    for (let i = 0; i < newItems.length; i++) {
      const raw = newItems[i];
      if (!raw) continue;
      if (raw.id && idToUid.has(raw.id)) continue;

      const uid = nextUid++;
      const entry = Object.assign({}, raw, {
        uid,
        estHeight: Number.isFinite(raw.estHeight) && raw.estHeight > 12 ? raw.estHeight : 32,
        measured: false,
        deleted: Boolean(raw.deleted),
      });
      items.push(entry);
      if (entry.id) {
        idToUid.set(entry.id, uid);
      }
      added.push(entry);
    }

    if (added.length === 0) {
      return { added, evictedHeight: 0 };
    }

    if (dirtyOffsetFrom > appendStartIdx) {
      dirtyOffsetFrom = appendStartIdx;
    }

    let evictedHeight = 0;
    if (items.length > maxHistory) {
      const overflow = items.length - maxHistory;
      for (let i = 0; i < overflow; i++) {
        const evicted = items[i];
        evictedHeight += evicted.estHeight;
        if (evicted.id && idToUid.get(evicted.id) === evicted.uid) {
          idToUid.delete(evicted.id);
        }
      }
      items.splice(0, overflow);
      dirtyOffsetFrom = 0;
    }

    ensureOffsets();
    return { added, evictedHeight };
  }

  function setItemHeight(index, measuredHeight) {
    if (index < 0 || index >= items.length) return false;
    const h = Math.max(20, Math.round(measuredHeight));
    const item = items[index];
    item.measured = true;
    if (item.estHeight === h) return false;
    item.estHeight = h;
    if (dirtyOffsetFrom > index) {
      dirtyOffsetFrom = index;
    }
    return true;
  }

  function getTotalHeight() {
    ensureOffsets();
    return offsets[items.length] || 0;
  }

  function getItemOffset(index) {
    ensureOffsets();
    return offsets[index] || 0;
  }

  /**
   * Binary searches cumulative offsets to find `[startIndex, endIndex]` (inclusive)
   * covering `[scrollTop - overscanPx, scrollTop + viewportHeight + overscanPx]`.
   */
  function getVisibleRange(scrollTop, viewportHeight) {
    const count = items.length;
    if (count === 0) return { start: 0, end: -1 };
    ensureOffsets();

    const minTop = Math.max(0, scrollTop - overscanPx);
    const maxBottom = Math.max(0, scrollTop + Math.max(0, viewportHeight) + overscanPx);

    // Lower bound: first index where offsets[i + 1] > minTop
    let lo = 0;
    let hi = count - 1;
    let start = count - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (offsets[mid + 1] > minTop) {
        start = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }

    // Upper bound: last index where offsets[i] < maxBottom
    lo = start;
    hi = count - 1;
    let end = start;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (offsets[mid] < maxBottom) {
        end = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    return { start, end };
  }

  function markDeletedById(targetId) {
    if (!targetId) return false;
    let changed = false;
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].id === targetId && !items[i].deleted) {
        items[i].deleted = true;
        items[i].measured = false;
        changed = true;
        break;
      }
    }
    return changed;
  }

  function markDeletedByAuthor(channelId) {
    if (!channelId) return false;
    let changed = false;
    for (let i = 0; i < items.length; i++) {
      if (items[i].authorExternalChannelId === channelId && !items[i].deleted) {
        items[i].deleted = true;
        items[i].measured = false;
        changed = true;
      }
    }
    return changed;
  }

  function replaceById(targetId, replacement) {
    if (!targetId || !replacement) return false;
    for (let i = items.length - 1; i >= 0; i--) {
      if (items[i].id === targetId) {
        const oldUid = items[i].uid;
        items[i] = Object.assign({}, replacement, {
          uid: oldUid,
          estHeight: items[i].estHeight,
          measured: false,
          deleted: false,
        });
        return true;
      }
    }
    return false;
  }

  function clear() {
    items.length = 0;
    idToUid.clear();
    offsets = [0];
    dirtyOffsetFrom = 0;
  }

  return {
    items,
    appendItems,
    setItemHeight,
    ensureOffsets,
    getTotalHeight,
    getItemOffset,
    getVisibleRange,
    markDeletedById,
    markDeletedByAuthor,
    replaceById,
    clear,
  };
}

// ---------------------------------------------------------------------------
// DOM Row Population (Trusted-Types Safe, Pooled Nodes)
// ---------------------------------------------------------------------------

function appendRunsToContainer(doc, container, runs) {
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (r.t === 'text') {
      container.appendChild(doc.createTextNode(r.v));
    } else if (r.t === 'emoji' && r.src) {
      const img = doc.createElement('img');
      img.className = 'ytvc-emoji';
      img.src = r.src;
      img.alt = r.alt || '';
      img.decoding = 'async';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
      container.appendChild(img);
    }
  }
}

function appendBadgesToContainer(doc, container, badges) {
  if (!Array.isArray(badges) || badges.length === 0) return;
  for (let i = 0; i < badges.length; i++) {
    const b = badges[i];
    if (b.type === 'img' && b.src) {
      const img = doc.createElement('img');
      img.className = 'ytvc-badge-icon';
      img.src = b.src;
      img.alt = b.label || '';
      img.title = b.label || '';
      img.decoding = 'async';
      img.referrerPolicy = 'no-referrer';
      container.appendChild(img);
    } else if (b.type === 'icon' && b.iconType === 'MODERATOR') {
      const tag = doc.createElement('span');
      tag.className = 'ytvc-badge-tag';
      tag.textContent = 'MOD';
      tag.title = b.label || 'Moderator';
      container.appendChild(tag);
    }
  }
}

function populateRowElement(doc, rowEl, item) {
  rowEl.textContent = '';

  if (item.deleted) {
    const wrap = doc.createElement('div');
    wrap.className = 'ytvc-normal ytvc-deleted';
    wrap.textContent = '[削除されたメッセージ]';
    rowEl.appendChild(wrap);
    return;
  }

  // Highlight cards: Super Chat / Super Sticker / Membership
  if (item.kind === 'superchat' || item.kind === 'supersticker' || item.kind === 'membership') {
    const card = doc.createElement('div');
    card.className = 'ytvc-card';

    const header = doc.createElement('div');
    header.className = 'ytvc-card-header';
    header.style.backgroundColor = item.headerColor || '#1e88e5';
    header.style.color = item.headerTextColor || '#ffffff';

    if (item.authorPhoto) {
      const avatar = doc.createElement('img');
      avatar.className = 'ytvc-avatar';
      avatar.src = item.authorPhoto;
      avatar.alt = '';
      avatar.decoding = 'async';
      avatar.loading = 'lazy';
      avatar.referrerPolicy = 'no-referrer';
      header.appendChild(avatar);
    }

    const meta = doc.createElement('div');
    meta.className = 'ytvc-card-meta';
    if (item.authorName) {
      const authorEl = doc.createElement('span');
      authorEl.className = 'ytvc-card-author';
      authorEl.textContent = item.authorName;
      meta.appendChild(authorEl);
    }
    const primaryLine = doc.createElement('span');
    primaryLine.className = 'ytvc-card-amount';
    primaryLine.textContent =
      item.kind === 'membership' ? item.badgeText || 'メンバーシップ' : item.amount || '';
    meta.appendChild(primaryLine);
    header.appendChild(meta);

    if (item.kind === 'supersticker' && item.stickerUrl) {
      const sticker = doc.createElement('img');
      sticker.className = 'ytvc-sticker-img';
      sticker.src = item.stickerUrl;
      sticker.alt = item.amount || 'Super Sticker';
      sticker.decoding = 'async';
      sticker.referrerPolicy = 'no-referrer';
      header.appendChild(sticker);
    }

    card.appendChild(header);

    if (item.runs && item.runs.length > 0) {
      const body = doc.createElement('div');
      body.className = 'ytvc-card-body';
      body.style.backgroundColor = item.bodyColor || item.headerColor || '#1e88e5';
      body.style.color = item.bodyTextColor || '#ffffff';
      appendRunsToContainer(doc, body, item.runs);
      card.appendChild(body);
    }

    rowEl.appendChild(card);
    return;
  }

  // Standard message row
  const wrap = doc.createElement('div');
  wrap.className = 'ytvc-normal';

  if (item.authorPhoto) {
    const avatar = doc.createElement('img');
    avatar.className = 'ytvc-avatar';
    avatar.src = item.authorPhoto;
    avatar.alt = '';
    avatar.decoding = 'async';
    avatar.loading = 'lazy';
    avatar.referrerPolicy = 'no-referrer';
    wrap.appendChild(avatar);
  }

  const content = doc.createElement('div');
  content.className = 'ytvc-content';

  const meta = doc.createElement('span');
  meta.className = 'ytvc-meta';

  if (item.timestampText) {
    const timeEl = doc.createElement('span');
    timeEl.className = 'ytvc-time';
    timeEl.textContent = item.timestampText;
    meta.appendChild(timeEl);
  }

  appendBadgesToContainer(doc, meta, item.badges);

  if (item.authorName) {
    const authorEl = doc.createElement('span');
    authorEl.className = item.authorType
      ? `ytvc-author ytvc-author-${item.authorType}`
      : 'ytvc-author';
    authorEl.textContent = item.authorName;
    meta.appendChild(authorEl);
  }

  content.appendChild(meta);

  const msgEl = doc.createElement('span');
  msgEl.className = 'ytvc-msg';
  appendRunsToContainer(doc, msgEl, item.runs || []);
  content.appendChild(msgEl);

  wrap.appendChild(content);
  rowEl.appendChild(wrap);
}

// ---------------------------------------------------------------------------
// Virtual Chat Controller (Mount, Pooling, Batched rAF Render & Replay Clock)
// ---------------------------------------------------------------------------

export function createVirtualChatController({
  doc = document,
  designSettings = null,
  onFlowMessages = null,
} = {}) {
  const model = createVirtualScrollModel();

  let rootEl = null;
  let viewportEl = null;
  let spacerEl = null;
  let scrollBtnEl = null;
  let resizeObserver = null;
  let mountObserver = null;
  let mountObserverMode = 'none'; // 'none' | 'shallow' | 'bootstrap'
  let mountedHostEl = null;

  let viewportHeight = 480;
  let viewportWidth = 0;
  let lastScrollClientHeight = 0;
  let lastViewportResizeAt = 0;
  let wasHiddenBySize = false;
  let autoScroll = true;
  let needsBottomSnap = true;
  let lastScrollTop = 0;
  let isMounted = false;
  function normalizeDesign(raw) {
    return {
      fontFamily: computeFontFamily({
        fontPreset: raw?.chatFontPreset || 'gothic',
        customFont: raw?.chatCustomFont || '',
      }),
      hideAvatars: Boolean(raw?.optHideChatAvatars),
      avatarSize: Number(raw?.chatAvatarSize) || 24,
      twoLine: Boolean(raw?.chatTwoLine),
      showTime: Boolean(raw?.chatShowTime),
      showAuthor: raw?.chatShowAuthor !== false,
      timeFontSize: Number(raw?.chatTimeFontSize) || 11,
      authorFontSize: Number(raw?.chatAuthorFontSize) || 13,
      messageFontSize: Number(raw?.chatMessageFontSize) || 13,
      rowPaddingY: Number.isFinite(Number(raw?.chatRowPaddingY)) ? Number(raw.chatRowPaddingY) : 3,
      rowPaddingX: Number.isFinite(Number(raw?.chatRowPaddingX)) ? Number(raw.chatRowPaddingX) : 10,
      avatarGap: Number.isFinite(Number(raw?.chatAvatarGap)) ? Number(raw.chatAvatarGap) : 6,
      lineHeight: Number.isFinite(Number(raw?.chatLineHeight)) ? Number(raw.chatLineHeight) : 1.25,
    };
  }

  let design = normalizeDesign(designSettings);

  // Active DOM rows keyed by stable item.uid -> { el, version, y }
  const activeRows = new Map();
  const rowPool = [];

  // Incoming live message batch buffer (coalesced per frame / flood-throttled)
  let pendingAdds = [];
  let pendingRender = false;
  let renderRafId = 0;
  let floodTimerId = null;

  // Replay queue & synced video playback clock (for /live_chat_replay)
  let replayQueue = [];
  let replayCursor = 0;
  const replaySeenIds = new Set();
  const flowSeenIds = new Set();
  let replayTickTimerId = null;
  let replayFallbackClockTimerId = null;
  let hasPlaybackSync = false;
  let clockBaseVideoMs = 0;
  let clockBasePerfMs = 0;
  let clockRate = 1;
  let clockPaused = false;
  let lastFlowSentAt = 0;

  function ensureStyleInjected() {
    if (!doc.documentElement || doc.getElementById(VIRTUAL_CHAT_STYLE_ID)) return;
    const styleEl = doc.createElement('style');
    styleEl.id = VIRTUAL_CHAT_STYLE_ID;
    styleEl.textContent = virtualChatCss;
    (doc.head || doc.documentElement).appendChild(styleEl);
  }

  function acquireRowEl() {
    if (rowPool.length > 0) {
      return rowPool.pop();
    }
    const row = doc.createElement('div');
    row.className = 'ytvc-row';
    return row;
  }

  function releaseRowEl(el) {
    el.remove();
    if (rowPool.length < 48) {
      el.textContent = '';
      rowPool.push(el);
    }
  }

  function getNowMs() {
    return typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  }

  function markViewportResized(nextH) {
    lastViewportResizeAt = getNowMs();
    if (nextH > 0) {
      lastScrollClientHeight = nextH;
    }
  }

  function clearResizeGraceOnUserInput() {
    lastViewportResizeAt = 0;
  }

  function getBottomScrollTop(totalHeight, vh) {
    const contentH = Math.max(viewportEl?.scrollHeight || 0, totalHeight || 0);
    return Math.max(0, contentH - Math.max(0, vh || 0));
  }

  function setViewportScrollTop(nextTop) {
    if (!viewportEl) return;
    const clamped = Math.max(0, nextTop);
    if (Math.abs(viewportEl.scrollTop - clamped) < 0.5) {
      lastScrollTop = viewportEl.scrollTop;
      return;
    }
    viewportEl.scrollTop = clamped;
    lastScrollTop = viewportEl.scrollTop;
  }

  function syncDesignToRoot() {
    if (!rootEl) return;
    rootEl.classList.toggle('ytvc-hide-avatars', design.hideAvatars);
    rootEl.classList.toggle('ytvc-two-line', design.twoLine);
    rootEl.classList.toggle('ytvc-hide-time', !design.showTime);
    rootEl.classList.toggle('ytvc-hide-author', !design.showAuthor);
    rootEl.style.setProperty('--ytvc-font-family', design.fontFamily);
    rootEl.style.setProperty('--ytvc-avatar-size', `${design.avatarSize}px`);
    rootEl.style.setProperty('--ytvc-time-size', `${design.timeFontSize}px`);
    rootEl.style.setProperty('--ytvc-author-size', `${design.authorFontSize}px`);
    rootEl.style.setProperty('--ytvc-msg-size', `${design.messageFontSize}px`);
    rootEl.style.setProperty('--ytvc-row-py', `${design.rowPaddingY}px`);
    rootEl.style.setProperty('--ytvc-row-px', `${design.rowPaddingX}px`);
    rootEl.style.setProperty('--ytvc-avatar-gap', `${design.avatarGap}px`);
    rootEl.style.setProperty('--ytvc-line-height', String(design.lineHeight));
  }

  function buildDom() {
    if (rootEl) return rootEl;

    rootEl = doc.createElement('div');
    rootEl.id = 'ytvc-root';
    syncDesignToRoot();

    viewportEl = doc.createElement('div');
    viewportEl.className = 'ytvc-viewport';

    spacerEl = doc.createElement('div');
    spacerEl.className = 'ytvc-spacer';
    viewportEl.appendChild(spacerEl);

    scrollBtnEl = doc.createElement('button');
    scrollBtnEl.type = 'button';
    scrollBtnEl.className = 'ytvc-scroll-btn';
    scrollBtnEl.textContent = '↓ 新着メッセージ';
    scrollBtnEl.hidden = true;
    scrollBtnEl.addEventListener('click', () => {
      autoScroll = true;
      needsBottomSnap = true;
      scrollBtnEl.hidden = true;
      if (viewportEl) {
        const vh = viewportEl.clientHeight || viewportHeight;
        setViewportScrollTop(getBottomScrollTop(model.getTotalHeight(), vh));
      }
      scheduleRender();
    });

    // Clear resize grace immediately if the user starts a pointer/touch/keyboard scroll gesture
    viewportEl.addEventListener('pointerdown', clearResizeGraceOnUserInput, { passive: true });
    viewportEl.addEventListener('mousedown', clearResizeGraceOnUserInput, { passive: true });
    viewportEl.addEventListener('touchstart', clearResizeGraceOnUserInput, { passive: true });
    viewportEl.addEventListener('keydown', clearResizeGraceOnUserInput, { passive: true });

    // Immediately release autoScroll on upward wheel gesture before smooth scroll even begins
    viewportEl.addEventListener(
      'wheel',
      (e) => {
        clearResizeGraceOnUserInput();
        if (!viewportEl || e.deltaY >= 0 || !autoScroll) return;
        const vh = viewportEl.clientHeight || viewportHeight;
        const scrollable = Math.max(viewportEl.scrollHeight || 0, model.getTotalHeight()) > vh + 2;
        if (!scrollable) return;
        autoScroll = false;
        needsBottomSnap = false;
        if (scrollBtnEl) {
          scrollBtnEl.hidden = false;
        }
      },
      { passive: true },
    );

    viewportEl.addEventListener(
      'scroll',
      () => {
        if (!viewportEl || viewportEl.clientHeight <= 0) return;
        const now = getNowMs();
        const curScrollTop = viewportEl.scrollTop;
        const prevScrollTop = lastScrollTop;
        lastScrollTop = curScrollTop;

        const curClientH = viewportEl.clientHeight;
        const prevClientH = lastScrollClientHeight || viewportHeight;
        const heightChanged = curClientH !== prevClientH;
        if (heightChanged) {
          markViewportResized(curClientH);
        }

        const vh = curClientH || viewportHeight;
        const maxScrollTop = getBottomScrollTop(model.getTotalHeight(), vh);
        const distFromBottom = maxScrollTop - curScrollTop;

        // Ignore scroll events triggered by viewport height changes (e.g. comment input
        // shrinking from 2 lines -> 1 line, emoji picker closing, banner hiding) while
        // autoScroll is active — regardless of RO/scroll firing order or multi-step layout.
        const withinResizeGrace =
          heightChanged ||
          (lastViewportResizeAt > 0 && now - lastViewportResizeAt < RESIZE_SCROLL_GRACE_MS);

        if (autoScroll && withinResizeGrace) {
          needsBottomSnap = true;
          scheduleRender();
          return;
        }

        // Also ignore browser downward scrollTop clamping when spacer shrinks while pinned to bottom.
        const scrolledUp =
          (curScrollTop < prevScrollTop - 1 && distFromBottom > BOTTOM_CLAMP_TOLERANCE_PX) ||
          (curScrollTop < prevScrollTop - 0.1 && distFromBottom > REENGAGE_BOTTOM_THRESHOLD_PX);

        if (scrolledUp) {
          // User scrolled upward (wheel, trackpad, scrollbar thumb, touch, or keyboard): never snap back
          if (autoScroll) {
            autoScroll = false;
            needsBottomSnap = false;
            if (scrollBtnEl) {
              scrollBtnEl.hidden = false;
            }
          }
        } else if (
          curScrollTop > prevScrollTop + 1 &&
          distFromBottom <= REENGAGE_BOTTOM_THRESHOLD_PX
        ) {
          // User scrolled back down to the bottom: re-engage autoScroll
          if (!autoScroll) {
            autoScroll = true;
            if (scrollBtnEl) {
              scrollBtnEl.hidden = true;
            }
          }
        }

        scheduleRender();
      },
      { passive: true },
    );

    rootEl.appendChild(viewportEl);
    rootEl.appendChild(scrollBtnEl);
    return rootEl;
  }

  function findActiveItemListHost() {
    if (typeof doc.querySelectorAll === 'function') {
      const candidates = doc.querySelectorAll('#item-list');
      if (candidates.length > 1) {
        for (let i = candidates.length - 1; i >= 0; i--) {
          if (!candidates[i].closest?.('[hidden]')) {
            return candidates[i];
          }
        }
        return candidates[candidates.length - 1];
      }
      if (candidates.length === 1) return candidates[0];
    }
    return typeof doc.getElementById === 'function' ? doc.getElementById('item-list') : null;
  }

  function disconnectMountObserver() {
    if (mountObserver) {
      mountObserver.disconnect();
      mountObserver = null;
    }
    mountObserverMode = 'none';
  }

  function attachShallowHostWatchers(itemListHost) {
    disconnectMountObserver();
    if (!itemListHost || typeof MutationObserver !== 'function') return;

    // Watch #item-list itself AND every ancestor with shallow childList (no subtree!)
    // so Top Chat <-> Live Chat switches that clear #item-list OR recreate #chat/#contents
    // immediately trigger re-mount while chat row churn inside #ytvc-root never does.
    const targets = new Set();
    let cursor = itemListHost;
    while (cursor && cursor !== doc) {
      targets.add(cursor);
      cursor = cursor.parentElement;
    }
    if (targets.size === 0) return;

    mountObserver = new MutationObserver(() => {
      const currentHost = findActiveItemListHost();
      const needsRemount =
        !rootEl || !rootEl.isConnected || !currentHost || rootEl.parentElement !== currentHost;
      if (!needsRemount) return;

      if (currentHost) {
        mountIntoHost();
      } else {
        // #item-list was temporarily unmounted during mode switch; watch until it returns
        startBootstrapMountObserver();
      }
    });

    for (const target of targets) {
      if (target === itemListHost) {
        mountObserver.observe(target, {
          childList: true,
          attributes: true,
          attributeFilter: ['hidden'],
        });
      } else {
        mountObserver.observe(target, { childList: true });
      }
    }
    mountObserverMode = 'shallow';
  }

  function startBootstrapMountObserver() {
    if (mountObserverMode === 'bootstrap') return;
    disconnectMountObserver();
    if (typeof MutationObserver !== 'function' || !doc.documentElement) return;

    mountObserver = new MutationObserver(() => {
      if (mountIntoHost()) {
        // mountIntoHost switches mountObserver to shallow ancestor watchers
      }
    });
    mountObserver.observe(doc.documentElement, { childList: true, subtree: true });
    mountObserverMode = 'bootstrap';
  }

  function mountIntoHost() {
    const itemListHost = findActiveItemListHost();
    if (!itemListHost) return false;

    ensureStyleInjected();
    buildDom();

    const reattached = !rootEl.isConnected || rootEl.parentElement !== itemListHost;
    if (rootEl.parentElement !== itemListHost) {
      itemListHost.appendChild(rootEl);
    }
    doc.documentElement.classList.add('ytvc-active');
    isMounted = true;

    const hostChanged = mountedHostEl !== itemListHost;
    mountedHostEl = itemListHost;
    if (hostChanged || mountObserverMode !== 'shallow') {
      attachShallowHostWatchers(itemListHost);
    }

    const measuredH = viewportEl.clientHeight;
    if (measuredH > 0) {
      viewportHeight = measuredH;
      lastScrollClientHeight = measuredH;
    }
    const measuredW = viewportEl.clientWidth;
    if (measuredW > 0) {
      viewportWidth = measuredW;
    }
    if (reattached) {
      lastScrollTop = viewportEl.scrollTop;
      if (autoScroll) {
        needsBottomSnap = true;
      }
    }

    if (!resizeObserver && typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect || rect.height <= 0) {
          wasHiddenBySize = true;
          return;
        }
        const nextH = Math.round(rect.height);
        const nextW = Math.round(rect.width || 0);
        const restoredFromHidden = wasHiddenBySize;
        wasHiddenBySize = false;
        const heightChanged = nextH !== viewportHeight;
        const widthChanged = nextW > 0 && nextW !== viewportWidth;
        if (heightChanged || widthChanged || restoredFromHidden) {
          if (heightChanged || restoredFromHidden) {
            markViewportResized(nextH);
          }
          viewportHeight = nextH;
          if (nextW > 0) {
            viewportWidth = nextW;
          }
          if (autoScroll || restoredFromHidden) {
            autoScroll = true;
            needsBottomSnap = true;
            if (scrollBtnEl) {
              scrollBtnEl.hidden = true;
            }
          }
          // Width or visibility change may change wrapping heights; invalidate cached measurements cleanly
          if (widthChanged || restoredFromHidden) {
            for (let i = 0; i < model.items.length; i++) {
              model.items[i].measured = false;
            }
          }
          scheduleRender();
        }
      });
      resizeObserver.observe(viewportEl);
    }

    scheduleRender();
    return true;
  }

  function startMountWatcher() {
    if (!mountIntoHost()) {
      startBootstrapMountObserver();
    }
  }

  function flushPendingAdds() {
    if (pendingAdds.length === 0) return;
    const incoming = pendingAdds;
    pendingAdds = [];

    const { added, evictedHeight } = model.appendItems(incoming);
    if (added.length > 0 && autoScroll) {
      needsBottomSnap = true;
    }
    if (!autoScroll && evictedHeight > 0 && viewportEl) {
      // Anchor user's scroll position when older history items evict from front
      setViewportScrollTop(Math.max(0, viewportEl.scrollTop - evictedHeight));
    }
  }

  function renderFrame() {
    renderRafId = 0;
    pendingRender = false;

    flushPendingAdds();
    // Self-heal if Polymer cleared #item-list (e.g. Top Chat <-> Live Chat switch)
    if (rootEl && !rootEl.isConnected) {
      mountIntoHost();
    }
    if (!isMounted || !viewportEl || !spacerEl || doc.hidden) return;

    const liveViewportH = viewportEl.clientHeight;
    if (liveViewportH <= 0) {
      wasHiddenBySize = true;
      return;
    }
    if (liveViewportH !== viewportHeight) {
      markViewportResized(liveViewportH);
      viewportHeight = liveViewportH;
      if (autoScroll) {
        needsBottomSnap = true;
      }
    } else if (lastScrollClientHeight === 0) {
      lastScrollClientHeight = liveViewportH;
    }

    const totalBefore = model.getTotalHeight();
    spacerEl.style.height = `${totalBefore}px`;

    if (autoScroll && needsBottomSnap) {
      needsBottomSnap = false;
      setViewportScrollTop(getBottomScrollTop(totalBefore, viewportHeight));
    } else if (autoScroll) {
      lastScrollTop = viewportEl.scrollTop;
    }

    const scrollTop = viewportEl.scrollTop;
    const { start, end } = model.getVisibleRange(scrollTop, viewportHeight);

    const neededUids = new Set();
    const newlyMeasured = [];

    // Phase 1: Mount new visible rows & position existing rows (write-only)
    const frag = doc.createDocumentFragment();
    for (let i = start; i <= end; i++) {
      const item = model.items[i];
      if (!item) continue;
      neededUids.add(item.uid);

      const y = model.getItemOffset(i);
      let record = activeRows.get(item.uid);
      if (!record) {
        const el = acquireRowEl();
        populateRowElement(doc, el, item);
        el.style.transform = `translate3d(0, ${y}px, 0)`;
        frag.appendChild(el);
        record = { el, y, deleted: item.deleted };
        activeRows.set(item.uid, record);
        newlyMeasured.push({ index: i, el });
      } else {
        if (record.deleted !== item.deleted) {
          populateRowElement(doc, record.el, item);
          record.deleted = item.deleted;
          newlyMeasured.push({ index: i, el: record.el });
        } else if (!item.measured) {
          newlyMeasured.push({ index: i, el: record.el });
        }
        if (record.y !== y) {
          record.el.style.transform = `translate3d(0, ${y}px, 0)`;
          record.y = y;
        }
      }
    }

    if (frag.childNodes.length > 0) {
      spacerEl.appendChild(frag);
    }

    // Recycle rows that scrolled out of range
    for (const [uid, record] of activeRows.entries()) {
      if (!neededUids.has(uid)) {
        releaseRowEl(record.el);
        activeRows.delete(uid);
      }
    }

    // Phase 2: Single batched height read for newly mounted/changed rows (no interleaved writes!)
    let heightsChanged = false;
    for (let i = 0; i < newlyMeasured.length; i++) {
      const { index, el } = newlyMeasured[i];
      const h = el.offsetHeight;
      if (h > 0 && model.setItemHeight(index, h)) {
        heightsChanged = true;
      }
    }

    // Phase 3: Re-sync transforms & spacer height once if any measured row differed from estimate
    if (heightsChanged) {
      const totalAfter = model.getTotalHeight();
      spacerEl.style.height = `${totalAfter}px`;
      for (let i = start; i <= end; i++) {
        const item = model.items[i];
        if (!item) continue;
        const record = activeRows.get(item.uid);
        if (!record) continue;
        const nextY = model.getItemOffset(i);
        if (record.y !== nextY) {
          record.el.style.transform = `translate3d(0, ${nextY}px, 0)`;
          record.y = nextY;
        }
      }
      if (autoScroll) {
        setViewportScrollTop(getBottomScrollTop(totalAfter, viewportHeight));
      }
    }

    if (scrollBtnEl) {
      scrollBtnEl.hidden = autoScroll;
    }
  }

  function scheduleRender() {
    if (doc.hidden) return;
    if (pendingRender) return;
    pendingRender = true;

    if (pendingAdds.length >= FLOOD_THROTTLE_THRESHOLD && !floodTimerId) {
      floodTimerId = nativeSetTimeout(() => {
        floodTimerId = null;
        if (!renderRafId) {
          renderRafId = nativeRAF(renderFrame);
        }
      }, FLOOD_BATCH_MS);
      return;
    }

    if (!renderRafId) {
      renderRafId = nativeRAF(renderFrame);
    }
  }

  function rememberFlowId(id) {
    if (!id) return true;
    if (flowSeenIds.has(id)) return false;
    flowSeenIds.add(id);
    if (flowSeenIds.size > 3000) {
      let removed = 0;
      for (const key of flowSeenIds) {
        flowSeenIds.delete(key);
        if (++removed >= 1000) break;
      }
    }
    return true;
  }

  function getFlowDedupeId(item) {
    if (!item) return '';
    if (item.id) return item.id;
    if (item.timestampUsec && item.authorName) {
      return `ts:${item.timestampUsec}:${item.authorName}:${item.kind || ''}`;
    }
    return '';
  }

  function emitToFlowChat(items) {
    if (typeof onFlowMessages !== 'function' || !items || items.length === 0) return;
    const now = performance.now();
    const batch = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const flowMsg = item?.flowMsg;
      if (!flowMsg) continue;
      const dedupeId = getFlowDedupeId(item);
      if (dedupeId && !rememberFlowId(dedupeId)) continue;
      batch.push(
        Object.assign({}, flowMsg, {
          id: dedupeId || undefined,
          delayMs: items.length > 1 ? Math.min(180, Math.round((i / items.length) * 160)) : 0,
        }),
      );
    }
    if (batch.length > 0) {
      lastFlowSentAt = now;
      onFlowMessages(batch);
    }
  }

  // ---- Replay Timeline Scheduler (for /live_chat_replay) ----
  const REPLAY_FLOW_WINDOW_MS = 2500;
  const MAX_REPLAY_FLOW_BURST = 32;

  function getCurrentReplayTimeMs() {
    if (clockPaused || clockBasePerfMs === 0) return clockBaseVideoMs;
    return clockBaseVideoMs + (performance.now() - clockBasePerfMs) * clockRate;
  }

  function stopReplayTimer() {
    if (replayTickTimerId !== null) {
      nativeClearTimeout(replayTickTimerId);
      replayTickTimerId = null;
    }
  }

  function clearFallbackClockTimer() {
    if (replayFallbackClockTimerId !== null) {
      nativeClearTimeout(replayFallbackClockTimerId);
      replayFallbackClockTimerId = null;
    }
  }

  function enqueueReplayEntries(entries) {
    if (!Array.isArray(entries) || entries.length === 0) return;

    let needsSort = false;
    let lastOffset =
      replayQueue.length > replayCursor ? replayQueue[replayQueue.length - 1].offsetMs : -Infinity;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry || !entry.item) continue;
      const id = entry.item.id;
      if (id) {
        if (replaySeenIds.has(id)) continue;
        replaySeenIds.add(id);
        if (replaySeenIds.size > 3000) {
          let removed = 0;
          for (const key of replaySeenIds) {
            replaySeenIds.delete(key);
            if (++removed >= 1000) break;
          }
        }
      }
      if (entry.offsetMs < lastOffset) {
        needsSort = true;
      }
      lastOffset = entry.offsetMs;
      replayQueue.push(entry);
    }

    if (needsSort && replayQueue.length - replayCursor > 1) {
      if (replayCursor > 0) {
        replayQueue = replayQueue.slice(replayCursor);
        replayCursor = 0;
      }
      replayQueue.sort((a, b) => a.offsetMs - b.offsetMs);
    }

    if (replayQueue.length > MAX_REPLAY_QUEUE) {
      replayQueue = replayQueue.slice(replayQueue.length - MAX_REPLAY_QUEUE);
      replayCursor = 0;
    }
  }

  function drainReplayQueue() {
    stopReplayTimer();
    if (clockPaused) return;
    if (replayCursor >= replayQueue.length) {
      replayQueue = [];
      replayCursor = 0;
      return;
    }

    const curMs = getCurrentReplayTimeMs();
    const panelItems = [];
    const flowCandidates = [];

    while (replayCursor < replayQueue.length && replayQueue[replayCursor].offsetMs <= curMs + 180) {
      const entry = replayQueue[replayCursor];
      panelItems.push(entry.item);
      // Only send messages near current playback time to Flow Chat (skip pre-seek history backlog)
      if (entry.offsetMs >= curMs - REPLAY_FLOW_WINDOW_MS) {
        flowCandidates.push(entry.item);
      }
      replayCursor++;
    }

    if (panelItems.length > 0) {
      pendingAdds.push(...panelItems);
      scheduleRender();
    }

    if (flowCandidates.length > 0) {
      const toFlow =
        flowCandidates.length > MAX_REPLAY_FLOW_BURST
          ? flowCandidates.slice(flowCandidates.length - MAX_REPLAY_FLOW_BURST)
          : flowCandidates;
      emitToFlowChat(toFlow);
    }

    // Compact consumed prefix occasionally
    if (replayCursor > 256) {
      replayQueue = replayQueue.slice(replayCursor);
      replayCursor = 0;
    }

    if (replayCursor < replayQueue.length && !clockPaused) {
      const nextOffsetMs = replayQueue[replayCursor].offsetMs;
      const waitMs = Math.max(40, Math.min(500, Math.round((nextOffsetMs - curMs) / clockRate)));
      replayTickTimerId = nativeSetTimeout(drainReplayQueue, waitMs);
    }
  }

  function syncPlaybackClock({ currentTimeMs, playbackRate = 1, paused = false }) {
    if (!Number.isFinite(currentTimeMs)) return;
    clearFallbackClockTimer();
    const prevMs = hasPlaybackSync ? getCurrentReplayTimeMs() : currentTimeMs;
    hasPlaybackSync = true;
    clockBaseVideoMs = currentTimeMs;
    clockBasePerfMs = performance.now();
    clockRate = Math.max(0.25, Math.min(4, Number(playbackRate) || 1));
    clockPaused = Boolean(paused);

    // If playback jumped backwards significantly without a prior CHAT_SEEK, reset seen IDs
    if (currentTimeMs < prevMs - 3000) {
      replaySeenIds.clear();
      flowSeenIds.clear();
    }

    if (!clockPaused && replayCursor < replayQueue.length) {
      drainReplayQueue();
    } else if (clockPaused) {
      stopReplayTimer();
    }
  }

  function handleSeek(phase = 'seeking') {
    // Only clear buffers when the seek starts; do NOT wipe freshly-fetched seek chunks on 'seeked'
    if (phase === 'seeked') {
      if (!clockPaused && replayCursor < replayQueue.length) {
        drainReplayQueue();
      }
      return;
    }
    stopReplayTimer();
    replayQueue = [];
    replayCursor = 0;
    replaySeenIds.clear();
    flowSeenIds.clear();
    pendingAdds = [];
    model.clear();
    for (const record of activeRows.values()) {
      releaseRowEl(record.el);
    }
    activeRows.clear();
    autoScroll = true;
    needsBottomSnap = true;
    scheduleRender();
  }

  // ---- Main Consumer for Chat Interceptor ----
  function handleInterceptedPayload(payload) {
    if (!payload) return;

    // 1. Live additions
    if (payload.adds && payload.adds.length > 0) {
      pendingAdds.push(...payload.adds);
      scheduleRender();
      // Suppress initial history dump on Flow Chat so opening a stream doesn't flood the video
      if (payload.isInitial) {
        for (let i = 0; i < payload.adds.length; i++) {
          const id = getFlowDedupeId(payload.adds[i]);
          if (id) rememberFlowId(id);
        }
      } else {
        emitToFlowChat(payload.adds);
      }
    }

    // 2. Replay additions (timed by videoOffsetTimeMsec — including future items in ytInitialData!)
    if (payload.replayAdds && payload.replayAdds.length > 0) {
      if (payload.isInitial) {
        const curMs = hasPlaybackSync ? getCurrentReplayTimeMs() : 0;
        const pastItems = [];
        const futureEntries = [];
        for (let i = 0; i < payload.replayAdds.length; i++) {
          const entry = payload.replayAdds[i];
          if (hasPlaybackSync && entry.offsetMs <= curMs - 200) {
            pastItems.push(entry.item);
            if (entry.item.id) replaySeenIds.add(entry.item.id);
          } else if (!hasPlaybackSync && entry.offsetMs <= 0) {
            pastItems.push(entry.item);
            if (entry.item.id) replaySeenIds.add(entry.item.id);
          } else {
            futureEntries.push(entry);
          }
        }
        if (pastItems.length > 0) {
          pendingAdds.push(...pastItems);
          scheduleRender();
        }
        if (futureEntries.length > 0) {
          enqueueReplayEntries(futureEntries);
        }
      } else {
        enqueueReplayEntries(payload.replayAdds);
      }

      if (hasPlaybackSync || clockBasePerfMs > 0) {
        if (!clockPaused) {
          drainReplayQueue();
        }
      } else if (replayFallbackClockTimerId === null) {
        // Give parent player a brief window to send CHAT_PLAYBACK_SYNC before falling back
        // to a free-running clock (also covers popped-out standalone /live_chat_replay windows)
        const firstOffset = Math.max(0, payload.replayAdds[0].offsetMs);
        replayFallbackClockTimerId = nativeSetTimeout(() => {
          replayFallbackClockTimerId = null;
          if (!hasPlaybackSync && clockBasePerfMs === 0) {
            clockBaseVideoMs = firstOffset < 60000 ? 0 : firstOffset;
            clockBasePerfMs = performance.now();
            drainReplayQueue();
          }
        }, 500);
      }
    }

    // 3. Moderation deletions & replacements
    let mutatedExisting = false;
    if (payload.deletesById) {
      for (let i = 0; i < payload.deletesById.length; i++) {
        if (model.markDeletedById(payload.deletesById[i])) {
          mutatedExisting = true;
        }
      }
    }
    if (payload.deletesByAuthor) {
      for (let i = 0; i < payload.deletesByAuthor.length; i++) {
        if (model.markDeletedByAuthor(payload.deletesByAuthor[i])) {
          mutatedExisting = true;
        }
      }
    }
    if (payload.replacements) {
      for (let i = 0; i < payload.replacements.length; i++) {
        const rep = payload.replacements[i];
        if (model.replaceById(rep.targetItemId, rep.item)) {
          mutatedExisting = true;
        }
      }
    }
    if (mutatedExisting) {
      scheduleRender();
    }
  }

  const onVisibilityChange = () => {
    if (!doc.hidden) {
      scheduleRender();
    }
  };
  doc.addEventListener('visibilitychange', onVisibilityChange, { passive: true });

  function applyDesignSettings(nextSettings) {
    if (!nextSettings || typeof nextSettings !== 'object') return;
    const next = normalizeDesign(nextSettings);

    const changed =
      next.fontFamily !== design.fontFamily ||
      next.hideAvatars !== design.hideAvatars ||
      next.avatarSize !== design.avatarSize ||
      next.twoLine !== design.twoLine ||
      next.showTime !== design.showTime ||
      next.showAuthor !== design.showAuthor ||
      next.timeFontSize !== design.timeFontSize ||
      next.authorFontSize !== design.authorFontSize ||
      next.messageFontSize !== design.messageFontSize ||
      next.rowPaddingY !== design.rowPaddingY ||
      next.rowPaddingX !== design.rowPaddingX ||
      next.avatarGap !== design.avatarGap ||
      next.lineHeight !== design.lineHeight;

    design = next;
    syncDesignToRoot();

    if (changed) {
      for (let i = 0; i < model.items.length; i++) {
        model.items[i].measured = false;
      }
      if (autoScroll) {
        needsBottomSnap = true;
      }
      scheduleRender();
    }
  }

  function refreshViewport() {
    if (!rootEl || !rootEl.isConnected) {
      mountIntoHost();
    }
    if (!viewportEl) return;
    const liveH = viewportEl.clientHeight;
    if (liveH > 0) {
      viewportHeight = liveH;
      wasHiddenBySize = false;
    }
    if (autoScroll) {
      needsBottomSnap = true;
    }
    for (let i = 0; i < model.items.length; i++) {
      model.items[i].measured = false;
    }
    scheduleRender();
  }

  function start() {
    if (doc.readyState === 'loading') {
      doc.addEventListener('DOMContentLoaded', startMountWatcher, { once: true });
    } else {
      startMountWatcher();
    }
  }

  function destroy() {
    stopReplayTimer();
    clearFallbackClockTimer();
    if (renderRafId) {
      nativeCancelRAF(renderRafId);
      renderRafId = 0;
    }
    if (floodTimerId !== null) {
      nativeClearTimeout(floodTimerId);
      floodTimerId = null;
    }
    disconnectMountObserver();
    mountedHostEl = null;
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    doc.removeEventListener('visibilitychange', onVisibilityChange);
    doc.documentElement?.classList.remove('ytvc-active');
    rootEl?.remove();
    isMounted = false;
  }

  return {
    start,
    destroy,
    handleInterceptedPayload,
    syncPlaybackClock,
    handleSeek,
    applyDesignSettings,
    refreshViewport,
    getStats: () => ({
      historyCount: model.items.length,
      renderedDomRows: activeRows.size,
      pooledRows: rowPool.length,
      lastFlowSentAt,
    }),
  };
}
