// ---------------------------------------------------------------------------
// Lightweight Live Chat Engine (Normal-Flow DOM + Hysteresis Batch Trimming)
// ---------------------------------------------------------------------------
// Replaces YouTube's heavy Polymer item list with plain, containment-isolated DOM
// rows (`contain: layout style`), trims history in infrequent batches so normal
// frames do a single append-only pass with zero forced reflow, and forwards parsed
// messages directly to Flow Chat with zero DOM re-parsing.

import {
  nativeCancelRAF,
  nativeClearTimeout,
  nativeRAF,
  nativeSetTimeout,
} from '../optimizer/page-env.js';
import {
  VIRTUAL_CHAT_MAX_HISTORY,
  VIRTUAL_CHAT_PAUSED_MAX_HISTORY,
  VIRTUAL_CHAT_TRIM_BATCH,
} from '../shared/constants.js';
import { computeFontFamily } from '../shared/settings.js';
import virtualChatCss from '../styles/virtual-chat.css?raw';

const VIRTUAL_CHAT_STYLE_ID = 'ytvc-styles';
const BOTTOM_CLAMP_TOLERANCE_PX = 3;
const REENGAGE_BOTTOM_THRESHOLD_PX = 10;
const RESIZE_SCROLL_GRACE_MS = 300;
const FLOOD_THROTTLE_THRESHOLD = 18;
const FLOOD_BATCH_MS = 64;
const MAX_REPLAY_QUEUE = 4000;

// ---------------------------------------------------------------------------
// Pure Chat History Model (100% unit-testable, O(1) id lookup & batch trim)
// ---------------------------------------------------------------------------

export function createChatHistoryModel({
  maxHistory = VIRTUAL_CHAT_MAX_HISTORY,
  trimBatch = VIRTUAL_CHAT_TRIM_BATCH,
  pausedMaxHistory = VIRTUAL_CHAT_PAUSED_MAX_HISTORY,
} = {}) {
  let nextUid = 1;
  const items = [];
  const idToEntry = new Map();
  const uidToEntry = new Map();

  function evictCount(count) {
    if (count <= 0 || items.length === 0) return [];
    const actual = Math.min(count, items.length);
    const evicted = items.splice(0, actual);
    for (let i = 0; i < evicted.length; i++) {
      const entry = evicted[i];
      uidToEntry.delete(entry.uid);
      if (entry.id && idToEntry.get(entry.id) === entry) {
        idToEntry.delete(entry.id);
      }
    }
    return evicted;
  }

  function appendItems(newItems) {
    if (!Array.isArray(newItems) || newItems.length === 0) {
      return [];
    }

    const added = [];
    for (let i = 0; i < newItems.length; i++) {
      const raw = newItems[i];
      if (!raw) continue;
      if (raw.id && idToEntry.has(raw.id)) continue;

      const uid = nextUid++;
      const entry = Object.assign({}, raw, {
        uid,
        deleted: Boolean(raw.deleted),
      });
      items.push(entry);
      uidToEntry.set(uid, entry);
      if (entry.id) {
        idToEntry.set(entry.id, entry);
      }
      added.push(entry);
    }

    return added;
  }

  /**
   * Trims oldest items in batches using hysteresis so most live frames stay
   * append-only. While the user is scrolled up reading (`paused: true`), trimming
   * is deferred up to `pausedMaxHistory` so scroll position never jumps.
   */
  function evictOverflow({ paused = false } = {}) {
    if (paused) {
      const hardCap = Math.max(maxHistory, pausedMaxHistory);
      if (items.length <= hardCap) return [];
      return evictCount(items.length - hardCap);
    }
    const triggerAt = maxHistory + Math.max(0, trimBatch);
    if (items.length < triggerAt) return [];
    return evictCount(items.length - maxHistory);
  }

  function trimToMax() {
    if (items.length <= maxHistory) return [];
    return evictCount(items.length - maxHistory);
  }

  function getByUid(uid) {
    return uidToEntry.get(uid) || null;
  }

  function markDeletedById(targetId) {
    if (!targetId) return null;
    const entry = idToEntry.get(targetId);
    if (!entry || entry.deleted) return null;
    entry.deleted = true;
    return entry;
  }

  function markDeletedByAuthor(channelId) {
    if (!channelId) return [];
    const changed = [];
    for (let i = 0; i < items.length; i++) {
      const entry = items[i];
      if (entry.authorExternalChannelId === channelId && !entry.deleted) {
        entry.deleted = true;
        changed.push(entry);
      }
    }
    return changed;
  }

  function replaceById(targetId, replacement) {
    if (!targetId || !replacement) return null;
    const existing = idToEntry.get(targetId);
    if (!existing) return null;
    const idx = items.indexOf(existing);
    if (idx === -1) return null;

    const updated = Object.assign({}, replacement, {
      uid: existing.uid,
      deleted: false,
    });
    items[idx] = updated;
    uidToEntry.set(updated.uid, updated);
    if (existing.id && idToEntry.get(existing.id) === existing) {
      idToEntry.delete(existing.id);
    }
    if (updated.id) {
      idToEntry.set(updated.id, updated);
    }
    return updated;
  }

  function clear() {
    items.length = 0;
    idToEntry.clear();
    uidToEntry.clear();
  }

  return {
    items,
    appendItems,
    evictOverflow,
    trimToMax,
    getByUid,
    markDeletedById,
    markDeletedByAuthor,
    replaceById,
    clear,
  };
}

// ---------------------------------------------------------------------------
// DOM Row Population (Trusted-Types Safe)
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
      img.loading = 'lazy';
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
    rowEl.className = 'ytvc-row';
    const wrap = doc.createElement('div');
    wrap.className = 'ytvc-normal ytvc-deleted';
    wrap.textContent = '[削除されたメッセージ]';
    rowEl.appendChild(wrap);
    return;
  }

  // Highlight cards: Super Chat / Super Sticker / Membership
  if (item.kind === 'superchat' || item.kind === 'supersticker' || item.kind === 'membership') {
    rowEl.className = 'ytvc-row';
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
      sticker.loading = 'lazy';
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
  rowEl.className = 'ytvc-row';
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
// Lightweight Chat Controller (Mount, Batched rAF Render & Replay Clock)
// ---------------------------------------------------------------------------

export function createVirtualChatController({
  doc = document,
  designSettings = null,
  onFlowMessages = null,
  maxHistory = VIRTUAL_CHAT_MAX_HISTORY,
  trimBatch = VIRTUAL_CHAT_TRIM_BATCH,
  pausedMaxHistory = VIRTUAL_CHAT_PAUSED_MAX_HISTORY,
} = {}) {
  const model = createChatHistoryModel({ maxHistory, trimBatch, pausedMaxHistory });

  let rootEl = null;
  let viewportEl = null;
  let listEl = null;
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
  let needsTrimToMax = false;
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

  // Rendered DOM rows keyed by stable item.uid -> HTMLElement
  const rowByUid = new Map();
  const dirtyUids = new Set();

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

  function getBottomScrollTop() {
    if (!viewportEl) return 0;
    const vh = viewportEl.clientHeight || viewportHeight || 0;
    return Math.max(0, (viewportEl.scrollHeight || 0) - vh);
  }

  function snapToBottom() {
    if (!viewportEl) return;
    viewportEl.scrollTop = viewportEl.scrollHeight;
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

    listEl = doc.createElement('div');
    listEl.className = 'ytvc-list';
    viewportEl.appendChild(listEl);

    scrollBtnEl = doc.createElement('button');
    scrollBtnEl.type = 'button';
    scrollBtnEl.className = 'ytvc-scroll-btn';
    scrollBtnEl.textContent = '↓ 新着メッセージ';
    scrollBtnEl.hidden = true;
    scrollBtnEl.addEventListener('click', () => {
      autoScroll = true;
      needsBottomSnap = true;
      if (model.items.length > maxHistory) {
        needsTrimToMax = true;
      }
      scrollBtnEl.hidden = true;
      snapToBottom();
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
        const scrollable = (viewportEl.scrollHeight || 0) > vh + 2;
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
          viewportHeight = curClientH;
        }

        const maxScrollTop = getBottomScrollTop();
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

        const scrolledUp =
          (curScrollTop < prevScrollTop - 1 && distFromBottom > BOTTOM_CLAMP_TOLERANCE_PX) ||
          (curScrollTop < prevScrollTop - 0.1 && distFromBottom > REENGAGE_BOTTOM_THRESHOLD_PX);

        if (scrolledUp) {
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
          if (!autoScroll) {
            autoScroll = true;
            if (scrollBtnEl) {
              scrollBtnEl.hidden = true;
            }
            if (model.items.length > maxHistory) {
              needsTrimToMax = true;
              needsBottomSnap = true;
              scheduleRender();
            }
          }
        }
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
            scheduleRender();
          }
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

  function enqueuePendingAdds(items) {
    if (!items || items.length === 0) return;
    pendingAdds.push(...items);
    // Keep background/hidden backlog bounded so resuming a tab stays instantaneous
    const pendingCap = autoScroll ? maxHistory + Math.max(0, trimBatch) : pausedMaxHistory;
    if (pendingAdds.length > pendingCap) {
      pendingAdds = pendingAdds.slice(pendingAdds.length - maxHistory);
    }
  }

  function renderFrame() {
    renderRafId = 0;
    pendingRender = false;

    // Self-heal if Polymer cleared #item-list (e.g. Top Chat <-> Live Chat switch)
    if (rootEl && !rootEl.isConnected) {
      mountIntoHost();
    }
    if (!isMounted || !viewportEl || !listEl || doc.hidden) return;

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

    // 1. Append newly arrived messages in a single DocumentFragment
    if (pendingAdds.length > 0) {
      const incoming = pendingAdds;
      pendingAdds = [];
      const added = model.appendItems(incoming);
      if (added.length > 0) {
        const frag = doc.createDocumentFragment();
        for (let i = 0; i < added.length; i++) {
          const item = added[i];
          const rowEl = doc.createElement('div');
          populateRowElement(doc, rowEl, item);
          rowByUid.set(item.uid, rowEl);
          frag.appendChild(rowEl);
        }
        listEl.appendChild(frag);
        if (autoScroll) {
          needsBottomSnap = true;
        }
      }
    }

    // 2. Update only rows modified by moderation (deletions / replacements)
    if (dirtyUids.size > 0) {
      for (const uid of dirtyUids) {
        const rowEl = rowByUid.get(uid);
        const item = model.getByUid(uid);
        if (rowEl && item) {
          populateRowElement(doc, rowEl, item);
        }
      }
      dirtyUids.clear();
    }

    // 3. Batch-trim oldest rows with hysteresis (deferred while scrolled up reading)
    const evicted = needsTrimToMax
      ? model.trimToMax()
      : model.evictOverflow({ paused: !autoScroll });
    needsTrimToMax = false;
    if (evicted.length > 0) {
      for (let i = 0; i < evicted.length; i++) {
        const uid = evicted[i].uid;
        const rowEl = rowByUid.get(uid);
        if (rowEl) {
          rowEl.remove();
          rowByUid.delete(uid);
        }
      }
      if (autoScroll) {
        needsBottomSnap = true;
      }
    }

    // 4. Pin to bottom in one pass with zero forced offsetHeight measurement
    if (autoScroll && needsBottomSnap) {
      needsBottomSnap = false;
      snapToBottom();
    } else if (autoScroll) {
      lastScrollTop = viewportEl.scrollTop;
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
      enqueuePendingAdds(panelItems);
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
    dirtyUids.clear();
    model.clear();
    rowByUid.clear();
    if (listEl) {
      listEl.textContent = '';
    }
    autoScroll = true;
    needsBottomSnap = true;
    needsTrimToMax = false;
    scheduleRender();
  }

  // ---- Main Consumer for Chat Interceptor ----
  function handleInterceptedPayload(payload) {
    if (!payload) return;

    // 1. Live additions
    if (payload.adds && payload.adds.length > 0) {
      enqueuePendingAdds(payload.adds);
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
          enqueuePendingAdds(pastItems);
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
        const updated = model.markDeletedById(payload.deletesById[i]);
        if (updated) {
          dirtyUids.add(updated.uid);
          mutatedExisting = true;
        }
      }
    }
    if (payload.deletesByAuthor) {
      for (let i = 0; i < payload.deletesByAuthor.length; i++) {
        const updatedList = model.markDeletedByAuthor(payload.deletesByAuthor[i]);
        for (let j = 0; j < updatedList.length; j++) {
          dirtyUids.add(updatedList[j].uid);
          mutatedExisting = true;
        }
      }
    }
    if (payload.replacements) {
      for (let i = 0; i < payload.replacements.length; i++) {
        const rep = payload.replacements[i];
        const updated = model.replaceById(rep.targetItemId, rep.item);
        if (updated) {
          dirtyUids.add(updated.uid);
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
      if (autoScroll) {
        needsBottomSnap = true;
      }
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

    if (changed && autoScroll) {
      needsBottomSnap = true;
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
      scheduleRender();
    }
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
    rowByUid.clear();
    dirtyUids.clear();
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
      renderedDomRows: rowByUid.size,
      lastFlowSentAt,
    }),
  };
}
