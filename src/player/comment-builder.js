// ---------------------------------------------------------------------------
// Comment DOM Builder & Unicode Emoji Splitting
// ---------------------------------------------------------------------------

export const UNICODE_EMOJI_FAST_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]|\u20E3/u;

const graphemeSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

export function isUnicodeEmojiSegment(seg) {
  return (
    /\p{Emoji_Presentation}/u.test(seg) ||
    (/\p{Extended_Pictographic}/u.test(seg) && seg.includes('\uFE0F')) ||
    /^[\u{1F1E6}-\u{1F1FF}]{2}$/u.test(seg) ||
    /^[#*0-9]\uFE0F?\u20E3$/u.test(seg)
  );
}

export function appendTextWithUnicodeEmojiSplit(parent, text, settings) {
  // Fast path: skip Intl.Segmenter when emoji opacity matches text opacity or no Unicode emoji exists
  if (settings.standardEmojiOpacity === settings.opacity || !UNICODE_EMOJI_FAST_RE.test(text)) {
    const span = document.createElement('span');
    span.className = 'ytfc-text';
    span.textContent = text;
    parent.appendChild(span);
    return;
  }

  const segments = graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(text), (s) => s.segment)
    : Array.from(text);

  let buf = '';
  let bufIsEmoji = null;

  const flush = () => {
    if (!buf) return;
    const span = document.createElement('span');
    span.className = bufIsEmoji ? 'ytfc-std-emoji' : 'ytfc-text';
    span.textContent = buf;
    parent.appendChild(span);
    buf = '';
  };

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const isEmoji = isUnicodeEmojiSegment(seg);
    if (bufIsEmoji !== null && isEmoji !== bufIsEmoji) {
      flush();
    }
    bufIsEmoji = isEmoji;
    buf += seg;
  }
  flush();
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
    return { el: metricsCache.acquirePlainTextNode(msg.runs[0].v), poolable: true };
  }

  const node = document.createElement('div');
  let className = 'ytfc-comment';
  if (msg.kind === 'superchat') className = 'ytfc-comment ytfc-superchat';
  else if (msg.kind === 'supersticker') className = 'ytfc-comment ytfc-supersticker';
  else if (msg.kind === 'membership') className = 'ytfc-comment ytfc-membership';
  node.className = className;

  if (msg.accentColor) {
    node.style.setProperty('--ytfc-accent', msg.accentColor);
  }

  if (msg.kind === 'superchat' || msg.kind === 'supersticker') {
    if (msg.amount) {
      const badge = document.createElement('span');
      badge.className = 'ytfc-badge-pill';
      badge.textContent = msg.amount;
      node.appendChild(badge);
    }
  } else if (msg.kind === 'membership') {
    const badge = document.createElement('span');
    badge.className = 'ytfc-badge-pill';
    badge.textContent = msg.badgeText ? `★ ${msg.badgeText}` : '★ メンバーシップ';
    node.appendChild(badge);
  }

  if (msg.kind === 'supersticker' && msg.stickerUrl) {
    const entry = metricsCache.getEmojiEntry(msg.stickerUrl);
    const stickerImg = document.createElement('img');
    stickerImg.className = 'ytfc-sticker';
    stickerImg.src = msg.stickerUrl;
    stickerImg.alt = msg.amount || 'Super Sticker';
    stickerImg.decoding = 'async';
    const stH = Math.round(fontPx * 1.35);
    stickerImg.height = stH;
    stickerImg.width = Math.round(
      stH * (entry && entry.status === 'ready' ? entry.aspectRatio : 1),
    );
    node.appendChild(stickerImg);
  }

  if (Array.isArray(msg.runs)) {
    const emojiH = Math.round(fontPx * 1.18);
    for (let i = 0; i < msg.runs.length; i++) {
      const run = msg.runs[i];
      if (run.t === 'text' && run.v) {
        appendTextWithUnicodeEmojiSplit(node, run.v, settings);
      } else if (run.t === 'emoji' && run.src) {
        const entry = metricsCache.getEmojiEntry(run.src);
        const img = document.createElement('img');
        img.className = run.isCustom ? 'ytfc-emoji ytfc-custom-emoji' : 'ytfc-emoji';
        img.src = run.src;
        img.alt = run.alt || '';
        img.decoding = 'async';
        img.height = emojiH;
        img.width = Math.round(
          emojiH * (entry && entry.status === 'ready' ? entry.aspectRatio : 1),
        );
        node.appendChild(img);
      }
    }
  }

  return { el: node, poolable: false };
}
