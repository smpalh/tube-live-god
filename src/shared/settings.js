// ---------------------------------------------------------------------------
// Settings Persistence (GM_getValue / GM_setValue) & Style Computation
// ---------------------------------------------------------------------------

import {
  DEFAULT_CHAT_PANEL_WIDTH,
  DEFAULT_SETTINGS,
  FONT_PRESETS,
  MAX_CHAT_PANEL_WIDTH,
  MIN_CHAT_PANEL_WIDTH,
  STORAGE_KEY,
} from './constants.js';
import { clamp } from './utils.js';

const VIRTUAL_CHAT_MODE_HINT_KEY = 'ytfc_virtual_chat_mode_hint';
const VIRTUAL_CHAT_MODE_HINT_TTL_MS = 15000;

export function writeVirtualChatModeHint(enabled) {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(
        VIRTUAL_CHAT_MODE_HINT_KEY,
        JSON.stringify({ enabled: Boolean(enabled), ts: Date.now() }),
      );
    }
  } catch {
    // Ignore restricted storage errors (e.g. third-party embed iframes)
  }
}

export function readVirtualChatModeHint(maxAgeMs = VIRTUAL_CHAT_MODE_HINT_TTL_MS) {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(VIRTUAL_CHAT_MODE_HINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.enabled !== 'boolean' ||
      typeof parsed.ts !== 'number' ||
      Date.now() - parsed.ts > maxAgeMs
    ) {
      return null;
    }
    return parsed.enabled;
  } catch {
    return null;
  }
}

export function sanitizeSettings(raw) {
  const s = Object.assign({}, DEFAULT_SETTINGS, raw && typeof raw === 'object' ? raw : {});
  s.enabled = Boolean(s.enabled);
  s.showSuperChat = Boolean(s.showSuperChat);
  s.showMembership = Boolean(s.showMembership);
  if (!FONT_PRESETS.some((p) => p.id === s.fontPreset)) {
    s.fontPreset = DEFAULT_SETTINGS.fontPreset;
  }
  s.customFont = typeof s.customFont === 'string' ? s.customFont.slice(0, 120) : '';
  s.sizeMode = s.sizeMode === 'fixed' ? 'fixed' : 'auto';
  s.fontSize = clamp(Number(s.fontSize) || DEFAULT_SETTINGS.fontSize, 16, 72);
  s.textColor = /^#[0-9a-fA-F]{6}$/.test(s.textColor) ? s.textColor : DEFAULT_SETTINGS.textColor;
  s.shadowSize = clamp(
    Number.isFinite(Number(s.shadowSize)) ? Number(s.shadowSize) : DEFAULT_SETTINGS.shadowSize,
    0,
    6,
  );
  s.opacity = clamp(Number(s.opacity) || DEFAULT_SETTINGS.opacity, 0.1, 1.0);
  s.standardEmojiOpacity = clamp(
    Number.isFinite(Number(s.standardEmojiOpacity))
      ? Number(s.standardEmojiOpacity)
      : DEFAULT_SETTINGS.standardEmojiOpacity,
    0.0,
    1.0,
  );
  s.customEmojiOpacity = clamp(
    Number.isFinite(Number(s.customEmojiOpacity))
      ? Number(s.customEmojiOpacity)
      : DEFAULT_SETTINGS.customEmojiOpacity,
    0.0,
    1.0,
  );
  s.duration = clamp(Number(s.duration) || DEFAULT_SETTINGS.duration, 3.0, 12.0);
  s.displayArea = clamp(Number(s.displayArea) || DEFAULT_SETTINGS.displayArea, 25, 100);
  s.flowAlign = s.flowAlign === 'bottom' ? 'bottom' : 'top';
  s.optVirtualChat = Boolean(s.optVirtualChat);
  s.optLowCpu = Boolean(s.optLowCpu);
  s.optCpuTamer = Boolean(s.optCpuTamer);
  s.optResourceLocks = Boolean(s.optResourceLocks);
  s.optRenderLite = Boolean(s.optRenderLite);
  s.optDisableTicker = Boolean(s.optDisableTicker);
  s.optHideChatAvatars = Boolean(s.optHideChatAvatars);
  s.theaterHideHeader = Boolean(s.theaterHideHeader);
  s.hideScrollbar = Boolean(s.hideScrollbar);
  s.disableHoverDimming = Boolean(s.disableHoverDimming);
  s.holodexAutoHide = Boolean(s.holodexAutoHide);
  s.autoLikeSubscribed = Boolean(s.autoLikeSubscribed);
  s.chatPanelWidth = Math.round(
    clamp(
      Number.isFinite(Number(s.chatPanelWidth))
        ? Number(s.chatPanelWidth)
        : DEFAULT_CHAT_PANEL_WIDTH,
      MIN_CHAT_PANEL_WIDTH,
      MAX_CHAT_PANEL_WIDTH,
    ),
  );
  if (!FONT_PRESETS.some((p) => p.id === s.chatFontPreset)) {
    s.chatFontPreset = DEFAULT_SETTINGS.chatFontPreset;
  }
  s.chatCustomFont = typeof s.chatCustomFont === 'string' ? s.chatCustomFont.slice(0, 120) : '';
  s.chatAvatarSize = clamp(Number(s.chatAvatarSize) || DEFAULT_SETTINGS.chatAvatarSize, 14, 40);
  s.chatTwoLine = Boolean(s.chatTwoLine);
  s.chatShowTime = Boolean(s.chatShowTime);
  s.chatShowAuthor = Boolean(s.chatShowAuthor);
  s.chatTimeFontSize = clamp(
    Number(s.chatTimeFontSize) || DEFAULT_SETTINGS.chatTimeFontSize,
    9,
    20,
  );
  s.chatAuthorFontSize = clamp(
    Number(s.chatAuthorFontSize) || DEFAULT_SETTINGS.chatAuthorFontSize,
    10,
    24,
  );
  s.chatMessageFontSize = clamp(
    Number(s.chatMessageFontSize) || DEFAULT_SETTINGS.chatMessageFontSize,
    10,
    28,
  );
  s.chatRowPaddingY = clamp(
    Number.isFinite(Number(s.chatRowPaddingY))
      ? Number(s.chatRowPaddingY)
      : DEFAULT_SETTINGS.chatRowPaddingY,
    0,
    10,
  );
  s.chatRowPaddingX = clamp(
    Number.isFinite(Number(s.chatRowPaddingX))
      ? Number(s.chatRowPaddingX)
      : DEFAULT_SETTINGS.chatRowPaddingX,
    4,
    20,
  );
  s.chatAvatarGap = clamp(
    Number.isFinite(Number(s.chatAvatarGap))
      ? Number(s.chatAvatarGap)
      : DEFAULT_SETTINGS.chatAvatarGap,
    2,
    14,
  );
  s.chatLineHeight = clamp(
    Number.isFinite(Number(s.chatLineHeight))
      ? Number(s.chatLineHeight)
      : DEFAULT_SETTINGS.chatLineHeight,
    1.05,
    1.6,
  );
  return s;
}

export function shouldShowFlowMessage(kind, settings) {
  if (kind === 'superchat' || kind === 'supersticker') return settings.showSuperChat;
  if (kind === 'membership') return settings.showMembership;
  return true;
}

export function loadSettings() {
  try {
    const stored = typeof GM_getValue === 'function' ? GM_getValue(STORAGE_KEY, null) : null;
    const sanitized = sanitizeSettings(stored);
    const modeHint = readVirtualChatModeHint();
    if (modeHint !== null) {
      sanitized.optVirtualChat = modeHint;
    }
    return sanitized;
  } catch {
    const fallback = sanitizeSettings(null);
    const modeHint = readVirtualChatModeHint();
    if (modeHint !== null) {
      fallback.optVirtualChat = modeHint;
    }
    return fallback;
  }
}

export function saveSettings(settings) {
  try {
    if (typeof GM_setValue === 'function') {
      GM_setValue(STORAGE_KEY, settings);
    }
  } catch {
    // Ignore storage errors
  }
}

export function computeFontFamily(settings) {
  const preset = FONT_PRESETS.find((p) => p.id === settings.fontPreset) || FONT_PRESETS[0];
  const custom = settings.customFont.trim();
  if (!custom) return preset.value;
  // Strip quotes/semicolons to keep CSS value safe
  const cleaned = custom.replace(/["';{}<>]/g, '').trim();
  if (!cleaned) return preset.value;
  return `"${cleaned}", ${preset.value}`;
}

function formatShadowOffsetPx(value) {
  const rounded = Math.round(value * 100) / 100;
  if (rounded === 0) return '0';
  return `${rounded.toFixed(2).replace(/\.?0+$/, '')}px`;
}

/**
 * Build crisp Niconico-style black outline + drop shadow CSS `text-shadow` value.
 * Uses adaptive concentric 0px-blur circular rings (multiples of 8 directions so cardinal
 * and 45-degree diagonals are always covered) plus 1 lightly blurred drop shadow.
 * Keeps corners rounded and gap-free even at larger shadow sizes (e.g. 3.5px–6px) while
 * avoiding kanji miter spikes and keeping Skia blur work to a single pass.
 */
export function buildNiconicoTextShadow(shadowSize) {
  const s = clamp(Number(shadowSize) || 0, 0, 6);
  if (s <= 0.05) return 'none';

  const outlineColor = 'rgba(0, 0, 0, 0.92)';
  const dropColor = 'rgba(0, 0, 0, 0.82)';

  const r = s * 0.72;
  const ringCount = Math.max(1, Math.ceil(r / 1.5));
  const shadows = [];

  for (let ring = 1; ring <= ringCount; ring++) {
    const radius = (r * ring) / ringCount;
    const steps = ring * 8;
    for (let i = 0; i < steps; i++) {
      const angle = (2 * Math.PI * i) / steps;
      const x = formatShadowOffsetPx(Math.cos(angle) * radius);
      const y = formatShadowOffsetPx(Math.sin(angle) * radius);
      shadows.push(`${x} ${y} 0 ${outlineColor}`);
    }
  }

  const dropOffset = formatShadowOffsetPx(s * 0.75);
  const dropBlur = formatShadowOffsetPx(s * 0.85);
  shadows.push(`${dropOffset} ${dropOffset} ${dropBlur} ${dropColor}`);

  return shadows.join(', ');
}
