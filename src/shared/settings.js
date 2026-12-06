// ---------------------------------------------------------------------------
// Settings Persistence (GM_getValue / GM_setValue) & Style Computation
// ---------------------------------------------------------------------------

import { DEFAULT_SETTINGS, FONT_PRESETS, STORAGE_KEY } from './constants.js';
import { clamp } from './utils.js';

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
  return s;
}

export function loadSettings() {
  try {
    const stored = typeof GM_getValue === 'function' ? GM_getValue(STORAGE_KEY, null) : null;
    return sanitizeSettings(stored);
  } catch {
    return sanitizeSettings(null);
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

/**
 * Build crisp Niconico-style black outline + drop shadow CSS `text-shadow` value.
 * Uses a 4-directional 0px-blur outline plus 1 lightly blurred drop shadow (5 passes total
 * instead of 9–17) to avoid kanji miter spikes while minimizing Chromium Skia rasterization cost.
 */
export function buildNiconicoTextShadow(shadowSize) {
  const s = clamp(Number(shadowSize) || 0, 0, 6);
  if (s <= 0.05) return 'none';

  const outlineColor = 'rgba(0, 0, 0, 0.92)';
  const dropColor = 'rgba(0, 0, 0, 0.82)';

  const r = (s * 0.72).toFixed(2);
  const dropOffset = (s * 0.75).toFixed(2);
  const dropBlur = (s * 0.85).toFixed(2);

  return [
    `${r}px 0 0 ${outlineColor}`,
    `-${r}px 0 0 ${outlineColor}`,
    `0 ${r}px 0 ${outlineColor}`,
    `0 -${r}px 0 ${outlineColor}`,
    `${dropOffset}px ${dropOffset}px ${dropBlur}px ${dropColor}`,
  ].join(', ');
}
