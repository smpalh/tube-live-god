// ---------------------------------------------------------------------------
// InnerTube Live Chat Action Parser (for Virtual Chat & Zero-Copy Flow Bridge)
// ---------------------------------------------------------------------------

import {
  argbIntToCssColor,
  extractPlainTextFromInnerTube,
  extractRunsFromInnerTube,
} from '../embed/innertube-parser.js';
import { DEFAULT_ACCENT_MEMBERSHIP, DEFAULT_ACCENT_SUPERCHAT } from '../shared/constants.js';
import { createGenerationalMap, hasVisibleRuns, normalizeHttpsUrl } from '../shared/utils.js';

const AVATAR_SIZE_RE = /=s\d+-c-k-c0x00ffffff-no-rj/i;
const EMPTY_BADGES = Object.freeze([]);
const EMPTY_BADGE_RESULT = Object.freeze({ badges: EMPTY_BADGES, authorType: '' });
const avatarUrlCache = createGenerationalMap(20000);
const badgeImgCache = createGenerationalMap(4000);
const minuteTextCache = createGenerationalMap(256);

/**
 * Downscales YouTube avatar URLs to 32px so Virtual Chat downloads minimal bytes.
 * Memoized in a large generational cache to avoid repeated regex work per repeat chatter.
 */
export function optimizeAvatarUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const cached = avatarUrlCache.get(url);
  if (cached !== undefined) return cached;
  const normalized = normalizeHttpsUrl(url);
  const optimized = normalized
    ? normalized.replace(AVATAR_SIZE_RE, '=s32-c-k-c0x00ffffff-no-rj')
    : '';
  avatarUrlCache.set(url, optimized);
  return optimized;
}

function extractAvatarUrl(authorPhoto) {
  const thumbs = authorPhoto?.thumbnails;
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  return optimizeAvatarUrl(thumbs[0]?.url || '');
}

function extractAuthorBadges(authorBadges) {
  if (!Array.isArray(authorBadges) || authorBadges.length === 0) {
    return EMPTY_BADGE_RESULT;
  }

  const badges = [];
  let authorType = '';

  for (let i = 0; i < authorBadges.length; i++) {
    const b = authorBadges[i]?.liveChatAuthorBadgeRenderer;
    if (!b) continue;
    const label = b.tooltip || b.accessibility?.accessibilityData?.label || '';
    const iconType = b.icon?.iconType || '';
    const customThumbs = b.customThumbnail?.thumbnails;

    if (iconType === 'OWNER') {
      authorType = 'owner';
      badges.push({ type: 'icon', iconType: 'OWNER', label: label || 'Owner' });
    } else if (iconType === 'MODERATOR') {
      if (authorType !== 'owner') authorType = 'moderator';
      badges.push({ type: 'icon', iconType: 'MODERATOR', label: label || 'Moderator' });
    } else if (iconType === 'VERIFIED') {
      badges.push({ type: 'icon', iconType: 'VERIFIED', label: label || 'Verified' });
    } else if (Array.isArray(customThumbs) && customThumbs.length > 0) {
      if (!authorType) authorType = 'member';
      const rawSrc = customThumbs[0]?.url || '';
      if (rawSrc) {
        let badgeObj = badgeImgCache.get(rawSrc);
        if (badgeObj === undefined) {
          const src = normalizeHttpsUrl(rawSrc);
          badgeObj = src ? Object.freeze({ type: 'img', src, label }) : null;
          badgeImgCache.set(rawSrc, badgeObj);
        }
        if (badgeObj) {
          badges.push(badgeObj);
        }
      }
    }
  }

  return badges.length === 0 && !authorType ? EMPTY_BADGE_RESULT : { badges, authorType };
}

function formatTimestampText(renderer) {
  const direct = extractPlainTextFromInnerTube(renderer?.timestampText);
  if (direct) return direct;
  const usec = Number(renderer?.timestampUsec);
  if (Number.isFinite(usec) && usec > 0) {
    const minuteBucket = Math.floor(usec / 60_000_000);
    const cached = minuteTextCache.get(minuteBucket);
    if (cached !== undefined) return cached;
    try {
      const d = new Date(minuteBucket * 60_000);
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      const formatted = `${hh}:${mm}`;
      minuteTextCache.set(minuteBucket, formatted);
      return formatted;
    } catch {
      return '';
    }
  }
  return '';
}

/**
 * Parses an InnerTube chat `item` object into a rich Virtual Chat record
 * plus a compact Flow Chat message payload (`flowMsg`).
 */
export function parseVirtualChatItem(item) {
  if (!item || typeof item !== 'object') return null;

  // 1. Regular text message
  if (item.liveChatTextMessageRenderer) {
    const r = item.liveChatTextMessageRenderer;
    const runs = extractRunsFromInnerTube(r.message);
    if (!hasVisibleRuns(runs)) return null;
    const { badges, authorType } = extractAuthorBadges(r.authorBadges);
    return {
      id: r.id || '',
      authorExternalChannelId: r.authorExternalChannelId || '',
      kind: 'normal',
      authorName: extractPlainTextFromInnerTube(r.authorName),
      authorPhoto: extractAvatarUrl(r.authorPhoto),
      authorType,
      badges,
      timestampText: formatTimestampText(r),
      timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
      runs,
      flowMsg: { kind: 'normal', runs },
    };
  }

  // 2. Super Chat
  if (item.liveChatPaidMessageRenderer) {
    const r = item.liveChatPaidMessageRenderer;
    const amount = extractPlainTextFromInnerTube(r.purchaseAmountText);
    const runs = extractRunsFromInnerTube(r.message);
    if (!amount && !hasVisibleRuns(runs)) return null;
    const { badges, authorType } = extractAuthorBadges(r.authorBadges);
    const headerColor = argbIntToCssColor(r.headerBackgroundColor) || DEFAULT_ACCENT_SUPERCHAT;
    const bodyColor = argbIntToCssColor(r.bodyBackgroundColor) || headerColor;
    const headerTextColor = argbIntToCssColor(r.headerTextColor) || '#ffffff';
    const bodyTextColor = argbIntToCssColor(r.bodyTextColor) || '#ffffff';
    return {
      id: r.id || '',
      authorExternalChannelId: r.authorExternalChannelId || '',
      kind: 'superchat',
      authorName: extractPlainTextFromInnerTube(r.authorName),
      authorPhoto: extractAvatarUrl(r.authorPhoto),
      authorType,
      badges,
      timestampText: formatTimestampText(r),
      timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
      amount,
      headerColor,
      bodyColor,
      headerTextColor,
      bodyTextColor,
      runs,
      flowMsg: {
        kind: 'superchat',
        amount,
        accentColor: bodyColor || headerColor,
        runs,
      },
    };
  }

  // 3. Super Sticker
  if (item.liveChatPaidStickerRenderer) {
    const r = item.liveChatPaidStickerRenderer;
    const amount = extractPlainTextFromInnerTube(r.purchaseAmountText);
    const thumbs = r.sticker?.thumbnails;
    const bestThumb = Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1] : null;
    const stickerUrl = normalizeHttpsUrl(bestThumb?.url || '');
    if (!amount && !stickerUrl) return null;
    const { badges, authorType } = extractAuthorBadges(r.authorBadges);
    const bodyColor =
      argbIntToCssColor(r.backgroundColor) ||
      argbIntToCssColor(r.moneyChipBackgroundColor) ||
      DEFAULT_ACCENT_SUPERCHAT;
    const bodyTextColor = argbIntToCssColor(r.moneyChipTextColor) || '#ffffff';
    return {
      id: r.id || '',
      authorExternalChannelId: r.authorExternalChannelId || '',
      kind: 'supersticker',
      authorName: extractPlainTextFromInnerTube(r.authorName),
      authorPhoto: extractAvatarUrl(r.authorPhoto),
      authorType,
      badges,
      timestampText: formatTimestampText(r),
      timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
      amount,
      stickerUrl,
      headerColor: bodyColor,
      bodyColor,
      headerTextColor: bodyTextColor,
      bodyTextColor,
      runs: [],
      flowMsg: {
        kind: 'supersticker',
        amount,
        stickerUrl,
        accentColor: bodyColor,
        runs: [],
      },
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
    const { badges, authorType } = extractAuthorBadges(r.authorBadges);
    return {
      id: r.id || '',
      authorExternalChannelId: r.authorExternalChannelId || '',
      kind: 'membership',
      authorName: extractPlainTextFromInnerTube(r.authorName),
      authorPhoto: extractAvatarUrl(r.authorPhoto),
      authorType: authorType || 'member',
      badges,
      timestampText: formatTimestampText(r),
      timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
      badgeText,
      subText: headerPrimary && headerSub ? headerSub : '',
      headerColor: DEFAULT_ACCENT_MEMBERSHIP,
      bodyColor: DEFAULT_ACCENT_MEMBERSHIP,
      headerTextColor: '#ffffff',
      bodyTextColor: '#ffffff',
      runs,
      flowMsg: {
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
    const { badges, authorType } = extractAuthorBadges(header?.authorBadges);
    return {
      id: r.id || '',
      authorExternalChannelId: r.authorExternalChannelId || '',
      kind: 'membership',
      authorName: extractPlainTextFromInnerTube(header?.authorName),
      authorPhoto: extractAvatarUrl(header?.authorPhoto),
      authorType: authorType || 'member',
      badges,
      timestampText: formatTimestampText(r),
      timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
      badgeText: 'ギフト',
      subText: '',
      headerColor: DEFAULT_ACCENT_MEMBERSHIP,
      bodyColor: DEFAULT_ACCENT_MEMBERSHIP,
      headerTextColor: '#ffffff',
      bodyTextColor: '#ffffff',
      runs,
      flowMsg: {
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
    const { badges, authorType } = extractAuthorBadges(r.authorBadges);
    return {
      id: r.id || '',
      authorExternalChannelId: r.authorExternalChannelId || '',
      kind: 'membership',
      authorName: extractPlainTextFromInnerTube(r.authorName),
      authorPhoto: extractAvatarUrl(r.authorPhoto),
      authorType: authorType || 'member',
      badges,
      timestampText: formatTimestampText(r),
      timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
      badgeText: 'メンバー',
      subText: '',
      headerColor: DEFAULT_ACCENT_MEMBERSHIP,
      bodyColor: DEFAULT_ACCENT_MEMBERSHIP,
      headerTextColor: '#ffffff',
      bodyTextColor: '#ffffff',
      runs,
      flowMsg: {
        kind: 'membership',
        badgeText: 'メンバー',
        accentColor: DEFAULT_ACCENT_MEMBERSHIP,
        runs,
      },
    };
  }

  return null;
}

/**
 * Extracts structured operations from a raw InnerTube `actions` array and optionally
 * returns a stripped `remainingActions` array with heavy message-list actions removed
 * so YouTube's Polymer renderer does zero work for chat rows while keeping polls/banners/input alive.
 */
export function extractAndStripChatActions(
  actions,
  { stripForPolymer = true, stripTicker = true } = {},
) {
  const adds = [];
  const replayAdds = [];
  const deletesById = [];
  const deletesByAuthor = [];
  const replacements = [];
  const remainingActions = [];

  if (!Array.isArray(actions)) {
    return { adds, replayAdds, deletesById, deletesByAuthor, replacements, remainingActions };
  }

  function processSingleAction(action, replayOffsetMs) {
    if (!action || typeof action !== 'object') return false;

    // Ticker suppression is independent of which renderer owns the chat list.
    // Native chat already parses the body, so avoid doing it twice.
    if (action.addLiveChatTickerItemAction) return Boolean(stripTicker);
    if (!stripForPolymer) return false;

    if (action.addChatItemAction?.item) {
      const parsed = parseVirtualChatItem(action.addChatItemAction.item);
      if (parsed) {
        if (replayOffsetMs !== null) {
          replayAdds.push({ offsetMs: replayOffsetMs, item: parsed });
        } else {
          adds.push(parsed);
        }
      }
      // Strip addChatItemAction even for viewerEngagementMessage/placeholder so Polymer list stays empty
      return true;
    }

    if (action.markChatItemAsDeletedAction?.targetItemId) {
      deletesById.push(action.markChatItemAsDeletedAction.targetItemId);
      return true;
    }

    if (action.markChatItemsByAuthorAsDeletedAction?.externalChannelId) {
      deletesByAuthor.push(action.markChatItemsByAuthorAsDeletedAction.externalChannelId);
      return true;
    }

    if (
      action.replaceChatItemAction?.targetItemId &&
      action.replaceChatItemAction.replacementItem
    ) {
      const replacement = parseVirtualChatItem(action.replaceChatItemAction.replacementItem);
      if (replacement) {
        replacements.push({
          targetItemId: action.replaceChatItemAction.targetItemId,
          item: replacement,
        });
      }
      return true;
    }

    return false;
  }

  let lastStrippedReplayOffsetRaw = null;
  let lastKeptReplayOffsetMs = -Infinity;

  for (let i = 0; i < actions.length; i++) {
    const action = actions[i];
    if (!action || typeof action !== 'object') continue;

    if (action.replayChatItemAction && Array.isArray(action.replayChatItemAction.actions)) {
      const rawOffsetStr = action.replayChatItemAction.videoOffsetTimeMsec;
      const rawOffset = Number(rawOffsetStr);
      const offsetMs = Number.isFinite(rawOffset) ? rawOffset : 0;
      const keptSubActions = [];
      for (let j = 0; j < action.replayChatItemAction.actions.length; j++) {
        const sub = action.replayChatItemAction.actions[j];
        const consumed = processSingleAction(sub, offsetMs);
        if (!consumed) {
          keptSubActions.push(sub);
        }
      }
      if (keptSubActions.length === action.replayChatItemAction.actions.length) {
        lastKeptReplayOffsetMs = Math.max(lastKeptReplayOffsetMs, offsetMs);
        remainingActions.push(action);
      } else if (keptSubActions.length > 0) {
        if (offsetMs > lastKeptReplayOffsetMs) {
          lastKeptReplayOffsetMs = offsetMs;
        }
        remainingActions.push({
          replayChatItemAction: Object.assign({}, action.replayChatItemAction, {
            actions: keptSubActions,
          }),
        });
      } else if (rawOffsetStr !== undefined && rawOffsetStr !== null) {
        lastStrippedReplayOffsetRaw = String(rawOffsetStr);
      }
      continue;
    }

    const consumed = processSingleAction(action, null);
    if (!consumed) {
      remainingActions.push(action);
    }
  }

  // Keep a single empty no-op sentinel replayChatItemAction at the chunk's end offset so
  // YouTube's /live_chat_replay controller preserves its chunk boundary & keeps fetching next chunks
  // while creating zero Polymer chat DOM elements.
  if (
    lastStrippedReplayOffsetRaw !== null &&
    Number(lastStrippedReplayOffsetRaw) > lastKeptReplayOffsetMs
  ) {
    remainingActions.push({
      replayChatItemAction: {
        videoOffsetTimeMsec: lastStrippedReplayOffsetRaw,
        actions: [],
      },
    });
  }

  return { adds, replayAdds, deletesById, deletesByAuthor, replacements, remainingActions };
}
