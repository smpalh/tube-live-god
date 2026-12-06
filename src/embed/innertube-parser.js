// ---------------------------------------------------------------------------
// InnerTube Live Chat & Replay JSON Parsers
// ---------------------------------------------------------------------------

import { DEFAULT_ACCENT_MEMBERSHIP, DEFAULT_ACCENT_SUPERCHAT } from '../shared/constants.js';
import { hasVisibleRuns, normalizeHttpsUrl, normalizeRuns } from '../shared/utils.js';

export function argbIntToCssColor(val) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '';
  const n = val >>> 0;
  const r = (n >>> 16) & 0xff;
  const g = (n >>> 8) & 0xff;
  const b = n & 0xff;
  return `rgb(${r}, ${g}, ${b})`;
}

export function extractPlainTextFromInnerTube(obj) {
  if (!obj || typeof obj !== 'object') return '';
  if (typeof obj.simpleText === 'string') return obj.simpleText.trim();
  if (Array.isArray(obj.runs)) {
    let out = '';
    for (let i = 0; i < obj.runs.length; i++) {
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

export function extractRunsFromInnerTube(obj) {
  if (!obj || typeof obj !== 'object') return [];
  const rawRuns = [];
  if (typeof obj.simpleText === 'string') {
    if (obj.simpleText) {
      rawRuns.push({ t: 'text', v: obj.simpleText });
    }
    return normalizeRuns(rawRuns);
  }
  if (!Array.isArray(obj.runs)) return [];

  for (let i = 0; i < obj.runs.length; i++) {
    const r = obj.runs[i];
    if (!r || typeof r !== 'object') continue;
    if (typeof r.text === 'string') {
      const cleaned = r.text.replace(/\r?\n+/g, ' ');
      if (cleaned) rawRuns.push({ t: 'text', v: cleaned });
    } else if (r.emoji) {
      const thumbs = r.emoji.image?.thumbnails;
      const bestThumb =
        Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1] : null;
      const src = normalizeHttpsUrl(bestThumb?.url || '');
      const alt =
        r.emoji.shortcuts?.[0] ||
        r.emoji.image?.accessibility?.accessibilityData?.label ||
        r.emoji.emojiId ||
        '';
      if (src) {
        const isCustom =
          Boolean(r.emoji.isCustomEmoji) || /yt3\.(ggpht|googleusercontent)\.com/i.test(src);
        rawRuns.push({ t: 'emoji', src, alt, isCustom });
      } else if (r.emoji.emojiId) {
        rawRuns.push({ t: 'text', v: r.emoji.emojiId });
      }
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
