// ---------------------------------------------------------------------------
// Memory Caches (Multi-Font Width: 8x30000, Emoji: 1000) & DOM Node Pools
// ---------------------------------------------------------------------------
// Trades extra RAM for zero-churn O(1) read-only generational caches and full
// DOM node recycling across both plain-text and emoji/rich danmaku comments.

import {
  MAX_EMOJI_CACHE,
  MAX_EMOJI_IMG_POOL,
  MAX_RICH_NODE_POOL,
  MAX_SPAN_NODE_POOL,
  MAX_TEXT_NODE_POOL,
  MAX_WIDTH_CACHE,
} from '../shared/constants.js';
import { createGenerationalMap } from '../shared/utils.js';

const MAX_FONT_BUCKETS = 8;
const MAX_TEXT_FRAGMENT_CACHE = 15000;

export function makeWidthCacheKey(msg) {
  const runs = Array.isArray(msg.runs) ? msg.runs : [];
  if (msg.kind === 'normal') {
    if (runs.length === 1 && runs[0].t === 'text') {
      return `N:${runs[0].v}`;
    }
    let key = 'NM:';
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (r.t === 'text') key += `T:${r.v}\x1f`;
      else if (r.t === 'emoji') key += `E:${r.src}\x1f`;
    }
    return key;
  }
  let key = `P:${msg.kind}:${msg.amount || ''}:${msg.badgeText || ''}:${msg.stickerUrl || ''}:`;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (r.t === 'text') key += `T:${r.v}\x1f`;
    else if (r.t === 'emoji') key += `E:${r.src}\x1f`;
  }
  return key;
}

export function createMetricsCache() {
  // Multi-font width caches: switching Normal <-> Theater <-> Fullscreen never discards cached widths
  const fontBuckets = new Map(); // fontKey -> { widthCache, textCache }
  const emojiCache = createGenerationalMap(MAX_EMOJI_CACHE);
  const textNodePool = []; // recycled <div class="ytfc-comment ytfc-text-only">
  const richNodePool = []; // recycled <div class="ytfc-comment ...">
  const spanNodePool = []; // recycled <span class="ytfc-...">
  const emojiImgPool = []; // recycled <img class="ytfc-emoji ...">
  let activeFontKey = '';
  let activeBucket = null;

  const measureCanvas =
    typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(1, 1)
      : Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
  const measureCtx = measureCanvas.getContext('2d');
  let lastMeasureFont = '';

  function getFontBucket(fontKey) {
    if (fontKey === activeFontKey && activeBucket) {
      return activeBucket;
    }
    let bucket = fontBuckets.get(fontKey);
    if (!bucket) {
      if (fontBuckets.size >= MAX_FONT_BUCKETS) {
        const oldestKey = fontBuckets.keys().next().value;
        fontBuckets.delete(oldestKey);
      }
      bucket = {
        widthCache: createGenerationalMap(MAX_WIDTH_CACHE),
        textCache: createGenerationalMap(MAX_TEXT_FRAGMENT_CACHE),
        badgeCache: createGenerationalMap(256),
      };
      fontBuckets.set(fontKey, bucket);
    }
    activeFontKey = fontKey;
    activeBucket = bucket;
    return bucket;
  }

  function setMeasureFont(fontStr) {
    if (lastMeasureFont !== fontStr) {
      measureCtx.font = fontStr;
      lastMeasureFont = fontStr;
    }
  }

  function syncWidthCacheFont(fontPx, fontFamily) {
    getFontBucket(`${fontPx}|${fontFamily}`);
  }

  function getEmojiEntry(url) {
    if (!url) return null;
    const existing = emojiCache.get(url);
    if (existing !== undefined) {
      return existing;
    }

    // Keep decoded emoji bitmaps warm in Chromium's image cache & record aspect ratio
    const img = new Image();
    img.decoding = 'async';
    const entry = {
      img,
      status: 'loading', // 'loading' | 'ready' | 'error'
      width: 0,
      height: 0,
      aspectRatio: 1,
    };
    img.onload = () => {
      entry.status = 'ready';
      entry.width = img.naturalWidth || 0;
      entry.height = img.naturalHeight || 0;
      entry.aspectRatio = entry.width > 0 && entry.height > 0 ? entry.width / entry.height : 1;
    };
    img.onerror = () => {
      entry.status = 'error';
    };

    emojiCache.set(url, entry);
    img.src = url;
    return entry;
  }

  function measureTextCached(bucket, fontStr, text) {
    const cached = bucket.textCache.get(text);
    if (cached !== undefined) return cached;
    setMeasureFont(fontStr);
    const w = measureCtx.measureText(text).width;
    bucket.textCache.set(text, w);
    return w;
  }

  function estimateCommentWidth(msg, fontPx, fontFamily) {
    const bucket = getFontBucket(`${fontPx}|${fontFamily}`);
    const key = makeWidthCacheKey(msg);
    const cached = bucket.widthCache.get(key);
    if (cached !== undefined) {
      return cached;
    }

    const fontStr = `700 ${fontPx}px ${fontFamily}`;
    const isPill =
      msg.kind === 'superchat' || msg.kind === 'supersticker' || msg.kind === 'membership';
    const itemGap = fontPx * 0.25;
    const emojiH = fontPx * 1.18;
    const stickerH = fontPx * 1.75;

    let totalW = 0;
    let itemCount = 0;
    let allImagesReady = true;

    // Badge pill width (Super Chat amount / Membership label)
    let badgeLabel = '';
    if (msg.kind === 'superchat' || msg.kind === 'supersticker') {
      badgeLabel = msg.amount || '';
    } else if (msg.kind === 'membership') {
      badgeLabel = msg.badgeText ? `★ ${msg.badgeText}` : '★ メンバーシップ';
    }
    if (badgeLabel) {
      const badgePx = Math.max(10, Math.round(fontPx * 0.84));
      // Amounts and membership labels repeat even when the message body changes.
      let badgeWidth = bucket.badgeCache.get(badgeLabel);
      if (badgeWidth === undefined) {
        setMeasureFont(`800 ${badgePx}px ${fontFamily}`);
        badgeWidth = measureCtx.measureText(badgeLabel).width + badgePx * 0.84;
        bucket.badgeCache.set(badgeLabel, badgeWidth);
      }
      totalW += badgeWidth;
      itemCount++;
    }

    // Super Sticker width
    if (msg.kind === 'supersticker' && msg.stickerUrl) {
      const entry = getEmojiEntry(msg.stickerUrl);
      if (entry && entry.status === 'loading') allImagesReady = false;
      const ratio = entry && entry.status === 'ready' ? entry.aspectRatio : 1;
      totalW += stickerH * ratio;
      itemCount++;
    }

    // Text & inline emoji runs
    if (Array.isArray(msg.runs) && msg.runs.length > 0) {
      for (let i = 0; i < msg.runs.length; i++) {
        const run = msg.runs[i];
        if (run.t === 'text' && run.v) {
          totalW += measureTextCached(bucket, fontStr, run.v);
          itemCount++;
        } else if (run.t === 'emoji' && run.src) {
          const entry = getEmojiEntry(run.src);
          if (entry && entry.status === 'loading') allImagesReady = false;
          const ratio = entry && entry.status === 'ready' ? entry.aspectRatio : 1;
          totalW += emojiH * ratio;
          itemCount++;
        }
      }
    }

    if (itemCount > 1) {
      totalW += (itemCount - 1) * itemGap;
    }

    // Add pill padding + small safety margin so comments never clip prematurely on left edge
    const extra = isPill ? fontPx * 0.96 + 16 : 8;
    const estimated = Math.max(Math.ceil(totalW + extra), fontPx);

    if (allImagesReady) {
      bucket.widthCache.set(key, estimated);
    }
    return estimated;
  }

  function acquirePlainTextNode(text) {
    if (textNodePool.length > 0) {
      const node = textNodePool.pop();
      node.firstChild.data = text;
      return node;
    }
    const node = document.createElement('div');
    node.className = 'ytfc-comment ytfc-text-only';
    node.appendChild(document.createTextNode(text));
    return node;
  }

  function releasePlainTextNode(node) {
    if (textNodePool.length >= MAX_TEXT_NODE_POOL) return;
    if (node.firstChild && node.firstChild.nodeType === Node.TEXT_NODE) {
      node.firstChild.data = '';
      textNodePool.push(node);
    }
  }

  function acquireRichNode(className) {
    const node = richNodePool.pop() || document.createElement('div');
    if (node.className !== className) {
      node.className = className;
    }
    return node;
  }

  function acquireSpanNode(className, text) {
    let span = spanNodePool.pop();
    if (!span) {
      span = document.createElement('span');
      span.appendChild(document.createTextNode(text));
    } else if (span.firstChild && span.firstChild.nodeType === Node.TEXT_NODE) {
      span.firstChild.data = text;
    } else {
      span.textContent = text;
    }
    if (span.className !== className) {
      span.className = className;
    }
    return span;
  }

  function acquireEmojiImgNode(className, src, alt, width, height) {
    let img = emojiImgPool.pop();
    if (!img) {
      img = document.createElement('img');
      img.decoding = 'async';
    }
    if (img.className !== className) img.className = className;
    if (img.src !== src) img.src = src;
    img.alt = alt || '';
    img.width = width;
    img.height = height;
    return img;
  }

  function releaseRichCommentNode(node) {
    if (!node) return;
    let child = node.lastChild;
    while (child) {
      const prev = child.previousSibling;
      node.removeChild(child);
      if (child.tagName === 'SPAN' && spanNodePool.length < MAX_SPAN_NODE_POOL) {
        if (child.firstChild && child.firstChild.nodeType === Node.TEXT_NODE) {
          child.firstChild.data = '';
        } else {
          child.textContent = '';
        }
        spanNodePool.push(child);
      } else if (child.tagName === 'IMG' && emojiImgPool.length < MAX_EMOJI_IMG_POOL) {
        emojiImgPool.push(child);
      }
      child = prev;
    }
    if (node.style && node.style.length > 0) {
      node.style.removeProperty('--ytfc-accent');
    }
    if (richNodePool.length < MAX_RICH_NODE_POOL) {
      richNodePool.push(node);
    }
  }

  return {
    syncWidthCacheFont,
    getEmojiEntry,
    estimateCommentWidth,
    acquirePlainTextNode,
    releasePlainTextNode,
    acquireRichNode,
    acquireSpanNode,
    acquireEmojiImgNode,
    releaseRichCommentNode,
  };
}
