// ---------------------------------------------------------------------------
// InnerTube Live Chat & Replay JSON Parsers
// ---------------------------------------------------------------------------

import { DEFAULT_ACCENT_MEMBERSHIP, DEFAULT_ACCENT_SUPERCHAT } from '../shared/constants.js';
import {
  createGenerationalMap,
  hasVisibleRuns,
  normalizeHttpsUrl,
  normalizeRuns,
} from '../shared/utils.js';

const NEWLINE_RE = /\r?\n+/g;
const CUSTOM_EMOJI_HOST_RE = /yt3\.(ggpht|googleusercontent)\.com/i;
const argbColorCache = createGenerationalMap(512);
const emojiRunCache = createGenerationalMap(4000);

export function argbIntToCssColor(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '';
  const n = val >>> 0;
  const cached = argbColorCache.get(n);
  if (cached !== undefined) return cached;
  const r = (n >>> 16) & 0xff;
  const g = (n >>> 8) & 0xff;
  const b = n & 0xff;
  const css = `rgb(${r}, ${g}, ${b})`;
  argbColorCache.set(n, css);
  return css;
}

export function extractPlainTextFromInnerTube(obj) {
  if (!obj || typeof obj !== 'object') return '';
  if (typeof obj.simpleText === 'string') return obj.simpleText.trim();
  if (Array.isArray(obj.runs)) {
    const len = obj.runs.length;
    if (len === 1 && typeof obj.runs[0]?.text === 'string') {
      return obj.runs[0].text.trim();
    }
    let out = '';
    for (let i = 0; i < len; i++) {
      const r = obj.runs[i];
      if (typeof r?.text === 'string') {
        out += r.text;
      } else if (r?.emoji) {
        out += r.emoji.shortcuts?.[0] || r.emoji.emojiId || '';
      }
    }
    return out.trim();
  }
  return '';
}

function parseEmojiRun(emoji) {
  const thumbs = emoji.image?.thumbnails;
  const rawUrl =
    Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url || '' : '';
  if (rawUrl) {
    const cached = emojiRunCache.get(rawUrl);
    if (cached !== undefined) return cached;
    const src = normalizeHttpsUrl(rawUrl);
    if (src) {
      const alt =
        emoji.shortcuts?.[0] ||
        emoji.image?.accessibility?.accessibilityData?.label ||
        emoji.emojiId ||
        '';
      const isCustom = Boolean(emoji.isCustomEmoji) || CUSTOM_EMOJI_HOST_RE.test(src);
      const run = Object.freeze({ t: 'emoji', src, alt, isCustom });
      emojiRunCache.set(rawUrl, run);
      return run;
    }
  }
  if (emoji.emojiId) {
    return { t: 'text', v: emoji.emojiId };
  }
  return null;
}

export function extractRunsFromInnerTube(obj) {
  if (!obj || typeof obj !== 'object') return [];
  if (typeof obj.simpleText === 'string') {
    const trimmed = obj.simpleText.trim();
    return trimmed ? [{ t: 'text', v: trimmed }] : [];
  }
  const srcRuns = obj.runs;
  if (!Array.isArray(srcRuns) || srcRuns.length === 0) return [];

  // Ultra-fast path for single plain-text message (majority of YouTube live chat)
  if (srcRuns.length === 1) {
    const single = srcRuns[0];
    if (single && typeof single.text === 'string') {
      const raw = single.text;
      const cleaned =
        raw.indexOf('\n') !== -1 || raw.indexOf('\r') !== -1 ? raw.replace(NEWLINE_RE, ' ') : raw;
      const trimmed = cleaned.trim();
      return trimmed ? [{ t: 'text', v: trimmed }] : [];
    }
  }

  const rawRuns = [];
  for (let i = 0; i < srcRuns.length; i++) {
    const r = srcRuns[i];
    if (!r || typeof r !== 'object') continue;
    if (typeof r.text === 'string') {
      const raw = r.text;
      const cleaned =
        raw.indexOf('\n') !== -1 || raw.indexOf('\r') !== -1 ? raw.replace(NEWLINE_RE, ' ') : raw;
      if (cleaned) rawRuns.push({ t: 'text', v: cleaned });
    } else if (r.emoji) {
      const parsedEmoji = parseEmojiRun(r.emoji);
      if (parsedEmoji) rawRuns.push(parsedEmoji);
    }
  }
  return normalizeRuns(rawRuns);
}

export function parseInnerTubeChatItem(item) {
  if (!item || typeof item !== 'object') return null;

  // 1. Regular text message
  if (item.liveChatTextMessageRenderer) {
    const r = item.liveChatTextMessageRenderer;
    const runs = extractRunsFromInnerTube(r.message);
    if (!hasVisibleRuns(runs)) return null;
    return {
      id: r.id || '',
      timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
      msg: { kind: 'normal', runs },
    };
  }

  // 2. Super Chat
  if (item.liveChatPaidMessageRenderer) {
    const r = item.liveChatPaidMessageRenderer;
    const amount = extractPlainTextFromInnerTube(r.purchaseAmountText);
    const runs = extractRunsFromInnerTube(r.message);
    const accentColor =
      argbIntToCssColor(r.bodyBackgroundColor) ||
      argbIntToCssColor(r.headerBackgroundColor) ||
      DEFAULT_ACCENT_SUPERCHAT;
    if (!amount && !hasVisibleRuns(runs)) return null;
    return {
      id: r.id || '',
      timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
      msg: { kind: 'superchat', amount, accentColor, runs },
    };
  }

  // 3. Super Sticker
  if (item.liveChatPaidStickerRenderer) {
    const r = item.liveChatPaidStickerRenderer;
    const amount = extractPlainTextFromInnerTube(r.purchaseAmountText);
    const thumbs = r.sticker?.thumbnails;
    const bestThumb = Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1] : null;
    const stickerUrl = normalizeHttpsUrl(bestThumb?.url || '');
    const accentColor =
      argbIntToCssColor(r.backgroundColor) ||
      argbIntToCssColor(r.moneyChipBackgroundColor) ||
      DEFAULT_ACCENT_SUPERCHAT;
    if (!amount && !stickerUrl) return null;
    return {
      id: r.id || '',
      timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
      msg: { kind: 'supersticker', amount, stickerUrl, accentColor, runs: [] },
    };
  }

  // 4. Membership join / milestone
  if (item.liveChatMembershipItemRenderer) {
    const r = item.liveChatMembershipItemRenderer;
    const headerPrimary = extractPlainTextFromInnerTube(r.headerPrimaryText);
    const headerSub = extractPlainTextFromInnerTube(r.headerSubtext);
    const runs = extractRunsFromInnerTube(r.message);
    const badgeText = headerPrimary || headerSub || 'メンバーシップ';
    if (!headerPrimary && !headerSub && !hasVisibleRuns(runs)) return null;
    return {
      id: r.id || '',
      timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
      msg: {
        kind: 'membership',
        badgeText,
        accentColor: DEFAULT_ACCENT_MEMBERSHIP,
        runs,
      },
    };
  }

  // 5. Membership gift purchase
  if (item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer) {
    const r = item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer;
    const header =
      r.header?.liveChatSponsorshipsHeaderRenderer || r.header?.liveChatSponsorshipsHeader || null;
    const runs = extractRunsFromInnerTube(header?.primaryText || r.primaryText);
    if (!hasVisibleRuns(runs)) return null;
    return {
      id: r.id || '',
      timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
      msg: {
        kind: 'membership',
        badgeText: 'ギフト',
        accentColor: DEFAULT_ACCENT_MEMBERSHIP,
        runs,
      },
    };
  }

  // 6. Membership gift redemption
  if (item.liveChatSponsorshipsGiftRedemptionAnnouncementRenderer) {
    const r = item.liveChatSponsorshipsGiftRedemptionAnnouncementRenderer;
    const runs = extractRunsFromInnerTube(r.message || r.primaryText);
    if (!hasVisibleRuns(runs)) return null;
    return {
      id: r.id || '',
      timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
      msg: {
        kind: 'membership',
        badgeText: 'メンバー',
        accentColor: DEFAULT_ACCENT_MEMBERSHIP,
        runs,
      },
    };
  }

  return null;
}

export function parseInnerTubeContinuations(continuations) {
  const result = {
    next: null,
    seek: null,
    timeoutMs: 3000,
    isReplay: null,
    isInvalidation: false,
  };
  if (!Array.isArray(continuations)) return result;

  for (let i = 0; i < continuations.length; i++) {
    const c = continuations[i];
    if (!c || typeof c !== 'object') continue;
    if (c.invalidationContinuationData?.continuation) {
      result.next = c.invalidationContinuationData.continuation;
      result.timeoutMs = Number(c.invalidationContinuationData.timeoutMs) || 3000;
      result.isReplay = false;
      result.isInvalidation = true;
    } else if (c.timedContinuationData?.continuation) {
      result.next = c.timedContinuationData.continuation;
      result.timeoutMs = Number(c.timedContinuationData.timeoutMs) || 3000;
      result.isReplay = false;
    } else if (c.liveChatReplayContinuationData?.continuation) {
      result.next = c.liveChatReplayContinuationData.continuation;
      result.timeoutMs = Number(c.liveChatReplayContinuationData.timeUntilLastMessageMsec) || 3000;
      result.isReplay = true;
    } else if (c.playerSeekContinuationData?.continuation) {
      result.seek = c.playerSeekContinuationData.continuation;
      result.isReplay = true;
    } else if (c.reloadContinuationData?.continuation && !result.next) {
      result.next = c.reloadContinuationData.continuation;
    }
  }
  return result;
}
