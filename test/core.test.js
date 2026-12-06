import assert from 'node:assert/strict';
import test from 'node:test';

import {
  argbIntToCssColor,
  extractPlainTextFromInnerTube,
  extractRunsFromInnerTube,
  parseInnerTubeChatItem,
  parseInnerTubeContinuations,
} from '../src/embed/innertube-parser.js';
import { isUnicodeEmojiSegment } from '../src/player/comment-builder.js';
import { makeWidthCacheKey } from '../src/player/metrics-cache.js';
import { DEFAULT_SETTINGS } from '../src/shared/constants.js';
import { buildNiconicoTextShadow, computeFontFamily, sanitizeSettings } from '../src/shared/settings.js';
import {
  clamp,
  extractJsonObjectAfter,
  extractVideoIdFromUrl,
  hasVisibleRuns,
  isHolodexOriginUrl,
  normalizeHttpsUrl,
  normalizeRuns,
} from '../src/shared/utils.js';

test('settings sanitization clamps and validates values', () => {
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
  });

  assert.equal(s.enabled, false);
  assert.equal(s.fontPreset, DEFAULT_SETTINGS.fontPreset);
  assert.equal(s.fontSize, 72);
  assert.equal(s.textColor, DEFAULT_SETTINGS.textColor);
  assert.equal(s.shadowSize, 0);
  assert.equal(s.opacity, 0.1);
  assert.equal(s.standardEmojiOpacity, 0);
  assert.equal(s.customEmojiOpacity, 1);
  assert.equal(s.duration, 12);
  assert.equal(s.displayArea, 25);
});

test('computeFontFamily sanitizes custom fonts and buildNiconicoTextShadow handles zero', () => {
  const ff = computeFontFamily({ fontPreset: 'meiryo', customFont: 'My"Font;{}' });
  assert.match(ff, /^"MyFont", "Meiryo"/);
  assert.equal(buildNiconicoTextShadow(0), 'none');
  assert.match(buildNiconicoTextShadow(2), /rgba\(0, 0, 0, 0\.92\)/);
});

test('shared utilities parse URLs, runs, Holodex origins, and embedded JSON', () => {
  assert.equal(clamp(5, 1, 3), 3);
  assert.equal(isHolodexOriginUrl('https://holodex.net/multiview'), true);
  assert.equal(isHolodexOriginUrl('https://staging.holodex.net'), true);
  assert.equal(isHolodexOriginUrl('https://example.com'), false);

  assert.equal(extractVideoIdFromUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoIdFromUrl('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?origin=https://holodex.net'), 'dQw4w9WgXcQ');
  assert.equal(extractVideoIdFromUrl('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');

  assert.equal(normalizeHttpsUrl('//yt3.ggpht.com/abc'), 'https://yt3.ggpht.com/abc');

  const runs = normalizeRuns([
    { t: 'text', v: '  hello ' },
    { t: 'text', v: 'world  ' },
  ]);
  assert.deepEqual(runs, [{ t: 'text', v: 'hello world' }]);
  assert.equal(hasVisibleRuns(runs), true);
  assert.equal(hasVisibleRuns([{ t: 'text', v: '   ' }]), false);

  const parsedJson = extractJsonObjectAfter('prefix window["ytInitialData"] = {"a":{"b":1},"c":"{}"}; suffix', 'window["ytInitialData"]');
  assert.deepEqual(parsedJson, { a: { b: 1 }, c: '{}' });
});

test('InnerTube parsers handle text, superchat, continuations, and colors', () => {
  assert.equal(argbIntToCssColor(0xff1e88e5), 'rgb(30, 136, 229)');
  assert.equal(extractPlainTextFromInnerTube({ simpleText: ' ¥1,000 ' }), '¥1,000');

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
  assert.deepEqual(runs, [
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
  assert.deepEqual(item, {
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
    { liveChatReplayContinuationData: { continuation: 'next-tok', timeUntilLastMessageMsec: 2500 } },
    { playerSeekContinuationData: { continuation: 'seek-tok' } },
  ]);
  assert.deepEqual(cont, {
    next: 'next-tok',
    seek: 'seek-tok',
    timeoutMs: 2500,
    isReplay: true,
    isInvalidation: false,
  });
});

test('player helpers detect emoji segments and build stable width cache keys', () => {
  assert.equal(isUnicodeEmojiSegment('✨'), true);
  assert.equal(isUnicodeEmojiSegment('草'), false);
  assert.equal(makeWidthCacheKey({ kind: 'normal', runs: [{ t: 'text', v: '8888' }] }), 'N:8888');
});
