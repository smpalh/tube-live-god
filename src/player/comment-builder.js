// ---------------------------------------------------------------------------
// Comment DOM Builder & Unicode Emoji Splitting (Pooled + Memoized)
// ---------------------------------------------------------------------------

import { createGenerationalMap } from '../shared/utils.js';

export const UNICODE_EMOJI_FAST_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]|\u20E3/u;

const EMOJI_PRESENTATION_RE = /\p{Emoji_Presentation}/u;
const EXTENDED_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;
const REGIONAL_FLAG_RE = /^[\u{1F1E6}-\u{1F1FF}]{2}$/u;
const KEYCAP_RE = /^[#*0-9]\uFE0F?\u20E3$/u;

const graphemeSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

// Memoize expensive Intl.Segmenter + Unicode regex splits (trades RAM to skip repeat segmentation)
const unicodeSplitCache = createGenerationalMap(10000);

export function isUnicodeEmojiSegment(seg) {
  return (
    EMOJI_PRESENTATION_RE.test(seg) ||
    (EXTENDED_PICTOGRAPHIC_RE.test(seg) && seg.includes('\uFE0F')) ||
    REGIONAL_FLAG_RE.test(seg) ||
    KEYCAP_RE.test(seg)
  );
}

function getUnicodeSplitChunks(text) {
  const cached = unicodeSplitCache.get(text);
  if (cached !== undefined) return cached;

  const chunks = [];
  let buf = '';
  let bufIsEmoji = null;

  const pushChunk = () => {
    if (!buf) return;
    chunks.push({ text: buf, isEmoji: bufIsEmoji });
    buf = '';
  };

  if (graphemeSegmenter) {
    for (const part of graphemeSegmenter.segment(text)) {
      const seg = part.segment;
      const isEmoji = isUnicodeEmojiSegment(seg);
      if (bufIsEmoji !== null && isEmoji !== bufIsEmoji) {
        pushChunk();
      }
      bufIsEmoji = isEmoji;
      buf += seg;
    }
  } else {
    for (const seg of text) {
      const isEmoji = isUnicodeEmojiSegment(seg);
      if (bufIsEmoji !== null && isEmoji !== bufIsEmoji) {
        pushChunk();
      }
      bufIsEmoji = isEmoji;
      buf += seg;
    }
  }
  pushChunk();

  unicodeSplitCache.set(text, chunks);
  return chunks;
}

function createSpan(className, text, metricsCache) {
  if (metricsCache && typeof metricsCache.acquireSpanNode === 'function') {
    return metricsCache.acquireSpanNode(className, text);
  }
  const span = document.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}

function createEmojiImg(className, src, alt, width, height, metricsCache) {
  if (metricsCache && typeof metricsCache.acquireEmojiImgNode === 'function') {
    return metricsCache.acquireEmojiImgNode(className, src, alt, width, height);
  }
  const img = document.createElement('img');
  img.className = className;
  img.src = src;
  img.alt = alt || '';
  img.decoding = 'async';
  img.height = height;
  img.width = width;
  return img;
}

export function appendTextWithUnicodeEmojiSplit(parent, text, settings, metricsCache = null) {
  // Fast path: skip Intl.Segmenter when emoji opacity matches text opacity or no Unicode emoji exists
  if (settings.standardEmojiOpacity === settings.opacity || !UNICODE_EMOJI_FAST_RE.test(text)) {
    parent.appendChild(createSpan('ytfc-text', text, metricsCache));
    return;
  }

  const chunks = getUnicodeSplitChunks(text);
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    parent.appendChild(
      createSpan(chunk.isEmoji ? 'ytfc-std-emoji' : 'ytfc-text', chunk.text, metricsCache),
    );
  }
}

export function buildCommentElement(msg, fontPx, settings, metricsCache) {
  // Ultra-fast pooled single-node path for plain-text normal comments (majority of live chat)
  if (
    msg.kind === 'normal' &&
    Array.isArray(msg.runs) &&
    msg.runs.length === 1 &&
    msg.runs[0].t === 'text' &&
    msg.runs[0].v &&
    (settings.standardEmojiOpacity === settings.opacity ||
      !UNICODE_EMOJI_FAST_RE.test(msg.runs[0].v))
  ) {
    return {
      el: metricsCache.acquirePlainTextNode(msg.runs[0].v),
      poolable: true,
      poolMode: 'plain',
    };
  }

  let className = 'ytfc-comment';
  if (msg.kind === 'superchat') className = 'ytfc-comment ytfc-superchat';
  else if (msg.kind === 'supersticker') className = 'ytfc-comment ytfc-supersticker';
  else if (msg.kind === 'membership') className = 'ytfc-comment ytfc-membership';

  const canPoolRich = Boolean(metricsCache && typeof metricsCache.acquireRichNode === 'function');
  const node = canPoolRich
    ? metricsCache.acquireRichNode(className)
    : Object.assign(document.createElement('div'), { className });

  if (msg.accentColor) {
    node.style.setProperty('--ytfc-accent', msg.accentColor);
  }

  if (msg.kind === 'superchat' || msg.kind === 'supersticker') {
    if (msg.amount) {
      node.appendChild(createSpan('ytfc-badge-pill', msg.amount, metricsCache));
    }
  } else if (msg.kind === 'membership') {
    const badgeText = msg.badgeText ? `★ ${msg.badgeText}` : '★ メンバーシップ';
    node.appendChild(createSpan('ytfc-badge-pill', badgeText, metricsCache));
  }

  if (msg.kind === 'supersticker' && msg.stickerUrl) {
    const entry = metricsCache.getEmojiEntry(msg.stickerUrl);
    const stH = Math.round(fontPx * 1.35);
    const stW = Math.round(stH * (entry && entry.status === 'ready' ? entry.aspectRatio : 1));
    node.appendChild(
      createEmojiImg(
        'ytfc-sticker',
        msg.stickerUrl,
        msg.amount || 'Super Sticker',
        stW,
        stH,
        metricsCache,
      ),
    );
  }

  if (Array.isArray(msg.runs)) {
    const emojiH = Math.round(fontPx * 1.18);
    for (let i = 0; i < msg.runs.length; i++) {
      const run = msg.runs[i];
      if (run.t === 'text' && run.v) {
        appendTextWithUnicodeEmojiSplit(node, run.v, settings, metricsCache);
      } else if (run.t === 'emoji' && run.src) {
        const entry = metricsCache.getEmojiEntry(run.src);
        const emojiW = Math.round(
          emojiH * (entry && entry.status === 'ready' ? entry.aspectRatio : 1),
        );
        node.appendChild(
          createEmojiImg(
            run.isCustom ? 'ytfc-emoji ytfc-custom-emoji' : 'ytfc-emoji',
            run.src,
            run.alt || '',
            emojiW,
            emojiH,
            metricsCache,
          ),
        );
      }
    }
  }

  return { el: node, poolable: false, poolMode: canPoolRich ? 'rich' : 'none' };
}
