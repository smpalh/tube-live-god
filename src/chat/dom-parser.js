// ---------------------------------------------------------------------------
// Live Chat DOM Parsers (YouTube Boost Chat & Standard YouTube Live Chat)
// ---------------------------------------------------------------------------

import { DEFAULT_ACCENT_MEMBERSHIP, DEFAULT_ACCENT_SUPERCHAT } from '../shared/constants.js';
import { hasVisibleRuns, normalizeRuns } from '../shared/utils.js';

export function extractRuns(root) {
  const runs = [];
  if (!root) return runs;

  const walk = (node) => {
    if (!node) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const text = node.textContent;
      if (text) {
        runs.push({ t: 'text', v: text });
      }
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const tag = node.tagName;
    // CRITICAL for YouTube Boost Chat: skip <bst-tooltip> so emoji shortcut text isn't duplicated
    if (tag === 'BST-TOOLTIP' || node.classList?.contains('bst-tooltip')) {
      return;
    }

    if (tag === 'IMG') {
      const src = node.getAttribute('src') || node.src || '';
      const alt = node.getAttribute('alt') || '';
      if (src) {
        const customAttr = node.getAttribute('is-custom-emoji');
        const isCustom =
          customAttr === 'true' ||
          (customAttr !== 'false' && /yt3\.(ggpht|googleusercontent)\.com/i.test(src));
        runs.push({ t: 'emoji', src, alt, isCustom });
      } else if (alt) {
        runs.push({ t: 'text', v: alt });
      }
      return;
    }

    if (tag === 'BR') {
      runs.push({ t: 'text', v: ' ' });
      return;
    }

    for (const child of node.childNodes) {
      walk(child);
    }
  };

  walk(root);
  return normalizeRuns(runs);
}

export function extractCssUrl(val) {
  if (!val) return '';
  const m = val.match(/url\(\s*["']?([^"')]+)["']?\s*\)/i);
  return m ? m[1] : '';
}

export function getCssVar(node, prop) {
  if (!node) return '';
  const inline = node.style ? node.style.getPropertyValue(prop).trim() : '';
  if (inline) return inline;
  try {
    return window.getComputedStyle(node).getPropertyValue(prop).trim();
  } catch {
    return '';
  }
}

// ---- Parser: YouTube Boost Chat (.bst-message-entry) ----
export function parseBoostEntry(entry, { isSeenId, rememberId }) {
  if (!entry || entry.nodeType !== Node.ELEMENT_NODE) return null;
  if (!entry.classList.contains('bst-message-entry')) return null;

  // Skip system engagement notices / placeholders / profile cards
  if (entry.classList.contains('bst-viewer-engagement-message')) return null;
  if (entry.classList.contains('bst-profile-card')) return null;

  const uid = entry.getAttribute('message-uid') || '';
  const msgId = entry.getAttribute('message-id') || '';
  const dedupeKey = uid || msgId ? `bst:${msgId || uid}` : '';
  if (isSeenId(dedupeKey)) return null;

  // 1. Super Chat (.bst-paid-message)
  if (entry.classList.contains('bst-paid-message')) {
    const amount = entry.querySelector('.bst-paid-amount')?.textContent?.trim() || '';
    const bodyEl = entry.querySelector('.bst-message-body');
    const runs = extractRuns(bodyEl);
    const accentColor =
      getCssVar(entry, '--yt-live-chat-paid-message-primary-color') ||
      getCssVar(entry, '--yt-live-chat-paid-message-secondary-color') ||
      DEFAULT_ACCENT_SUPERCHAT;
    if (!amount && !hasVisibleRuns(runs)) return null;
    if (dedupeKey) rememberId(dedupeKey);
    return {
      id: msgId || uid || undefined,
      kind: 'superchat',
      amount,
      accentColor,
      runs,
    };
  }

  // 2. Super Sticker (.bst-paid-sticker)
  if (entry.classList.contains('bst-paid-sticker')) {
    const amount = entry.querySelector('.bst-paid-amount')?.textContent?.trim() || '';
    const highlightEl = entry.querySelector('.bst-message-entry-highlight');
    const stickerUrl = extractCssUrl(getCssVar(highlightEl, '--bst-paid-sticker-bg'));
    const accentColor =
      getCssVar(entry, '--yt-live-chat-paid-sticker-background-color') ||
      getCssVar(entry, '--yt-live-chat-paid-sticker-chip-background-color') ||
      DEFAULT_ACCENT_SUPERCHAT;
    if (!amount && !stickerUrl) return null;
    if (dedupeKey) rememberId(dedupeKey);
    return {
      id: msgId || uid || undefined,
      kind: 'supersticker',
      amount,
      stickerUrl,
      accentColor,
      runs: [],
    };
  }

  // 3. Membership join / milestone (.bst-membership-message)
  if (entry.classList.contains('bst-membership-message')) {
    const headerText =
      entry.querySelector('.bst-message-entry-header .bst-message-body')?.textContent?.trim() || '';
    const bodyEl = entry.querySelector('.bst-message-entry-body .bst-message-body');
    const runs = extractRuns(bodyEl);
    if (!headerText && !hasVisibleRuns(runs)) return null;
    if (dedupeKey) rememberId(dedupeKey);
    return {
      id: msgId || uid || undefined,
      kind: 'membership',
      badgeText: headerText || 'メンバーシップ',
      accentColor: DEFAULT_ACCENT_MEMBERSHIP,
      runs,
    };
  }

  // 4. Membership gift purchase / redemption
  if (
    entry.classList.contains('bst-sponsorship-purchase') ||
    entry.classList.contains('bst-gift-message')
  ) {
    const bodyEl = entry.querySelector('.bst-message-body');
    const runs = extractRuns(bodyEl);
    if (!hasVisibleRuns(runs)) return null;
    if (dedupeKey) rememberId(dedupeKey);
    return {
      id: msgId || uid || undefined,
      kind: 'membership',
      badgeText: entry.classList.contains('bst-sponsorship-purchase') ? 'ギフト' : 'メンバー',
      accentColor: DEFAULT_ACCENT_MEMBERSHIP,
      runs,
    };
  }

  // 5. Regular text message (.bst-liveChatTextMessageRenderer or fallback .bst-message-body)
  const bodyEl = entry.querySelector('.bst-message-body');
  const runs = extractRuns(bodyEl);
  if (!hasVisibleRuns(runs)) return null;
  if (dedupeKey) rememberId(dedupeKey);
  return {
    id: msgId || uid || undefined,
    kind: 'normal',
    runs,
  };
}

// ---- Parser: Standard YouTube Live Chat (yt-live-chat-*-renderer) ----
export function parseStandardEntry(node, { isSeenId, rememberId }) {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return null;
  const tag = node.tagName;

  const msgId = node.getAttribute('id') || '';
  const dedupeKey = msgId ? `std:${msgId}` : '';

  if (tag === 'YT-LIVE-CHAT-TEXT-MESSAGE-RENDERER') {
    if (isSeenId(dedupeKey)) return null;
    const bodyEl = node.querySelector('#message');
    const runs = extractRuns(bodyEl);
    if (!hasVisibleRuns(runs)) return null;
    if (dedupeKey) rememberId(dedupeKey);
    return { id: msgId || undefined, kind: 'normal', runs };
  }

  if (tag === 'YT-LIVE-CHAT-PAID-MESSAGE-RENDERER') {
    if (isSeenId(dedupeKey)) return null;
    const amount = node.querySelector('#purchase-amount')?.textContent?.trim() || '';
    const bodyEl = node.querySelector('#message');
    const runs = extractRuns(bodyEl);
    const accentColor =
      getCssVar(node, '--yt-live-chat-paid-message-primary-color') ||
      getCssVar(node, '--yt-live-chat-paid-message-secondary-color') ||
      DEFAULT_ACCENT_SUPERCHAT;
    if (!amount && !hasVisibleRuns(runs)) return null;
    if (dedupeKey) rememberId(dedupeKey);
    return { id: msgId || undefined, kind: 'superchat', amount, accentColor, runs };
  }

  if (tag === 'YT-LIVE-CHAT-PAID-STICKER-RENDERER') {
    if (isSeenId(dedupeKey)) return null;
    const amount = node.querySelector('#purchase-amount-chip')?.textContent?.trim() || '';
    const stickerImg = node.querySelector('#sticker img');
    const stickerUrl = stickerImg ? stickerImg.getAttribute('src') || stickerImg.src || '' : '';
    const accentColor =
      getCssVar(node, '--yt-live-chat-paid-sticker-background-color') ||
      getCssVar(node, '--yt-live-chat-paid-sticker-chip-background-color') ||
      DEFAULT_ACCENT_SUPERCHAT;
    if (!amount && !stickerUrl) return null;
    if (dedupeKey) rememberId(dedupeKey);
    return {
      id: msgId || undefined,
      kind: 'supersticker',
      amount,
      stickerUrl,
      accentColor,
      runs: [],
    };
  }

  if (tag === 'YT-LIVE-CHAT-MEMBERSHIP-ITEM-RENDERER') {
    if (isSeenId(dedupeKey)) return null;
    const headerPrimary = node.querySelector('#header-primary-text')?.textContent?.trim() || '';
    const headerSub = node.querySelector('#header-subtext')?.textContent?.trim() || '';
    const bodyEl = node.querySelector('#message');
    const runs = extractRuns(bodyEl);
    const badgeText = headerPrimary || headerSub || 'メンバーシップ';
    if (!headerPrimary && !headerSub && !hasVisibleRuns(runs)) return null;
    if (dedupeKey) rememberId(dedupeKey);
    return {
      id: msgId || undefined,
      kind: 'membership',
      badgeText,
      accentColor: DEFAULT_ACCENT_MEMBERSHIP,
      runs,
    };
  }

  if (
    tag === 'YTD-SPONSORSHIPS-LIVE-CHAT-GIFT-PURCHASE-ANNOUNCEMENT-RENDERER' ||
    tag === 'YTD-SPONSORSHIPS-LIVE-CHAT-GIFT-REDEMPTION-ANNOUNCEMENT-RENDERER'
  ) {
    if (isSeenId(dedupeKey)) return null;
    const bodyEl = node.querySelector('#primary-text') || node.querySelector('#message');
    const runs = extractRuns(bodyEl);
    if (!hasVisibleRuns(runs)) return null;
    if (dedupeKey) rememberId(dedupeKey);
    return {
      id: msgId || undefined,
      kind: 'membership',
      badgeText: tag.includes('PURCHASE') ? 'ギフト' : 'メンバー',
      accentColor: DEFAULT_ACCENT_MEMBERSHIP,
      runs,
    };
  }

  return null;
}
