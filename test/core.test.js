import { describe, expect, it, vi } from 'vite-plus/test';

import {
  argbIntToCssColor,
  extractPlainTextFromInnerTube,
  extractRunsFromInnerTube,
  parseInnerTubeChatItem,
  parseInnerTubeContinuations,
} from '../src/embed/innertube-parser.js';
import { isUnicodeEmojiSegment } from '../src/player/comment-builder.js';
import { createDanmakuEngine, getVideoBounds } from '../src/player/danmaku-engine.js';
import { makeWidthCacheKey } from '../src/player/metrics-cache.js';
import { DEFAULT_SETTINGS } from '../src/shared/constants.js';
import {
  buildNiconicoTextShadow,
  computeFontFamily,
  sanitizeSettings,
} from '../src/shared/settings.js';
import {
  clamp,
  extractJsonObjectAfter,
  extractVideoIdFromUrl,
  hasVisibleRuns,
  isHolodexOriginUrl,
  normalizeHttpsUrl,
  normalizeRuns,
} from '../src/shared/utils.js';

it('fits the overlay inside letterboxed and pillarboxed players', () => {
  const video = { videoWidth: 1920, videoHeight: 1080 };
  expect(getVideoBounds(960, 720, video)).toEqual({ width: 960, height: 540 });
  expect(getVideoBounds(1200, 540, video)).toEqual({ width: 960, height: 540 });
  expect(getVideoBounds(960, 720, null)).toEqual({ width: 960, height: 720 });
});

it('fills the bottom half of the video upwards from the last row', () => {
  const starts = [];
  const node = () => ({
    appendChild() {},
    animate([start]) {
      starts.push(start.transform);
      return {};
    },
  });
  vi.stubGlobal('document', { createDocumentFragment: node });
  try {
    const engine = createDanmakuEngine({
      getSettings: () => sanitizeSettings({ flowAlign: 'bottom', displayArea: 50 }),
      getPlayerEl: node,
      getOverlayEl: node,
      getVideoEl: () => null,
      ensurePlayerDimensions: () => ({ width: 256, height: 144 }),
      getComputedFontSizePx: () => 24,
      metricsCache: { estimateCommentWidth: () => 80, acquirePlainTextNode: node },
    });
    const msg = { kind: 'normal', runs: [{ t: 'text', v: '草' }] };
    engine.enqueueComments([msg, msg, msg]);
    expect(starts).toEqual([
      'translate3d(256px, 106px, 0)',
      'translate3d(256px, 74px, 0)',
      'translate3d(256px, 106px, 0)',
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('settings', () => {
  it('defaults to top alignment and preserves bottom alignment', () => {
    expect(sanitizeSettings({}).flowAlign).toBe('top');
    expect(sanitizeSettings({ flowAlign: 'bottom' }).flowAlign).toBe('bottom');
  });

  it('clamps and validates values in sanitizeSettings', () => {
    const s = sanitizeSettings({
      enabled: 0,
      fontPreset: 'unknown',
      fontSize: 999,
      textColor: 'red',
      shadowSize: -2,
      opacity: 0.01,
      standardEmojiOpacity: 0,
      customEmojiOpacity: 2,
      duration: 20,
      displayArea: 10,
      autoLikeSubscribed: 0,
      disableHoverDimming: 1,
    });

    expect(s.enabled).toBe(false);
    expect(s.fontPreset).toBe(DEFAULT_SETTINGS.fontPreset);
    expect(s.fontSize).toBe(72);
    expect(s.textColor).toBe(DEFAULT_SETTINGS.textColor);
    expect(s.shadowSize).toBe(0);
    expect(s.opacity).toBe(0.1);
    expect(s.standardEmojiOpacity).toBe(0);
    expect(s.customEmojiOpacity).toBe(1);
    expect(s.duration).toBe(12);
    expect(s.displayArea).toBe(25);
    expect(s.autoLikeSubscribed).toBe(false);
    expect(s.disableHoverDimming).toBe(true);
    expect(sanitizeSettings({}).disableHoverDimming).toBe(false);
    expect(DEFAULT_SETTINGS.autoLikeSubscribed).toBe(true);
  });

  it('sanitizes custom fonts and builds text shadow', () => {
    const ff = computeFontFamily({ fontPreset: 'meiryo', customFont: 'My"Font;{}' });
    expect(ff).toMatch(/^"MyFont", "Meiryo"/);
    expect(buildNiconicoTextShadow(0)).toBe('none');

    const smallShadow = buildNiconicoTextShadow(2);
    expect(smallShadow).toMatch(/rgba\(0, 0, 0, 0\.92\)/);
    expect(smallShadow).not.toContain('-0px');
    // 8-direction outline ring + 1 drop shadow (covers diagonals so corners are not clipped)
    const smallLayers = smallShadow.split(/(?<=\)),\s*/);
    expect(smallLayers).toHaveLength(9);
    expect(smallLayers.some((layer) => layer.startsWith('1.02px 1.02px 0 '))).toBe(true);
    expect(smallLayers.some((layer) => layer.startsWith('-1.02px -1.02px 0 '))).toBe(true);

    // Larger shadow (3.5px): inner 8-dir ring + outer 16-dir ring + 1 blurred drop shadow
    const largeShadow = buildNiconicoTextShadow(3.5);
    const largeLayers = largeShadow.split(/(?<=\)),\s*/);
    expect(largeLayers).toHaveLength(25);
    expect(largeLayers.some((layer) => layer.startsWith('1.78px 1.78px 0 '))).toBe(true);
    expect(largeLayers.some((layer) => layer.startsWith('-1.78px -1.78px 0 '))).toBe(true);
    expect(largeLayers.some((layer) => layer.startsWith('2.33px 0.96px 0 '))).toBe(true);
    expect(largeLayers.at(-1)).toBe('2.63px 2.63px 2.98px rgba(0, 0, 0, 0.82)');

    // Max shadow (6px): 3 concentric rings (8 + 16 + 24) + 1 blurred drop shadow
    const maxShadow = buildNiconicoTextShadow(6);
    expect(maxShadow.split(/(?<=\)),\s*/)).toHaveLength(49);
  });
});

describe('shared utils', () => {
  it('parses URLs, runs, Holodex origins, and embedded JSON', () => {
    expect(clamp(5, 1, 3)).toBe(3);
    expect(isHolodexOriginUrl('https://holodex.net/multiview')).toBe(true);
    expect(isHolodexOriginUrl('https://staging.holodex.net')).toBe(true);
    expect(isHolodexOriginUrl('https://example.com')).toBe(false);

    expect(extractVideoIdFromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'dQw4w9WgXcQ',
    );
    expect(
      extractVideoIdFromUrl(
        'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?origin=https://holodex.net',
      ),
    ).toBe('dQw4w9WgXcQ');
    expect(extractVideoIdFromUrl('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');

    expect(normalizeHttpsUrl('//yt3.ggpht.com/abc')).toBe('https://yt3.ggpht.com/abc');

    const runs = normalizeRuns([
      { t: 'text', v: '  hello ' },
      { t: 'text', v: 'world  ' },
    ]);
    expect(runs).toEqual([{ t: 'text', v: 'hello world' }]);
    expect(hasVisibleRuns(runs)).toBe(true);
    expect(hasVisibleRuns([{ t: 'text', v: '   ' }])).toBe(false);

    const parsedJson = extractJsonObjectAfter(
      'prefix window["ytInitialData"] = {"a":{"b":1},"c":"{}"}; suffix',
      'window["ytInitialData"]',
    );
    expect(parsedJson).toEqual({ a: { b: 1 }, c: '{}' });
  });
});

describe('InnerTube parsers', () => {
  it('parses text, superchat, continuations, and ARGB colors', () => {
    expect(argbIntToCssColor(0xff1e88e5)).toBe('rgb(30, 136, 229)');
    expect(extractPlainTextFromInnerTube({ simpleText: ' ¥1,000 ' })).toBe('¥1,000');

    const runs = extractRunsFromInnerTube({
      runs: [
        { text: '草\n' },
        {
          emoji: {
            shortcuts: [':kusa:'],
            isCustomEmoji: true,
            image: { thumbnails: [{ url: '//yt3.ggpht.com/e.png' }] },
          },
        },
      ],
    });
    expect(runs).toEqual([
      { t: 'text', v: '草 ' },
      { t: 'emoji', src: 'https://yt3.ggpht.com/e.png', alt: ':kusa:', isCustom: true },
    ]);

    const item = parseInnerTubeChatItem({
      liveChatPaidMessageRenderer: {
        id: 'sc-1',
        timestampUsec: '123456',
        purchaseAmountText: { simpleText: '¥500' },
        bodyBackgroundColor: 0xffe65100,
        message: { runs: [{ text: 'ナイス！' }] },
      },
    });
    expect(item).toEqual({
      id: 'sc-1',
      timestampUsec: 123456,
      msg: {
        kind: 'superchat',
        amount: '¥500',
        accentColor: 'rgb(230, 81, 0)',
        runs: [{ t: 'text', v: 'ナイス！' }],
      },
    });

    const cont = parseInnerTubeContinuations([
      {
        liveChatReplayContinuationData: {
          continuation: 'next-tok',
          timeUntilLastMessageMsec: 2500,
        },
      },
      { playerSeekContinuationData: { continuation: 'seek-tok' } },
    ]);
    expect(cont).toEqual({
      next: 'next-tok',
      seek: 'seek-tok',
      timeoutMs: 2500,
      isReplay: true,
      isInvalidation: false,
    });
  });
});

describe('player helpers', () => {
  it('detects emoji segments and builds stable width cache keys', () => {
    expect(isUnicodeEmojiSegment('✨')).toBe(true);
    expect(isUnicodeEmojiSegment('草')).toBe(false);
    expect(makeWidthCacheKey({ kind: 'normal', runs: [{ t: 'text', v: '8888' }] })).toBe('N:8888');
  });
});
