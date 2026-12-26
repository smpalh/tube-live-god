// ---------------------------------------------------------------------------
// Danmaku Engine (Zero-Reflow Write-Only WAAPI + Pure-JS Virtual Timeline)
// ---------------------------------------------------------------------------

import {
  DEFAULT_ACCENT_MEMBERSHIP,
  LOW_CPU_COMMENT_LIMIT,
  MAX_CONCURRENT_COMMENTS,
  MAX_WAAPI_DELAY_MS,
} from '../shared/constants.js';
import { computeFontFamily, shouldShowFlowMessage } from '../shared/settings.js';
import { clamp } from '../shared/utils.js';
import { buildCommentElement } from './comment-builder.js';

const PREVIEW_CUSTOM_EMOJI_URI =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28">' +
      '<circle cx="14" cy="14" r="13" fill="#ffca28" stroke="#222" stroke-width="1.5"/>' +
      '<circle cx="9.5" cy="11.5" r="2" fill="#222"/>' +
      '<circle cx="18.5" cy="11.5" r="2" fill="#222"/>' +
      '<path d="M8.5 16.5c1.5 3 9.5 3 11 0" fill="none" stroke="#222" stroke-width="2" stroke-linecap="round"/>' +
      '</svg>',
  );

export function getVideoBounds(width, height, video) {
  if (!video?.videoWidth || !video.videoHeight) return { width, height };
  const scale = Math.min(width / video.videoWidth, height / video.videoHeight);
  return {
    width: Math.round(video.videoWidth * scale),
    height: Math.round(video.videoHeight * scale),
  };
}

export function createDanmakuEngine({
  getSettings,
  getPlayerEl,
  getVideoEl,
  getOverlayEl,
  ensurePlayerDimensions,
  getComputedFontSizePx,
  metricsCache,
}) {
  // Virtual playback timeline (tracks video pause & playbackRate with zero C++/DOM bindings)
  let timelineTimeMs = 0;
  let timelineAnchorPerf = 0;
  let timelineRate = 1;
  let timelinePaused = false;
  let suppressUntil = 0;

  // Active flowing comments: Set<{ el, anim, lane, kind, width, velocity, durationMs, delayMs, startTime, useWallClock, poolMode, finished }>
  const activeComments = new Set();
  const activeSpecials = new Set();
  let laneLastItem = [];
  let overflowLaneCursor = 0;
  let previewThrottleTimer = null;
  let cachedFontPreset = '';
  let cachedCustomFont = '';
  let cachedFontFamily = '';

  function getMemoizedFontFamily(settings) {
    if (
      settings.fontPreset !== cachedFontPreset ||
      settings.customFont !== cachedCustomFont ||
      !cachedFontFamily
    ) {
      cachedFontPreset = settings.fontPreset;
      cachedCustomFont = settings.customFont;
      cachedFontFamily = computeFontFamily(settings);
    }
    return cachedFontFamily;
  }

  function suppressFor(durationMs) {
    suppressUntil = performance.now() + durationMs;
  }

  function advanceTimeline(perfNow = performance.now()) {
    if (timelineAnchorPerf === 0) {
      timelineAnchorPerf = perfNow;
      return timelineTimeMs;
    }
    if (!timelinePaused) {
      timelineTimeMs += (perfNow - timelineAnchorPerf) * timelineRate;
    }
    timelineAnchorPerf = perfNow;
    return timelineTimeMs;
  }

  function disposeRecord(record) {
    if (record.finished) return;
    record.finished = true;
    if (record.anim) {
      try {
        record.anim.onfinish = null;
        record.anim.oncancel = null;
        record.anim.cancel();
      } catch {
        // ignore
      }
      record.anim = null;
    }
    activeComments.delete(record);
    if (record.kind !== 'normal') activeSpecials.delete(record);
    if (laneLastItem[record.lane] === record) {
      laneLastItem[record.lane] = null;
    }
    record.el.remove();
    if (record.poolMode === 'plain') {
      metricsCache.releasePlainTextNode(record.el);
    } else if (
      record.poolMode === 'rich' &&
      typeof metricsCache.releaseRichCommentNode === 'function'
    ) {
      metricsCache.releaseRichCommentNode(record.el);
    }
  }

  function clearAllComments() {
    for (const item of Array.from(activeComments)) {
      disposeRecord(item);
    }
    activeComments.clear();
    laneLastItem = [];
    overflowLaneCursor = 0;
  }

  function clearCommentsByKind(kinds) {
    const kindSet = new Set(kinds);
    for (const item of Array.from(activeComments)) {
      if (!kindSet.has(item.kind)) continue;
      disposeRecord(item);
    }
  }

  function syncPlaybackState() {
    const videoEl = getVideoEl();
    if (!videoEl) return;
    advanceTimeline(performance.now());
    timelinePaused = Boolean(videoEl.paused);
    timelineRate = clamp(videoEl.playbackRate || 1, 0.25, 4);

    for (const item of activeComments) {
      if (item.useWallClock) continue;
      try {
        item.anim.playbackRate = timelineRate;
        if (timelinePaused) {
          item.anim.pause();
        } else if (item.anim.playState === 'paused') {
          item.anim.play();
        }
      } catch {
        // ignore
      }
    }
  }

  function pickLane(itemWidth, durationMs, delayMs, laneCount, gapPx, playerWidth, tNow, perfNow) {
    if (laneLastItem.length !== laneCount) {
      const resized = Array.from({ length: laneCount }, () => null);
      for (let i = 0; i < Math.min(laneLastItem.length, laneCount); i++) {
        resized[i] = laneLastItem[i];
      }
      laneLastItem = resized;
    }

    const velocity = (playerWidth + itemWidth + 16) / durationMs;

    // Pass 1: find the first collision-free lane from the selected edge.
    for (let i = 0; i < laneCount; i++) {
      const prev = laneLastItem[i];
      if (!prev || prev.finished) {
        return i;
      }
      const prevNow = prev.useWallClock ? perfNow : tNow;
      const prevElapsedAtCurrStart = prevNow - prev.startTime - prev.delayMs + delayMs;
      if (prevElapsedAtCurrStart <= 0) continue;

      const prevRightEdgeCleared = prev.velocity * prevElapsedAtCurrStart >= prev.width + gapPx;
      if (!prevRightEdgeCleared) continue;

      const prevRemaining = Math.max(0, prev.durationMs - prevElapsedAtCurrStart);
      const willCatchUp = velocity * prevRemaining > playerWidth - gapPx;
      if (!willCatchUp) {
        return i;
      }
    }

    // Pass 2: all lanes full -> Niconico-style controlled overlap (pick lane closest to clearing)
    let bestLane = overflowLaneCursor % laneCount;
    let bestProgress = -Infinity;
    for (let i = 0; i < laneCount; i++) {
      const prev = laneLastItem[i];
      if (!prev || prev.finished) return i;
      const prevNow = prev.useWallClock ? perfNow : tNow;
      const progress = (prevNow - prev.startTime - prev.delayMs + delayMs) / prev.durationMs;
      if (progress > bestProgress) {
        bestProgress = progress;
        bestLane = i;
      }
    }
    overflowLaneCursor = (bestLane + 1) % laneCount;
    return bestLane;
  }

  function commentLimit(settings) {
    return settings.optLowCpu ? LOW_CPU_COMMENT_LIMIT : MAX_CONCURRENT_COMMENTS;
  }

  function enforceCommentLimit() {
    const limit = commentLimit(getSettings());
    while (activeComments.size > limit) {
      disposeRecord(activeSpecials.values().next().value ?? activeComments.values().next().value);
    }
  }

  function enqueueComments(messages, isPreview = false) {
    const overlayEl = getOverlayEl();
    const playerEl = getPlayerEl();
    if (!overlayEl || !playerEl || !Array.isArray(messages) || messages.length === 0) return;

    const settings = getSettings();
    const videoEl = getVideoEl();
    const perfNow = performance.now();

    // Hoist batch-wide gates outside the per-message loop
    if (!isPreview) {
      if (!settings.enabled || document.hidden) return;
      if (videoEl && videoEl.paused) return;
      if (perfNow < suppressUntil) return;
    }

    // Reserve free slots for ordinary chat, even if a gift burst arrives first.
    // A full overlay of ordinary comments needs no measurement or DOM work.
    const limit = commentLimit(settings);
    let specialSlots = limit - activeComments.size;
    if (!isPreview && specialSlots <= 0 && !activeSpecials.size) return;
    if (messages.length > specialSlots) {
      for (const msg of messages) {
        if (specialSlots <= 0) break;
        if (msg?.kind === 'normal') specialSlots--;
      }
    }

    const dims = ensurePlayerDimensions();
    if (!dims) return;
    const { width: playerWidth, height: playerHeight } = dims;

    const tNow = advanceTimeline(perfNow);

    const fontPx = getComputedFontSizePx();
    const fontFamily = getMemoizedFontFamily(settings);
    const laneHeight = Math.round(fontPx * 1.32);
    const edgePadding = Math.max(6, Math.round(fontPx * 0.25));
    const usableHeight = Math.max(
      laneHeight,
      playerHeight * (settings.displayArea / 100) - edgePadding,
    );
    const laneCount = Math.max(1, Math.floor(usableHeight / laneHeight));
    const gapPx = Math.max(18, Math.round(fontPx * 0.65));
    const durationMs = settings.duration * 1000;
    const rate = videoEl ? clamp(videoEl.playbackRate || 1, 0.25, 4) : 1;
    const isPaused = Boolean(videoEl && videoEl.paused);

    const frag = document.createDocumentFragment();
    const staged = [];

    // Pure Write-Only Pass: measure width via Canvas/Generational cache (ZERO offsetWidth forced reflow!)
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      if (!msg) continue;
      if (!shouldShowFlowMessage(msg.kind, settings)) continue;
      if (msg.kind !== 'normal') {
        if (specialSlots <= 0) continue;
        specialSlots--;
      } else if (activeComments.size + staged.length >= limit) {
        const oldestSpecial = activeSpecials.values().next().value;
        if (!oldestSpecial) break;
        disposeRecord(oldestSpecial);
      }

      const itemWidth = metricsCache.estimateCommentWidth(msg, fontPx, fontFamily);
      const delayMs =
        !isPreview && Number.isFinite(msg.delayMs) ? clamp(msg.delayMs, 0, MAX_WAAPI_DELAY_MS) : 0;
      const lane = pickLane(
        itemWidth,
        durationMs,
        delayMs,
        laneCount,
        gapPx,
        playerWidth,
        tNow,
        perfNow,
      );
      const offset = edgePadding + lane * laneHeight;
      const topY = settings.flowAlign === 'bottom' ? playerHeight - offset - laneHeight : offset;
      const built = buildCommentElement(msg, fontPx, settings, metricsCache);

      const record = {
        el: built.el,
        anim: null,
        lane,
        kind: msg.kind,
        width: itemWidth,
        velocity: (playerWidth + itemWidth + 16) / durationMs,
        durationMs,
        delayMs,
        startTime: isPreview ? perfNow : tNow,
        useWallClock: Boolean(isPreview),
        poolMode: built.poolMode || (built.poolable ? 'plain' : 'none'),
        finished: false,
      };

      // Reserve lane immediately so subsequent comments in the same 180ms batch avoid collision
      laneLastItem[lane] = record;
      frag.appendChild(built.el);
      staged.push({ record, topY, isPreview });
    }

    if (staged.length === 0) return;

    // Single batched DOM insertion for the entire 180ms window
    overlayEl.appendChild(frag);

    // Start Compositor-Thread WAAPI animations (native 60/120/144/240Hz refresh rate, zero JS loop)
    for (let i = 0; i < staged.length; i++) {
      const { record, topY, isPreview: preview } = staged[i];
      const anim = record.el.animate(
        [
          { transform: `translate3d(${playerWidth}px, ${topY}px, 0)` },
          { transform: `translate3d(${-record.width - 16}px, ${topY}px, 0)` },
        ],
        {
          duration: record.durationMs,
          delay: record.delayMs,
          easing: 'linear',
          fill: 'both',
        },
      );

      anim.playbackRate = preview ? 1 : rate;
      if (isPaused && !preview) {
        anim.pause();
      }

      record.anim = anim;
      activeComments.add(record);
      if (record.kind !== 'normal') activeSpecials.add(record);

      const onDone = () => disposeRecord(record);
      anim.onfinish = onDone;
      anim.oncancel = onDone;
    }
  }

  function spawnComment(msg, isPreview = false) {
    enqueueComments([msg], isPreview);
  }

  function triggerPreviewComment(throttled = true) {
    const fire = () => {
      spawnComment(
        {
          kind: 'normal',
          runs: [
            { t: 'text', v: 'テストコメント：プレビュー ✨ ' },
            { t: 'emoji', src: PREVIEW_CUSTOM_EMOJI_URI, alt: ':preview:', isCustom: true },
          ],
        },
        true,
      );
    };
    if (!throttled) {
      fire();
      return;
    }
    if (previewThrottleTimer) return;
    fire();
    previewThrottleTimer = setTimeout(() => {
      previewThrottleTimer = null;
    }, 900);
  }

  function triggerFullDemoComments() {
    const settings = getSettings();
    spawnComment(
      {
        kind: 'normal',
        runs: [
          { t: 'text', v: '通常コメントのテスト表示です 8888 ✨ ' },
          { t: 'emoji', src: PREVIEW_CUSTOM_EMOJI_URI, alt: ':preview:', isCustom: true },
        ],
      },
      true,
    );
    if (settings.showSuperChat) {
      setTimeout(() => {
        spawnComment(
          {
            kind: 'superchat',
            amount: '¥1,000',
            accentColor: '#e65100',
            runs: [{ t: 'text', v: 'スーパーチャットのテスト表示！' }],
          },
          true,
        );
      }, 280);
    }
    if (settings.showMembership) {
      setTimeout(() => {
        spawnComment(
          {
            kind: 'membership',
            badgeText: 'メンバー歴 6か月',
            accentColor: DEFAULT_ACCENT_MEMBERSHIP,
            runs: [{ t: 'text', v: 'メンバーシップのテスト表示です！' }],
          },
          true,
        );
      }, 560);
    }
  }

  return {
    suppressFor,
    clearAllComments,
    clearCommentsByKind,
    enforceCommentLimit,
    syncPlaybackState,
    enqueueComments,
    spawnComment,
    triggerPreviewComment,
    triggerFullDemoComments,
  };
}
