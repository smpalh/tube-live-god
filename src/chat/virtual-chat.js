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
  DEFAULT_SETTINGS,
  MAX_CHAT_ROW_POOL,
  MAX_EMOJI_IMG_POOL,
  VIRTUAL_CHAT_MAX_HISTORY,
  VIRTUAL_CHAT_PAUSED_MAX_HISTORY,
  VIRTUAL_CHAT_TRIM_BATCH,
} from '../shared/constants.js';
import { computeFontFamily, shouldShowFlowMessage } from '../shared/settings.js';
import { createGenerationalSet } from '../shared/utils.js';
import virtualChatCss from '../styles/virtual-chat.css?raw';
import { createLivePresentation } from './live-presentation.js';

const VIRTUAL_CHAT_STYLE_ID = 'ytvc-styles';
const BOTTOM_CLAMP_TOLERANCE_PX = 3;
const REENGAGE_BOTTOM_THRESHOLD_PX = 10;
const RESIZE_SCROLL_GRACE_MS = 300;
const RENDER_MIN_INTERVAL_MS = 64;
const LIVE_SCROLL_MOTION_MS = 130;
const MAX_REPLAY_QUEUE = 6000;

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
// DOM Row Population & Structured Node Pools (Trusted-Types Safe)
// ---------------------------------------------------------------------------
// Trades extra memory (up to MAX_CHAT_ROW_POOL recycled normal rows + pooled emoji
// & badge <img> elements) to eliminate per-message document.createElement() and GC.

function setTextNodeValue(textNode, value) {
  if ('data' in textNode) {
    textNode.data = value;
  } else {
    textNode.textContent = value;
  }
}

function createChatDomPools(doc) {
  const normalRowPool = [];
  const emojiImgPool = [];
  const badgeImgPool = [];
  const modTagPool = [];

  function acquireEmojiImg(src, alt) {
    let img = emojiImgPool.pop();
    if (!img) {
      img = doc.createElement('img');
      img.className = 'ytvc-emoji';
      img.decoding = 'async';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
    }
    if (img.src !== src) img.src = src;
    img.alt = alt || '';
    return img;
  }

  function acquireBadgeImg(src, label) {
    let img = badgeImgPool.pop();
    if (!img) {
      img = doc.createElement('img');
      img.className = 'ytvc-badge-icon';
      img.decoding = 'async';
      img.loading = 'lazy';
      img.referrerPolicy = 'no-referrer';
    }
    if (img.src !== src) img.src = src;
    img.alt = label || '';
    img.title = label || '';
    return img;
  }

  function acquireModTag(label) {
    let tag = modTagPool.pop();
    if (!tag) {
      tag = doc.createElement('span');
      tag.className = 'ytvc-badge-tag';
      tag.textContent = 'MOD';
    }
    tag.title = label || 'Moderator';
    return tag;
  }

  function recycleInlineChildren(container) {
    const children = container.children;
    if (children && children.length > 0) {
      for (let i = children.length - 1; i >= 0; i--) {
        const child = children[i];
        const cls = child.className;
        if (cls === 'ytvc-emoji' && emojiImgPool.length < MAX_EMOJI_IMG_POOL) {
          emojiImgPool.push(child);
        } else if (cls === 'ytvc-badge-icon' && badgeImgPool.length < MAX_EMOJI_IMG_POOL) {
          badgeImgPool.push(child);
        } else if (cls === 'ytvc-badge-tag' && modTagPool.length < 64) {
          modTagPool.push(child);
        }
      }
    }
    container.textContent = '';
  }

  function createNormalSlot() {
    const rowEl = doc.createElement('div');
    rowEl.className = 'ytvc-row';

    const wrapEl = doc.createElement('div');
    wrapEl.className = 'ytvc-normal';

    const avatarEl = doc.createElement('img');
    avatarEl.className = 'ytvc-avatar';
    avatarEl.alt = '';
    avatarEl.decoding = 'async';
    avatarEl.loading = 'lazy';
    avatarEl.referrerPolicy = 'no-referrer';
    avatarEl.hidden = true;
    wrapEl.appendChild(avatarEl);

    const contentEl = doc.createElement('div');
    contentEl.className = 'ytvc-content';

    const metaEl = doc.createElement('span');
    metaEl.className = 'ytvc-meta';

    const timeEl = doc.createElement('span');
    timeEl.className = 'ytvc-time';
    timeEl.hidden = true;
    const timeTextNode = doc.createTextNode('');
    timeEl.appendChild(timeTextNode);
    metaEl.appendChild(timeEl);

    const badgeWrapEl = doc.createElement('span');
    badgeWrapEl.className = 'ytvc-badges';
    metaEl.appendChild(badgeWrapEl);

    const authorEl = doc.createElement('span');
    authorEl.className = 'ytvc-author';
    authorEl.hidden = true;
    const authorTextNode = doc.createTextNode('');
    authorEl.appendChild(authorTextNode);
    metaEl.appendChild(authorEl);

    contentEl.appendChild(metaEl);

    const msgEl = doc.createElement('span');
    msgEl.className = 'ytvc-msg';
    const msgTextNode = doc.createTextNode('');
    msgEl.appendChild(msgTextNode);
    contentEl.appendChild(msgEl);

    wrapEl.appendChild(contentEl);
    rowEl.appendChild(wrapEl);

    return {
      type: 'normal',
      rowEl,
      avatarEl,
      avatarSrc: '',
      timeEl,
      timeTextNode,
      badgeWrapEl,
      hasBadges: false,
      authorEl,
      authorTextNode,
      authorType: '',
      msgEl,
      msgTextNode,
      isSimpleMsg: true,
    };
  }

  function appendRunsToContainer(container, runs) {
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (r.t === 'text') {
        container.appendChild(doc.createTextNode(r.v));
      } else if (r.t === 'emoji' && r.src) {
        container.appendChild(acquireEmojiImg(r.src, r.alt));
      }
    }
  }

  function appendBadgesToContainer(container, badges) {
    if (!Array.isArray(badges) || badges.length === 0) return false;
    let added = false;
    for (let i = 0; i < badges.length; i++) {
      const b = badges[i];
      if (b.type === 'img' && b.src) {
        container.appendChild(acquireBadgeImg(b.src, b.label));
        added = true;
      } else if (b.type === 'icon' && b.iconType === 'MODERATOR') {
        container.appendChild(acquireModTag(b.label));
        added = true;
      }
    }
    return added;
  }

  function populateNormalSlot(slot, item, design) {
    // 1. Avatar (skip setting src when avatars are hidden to avoid image decode/fetch work)
    if (item.authorPhoto && !design.hideAvatars) {
      if (slot.avatarSrc !== item.authorPhoto) {
        slot.avatarEl.src = item.authorPhoto;
        slot.avatarSrc = item.authorPhoto;
      }
      slot.avatarEl.hidden = false;
    } else {
      slot.avatarEl.hidden = true;
    }

    // 2. Timestamp (skip work when hidden)
    if (item.timestampText && design.showTime) {
      setTextNodeValue(slot.timeTextNode, item.timestampText);
      slot.timeEl.hidden = false;
    } else {
      slot.timeEl.hidden = true;
    }

    // 3. Badges
    if (slot.hasBadges) {
      recycleInlineChildren(slot.badgeWrapEl);
      slot.hasBadges = false;
    }
    if (design.showAuthor && item.badges && item.badges.length > 0) {
      slot.hasBadges = appendBadgesToContainer(slot.badgeWrapEl, item.badges);
    }

    // 4. Author name
    if (item.authorName && design.showAuthor) {
      const nextType = item.authorType || '';
      if (slot.authorType !== nextType) {
        slot.authorEl.className = nextType ? `ytvc-author ytvc-author-${nextType}` : 'ytvc-author';
        slot.authorType = nextType;
      }
      setTextNodeValue(slot.authorTextNode, item.authorName);
      slot.authorEl.hidden = false;
    } else {
      slot.authorEl.hidden = true;
    }

    // 5. Message body (zero-allocation fast path for single plain-text run)
    const runs = item.runs || [];
    if (runs.length === 1 && runs[0].t === 'text') {
      if (!slot.isSimpleMsg) {
        recycleInlineChildren(slot.msgEl);
        slot.msgEl.appendChild(slot.msgTextNode);
        slot.isSimpleMsg = true;
      }
      setTextNodeValue(slot.msgTextNode, runs[0].v);
    } else {
      if (slot.isSimpleMsg) {
        slot.msgEl.textContent = '';
        slot.isSimpleMsg = false;
      } else {
        recycleInlineChildren(slot.msgEl);
      }
      appendRunsToContainer(slot.msgEl, runs);
    }
  }

  function populateSpecialRow(rowEl, item, design) {
    rowEl.textContent = '';
    rowEl.className = 'ytvc-row';

    if (item.deleted) {
      const wrap = doc.createElement('div');
      wrap.className = 'ytvc-normal ytvc-deleted';
      wrap.textContent = '[削除されたメッセージ]';
      rowEl.appendChild(wrap);
      return;
    }

    const card = doc.createElement('div');
    card.className = 'ytvc-card';

    const header = doc.createElement('div');
    header.className = 'ytvc-card-header';
    header.style.backgroundColor = item.headerColor || '#1e88e5';
    header.style.color = item.headerTextColor || '#ffffff';

    if (item.authorPhoto && !design.hideAvatars) {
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
    if (item.authorName && design.showAuthor) {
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
      appendRunsToContainer(body, item.runs);
      card.appendChild(body);
    }

    rowEl.appendChild(card);
  }

  function isNormalItem(item) {
    return (
      !item.deleted &&
      item.kind !== 'superchat' &&
      item.kind !== 'supersticker' &&
      item.kind !== 'membership'
    );
  }

  function acquireRowRecord(item, design) {
    if (isNormalItem(item)) {
      const slot = normalRowPool.pop() || createNormalSlot();
      populateNormalSlot(slot, item, design);
      return slot;
    }
    const rowEl = doc.createElement('div');
    populateSpecialRow(rowEl, item, design);
    return { type: 'special', rowEl };
  }

  function updateRowRecord(rec, item, design) {
    if (rec.type === 'normal' && isNormalItem(item)) {
      populateNormalSlot(rec, item, design);
      return;
    }
    if (rec.type === 'normal') {
      // Transition normal row -> deleted/special in-place
      if (rec.hasBadges) {
        recycleInlineChildren(rec.badgeWrapEl);
        rec.hasBadges = false;
      }
      if (!rec.isSimpleMsg) {
        recycleInlineChildren(rec.msgEl);
        rec.isSimpleMsg = true;
      }
      rec.type = 'special';
    }
    populateSpecialRow(rec.rowEl, item, design);
  }

  function releaseRowRecord(rec) {
    if (!rec || rec.type !== 'normal') return;
    if (normalRowPool.length >= MAX_CHAT_ROW_POOL) return;
    if (rec.hasBadges) {
      recycleInlineChildren(rec.badgeWrapEl);
      rec.hasBadges = false;
    }
    if (!rec.isSimpleMsg) {
      recycleInlineChildren(rec.msgEl);
      rec.msgEl.appendChild(rec.msgTextNode);
      rec.isSimpleMsg = true;
    }
    setTextNodeValue(rec.msgTextNode, '');
    normalRowPool.push(rec);
  }

  function clearPools() {
    normalRowPool.length = 0;
    emojiImgPool.length = 0;
    badgeImgPool.length = 0;
    modTagPool.length = 0;
  }

  return {
    acquireRowRecord,
    updateRowRecord,
    releaseRowRecord,
    clearPools,
    getPoolSize: () => normalRowPool.length,
  };
}

// ---------------------------------------------------------------------------
// Lightweight Chat Controller (Mount, Batched rAF Render & Replay Clock)
// ---------------------------------------------------------------------------

export function createVirtualChatController({
  doc = document,
  designSettings = null,
  onFlowMessages = null,
  shouldSendFlow = () => true,
  maxHistory = VIRTUAL_CHAT_MAX_HISTORY,
  trimBatch = VIRTUAL_CHAT_TRIM_BATCH,
  pausedMaxHistory = VIRTUAL_CHAT_PAUSED_MAX_HISTORY,
} = {}) {
  const model = createChatHistoryModel({ maxHistory, trimBatch, pausedMaxHistory });

  let rootEl = null;
  let viewportEl = null;
  let listEl = null;
  let scrollbarEl = null;
  let scrollbarThumbEl = null;
  let scrollBtnEl = null;
  let resizeObserver = null;
  let mountObserver = null;
  let mountObserverMode = 'none'; // 'none' | 'shallow' | 'bootstrap'
  let mountedHostEl = null;

  let lastThumbH = -1;
  let lastThumbY = -1;
  let scrollbarDrag = null;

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

  const motionPreference = doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)');
  let scrollMotion = null;
  let scrollMotionDistance = 0;

  function cancelScrollMotion(resume = false) {
    if (!scrollMotion) return 0;
    const animation = scrollMotion;
    scrollMotion = null;
    const progress = resume ? animation.effect?.getComputedTiming?.().progress : null;
    const remaining = resume
      ? scrollMotionDistance * (1 - (progress ?? (animation.playState === 'finished' ? 1 : 0)))
      : 0;
    animation.cancel();
    return remaining;
  }

  function stopScrollMotion() {
    pendingLiveSlide = false;
    cancelScrollMotion();
  }

  function onMotionPreferenceChange() {
    if (motionPreference.matches) stopScrollMotion();
  }

  function playScrollMotion(delta) {
    const offset = delta + cancelScrollMotion(true);
    // A catch-up larger than the viewport should snap instead of sliding blank space in.
    if (offset < 1 || offset > viewportHeight) return;
    scrollMotionDistance = offset;
    const animation = listEl.animate(
      [{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0px)' }],
      { duration: LIVE_SCROLL_MOTION_MS, easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)' },
    );
    scrollMotion = animation;
    animation.onfinish = () => {
      if (scrollMotion === animation) scrollMotion = null;
    };
  }

  let flowSettings = designSettings ?? DEFAULT_SETTINGS;
  let design = normalizeDesign(designSettings);
  const domPools = createChatDomPools(doc);

  // Rendered DOM rows keyed by stable item.uid -> rowRecord ({ type, rowEl, ... })
  const rowByUid = new Map();
  const dirtyUids = new Set();

  // Incoming live message batch buffer (leading-edge throttled per RENDER_MIN_INTERVAL_MS)
  let pendingAdds = [];
  let pendingLiveSlide = false;
  motionPreference?.addEventListener?.('change', onMotionPreferenceChange);
  let pendingRender = false;
  let renderRafId = 0;
  let batchTimerId = null;
  let lastRenderAt = 0;

  // Replay queue & synced video playback clock (for /live_chat_replay)
  let replayQueue = [];
  let replayCursor = 0;
  const replaySeenIds = createGenerationalSet(10000);
  const flowSeenIds = createGenerationalSet(10000);
  let replayTickTimerId = null;
  let replayFallbackClockTimerId = null;
  let hasPlaybackSync = false;
  let clockBaseVideoMs = 0;
  let clockBasePerfMs = 0;
  let clockRate = 1;
  let clockPaused = false;
  let clockProgressOnly = false;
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

  function syncOverlayScrollbar() {
    if (!viewportEl || !scrollbarEl || !scrollbarThumbEl) return;
    const clientH = viewportEl.clientHeight || 0;
    const scrollH = viewportEl.scrollHeight || 0;
    const maxScroll = scrollH - clientH;

    if (clientH <= 0 || maxScroll <= 1) {
      if (!scrollbarEl.hidden) {
        scrollbarEl.hidden = true;
      }
      return;
    }

    if (scrollbarEl.hidden) {
      scrollbarEl.hidden = false;
    }

    const trackH = Math.max(1, clientH - 4);
    const thumbH = Math.max(24, Math.min(trackH, Math.round((clientH / scrollH) * trackH)));
    const maxThumbY = Math.max(0, trackH - thumbH);
    const curScroll = Math.max(0, Math.min(maxScroll, viewportEl.scrollTop || 0));
    const thumbY = maxThumbY > 0 ? Math.round((curScroll / maxScroll) * maxThumbY) : 0;

    if (thumbH !== lastThumbH) {
      lastThumbH = thumbH;
      scrollbarThumbEl.style.height = `${thumbH}px`;
    }
    if (thumbY !== lastThumbY) {
      lastThumbY = thumbY;
      scrollbarThumbEl.style.transform = `translateY(${thumbY}px)`;
    }
  }

  function applyScrollbarScrollTop(targetScrollTop) {
    if (!viewportEl) return;
    const maxScroll = getBottomScrollTop();
    const clamped = Math.max(0, Math.min(maxScroll, targetScrollTop));
    viewportEl.scrollTop = clamped;
    lastScrollTop = viewportEl.scrollTop;

    const distFromBottom = maxScroll - lastScrollTop;
    if (distFromBottom > REENGAGE_BOTTOM_THRESHOLD_PX) {
      if (autoScroll) {
        autoScroll = false;
        needsBottomSnap = false;
        if (scrollBtnEl) {
          scrollBtnEl.hidden = false;
        }
      }
    } else if (!autoScroll) {
      autoScroll = true;
      if (scrollBtnEl) {
        scrollBtnEl.hidden = true;
      }
      if (model.items.length > maxHistory) {
        needsTrimToMax = true;
        needsBottomSnap = true;
        scheduleRender(true);
      }
    }
    syncOverlayScrollbar();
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
    // The inner transform must not change the viewport's scrollHeight or thumb.
    const listClipEl = doc.createElement('div');
    listClipEl.className = 'ytvc-list-clip';
    listClipEl.appendChild(listEl);
    viewportEl.appendChild(listClipEl);

    scrollbarEl = doc.createElement('div');
    scrollbarEl.className = 'ytvc-scrollbar';
    scrollbarEl.setAttribute?.('aria-hidden', 'true');
    scrollbarEl.hidden = true;

    scrollbarThumbEl = doc.createElement('div');
    scrollbarThumbEl.className = 'ytvc-scrollbar-thumb';
    scrollbarEl.appendChild(scrollbarThumbEl);

    scrollbarThumbEl.addEventListener('pointerdown', (e) => {
      if (!viewportEl) return;
      if (typeof e.button === 'number' && e.button !== 0) return;
      clearResizeGraceOnUserInput();
      stopScrollMotion();
      e.preventDefault?.();
      e.stopPropagation?.();
      const clientH = viewportEl.clientHeight || 0;
      const scrollH = viewportEl.scrollHeight || 0;
      const maxScroll = Math.max(0, scrollH - clientH);
      const trackH = Math.max(1, clientH - 4);
      const thumbH = Math.max(24, Math.min(trackH, Math.round((clientH / scrollH) * trackH)));
      const maxThumbY = Math.max(0, trackH - thumbH);
      if (maxScroll <= 0 || maxThumbY <= 0) return;

      scrollbarDrag = {
        pointerId: e.pointerId,
        startY: e.clientY,
        startScrollTop: viewportEl.scrollTop || 0,
        maxScroll,
        maxThumbY,
      };
      scrollbarEl.classList.add('ytvc-dragging');
      scrollbarThumbEl.setPointerCapture?.(e.pointerId);
    });

    scrollbarThumbEl.addEventListener('pointermove', (e) => {
      if (!scrollbarDrag) return;
      if (
        scrollbarDrag.pointerId !== undefined &&
        e.pointerId !== undefined &&
        e.pointerId !== scrollbarDrag.pointerId
      ) {
        return;
      }
      const deltaY = e.clientY - scrollbarDrag.startY;
      const nextTop =
        scrollbarDrag.startScrollTop + (deltaY / scrollbarDrag.maxThumbY) * scrollbarDrag.maxScroll;
      applyScrollbarScrollTop(nextTop);
    });

    const endScrollbarDrag = (e) => {
      if (!scrollbarDrag) return;
      if (
        scrollbarDrag.pointerId !== undefined &&
        e?.pointerId !== undefined &&
        e.pointerId !== scrollbarDrag.pointerId
      ) {
        return;
      }
      if (scrollbarDrag.pointerId !== undefined) {
        try {
          scrollbarThumbEl.releasePointerCapture?.(scrollbarDrag.pointerId);
        } catch {
          // ignore
        }
      }
      scrollbarDrag = null;
      scrollbarEl.classList.remove('ytvc-dragging');
    };
    scrollbarThumbEl.addEventListener('pointerup', endScrollbarDrag);
    scrollbarThumbEl.addEventListener('pointercancel', endScrollbarDrag);

    scrollbarEl.addEventListener('pointerdown', (e) => {
      if (!viewportEl || e.target !== scrollbarEl) return;
      if (typeof e.button === 'number' && e.button !== 0) return;
      clearResizeGraceOnUserInput();
      stopScrollMotion();
      e.preventDefault?.();
      const clientH = viewportEl.clientHeight || 0;
      const scrollH = viewportEl.scrollHeight || 0;
      const maxScroll = Math.max(0, scrollH - clientH);
      if (maxScroll <= 0) return;
      const rect = scrollbarEl.getBoundingClientRect?.();
      const trackTop = rect ? rect.top + 2 : 2;
      const trackH = Math.max(1, (rect ? rect.height : clientH) - 4);
      const thumbH = Math.max(24, Math.min(trackH, Math.round((clientH / scrollH) * trackH)));
      const maxThumbY = Math.max(1, trackH - thumbH);
      const clickOffset = e.clientY - trackTop - thumbH / 2;
      const ratio = Math.max(0, Math.min(1, clickOffset / maxThumbY));
      applyScrollbarScrollTop(ratio * maxScroll);
    });

    scrollBtnEl = doc.createElement('button');
    scrollBtnEl.type = 'button';
    scrollBtnEl.className = 'ytvc-scroll-btn';
    scrollBtnEl.textContent = '↓ 新着メッセージ';
    scrollBtnEl.hidden = true;
    scrollBtnEl.addEventListener('click', () => {
      stopScrollMotion();
      autoScroll = true;
      needsBottomSnap = true;
      if (model.items.length > maxHistory) {
        needsTrimToMax = true;
      }
      scrollBtnEl.hidden = true;
      snapToBottom();
      scheduleRender(true);
    });

    // Clear resize grace immediately if the user starts a pointer/touch/keyboard scroll gesture
    viewportEl.addEventListener('pointerdown', clearResizeGraceOnUserInput, { passive: true });
    viewportEl.addEventListener('mousedown', clearResizeGraceOnUserInput, { passive: true });
    viewportEl.addEventListener('touchstart', clearResizeGraceOnUserInput, { passive: true });
    viewportEl.addEventListener('touchmove', stopScrollMotion, { passive: true });
    viewportEl.addEventListener(
      'keydown',
      (e) => {
        clearResizeGraceOnUserInput();
        if (/^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/.test(e.key)) stopScrollMotion();
      },
      { passive: true },
    );

    // Immediately release autoScroll on upward wheel gesture before smooth scroll even begins
    viewportEl.addEventListener(
      'wheel',
      (e) => {
        clearResizeGraceOnUserInput();
        stopScrollMotion();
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
        // Snap writes update lastScrollTop synchronously; only independent scrolls cancel.
        if (Math.abs(curScrollTop - prevScrollTop) > 1) stopScrollMotion();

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
          scheduleRender(true);
          syncOverlayScrollbar();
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
              scheduleRender(true);
            }
          }
        }
        syncOverlayScrollbar();
      },
      { passive: true },
    );

    rootEl.appendChild(viewportEl);
    rootEl.appendChild(scrollbarEl);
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
      stopScrollMotion();
      lastScrollTop = viewportEl.scrollTop;
      if (autoScroll) {
        needsBottomSnap = true;
      }
    }

    if (!resizeObserver && typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (!rect || rect.height <= 0) {
          stopScrollMotion();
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
          stopScrollMotion();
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
            scheduleRender(true);
          } else {
            syncOverlayScrollbar();
          }
        }
      });
      resizeObserver.observe(viewportEl);
    }

    scheduleRender(true);
    return true;
  }

  function startMountWatcher() {
    if (!mountIntoHost()) {
      startBootstrapMountObserver();
    }
  }

  function enqueuePendingAdds(items, liveSlide = false) {
    if (!items || items.length === 0) return;
    pendingLiveSlide = liveSlide && (pendingAdds.length === 0 || pendingLiveSlide);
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
    lastRenderAt = getNowMs();

    // Self-heal if Polymer cleared #item-list (e.g. Top Chat <-> Live Chat switch)
    if (rootEl && !rootEl.isConnected) {
      mountIntoHost();
    }
    if (!isMounted || !viewportEl || !listEl || doc.hidden) return;

    const liveViewportH = viewportEl.clientHeight;
    if (liveViewportH <= 0) {
      stopScrollMotion();
      wasHiddenBySize = true;
      return;
    }
    if (liveViewportH !== viewportHeight) {
      stopScrollMotion();
      markViewportResized(liveViewportH);
      viewportHeight = liveViewportH;
      if (autoScroll) {
        needsBottomSnap = true;
      }
    } else if (lastScrollClientHeight === 0) {
      lastScrollClientHeight = liveViewportH;
    }

    const canSlide =
      pendingLiveSlide &&
      autoScroll &&
      !needsBottomSnap &&
      !needsTrimToMax &&
      !scrollbarDrag &&
      !wasHiddenBySize &&
      rowByUid.size > 0 &&
      dirtyUids.size === 0 &&
      !motionPreference?.matches &&
      typeof listEl.animate === 'function' &&
      viewportEl.clientWidth === viewportWidth;
    const previousBottom = lastScrollTop;
    const hadLayoutChanges = dirtyUids.size > 0;
    pendingLiveSlide = false;

    // Trim the model first, so old rows can be reused in this same frame.
    const added = model.appendItems(pendingAdds);
    pendingAdds.length = 0;
    const evicted = needsTrimToMax
      ? model.trimToMax()
      : model.evictOverflow({ paused: !autoScroll });
    needsTrimToMax = false;
    if (evicted.length > 0) {
      for (let i = 0; i < evicted.length; i++) {
        const uid = evicted[i].uid;
        const rec = rowByUid.get(uid);
        if (rec) {
          rec.rowEl.remove();
          rowByUid.delete(uid);
          domPools.releaseRowRecord(rec);
        }
      }
      if (autoScroll) {
        needsBottomSnap = true;
      }
    }

    if (added.length > 0) {
      const frag = doc.createDocumentFragment();
      for (const item of added) {
        if (evicted.length && !model.getByUid(item.uid)) continue;
        const rec = domPools.acquireRowRecord(item, design);
        rowByUid.set(item.uid, rec);
        frag.appendChild(rec.rowEl);
      }
      listEl.appendChild(frag);
      if (autoScroll) needsBottomSnap = true;
    }

    // Update only rows modified by moderation (deletions / replacements) or visibility toggle
    if (dirtyUids.size > 0) {
      for (const uid of dirtyUids) {
        const rec = rowByUid.get(uid);
        const item = model.getByUid(uid);
        if (rec && item) {
          domPools.updateRowRecord(rec, item, design);
        }
      }
      dirtyUids.clear();
    }

    // Keep the real scroll position at the bottom. Animate only the inner visual
    // offset, using the real delta so wrapped/two-line rows need no height probes.
    if (autoScroll && needsBottomSnap) {
      needsBottomSnap = false;
      snapToBottom();
      const delta = lastScrollTop - previousBottom;
      if (canSlide && added.length > 0 && evicted.length === 0 && delta > 0) {
        playScrollMotion(delta);
      } else if (added.length || evicted.length || hadLayoutChanges) {
        cancelScrollMotion();
      }
    } else {
      if (hadLayoutChanges || evicted.length) cancelScrollMotion();
      if (autoScroll) lastScrollTop = viewportEl.scrollTop;
    }

    if (scrollBtnEl && scrollBtnEl.hidden !== autoScroll) {
      scrollBtnEl.hidden = autoScroll;
    }
    syncOverlayScrollbar();
  }

  function scheduleRender(immediate = false) {
    if (doc.hidden) return;
    if (immediate) {
      if (batchTimerId !== null) {
        nativeClearTimeout(batchTimerId);
        batchTimerId = null;
      }
      pendingRender = true;
      if (!renderRafId) {
        renderRafId = nativeRAF(renderFrame);
      }
      return;
    }
    if (pendingRender) return;
    pendingRender = true;

    const now = getNowMs();
    const elapsed = lastRenderAt > 0 ? now - lastRenderAt : RENDER_MIN_INTERVAL_MS;
    const minDelay = Math.max(0, RENDER_MIN_INTERVAL_MS - elapsed);

    if (minDelay > 0 && batchTimerId === null) {
      batchTimerId = nativeSetTimeout(() => {
        batchTimerId = null;
        if (!renderRafId) {
          renderRafId = nativeRAF(renderFrame);
        }
      }, minDelay);
      return;
    }

    if (!renderRafId) {
      renderRafId = nativeRAF(renderFrame);
    }
  }

  function rememberFlowId(id) {
    return flowSeenIds.remember(id);
  }

  function getFlowDedupeId(item) {
    if (!item) return '';
    if (item.id) return item.id;
    if (item.timestampUsec && item.authorName) {
      return `ts:${item.timestampUsec}:${item.authorName}:${item.kind || ''}`;
    }
    return '';
  }

  function emitToFlowChat(items, spreadMs = 160) {
    if (typeof onFlowMessages !== 'function' || !items?.length) return;
    if (!shouldSendFlow()) {
      // Remember skipped ids so a repeated continuation can't replay stale chat.
      for (const item of items) {
        if (item?.flowMsg) rememberFlowId(getFlowDedupeId(item));
      }
      return;
    }
    const now = performance.now();
    const batch = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const flowMsg = item?.flowMsg;
      if (!flowMsg) continue;
      const dedupeId = getFlowDedupeId(item);
      if (dedupeId && !rememberFlowId(dedupeId)) continue;
      if (item.deleted || !shouldShowFlowMessage(flowMsg.kind, flowSettings)) continue;
      batch.push(
        Object.assign({}, flowMsg, {
          id: dedupeId || undefined,
          delayMs: items.length > 1 ? Math.round((i / items.length) * spreadMs) : 0,
        }),
      );
    }
    if (batch.length > 0) {
      lastFlowSentAt = now;
      onFlowMessages(batch);
    }
  }

  const livePresentation = createLivePresentation({
    now: getNowMs,
    setTimer: nativeSetTimeout,
    clearTimer: nativeClearTimeout,
    maxRows: maxHistory + Math.max(0, trimBatch),
    canPace: () => isMounted && autoScroll && !doc.hidden && !wasHiddenBySize,
    onSlice(items, emitFlow, paced = false) {
      enqueuePendingAdds(items, emitFlow && !doc.hidden);
      scheduleRender();
      if (emitFlow && !doc.hidden) emitToFlowChat(items, paced ? 64 : 160);
      else {
        // Do not send queued items to the overlay after returning to the tab.
        for (const item of items) {
          if (item.flowMsg) rememberFlowId(getFlowDedupeId(item));
        }
      }
    },
  });

  // ---- Replay Timeline Scheduler (for /live_chat_replay) ----
  const REPLAY_FLOW_WINDOW_MS = 2500;
  const MAX_REPLAY_FLOW_BURST = 32;

  function getCurrentReplayTimeMs() {
    if (clockPaused || clockProgressOnly || clockBasePerfMs === 0) return clockBaseVideoMs;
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
      if (id && !replaySeenIds.remember(id)) continue;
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
      const msg = entry.item.flowMsg;
      if (
        entry.offsetMs >= curMs - REPLAY_FLOW_WINDOW_MS &&
        msg &&
        shouldShowFlowMessage(msg.kind, flowSettings)
      ) {
        flowCandidates.push(entry.item);
      }
      replayCursor++;
    }

    if (panelItems.length > 0) {
      enqueuePendingAdds(panelItems);
      scheduleRender();
    }

    if (flowCandidates.length > 0) {
      // Keep the most recent ordinary comments before filling any remaining
      // replay slots with special messages. Preserve timeline order for delays.
      if (flowCandidates.length > MAX_REPLAY_FLOW_BURST) {
        let drop = flowCandidates.length - MAX_REPLAY_FLOW_BURST;
        const selected = flowCandidates.filter((item) => {
          if (drop === 0 || item.flowMsg.kind === 'normal') return true;
          drop--;
          return false;
        });
        emitToFlowChat(selected.slice(drop));
      } else {
        emitToFlowChat(flowCandidates);
      }
    }

    // Compact consumed prefix occasionally
    if (replayCursor > 256) {
      replayQueue = replayQueue.slice(replayCursor);
      replayCursor = 0;
    }

    if (replayCursor < replayQueue.length && !clockPaused && !clockProgressOnly) {
      const nextOffsetMs = replayQueue[replayCursor].offsetMs;
      const waitMs = Math.max(40, Math.min(500, Math.round((nextOffsetMs - curMs) / clockRate)));
      replayTickTimerId = nativeSetTimeout(drainReplayQueue, waitMs);
    }
  }

  function syncPlaybackClock({
    currentTimeMs,
    playbackRate = 1,
    paused = false,
    progressOnly = false,
  }) {
    if (!Number.isFinite(currentTimeMs)) return;
    clearFallbackClockTimer();
    const prevMs = hasPlaybackSync ? getCurrentReplayTimeMs() : currentTimeMs;
    // Holodex stops posting when paused and sends no separate seek events.
    if (progressOnly && currentTimeMs < prevMs - 2500) {
      handleSeek('seeking', currentTimeMs);
    }
    clockProgressOnly = progressOnly;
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

  function handleSeek(phase = 'seeking', targetTimeMs = null) {
    // Only clear buffers when the seek starts; do NOT wipe freshly-fetched seek chunks on 'seeked'
    if (phase === 'seeked') {
      if (Number.isFinite(targetTimeMs)) {
        clockBaseVideoMs = targetTimeMs;
        clockBasePerfMs = performance.now();
        hasPlaybackSync = true;
      }
      if (!clockPaused && replayCursor < replayQueue.length) {
        drainReplayQueue();
      }
      return;
    }

    stopScrollMotion();
    if (Number.isFinite(targetTimeMs) && hasPlaybackSync) {
      const curMs = getCurrentReplayTimeMs();
      // 1. In-place micro-seek (e.g. MSE quality/resolution switch): keep buffered replay queue & chat intact
      if (Math.abs(targetTimeMs - curMs) <= 2500) {
        return;
      }
      // 2. Forward seek within already-buffered replay queue: YouTube won't re-fetch this chunk,
      //    so preserve future queued messages and advance the cursor cleanly to the new timestamp.
      const lastQueuedOffsetMs =
        replayQueue.length > replayCursor
          ? replayQueue[replayQueue.length - 1].offsetMs
          : -Infinity;
      if (targetTimeMs > curMs && targetTimeMs <= lastQueuedOffsetMs) {
        stopReplayTimer();
        clockBaseVideoMs = targetTimeMs;
        clockBasePerfMs = performance.now();
        const skippedItems = [];
        while (
          replayCursor < replayQueue.length &&
          replayQueue[replayCursor].offsetMs <= targetTimeMs + 180
        ) {
          skippedItems.push(replayQueue[replayCursor].item);
          replayCursor++;
        }
        if (skippedItems.length > 0) {
          enqueuePendingAdds(skippedItems);
          scheduleRender();
        }
        if (!clockPaused && replayCursor < replayQueue.length) {
          drainReplayQueue();
        }
        return;
      }
    }

    stopReplayTimer();
    replayQueue = [];
    replayCursor = 0;
    replaySeenIds.clear();
    flowSeenIds.clear();
    pendingAdds = [];
    livePresentation.reset();
    dirtyUids.clear();
    model.clear();
    for (const rec of rowByUid.values()) {
      domPools.releaseRowRecord(rec);
    }
    rowByUid.clear();
    if (listEl) {
      listEl.textContent = '';
    }
    autoScroll = true;
    needsBottomSnap = true;
    needsTrimToMax = false;
    scheduleRender(true);
  }

  // ---- Main Consumer for Chat Interceptor ----
  function handleInterceptedPayload(payload) {
    if (!payload) return;

    const live =
      !payload.isInitial &&
      payload.source === 'get_live_chat' &&
      !payload.replayAdds?.length &&
      !doc.location?.pathname?.startsWith('/live_chat_replay');

    // Apply moderation before dispatching any remaining cohort or fresh add.
    let transformItem = null;
    if (
      payload.deletesById?.length ||
      payload.deletesByAuthor?.length ||
      payload.replacements?.length
    ) {
      const ids = new Set(payload.deletesById);
      const authors = new Set(payload.deletesByAuthor);
      const replacements = new Map(
        payload.replacements?.map((rep) => [rep.targetItemId, rep.item]),
      );
      transformItem = (item) => {
        if (replacements.has(item.id)) return replacements.get(item.id);
        if (ids.has(item.id) || authors.has(item.authorExternalChannelId)) {
          return { ...item, deleted: true };
        }
        return item;
      };
      livePresentation.updatePending(transformItem);
      if (live) {
        for (let i = 0; i < pendingAdds.length; i++) pendingAdds[i] = transformItem(pendingAdds[i]);
      }
    }

    // 1. Live additions
    if (
      payload.isInitial ||
      payload.replayAdds?.length ||
      payload.source === 'get_live_chat_replay'
    ) {
      livePresentation.reset({ preserveRows: true });
    }
    if (payload.adds?.length > 0) {
      const adds = live && transformItem ? payload.adds.map(transformItem) : payload.adds;
      if (live && !doc.hidden) {
        livePresentation.enqueue(adds);
      } else {
        // Own sends (and non-paced updates) cannot overtake earlier rows.
        livePresentation.flush(!doc.hidden);
        enqueuePendingAdds(adds);
        scheduleRender(payload.source === 'send_message');
        if (payload.isInitial) {
          for (const item of adds) {
            const id = getFlowDedupeId(item);
            if (id) rememberFlowId(id);
          }
        } else {
          emitToFlowChat(adds);
        }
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

    // 3. Preserve replay's existing post-queue moderation ordering.
    if (!live && transformItem) {
      for (let i = 0; i < pendingAdds.length; i++) pendingAdds[i] = transformItem(pendingAdds[i]);
    }
    // Update moderation targets that already have rendered rows.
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
    stopScrollMotion();
    livePresentation.reset({ preserveRows: true });
    if (!doc.hidden) {
      if (autoScroll) {
        needsBottomSnap = true;
      }
      scheduleRender(true);
    }
  };
  doc.addEventListener('visibilitychange', onVisibilityChange, { passive: true });

  function applyDesignSettings(nextSettings) {
    if (!nextSettings || typeof nextSettings !== 'object') return;
    flowSettings = nextSettings;
    const next = normalizeDesign(nextSettings);

    const visibilityFieldsChanged =
      next.hideAvatars !== design.hideAvatars ||
      next.showTime !== design.showTime ||
      next.showAuthor !== design.showAuthor;

    const changed =
      visibilityFieldsChanged ||
      next.fontFamily !== design.fontFamily ||
      next.avatarSize !== design.avatarSize ||
      next.twoLine !== design.twoLine ||
      next.timeFontSize !== design.timeFontSize ||
      next.authorFontSize !== design.authorFontSize ||
      next.messageFontSize !== design.messageFontSize ||
      next.rowPaddingY !== design.rowPaddingY ||
      next.rowPaddingX !== design.rowPaddingX ||
      next.avatarGap !== design.avatarGap ||
      next.lineHeight !== design.lineHeight;

    if (!changed) return;
    stopScrollMotion();
    design = next;
    syncDesignToRoot();

    if (visibilityFieldsChanged && rowByUid.size > 0) {
      for (const uid of rowByUid.keys()) {
        dirtyUids.add(uid);
      }
    }

    if (autoScroll || visibilityFieldsChanged) {
      if (autoScroll) {
        needsBottomSnap = true;
      }
      scheduleRender(true);
    }
  }

  function refreshViewport() {
    stopScrollMotion();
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
      scheduleRender(true);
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
    motionPreference?.removeEventListener?.('change', onMotionPreferenceChange);
    stopScrollMotion();
    livePresentation.reset();
    stopReplayTimer();
    clearFallbackClockTimer();
    if (renderRafId) {
      nativeCancelRAF(renderRafId);
      renderRafId = 0;
    }
    if (batchTimerId !== null) {
      nativeClearTimeout(batchTimerId);
      batchTimerId = null;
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
    domPools.clearPools();
    isMounted = false;
    scrollbarDrag = null;
    lastThumbH = -1;
    lastThumbY = -1;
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
      pooledRows: domPools.getPoolSize(),
      lastFlowSentAt,
    }),
  };
}
