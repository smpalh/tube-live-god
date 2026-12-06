// ---------------------------------------------------------------------------
// InnerTube Live Chat Action Parser (for Virtual Chat & Zero-Copy Flow Bridge)
// ---------------------------------------------------------------------------

import {
  argbIntToCssColor,
  extractPlainTextFromInnerTube,
  extractRunsFromInnerTube,
} from '../embed/innertube-parser.js';
import { DEFAULT_ACCENT_MEMBERSHIP, DEFAULT_ACCENT_SUPERCHAT } from '../shared/constants.js';
import { hasVisibleRuns, normalizeHttpsUrl } from '../shared/utils.js';

const DEFAULT_ROW_HEIGHT_NORMAL = 32;
const DEFAULT_ROW_HEIGHT_SUPERCHAT = 74;
const DEFAULT_ROW_HEIGHT_SUPERSTICKER = 82;
const DEFAULT_ROW_HEIGHT_MEMBERSHIP = 62;

/**
 * Downscales YouTube avatar URLs to 32px so Virtual Chat downloads minimal bytes.
 */
export function optimizeAvatarUrl(url) {
  const normalized = normalizeHttpsUrl(url);
  if (!normalized) return '';
  return normalized.replace(/=s\d+-c-k-c0x00ffffff-no-rj/i, '=s32-c-k-c0x00ffffff-no-rj');
}

function extractAvatarUrl(authorPhoto) {
  const thumbs = authorPhoto?.thumbnails;
  if (!Array.isArray(thumbs) || thumbs.length === 0) return '';
  return optimizeAvatarUrl(thumbs[0]?.url || '');
}

function extractAuthorBadges(authorBadges) {
  const badges = [];
  let authorType = '';
  if (!Array.isArray(authorBadges)) {
    return { badges, authorType };
  }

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
      const src = normalizeHttpsUrl(customThumbs[0]?.url || '');
      if (src) {
        badges.push({ type: 'img', src, label });
      }
    }
  }

  return { badges, authorType };
}

function formatTimestampText(renderer) {
  const direct = extractPlainTextFromInnerTube(renderer?.timestampText);
  if (direct) return direct;
  const usec = Number(renderer?.timestampUsec);
  if (Number.isFinite(usec) && usec > 0) {
    try {
      const d = new Date(Math.floor(usec / 1000));
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${hh}:${mm}`;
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
      estHeight: DEFAULT_ROW_HEIGHT_NORMAL,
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
      estHeight: runs.length > 0 ? DEFAULT_ROW_HEIGHT_SUPERCHAT : 46,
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
      estHeight: DEFAULT_ROW_HEIGHT_SUPERSTICKER,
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
      estHeight: DEFAULT_ROW_HEIGHT_MEMBERSHIP,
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
      estHeight: DEFAULT_ROW_HEIGHT_MEMBERSHIP,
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
      estHeight: DEFAULT_ROW_HEIGHT_MEMBERSHIP,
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

    if (action.addLiveChatTickerItemAction) {
      return Boolean(stripTicker);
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
        if (!stripForPolymer || !consumed) {
          keptSubActions.push(sub);
        }
      }
      if (!stripForPolymer) {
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
    if (!stripForPolymer || !consumed) {
      remainingActions.push(action);
    }
  }

  // Keep a single empty no-op sentinel replayChatItemAction at the chunk's end offset so
  // YouTube's /live_chat_replay controller preserves its chunk boundary & keeps fetching next chunks
  // while creating zero Polymer chat DOM elements.
  if (
    stripForPolymer &&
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
