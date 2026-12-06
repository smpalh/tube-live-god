// ---------------------------------------------------------------------------
// Memory Caches (Width: 4000, Emoji: 100) & Plain-Text DOM Pool (120)
// ---------------------------------------------------------------------------

import { MAX_EMOJI_CACHE, MAX_TEXT_NODE_POOL, MAX_WIDTH_CACHE } from '../shared/constants.js';

function touchLru(map, key, val) {
  map.delete(key);
  map.set(key, val);
}

function setLru(map, key, val, maxSize) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    map.delete(oldestKey);
  }
  map.set(key, val);
}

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
  const widthCache = new Map(); // comment key -> measured px width (max 4000)
  const emojiCache = new Map(); // emoji URL -> { img, status, width, height, aspectRatio } (max 100)
  const textNodePool = []; // recycled <div class="ytfc-comment ytfc-text-only"> (max 120)
  let widthCacheFontKey = '';

  const measureCanvas =
    typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(1, 1)
      : Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
  const measureCtx = measureCanvas.getContext('2d');
  let lastMeasureFont = '';

  function setMeasureFont(fontStr) {
    if (lastMeasureFont !== fontStr) {
      measureCtx.font = fontStr;
      lastMeasureFont = fontStr;
    }
  }

  function syncWidthCacheFont(fontPx, fontFamily) {
    const nextFontKey = `${fontPx}|${fontFamily}`;
    if (nextFontKey !== widthCacheFontKey) {
      widthCacheFontKey = nextFontKey;
      widthCache.clear();
    }
  }

  function getEmojiEntry(url) {
    if (!url) return null;
    const existing = emojiCache.get(url);
    if (existing) {
      touchLru(emojiCache, url, existing);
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

    setLru(emojiCache, url, entry, MAX_EMOJI_CACHE);
    img.src = url;
    return entry;
  }

  function estimateCommentWidth(msg, fontPx, fontFamily) {
    const key = makeWidthCacheKey(msg);
    const cached = widthCache.get(key);
    if (cached !== undefined) {
      touchLru(widthCache, key, cached);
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
      setMeasureFont(`800 ${badgePx}px ${fontFamily}`);
      totalW += measureCtx.measureText(badgeLabel).width + badgePx * 0.84;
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
      setMeasureFont(fontStr);
      for (let i = 0; i < msg.runs.length; i++) {
        const run = msg.runs[i];
        if (run.t === 'text' && run.v) {
          totalW += measureCtx.measureText(run.v).width;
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
      setLru(widthCache, key, estimated, MAX_WIDTH_CACHE);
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

  return {
    syncWidthCacheFont,
    getEmojiEntry,
    estimateCommentWidth,
    acquirePlainTextNode,
    releasePlainTextNode,
  };
}
