// ==UserScript==
// @name         YouTube Flow Chat (Niconico Style)
// @name:ja      YouTube フローチャット（ニコニコ風コメント流し）
// @namespace    https://github.com/youtube-flow-chat
// @version      2.2.3
// @description  Flow YouTube Live / Archive chat messages across the video player like Niconico Douga. Compatible with YouTube Boost Chat, standard YouTube chat, and Holodex embeds (even without the chat window open), with native YouTube player gear menu settings.
// @description:ja YouTubeライブおよびアーカイブのチャットをニコニコ動画風にプレイヤー上へ流します。YouTube Boost Chat・標準チャット・Holodex埋め込み（チャット非表示時含む）に対応、プレイヤー歯車メニュー内に設定項目を追加します。
// @author       youtube-flow-chat
// @match        https://www.youtube.com/*
// @match        https://*.youtube.com/live_chat*
// @match        https://www.youtube-nocookie.com/embed/*
// @connect      www.youtube.com
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_xmlhttpRequest
// @run-at       document-idle
// ==/UserScript==

(() => {
  'use strict';

  // ---------------------------------------------------------------------------
  // Constants & Default Settings
  // ---------------------------------------------------------------------------

  const STORAGE_KEY = 'ytfc_settings_v1';
  const MSG_FLAG = '__ytFlowChat';
  const MAX_CONCURRENT_COMMENTS = 120;
  const BATCH_FLUSH_INTERVAL_MS = 180;
  const EMBED_SLICE_INTERVAL_MS = 480;
  const MAX_WAAPI_DELAY_MS = 600;
  const MAX_WIDTH_CACHE = 4000;
  const MAX_EMOJI_CACHE = 100;
  const MAX_TEXT_NODE_POOL = 120;
  const DEFAULT_ACCENT_SUPERCHAT = '#1e88e5';
  const DEFAULT_ACCENT_MEMBERSHIP = '#0f9d58';

  const FONT_PRESETS = [
    {
      id: 'gothic',
      label: 'システム標準ゴシック',
      value: 'system-ui, "Yu Gothic UI", "Hiragino Kaku Gothic ProN", "Meiryo", sans-serif',
    },
    {
      id: 'meiryo',
      label: 'メイリオ',
      value: '"Meiryo", "Yu Gothic UI", sans-serif',
    },
    {
      id: 'yugothic',
      label: '游ゴシック',
      value: '"Yu Gothic", "YuGothic", "Hiragino Kaku Gothic ProN", sans-serif',
    },
    {
      id: 'noto',
      label: 'Noto Sans JP',
      value: '"Noto Sans JP", "Yu Gothic UI", sans-serif',
    },
    {
      id: 'mspgothic',
      label: 'MS Pゴシック',
      value: '"MS PGothic", "Hiragino Kaku Gothic ProN", sans-serif',
    },
    {
      id: 'mincho',
      label: '明朝体',
      value: '"Yu Mincho", "YuMincho", "Hiragino Mincho ProN", serif',
    },
    {
      id: 'rounded',
      label: '丸ゴシック',
      value: '"Hiragino Maru Gothic ProN", "Rounded Mplus 1c", "BIZ UDGothic", sans-serif',
    },
    {
      id: 'mono',
      label: '等幅フォント',
      value: '"BIZ UDGothic", "Consolas", "SFMono-Regular", monospace',
    },
  ];

  const COLOR_PRESETS = [
    { label: '白', value: '#ffffff' },
    { label: '黄', value: '#fff176' },
    { label: '水色', value: '#80deea' },
    { label: '薄緑', value: '#a5d6a7' },
    { label: 'ピンク', value: '#f48fb1' },
    { label: '橙', value: '#ffcc80' },
    { label: '赤', value: '#ff8a80' },
    { label: '金', value: '#ffd54f' },
  ];

  const AREA_PRESETS = [
    { label: '100%（全画面）', value: 100 },
    { label: '75%（上部 3/4）', value: 75 },
    { label: '50%（上半分）', value: 50 },
    { label: '35%（上部 1/3）', value: 35 },
  ];

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    showSuperChat: true,
    showMembership: true,
    fontPreset: 'gothic',
    customFont: '',
    sizeMode: 'auto', // 'auto' | 'fixed'
    fontSize: 34, // 16..72 (base px at 720p in 'auto', literal px in 'fixed')
    textColor: '#ffffff',
    shadowSize: 2, // 0..6 (step 0.5)
    opacity: 0.9, // 0.1..1.0 (text & standard elements)
    standardEmojiOpacity: 0.9, // 0.0..1.0 (standard emojis: YouTube std emoji imgs & Unicode emojis)
    customEmojiOpacity: 0.9, // 0.0..1.0 (YouTube custom emojis)
    duration: 6.0, // 3.0..12.0 seconds
    displayArea: 100, // 35..100 %
  });

  // ---------------------------------------------------------------------------
  // Trusted-Types-Safe DOM Helpers
  // ---------------------------------------------------------------------------

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null) continue;
        if (k === 'className') {
          node.className = v;
        } else if (k === 'textContent') {
          node.textContent = v;
        } else if (k === 'style' && typeof v === 'object') {
          Object.assign(node.style, v);
        } else if (k.startsWith('on') && typeof v === 'function') {
          node.addEventListener(k.slice(2).toLowerCase(), v);
        } else {
          node.setAttribute(k, String(v));
        }
      }
    }
    if (children) {
      for (const child of children) {
        if (child === null || child === undefined || child === false) continue;
        node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
      }
    }
    return node;
  }

  function createFlowIconSvg(size = 24) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');

    // Speech bubble outline + flowing horizontal comment bars
    const paths = [
      'M4 5.5C4 4.67 4.67 4 5.5 4h13c.83 0 1.5.67 1.5 1.5v10c0 .83-.67 1.5-1.5 1.5H10l-3.8 3.1c-.46.37-1.2.05-1.2-.55V17H5.5C4.67 17 4 16.33 4 15.5v-10zm1.8.3v9.4h1v1.85l2.55-2.05h8.85V5.8H5.8z',
      'M7.2 8.2h7.6v1.5H7.2z',
      'M9.6 11.4h7.2v1.5H9.6z',
    ];
    for (const d of paths) {
      const p = document.createElementNS(SVG_NS, 'path');
      p.setAttribute('d', d);
      svg.appendChild(p);
    }
    return svg;
  }

  // ---------------------------------------------------------------------------
  // Settings Persistence (GM_getValue / GM_setValue)
  // ---------------------------------------------------------------------------

  function sanitizeSettings(raw) {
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
    s.shadowSize = clamp(Number.isFinite(Number(s.shadowSize)) ? Number(s.shadowSize) : DEFAULT_SETTINGS.shadowSize, 0, 6);
    s.opacity = clamp(Number(s.opacity) || DEFAULT_SETTINGS.opacity, 0.1, 1.0);
    s.standardEmojiOpacity = clamp(
      Number.isFinite(Number(s.standardEmojiOpacity))
        ? Number(s.standardEmojiOpacity)
        : DEFAULT_SETTINGS.standardEmojiOpacity,
      0.0,
      1.0
    );
    s.customEmojiOpacity = clamp(
      Number.isFinite(Number(s.customEmojiOpacity)) ? Number(s.customEmojiOpacity) : DEFAULT_SETTINGS.customEmojiOpacity,
      0.0,
      1.0
    );
    s.duration = clamp(Number(s.duration) || DEFAULT_SETTINGS.duration, 3.0, 12.0);
    s.displayArea = clamp(Number(s.displayArea) || DEFAULT_SETTINGS.displayArea, 25, 100);
    return s;
  }

  function loadSettings() {
    try {
      const stored = typeof GM_getValue === 'function' ? GM_getValue(STORAGE_KEY, null) : null;
      return sanitizeSettings(stored);
    } catch {
      return sanitizeSettings(null);
    }
  }

  function saveSettings(settings) {
    try {
      if (typeof GM_setValue === 'function') {
        GM_setValue(STORAGE_KEY, settings);
      }
    } catch {
      // Ignore storage errors
    }
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function isHolodexOriginUrl(raw) {
    if (!raw || typeof raw !== 'string') return false;
    try {
      const host = new URL(raw).hostname.toLowerCase();
      return host === 'holodex.net' || host.endsWith('.holodex.net');
    } catch {
      return false;
    }
  }

  function isEmbeddedInHolodex() {
    if (window.self === window.top) return false;
    try {
      const params = new URLSearchParams(window.location.search);
      if (isHolodexOriginUrl(params.get('origin')) || isHolodexOriginUrl(params.get('widget_referrer'))) {
        return true;
      }
    } catch {
      // ignore
    }
    if (isHolodexOriginUrl(document.referrer)) {
      return true;
    }
    try {
      const ancestors = window.location.ancestorOrigins;
      if (ancestors) {
        for (let i = 0; i < ancestors.length; i++) {
          if (isHolodexOriginUrl(ancestors[i])) return true;
        }
      }
    } catch {
      // Firefox does not support ancestorOrigins
    }
    return false;
  }

  function normalizeRuns(runs) {
    const merged = [];
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i];
      if (!r) continue;
      if (r.t === 'text') {
        if (!r.v) continue;
        if (merged.length > 0 && merged[merged.length - 1].t === 'text') {
          merged[merged.length - 1].v += r.v;
        } else {
          merged.push({ t: 'text', v: r.v });
        }
      } else {
        merged.push(r);
      }
    }

    if (merged.length > 0 && merged[0].t === 'text') {
      merged[0].v = merged[0].v.replace(/^\s+/, '');
      if (!merged[0].v) merged.shift();
    }
    if (merged.length > 0 && merged[merged.length - 1].t === 'text') {
      merged[merged.length - 1].v = merged[merged.length - 1].v.replace(/\s+$/, '');
      if (!merged[merged.length - 1].v) merged.pop();
    }

    return merged;
  }

  function hasVisibleRuns(runs) {
    return Array.isArray(runs) && runs.some((r) => (r.t === 'emoji' && r.src) || (r.t === 'text' && r.v.trim().length > 0));
  }

  function normalizeHttpsUrl(url) {
    if (!url || typeof url !== 'string') return '';
    return url.startsWith('//') ? `https:${url}` : url;
  }

  function extractVideoIdFromUrl(raw) {
    if (!raw || typeof raw !== 'string') return '';
    try {
      const u = new URL(raw, window.location.origin);
      const v = u.searchParams.get('v');
      if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const m = u.pathname.match(/^\/(?:embed|live|shorts)\/([A-Za-z0-9_-]{11})(?:$|[/?#])/);
      if (m) return m[1];
      if (u.hostname === 'youtu.be') {
        const ym = u.pathname.match(/^\/([A-Za-z0-9_-]{11})(?:$|[/?#])/);
        if (ym) return ym[1];
      }
    } catch {
      const m = raw.match(/(?:[?&]v=|\/embed\/|\/live\/)([A-Za-z0-9_-]{11})/);
      if (m) return m[1];
    }
    return '';
  }

  function extractJsonObjectAfter(text, marker) {
    if (!text || !marker) return null;
    const idx = text.indexOf(marker);
    if (idx === -1) return null;
    const start = text.indexOf('{', idx + marker.length);
    if (start === -1) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(text.slice(start, i + 1));
          } catch {
            return null;
          }
        }
      }
    }
    return null;
  }

  function computeFontFamily(settings) {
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
  function buildNiconicoTextShadow(shadowSize) {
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

  // ---------------------------------------------------------------------------
  // BRANCH 1: Live Chat Iframe Observer (YouTube Boost Chat + Standard Chat)
  // ---------------------------------------------------------------------------

  function initChatFrame() {
    // Only send to parent when embedded inside a same-origin YouTube watch/live page
    if (window.self === window.top) return;
    try {
      const chatParams = new URLSearchParams(window.location.search);
      const embedDomain = chatParams.get('embed_domain');
      if (embedDomain && !/(^|\.)youtube\.com$/i.test(embedDomain)) return;
    } catch {
      // ignore
    }
    try {
      const ancestors = window.location.ancestorOrigins;
      if (ancestors && ancestors.length > 0 && ancestors[0] !== window.location.origin) {
        return;
      }
    } catch {
      // Firefox fallback: ignore if referrer is external
      if (document.referrer && !/^https:\/\/([^/]+\.)?youtube\.com(\/|$)/i.test(document.referrer)) {
        return;
      }
    }

    let processedNodes = new WeakSet();
    const seenIds = new Set();
    const MAX_SEEN_IDS = 2000;
    const STANDARD_BOOST_GRACE_MS = 10000;

    let activeContainer = null;
    let activeMode = null; // 'boost' | 'standard'
    let everSawBoost = false;
    let listObserver = null;
    let detachObserver = null;
    let rootObserver = null;
    let rootObserverActive = false;
    let standardGraceTimer = null;
    let seekRescanTimers = [];
    let containerAttachedAt = 0;
    let ignoredInitialBurst = false;

    // Power-saving active gate: suspend all DOM observers when disabled, hidden, or video paused
    let settingsEnabled = loadSettings().enabled;
    let parentActive = true;
    let frameHidden = document.hidden;
    let isObserving = false;

    // Throttled batch node parsing & postMessage queue (with arrival offsets for WAAPI delay)
    let pendingNodes = [];
    let pendingMode = null;
    let flushTimerId = null;
    let flushRafId = 0;
    let flushFallbackTimerId = null;
    let scanTimerId = null;

    function shouldObserve() {
      return settingsEnabled && parentActive && !frameHidden;
    }

    function isSeenId(id) {
      return Boolean(id && seenIds.has(id));
    }

    function rememberId(id) {
      if (!id) return true;
      if (seenIds.has(id)) return false;
      seenIds.add(id);
      if (seenIds.size > MAX_SEEN_IDS) {
        let count = 0;
        for (const key of seenIds) {
          seenIds.delete(key);
          if (++count >= 800) break;
        }
      }
      return true;
    }

    function sendBatchToParent(batch) {
      if (!batch || batch.length === 0) return;
      try {
        window.parent.postMessage(
          {
            [MSG_FLAG]: true,
            type: 'CHAT_BATCH',
            payload: batch,
          },
          window.location.origin
        );
      } catch {
        // Ignore postMessage failure if parent navigated away
      }
    }

    function notifyParentReady() {
      try {
        window.parent.postMessage(
          {
            [MSG_FLAG]: true,
            type: 'CHAT_FRAME_READY',
          },
          window.location.origin
        );
      } catch {
        // Ignore if parent unavailable
      }
    }

    function extractRuns(root) {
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

      // Merge adjacent text runs and trim outer whitespace
      const merged = [];
      for (const r of runs) {
        if (r.t === 'text') {
          if (merged.length > 0 && merged[merged.length - 1].t === 'text') {
            merged[merged.length - 1].v += r.v;
          } else {
            merged.push({ t: 'text', v: r.v });
          }
        } else {
          merged.push(r);
        }
      }

      if (merged.length > 0 && merged[0].t === 'text') {
        merged[0].v = merged[0].v.replace(/^\s+/, '');
        if (!merged[0].v) merged.shift();
      }
      if (merged.length > 0 && merged[merged.length - 1].t === 'text') {
        merged[merged.length - 1].v = merged[merged.length - 1].v.replace(/\s+$/, '');
        if (!merged[merged.length - 1].v) merged.pop();
      }

      return merged;
    }

    function hasVisibleContent(runs) {
      return runs.some((r) => (r.t === 'emoji' && r.src) || (r.t === 'text' && r.v.trim().length > 0));
    }

    function extractCssUrl(val) {
      if (!val) return '';
      const m = val.match(/url\(\s*["']?([^"')]+)["']?\s*\)/i);
      return m ? m[1] : '';
    }

    function getCssVar(node, prop) {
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
    function parseBoostEntry(entry) {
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
        if (!amount && !hasVisibleContent(runs)) return null;
        if (dedupeKey) rememberId(dedupeKey);
        return {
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
        if (!headerText && !hasVisibleContent(runs)) return null;
        if (dedupeKey) rememberId(dedupeKey);
        return {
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
        if (!hasVisibleContent(runs)) return null;
        if (dedupeKey) rememberId(dedupeKey);
        return {
          kind: 'membership',
          badgeText: entry.classList.contains('bst-sponsorship-purchase') ? 'ギフト' : 'メンバー',
          accentColor: DEFAULT_ACCENT_MEMBERSHIP,
          runs,
        };
      }

      // 5. Regular text message (.bst-liveChatTextMessageRenderer or fallback .bst-message-body)
      const bodyEl = entry.querySelector('.bst-message-body');
      const runs = extractRuns(bodyEl);
      if (!hasVisibleContent(runs)) return null;
      if (dedupeKey) rememberId(dedupeKey);
      return {
        kind: 'normal',
        runs,
      };
    }

    // ---- Parser: Standard YouTube Live Chat (yt-live-chat-*-renderer) ----
    function parseStandardEntry(node) {
      if (!node || node.nodeType !== Node.ELEMENT_NODE) return null;
      const tag = node.tagName;

      const msgId = node.getAttribute('id') || '';
      const dedupeKey = msgId ? `std:${msgId}` : '';

      if (tag === 'YT-LIVE-CHAT-TEXT-MESSAGE-RENDERER') {
        if (isSeenId(dedupeKey)) return null;
        const bodyEl = node.querySelector('#message');
        const runs = extractRuns(bodyEl);
        if (!hasVisibleContent(runs)) return null;
        if (dedupeKey) rememberId(dedupeKey);
        return { kind: 'normal', runs };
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
        if (!amount && !hasVisibleContent(runs)) return null;
        if (dedupeKey) rememberId(dedupeKey);
        return { kind: 'superchat', amount, accentColor, runs };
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
        return { kind: 'supersticker', amount, stickerUrl, accentColor, runs: [] };
      }

      if (tag === 'YT-LIVE-CHAT-MEMBERSHIP-ITEM-RENDERER') {
        if (isSeenId(dedupeKey)) return null;
        const headerPrimary = node.querySelector('#header-primary-text')?.textContent?.trim() || '';
        const headerSub = node.querySelector('#header-subtext')?.textContent?.trim() || '';
        const bodyEl = node.querySelector('#message');
        const runs = extractRuns(bodyEl);
        const badgeText = headerPrimary || headerSub || 'メンバーシップ';
        if (!headerPrimary && !headerSub && !hasVisibleContent(runs)) return null;
        if (dedupeKey) rememberId(dedupeKey);
        return {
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
        if (!hasVisibleContent(runs)) return null;
        if (dedupeKey) rememberId(dedupeKey);
        return {
          kind: 'membership',
          badgeText: tag.includes('PURCHASE') ? 'ギフト' : 'メンバー',
          accentColor: DEFAULT_ACCENT_MEMBERSHIP,
          runs,
        };
      }

      return null;
    }

    function markExistingAsSeen(container, mode) {
      for (const child of container.children) {
        processedNodes.add(child);
        if (mode === 'boost') {
          const uid = child.getAttribute?.('message-uid') || '';
          const msgId = child.getAttribute?.('message-id') || '';
          if (uid || msgId) rememberId(`bst:${msgId || uid}`);
        } else {
          const msgId = child.getAttribute?.('id') || '';
          if (msgId) rememberId(`std:${msgId}`);
        }
      }
    }

    function clearSeekRescanTimers() {
      if (seekRescanTimers.length === 0) return;
      for (let i = 0; i < seekRescanTimers.length; i++) {
        clearTimeout(seekRescanTimers[i]);
      }
      seekRescanTimers = [];
    }

    function schedulePostSeekRescan() {
      clearSeekRescanTimers();
      if (!isObserving) return;
      const delays = [300, 1000];
      for (let i = 0; i < delays.length; i++) {
        const id = setTimeout(() => {
          seekRescanTimers = seekRescanTimers.filter((t) => t !== id);
          if (!isObserving) return;
          verifyContainerHealth();
        }, delays[i]);
        seekRescanTimers.push(id);
      }
    }

    function clearPendingFlush() {
      if (flushTimerId) {
        clearTimeout(flushTimerId);
        flushTimerId = null;
      }
      if (flushRafId) {
        cancelAnimationFrame(flushRafId);
        flushRafId = 0;
      }
      if (flushFallbackTimerId) {
        clearTimeout(flushFallbackTimerId);
        flushFallbackTimerId = null;
      }
      pendingNodes = [];
      pendingMode = null;
    }

    function flushPendingNodes() {
      if (flushRafId) {
        cancelAnimationFrame(flushRafId);
        flushRafId = 0;
      }
      if (flushFallbackTimerId) {
        clearTimeout(flushFallbackTimerId);
        flushFallbackTimerId = null;
      }
      const entries = pendingNodes;
      const mode = pendingMode;
      pendingNodes = [];
      pendingMode = null;

      if (!shouldObserve() || !isObserving || entries.length === 0) return;

      const baseTime = entries[0].arrivedAt;
      const batch = [];
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!entry.node.isConnected) continue;
        const parsed = mode === 'boost' ? parseBoostEntry(entry.node) : parseStandardEntry(entry.node);
        if (parsed) {
          parsed.delayMs = clamp(Math.round(entry.arrivedAt - baseTime), 0, BATCH_FLUSH_INTERVAL_MS);
          batch.push(parsed);
        }
      }

      if (batch.length > 0) {
        sendBatchToParent(batch);
      }
    }

    function queueNodesForFlush(nodes, mode) {
      if (pendingMode && pendingMode !== mode) {
        pendingNodes = [];
      }
      pendingMode = mode;

      const arrivedAt = performance.now();
      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        if (processedNodes.has(node)) continue;
        processedNodes.add(node);
        pendingNodes.push({ node, arrivedAt });
      }

      // Accumulate messages across BATCH_FLUSH_INTERVAL_MS, then parse in a single rAF
      // (with a 50ms timeout fallback so fullscreen/offscreen iframes never stall) and post 1 batch.
      if (pendingNodes.length > 0 && !flushTimerId && !flushRafId && !flushFallbackTimerId) {
        flushTimerId = setTimeout(() => {
          flushTimerId = null;
          if (!shouldObserve() || !isObserving || pendingNodes.length === 0) {
            clearPendingFlush();
            return;
          }
          flushRafId = requestAnimationFrame(flushPendingNodes);
          flushFallbackTimerId = setTimeout(flushPendingNodes, 50);
        }, BATCH_FLUSH_INTERVAL_MS);
      }
    }

    function stopRootObserver() {
      if (standardGraceTimer) {
        clearTimeout(standardGraceTimer);
        standardGraceTimer = null;
      }
      if (scanTimerId) {
        clearTimeout(scanTimerId);
        scanTimerId = null;
      }
      if (rootObserver && rootObserverActive) {
        rootObserver.disconnect();
        rootObserverActive = false;
      }
    }

    function startRootObserver() {
      if (!isObserving || rootObserverActive) return;
      if (!rootObserver) {
        rootObserver = new MutationObserver((mutations) => {
          if (!isObserving) {
            stopRootObserver();
            return;
          }
          if (activeMode === 'boost' && activeContainer && activeContainer.isConnected) {
            stopRootObserver();
            return;
          }
          // Ignore normal message mutations occurring inside the already-attached chat list
          if (activeContainer && activeContainer.isConnected) {
            let hasExternalMutation = false;
            for (let i = 0; i < mutations.length; i++) {
              const target = mutations[i].target;
              if (target !== activeContainer && !activeContainer.contains(target)) {
                hasExternalMutation = true;
                break;
              }
            }
            if (!hasExternalMutation) return;
          }
          if (scanTimerId) return;
          scanTimerId = setTimeout(() => {
            scanTimerId = null;
            if (!isObserving) return;
            verifyContainerHealth();
          }, 50);
        });
      }
      rootObserver.observe(document.documentElement, {
        childList: true,
        subtree: true,
      });
      rootObserverActive = true;
    }

    function findPreferredContainer(selector) {
      const nodes = document.querySelectorAll(selector);
      if (nodes.length === 0) return null;
      if (nodes.length === 1) return nodes[0];
      // Prefer the last non-hidden matching container (avoids stale hidden clones without forcing reflow)
      for (let i = nodes.length - 1; i >= 0; i--) {
        if (!nodes[i].closest('[hidden]')) {
          return nodes[i];
        }
      }
      return nodes[nodes.length - 1];
    }

    function verifyContainerHealth() {
      if (!isObserving) return;

      const detached = !activeContainer || !activeContainer.isConnected;
      const preferredBoost = findPreferredContainer('.bst-message-list');
      const boostAvailable = Boolean(preferredBoost);
      const boostSwitched = boostAvailable && (activeMode !== 'boost' || preferredBoost !== activeContainer);
      const preferredStd = !boostAvailable
        ? findPreferredContainer('yt-live-chat-item-list-renderer #items')
        : null;
      const stdSwitched = !boostAvailable && Boolean(preferredStd) && preferredStd !== activeContainer;

      if (!detached && !boostSwitched && !stdSwitched) return;

      if (detached) {
        if (listObserver) {
          listObserver.disconnect();
          listObserver = null;
        }
        activeContainer = null;
        activeMode = null;
      }

      scanForChatContainer();
      if (!activeContainer || (activeMode === 'standard' && everSawBoost)) {
        startRootObserver();
      }
    }

    function attachDetachWatcher(container) {
      if (detachObserver) {
        detachObserver.disconnect();
        detachObserver = null;
      }

      // Watch every ancestor with shallow childList (no subtree) so unmounting any wrapper
      // during a seek/reload is guaranteed to fire while chat message churn inside container never does.
      const targets = new Set();
      let ancestor = container.parentElement;
      while (ancestor) {
        targets.add(ancestor);
        ancestor = ancestor.parentElement;
      }
      const itemListHost = document.getElementById('item-list');
      if (itemListHost && itemListHost !== container) targets.add(itemListHost);
      const chatHost = document.getElementById('chat');
      if (chatHost && chatHost !== container) targets.add(chatHost);
      if (targets.size === 0) return;

      detachObserver = new MutationObserver(() => {
        verifyContainerHealth();
      });

      for (const t of targets) {
        detachObserver.observe(t, { childList: true });
      }
    }

    function attachToContainer(container, mode) {
      if (activeContainer === container && activeMode === mode) return;

      if (listObserver) {
        listObserver.disconnect();
        listObserver = null;
      }
      if (standardGraceTimer) {
        clearTimeout(standardGraceTimer);
        standardGraceTimer = null;
      }
      clearPendingFlush();

      activeContainer = container;
      activeMode = mode;
      if (mode === 'boost') {
        everSawBoost = true;
      }
      // Reset WeakSet so recycled DOM nodes from before detach/pause are never ignored
      processedNodes = new WeakSet();
      containerAttachedAt = performance.now();
      // Only suppress an initial history dump when attaching to an empty freshly-mounted container
      ignoredInitialBurst = container.children.length > 0;

      // Mark already-rendered backlog messages as seen so opening/resuming a stream doesn't flood
      markExistingAsSeen(container, mode);

      listObserver = new MutationObserver((mutations) => {
        if (!shouldObserve() || !isObserving) return;

        const addedElements = [];
        for (let i = 0; i < mutations.length; i++) {
          // Clear removed nodes from processedNodes so Polymer / virtual-list recycled nodes work after seek
          const removed = mutations[i].removedNodes;
          for (let j = 0; j < removed.length; j++) {
            const node = removed[j];
            if (node.nodeType === Node.ELEMENT_NODE) {
              processedNodes.delete(node);
            }
          }

          const added = mutations[i].addedNodes;
          for (let j = 0; j < added.length; j++) {
            const node = added[j];
            if (node.nodeType === Node.ELEMENT_NODE && !processedNodes.has(node)) {
              if (mode === 'boost') {
                if (node.classList.contains('bst-message-entry')) {
                  addedElements.push(node);
                }
              } else if (node.tagName && node.tagName.includes('LIVE-CHAT')) {
                addedElements.push(node);
              }
            }
          }
        }

        if (addedElements.length === 0) return;

        // Suppress the very first bulk history load (e.g. Boost Chat's SolidJS initial batch)
        const elapsed = performance.now() - containerAttachedAt;
        if (!ignoredInitialBurst && elapsed < 2500 && addedElements.length >= 6) {
          ignoredInitialBurst = true;
          for (let i = 0; i < addedElements.length; i++) {
            const node = addedElements[i];
            processedNodes.add(node);
            if (mode === 'boost') {
              const uid = node.getAttribute('message-uid') || '';
              const msgId = node.getAttribute('message-id') || '';
              if (uid || msgId) rememberId(`bst:${msgId || uid}`);
            } else {
              const msgId = node.getAttribute('id') || '';
              if (msgId) rememberId(`std:${msgId}`);
            }
          }
          return;
        }

        queueNodesForFlush(addedElements, mode);
      });

      listObserver.observe(container, { childList: true });
      attachDetachWatcher(container);

      if (mode === 'boost') {
        // Boost Chat mounted -> disconnect document-wide observer immediately
        stopRootObserver();
      } else {
        // Standard chat: watch for Boost Chat mounting (or remounting after a seek)
        startRootObserver();
        if (!everSawBoost) {
          standardGraceTimer = setTimeout(() => {
            standardGraceTimer = null;
            if (activeMode === 'standard' && !everSawBoost && activeContainer && activeContainer.isConnected) {
              stopRootObserver();
            }
          }, STANDARD_BOOST_GRACE_MS);
        }
      }
    }

    function scanForChatContainer() {
      if (!isObserving) return;

      // Priority 1: YouTube Boost Chat container (.bst-message-list)
      const bstList = findPreferredContainer('.bst-message-list');
      if (bstList) {
        attachToContainer(bstList, 'boost');
        return;
      }

      // Priority 2: Standard YouTube Live Chat container
      const stdList = findPreferredContainer('yt-live-chat-item-list-renderer #items');
      if (stdList && (stdList !== activeContainer || activeMode !== 'standard')) {
        attachToContainer(stdList, 'standard');
      }
    }

    function stopObserving() {
      if (
        !isObserving &&
        !listObserver &&
        !detachObserver &&
        !rootObserverActive &&
        seekRescanTimers.length === 0
      ) {
        return;
      }
      isObserving = false;
      clearSeekRescanTimers();
      clearPendingFlush();
      stopRootObserver();
      if (listObserver) {
        listObserver.disconnect();
        listObserver = null;
      }
      if (detachObserver) {
        detachObserver.disconnect();
        detachObserver = null;
      }
      activeContainer = null;
      activeMode = null;
      processedNodes = new WeakSet();
    }

    function startObserving() {
      if (isObserving) return;
      isObserving = true;
      scanForChatContainer();
      if (activeMode !== 'boost') {
        startRootObserver();
      }
    }

    function syncActiveState() {
      if (shouldObserve()) {
        startObserving();
      } else {
        stopObserving();
      }
    }

    // Receive active/pause/seek control from top player frame
    window.addEventListener('message', (event) => {
      if (event.source !== window.parent || event.origin !== window.location.origin) return;
      const data = event.data;
      if (!data || data[MSG_FLAG] !== true) return;
      if (data.type === 'CHAT_CONTROL') {
        parentActive = Boolean(data.active);
        syncActiveState();
        return;
      }
      if (data.type === 'CHAT_SEEK') {
        // Clear deduplication cache so seeking back to an earlier timestamp replays comments
        seenIds.clear();
        clearPendingFlush();
        if (isObserving) {
          verifyContainerHealth();
          schedulePostSeekRescan();
        }
      }
    });

    document.addEventListener('visibilitychange', () => {
      frameHidden = document.hidden;
      syncActiveState();
    });

    if (typeof GM_addValueChangeListener === 'function') {
      GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal) => {
        settingsEnabled = sanitizeSettings(newVal).enabled;
        syncActiveState();
      });
    }

    syncActiveState();
    notifyParentReady();
  }

  // ---------------------------------------------------------------------------
  // BRANCH 1B: Direct InnerTube Live Chat & Archive Replay Client (Holodex Embeds)
  // ---------------------------------------------------------------------------

  function argbIntToCssColor(val) {
    if (typeof val !== 'number' || !Number.isFinite(val)) return '';
    const n = val >>> 0;
    const r = (n >>> 16) & 0xff;
    const g = (n >>> 8) & 0xff;
    const b = n & 0xff;
    return `rgb(${r}, ${g}, ${b})`;
  }

  function extractPlainTextFromInnerTube(obj) {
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

  function extractRunsFromInnerTube(obj) {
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
        const bestThumb = Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1] : null;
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

  function parseInnerTubeChatItem(item) {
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

  function parseInnerTubeContinuations(continuations) {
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

  function createEmbedChatClient({ getVideoEl, getPlayerEl, isIngestionActive, onMessages }) {
    const MAX_SEEN_IDS = 2000;
    const seenIds = new Set();

    let currentVideoId = '';
    let noChatVideoId = '';
    let mode = null; // 'live' | 'replay' | null
    let running = false;
    let generation = 0;

    let apiKey = '';
    let clientVersion = '';
    let visitorData = '';
    let hl = '';
    let gl = '';

    let initialContinuation = '';
    let nextContinuation = '';
    let seekContinuation = '';
    let isFirstLivePoll = true;
    let pausedAtPerf = 0;
    let consecutiveErrors = 0;

    let replayQueue = [];
    let replayFetchedUntilMs = -Infinity;
    let replayEnded = false;
    let replayFetching = false;
    let replayEmptyStreak = 0;
    let lastReplayVideoMs = -1;

    let activeAbortController = null;
    let pollTimerId = null;
    let replayTickId = null;
    let pendingFlushRafId = 0;
    let pendingFlushQueue = [];
    const sliceTimerIds = new Set();

    function rememberId(id) {
      if (!id) return true;
      if (seenIds.has(id)) return false;
      seenIds.add(id);
      if (seenIds.size > MAX_SEEN_IDS) {
        let removed = 0;
        for (const k of seenIds) {
          seenIds.delete(k);
          if (++removed >= 800) break;
        }
      }
      return true;
    }

    function normalizeWebClientVersion(ver) {
      if (typeof ver === 'string' && /^2\.\d{8}\.\d+\.\d+/.test(ver)) {
        return ver;
      }
      if (typeof ver === 'string' && /^1\.(\d{8}\.\d+\.\d+)/.test(ver)) {
        return `2.${ver.slice(2)}`;
      }
      const d = new Date();
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      return `2.${yyyy}${mm}${dd}.01.00`;
    }

    function readConfigFromText(text) {
      if (!text || typeof text !== 'string') return;
      if (!apiKey) {
        const m = text.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/);
        if (m) apiKey = m[1];
      }
      if (!clientVersion) {
        const m = text.match(/"INNERTUBE_CLIENT_VERSION"\s*:\s*"([^"]+)"/);
        if (m) clientVersion = normalizeWebClientVersion(m[1]);
      }
      if (!visitorData) {
        const m = text.match(/"VISITOR_DATA"\s*:\s*"([^"]+)"/);
        if (m) visitorData = m[1];
      }
      if (!hl) {
        const m = text.match(/"HL"\s*:\s*"([^"]+)"/);
        if (m) hl = m[1];
      }
      if (!gl) {
        const m = text.match(/"GL"\s*:\s*"([^"]+)"/);
        if (m) gl = m[1];
      }
    }

    function ensureClientConfig() {
      if (apiKey && clientVersion) return;

      // Try direct ytcfg if accessible
      try {
        const cfg = globalThis.ytcfg;
        if (cfg && typeof cfg.get === 'function') {
          if (!apiKey) apiKey = cfg.get('INNERTUBE_API_KEY') || '';
          if (!clientVersion) {
            const rawVer = cfg.get('INNERTUBE_CLIENT_VERSION') || '';
            if (rawVer) clientVersion = normalizeWebClientVersion(rawVer);
          }
          if (!visitorData) visitorData = cfg.get('VISITOR_DATA') || '';
          if (!hl) hl = cfg.get('HL') || '';
          if (!gl) gl = cfg.get('GL') || '';
        }
      } catch {
        // ignore sandboxed ytcfg access error
      }

      // Scan inline <script> elements (sandbox-safe, no unsafeWindow needed)
      if (!apiKey || !clientVersion) {
        const scripts = document.scripts;
        for (let i = 0; i < scripts.length; i++) {
          const text = scripts[i].textContent;
          if (!text || !text.includes('INNERTUBE_API_KEY')) continue;
          readConfigFromText(text);
          if (apiKey && clientVersion) break;
        }
      }

      if (!clientVersion) {
        clientVersion = normalizeWebClientVersion('');
      }
    }

    function buildWebContext() {
      ensureClientConfig();
      const client = {
        clientName: 'WEB',
        clientVersion,
        hl: hl || document.documentElement.lang || navigator.language || 'ja',
        gl: gl || 'JP',
      };
      if (visitorData) {
        client.visitorData = visitorData;
      }
      return { client };
    }

    function youtubeRequest(path, { method = 'GET', body = null, headers = {}, signal = null } = {}) {
      const fullUrl = `https://www.youtube.com${path}`;
      const isSameOrigin = window.location.origin === 'https://www.youtube.com';

      if (isSameOrigin) {
        return fetch(fullUrl, {
          method,
          headers,
          body,
          credentials: 'same-origin',
          signal,
        }).then(async (res) => ({
          ok: res.ok,
          status: res.status,
          text: await res.text(),
        }));
      }

      if (typeof GM_xmlhttpRequest === 'function') {
        return new Promise((resolve, reject) => {
          if (signal?.aborted) {
            reject(new DOMException('Aborted', 'AbortError'));
            return;
          }
          let settled = false;
          const req = GM_xmlhttpRequest({
            method,
            url: fullUrl,
            headers,
            data: body || undefined,
            onload: (res) => {
              if (settled) return;
              settled = true;
              resolve({
                ok: res.status >= 200 && res.status < 300,
                status: res.status,
                text: res.responseText || '',
              });
            },
            onerror: () => {
              if (settled) return;
              settled = true;
              reject(new Error('Network error'));
            },
            onabort: () => {
              if (settled) return;
              settled = true;
              reject(new DOMException('Aborted', 'AbortError'));
            },
            ontimeout: () => {
              if (settled) return;
              settled = true;
              reject(new Error('Timeout'));
            },
          });
          if (signal) {
            signal.addEventListener(
              'abort',
              () => {
                if (settled) return;
                settled = true;
                try {
                  req?.abort?.();
                } catch {
                  // ignore
                }
                reject(new DOMException('Aborted', 'AbortError'));
              },
              { once: true }
            );
          }
        });
      }

      return fetch(`${window.location.origin}${path}`, {
        method,
        headers,
        body,
        credentials: 'same-origin',
        signal,
      }).then(async (res) => ({
        ok: res.ok,
        status: res.status,
        text: await res.text(),
      }));
    }

    async function postInnerTube(endpoint, payload, signal) {
      ensureClientConfig();
      const query = apiKey
        ? `?key=${encodeURIComponent(apiKey)}&prettyPrint=false`
        : '?prettyPrint=false';
      const res = await youtubeRequest(`/youtubei/v1/${endpoint}${query}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-YouTube-Client-Name': '1',
          'X-YouTube-Client-Version': clientVersion,
        },
        body: JSON.stringify(Object.assign({ context: buildWebContext() }, payload)),
        signal,
      });
      if (!res.ok) {
        const err = new Error(`InnerTube HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      return JSON.parse(res.text);
    }

    function clearSliceTimers() {
      for (const id of sliceTimerIds) {
        clearTimeout(id);
      }
      sliceTimerIds.clear();
      if (pendingFlushRafId) {
        cancelAnimationFrame(pendingFlushRafId);
        pendingFlushRafId = 0;
      }
      pendingFlushQueue = [];
    }

    function enqueueOnNextFrame(batch, gen) {
      if (!batch || batch.length === 0) return;
      for (let i = 0; i < batch.length; i++) {
        pendingFlushQueue.push(batch[i]);
      }
      if (pendingFlushRafId) return;
      const flush = () => {
        pendingFlushRafId = 0;
        const toEmit = pendingFlushQueue;
        pendingFlushQueue = [];
        if (!running || gen !== generation || !isIngestionActive() || toEmit.length === 0) return;
        onMessages(toEmit);
      };
      if (typeof requestAnimationFrame === 'function') {
        pendingFlushRafId = requestAnimationFrame(flush);
      } else {
        flush();
      }
    }

    function clearTimersAndAbort() {
      if (pollTimerId) {
        clearTimeout(pollTimerId);
        pollTimerId = null;
      }
      if (replayTickId) {
        clearInterval(replayTickId);
        replayTickId = null;
      }
      clearSliceTimers();
      if (activeAbortController) {
        try {
          activeAbortController.abort();
        } catch {
          // ignore
        }
        activeAbortController = null;
      }
      replayFetching = false;
    }

    function resetVideoState() {
      generation++;
      clearTimersAndAbort();
      mode = null;
      initialContinuation = '';
      nextContinuation = '';
      seekContinuation = '';
      isFirstLivePoll = true;
      pausedAtPerf = 0;
      consecutiveErrors = 0;
      seenIds.clear();
      replayQueue = [];
      replayFetchedUntilMs = -Infinity;
      replayEnded = false;
      replayEmptyStreak = 0;
      lastReplayVideoMs = -1;
    }

    function detectCurrentVideoId() {
      const player = getPlayerEl();
      const selectors = 'a.ytp-title-link, a.ytp-youtube-button, #player-controls a[href*="watch?v="], #player-controls a[href*="youtu.be/"]';
      const scope = document;
      if (player) {
        const playerLinks = player.querySelectorAll('a.ytp-title-link, a.ytp-youtube-button');
        for (let i = 0; i < playerLinks.length; i++) {
          const id = extractVideoIdFromUrl(playerLinks[i].getAttribute('href') || '');
          if (id) return id;
        }
      }
      if (typeof scope.querySelectorAll === 'function') {
        const links = scope.querySelectorAll(selectors);
        for (let i = 0; i < links.length; i++) {
          const id = extractVideoIdFromUrl(links[i].getAttribute('href') || '');
          if (id) return id;
        }
      }
      return extractVideoIdFromUrl(window.location.href);
    }

    function dispatchLiveItemsSmoothly(items, windowMs, gen) {
      if (!items || items.length === 0) return;

      // Single/small batch -> emit on next rAF immediately
      if (items.length <= 2) {
        enqueueOnNextFrame(
          items.map((it, idx) => Object.assign({}, it.msg, { delayMs: idx * 90 })),
          gen
        );
        return;
      }

      let minTs = Infinity;
      let maxTs = -Infinity;
      for (let i = 0; i < items.length; i++) {
        const ts = items[i].timestampUsec;
        if (ts > 0) {
          if (ts < minTs) minTs = ts;
          if (ts > maxTs) maxTs = ts;
        }
      }

      const spanMs = Number.isFinite(minTs) && maxTs > minTs ? (maxTs - minTs) / 1000 : 0;
      const targetSpreadMs = clamp(Math.min(spanMs || windowMs, windowMs, 3200), 0, 3200);
      if (targetSpreadMs <= EMBED_SLICE_INTERVAL_MS) {
        const batch = items.map((it, idx) => {
          const ratio =
            spanMs > 0 && it.timestampUsec > 0
              ? clamp((it.timestampUsec - minTs) / (maxTs - minTs), 0, 1)
              : idx / Math.max(1, items.length - 1);
          return Object.assign({}, it.msg, {
            delayMs: clamp(Math.round(ratio * targetSpreadMs), 0, MAX_WAAPI_DELAY_MS),
          });
        });
        enqueueOnNextFrame(batch, gen);
        return;
      }

      // Coarse 480ms rAF-aligned slices + sub-slice WAAPI compositor delay for minimal DOM churn
      const buckets = new Map();
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        const ratio =
          spanMs > 0 && it.timestampUsec > 0
            ? clamp((it.timestampUsec - minTs) / (maxTs - minTs), 0, 1)
            : i / Math.max(1, items.length - 1);
        const relMs = ratio * targetSpreadMs;
        const bucketIdx = Math.floor(relMs / EMBED_SLICE_INTERVAL_MS);
        const withinBucketMs = Math.round(relMs - bucketIdx * EMBED_SLICE_INTERVAL_MS);
        const msg = Object.assign({}, it.msg, { delayMs: clamp(withinBucketMs, 0, MAX_WAAPI_DELAY_MS) });
        if (!buckets.has(bucketIdx)) {
          buckets.set(bucketIdx, [msg]);
        } else {
          buckets.get(bucketIdx).push(msg);
        }
      }

      for (const [bucketIdx, batch] of buckets.entries()) {
        const fireAt = bucketIdx * EMBED_SLICE_INTERVAL_MS;
        if (fireAt <= 0) {
          enqueueOnNextFrame(batch, gen);
        } else {
          const tid = setTimeout(() => {
            sliceTimerIds.delete(tid);
            if (!running || gen !== generation || !isIngestionActive()) return;
            enqueueOnNextFrame(batch, gen);
          }, fireAt);
          sliceTimerIds.add(tid);
        }
      }
    }

    function scheduleLivePoll(delayMs, gen) {
      if (pollTimerId) {
        clearTimeout(pollTimerId);
        pollTimerId = null;
      }
      if (!running || gen !== generation || !isIngestionActive()) return;
      pollTimerId = setTimeout(() => {
        pollTimerId = null;
        if (!running || gen !== generation || !isIngestionActive()) return;
        pollLiveChat(gen);
      }, delayMs);
    }

    async function pollLiveChat(gen) {
      if (!running || gen !== generation || !isIngestionActive() || !nextContinuation) return;

      const controller = new AbortController();
      activeAbortController = controller;

      try {
        const data = await postInnerTube(
          'live_chat/get_live_chat',
          { continuation: nextContinuation },
          controller.signal
        );
        if (!running || gen !== generation) return;
        activeAbortController = null;
        consecutiveErrors = 0;

        const contRoot = data?.continuationContents?.liveChatContinuation;
        if (!contRoot) {
          // Stream may have ended or chat closed; try re-bootstrapping once after 10s
          scheduleRebootstrap(10000, gen);
          return;
        }

        const contInfo = parseInnerTubeContinuations(contRoot.continuations);
        if (contInfo.isReplay === true) {
          // Server signaled replay mode -> switch cleanly
          mode = 'replay';
          nextContinuation = contInfo.next || nextContinuation;
          seekContinuation = contInfo.seek || seekContinuation;
          startReplayLoop(gen, true);
          return;
        }

        const actions = Array.isArray(contRoot.actions) ? contRoot.actions : [];
        const freshItems = [];
        for (let i = 0; i < actions.length; i++) {
          const item = actions[i]?.addChatItemAction?.item;
          if (!item) continue;
          const parsed = parseInnerTubeChatItem(item);
          if (!parsed) continue;
          const dedupeKey = parsed.id ? `api:${parsed.id}` : '';
          if (dedupeKey && !rememberId(dedupeKey)) continue;
          freshItems.push(parsed);
        }

        const pollDelayMs = contInfo.isInvalidation
          ? clamp(contInfo.timeoutMs, 1000, 3500)
          : clamp(contInfo.timeoutMs, 1000, 6000);

        if (isFirstLivePoll) {
          // Suppress initial historical backlog so opening/resuming doesn't flood the screen
          isFirstLivePoll = false;
        } else if (freshItems.length > 0 && isIngestionActive()) {
          dispatchLiveItemsSmoothly(freshItems, pollDelayMs, gen);
        }

        if (contInfo.next) {
          nextContinuation = contInfo.next;
          scheduleLivePoll(pollDelayMs, gen);
        } else {
          // Chat stream ended
          scheduleRebootstrap(15000, gen);
        }
      } catch (err) {
        if (err?.name === 'AbortError' || !running || gen !== generation) return;
        activeAbortController = null;
        consecutiveErrors++;
        if (consecutiveErrors <= 5) {
          const backoff = Math.min(24000, 2500 * Math.pow(2, consecutiveErrors - 1));
          scheduleLivePoll(backoff, gen);
        } else {
          scheduleRebootstrap(30000, gen);
        }
      }
    }

    function scheduleRebootstrap(delayMs, gen) {
      if (pollTimerId) {
        clearTimeout(pollTimerId);
        pollTimerId = null;
      }
      if (!running || gen !== generation) return;
      pollTimerId = setTimeout(() => {
        pollTimerId = null;
        if (!running || gen !== generation || !isIngestionActive()) return;
        consecutiveErrors = 0;
        isFirstLivePoll = true;
        bootstrapChat(currentVideoId, gen);
      }, delayMs);
    }

    function getCurrentVideoTimeMs() {
      const video = getVideoEl();
      if (!video || !Number.isFinite(video.currentTime)) return 0;
      return Math.max(0, Math.floor(video.currentTime * 1000));
    }

    async function fetchReplayChunk(gen, { isSeek = false, targetOffsetMs = 0 } = {}) {
      if (!running || gen !== generation || replayFetching) return;
      const token = isSeek ? seekContinuation || initialContinuation : nextContinuation;
      if (!token) {
        replayEnded = true;
        return;
      }

      replayFetching = true;
      const controller = new AbortController();
      activeAbortController = controller;

      try {
        const payload = { continuation: token };
        if (isSeek) {
          payload.currentPlayerState = { playerOffsetMs: String(Math.max(0, Math.floor(targetOffsetMs))) };
        }
        const data = await postInnerTube('live_chat/get_live_chat_replay', payload, controller.signal);
        if (!running || gen !== generation) return;
        activeAbortController = null;
        replayFetching = false;
        consecutiveErrors = 0;

        const contRoot = data?.continuationContents?.liveChatContinuation;
        if (!contRoot) {
          replayEnded = true;
          return;
        }

        const contInfo = parseInnerTubeContinuations(contRoot.continuations);
        if (contInfo.seek) seekContinuation = contInfo.seek;
        if (contInfo.next) {
          nextContinuation = contInfo.next;
        } else {
          nextContinuation = '';
          replayEnded = true;
        }

        const nowMs = getCurrentVideoTimeMs();
        const actions = Array.isArray(contRoot.actions) ? contRoot.actions : [];
        let maxOffsetInChunk = replayFetchedUntilMs;
        let addedFutureCount = 0;

        for (let i = 0; i < actions.length; i++) {
          const replayAction = actions[i]?.replayChatItemAction;
          if (!replayAction) continue;
          const offsetMs = Number(replayAction.videoOffsetTimeMsec);
          if (!Number.isFinite(offsetMs)) continue;
          if (offsetMs > maxOffsetInChunk) maxOffsetInChunk = offsetMs;

          const subActions = Array.isArray(replayAction.actions) ? replayAction.actions : [];
          for (let j = 0; j < subActions.length; j++) {
            const item = subActions[j]?.addChatItemAction?.item;
            if (!item) continue;
            const parsed = parseInnerTubeChatItem(item);
            if (!parsed) continue;
            const dedupeKey = parsed.id ? `api:${parsed.id}` : '';
            if (dedupeKey && !rememberId(dedupeKey)) continue;

            // Skip messages far behind current playback position (e.g. pre-seek history window)
            if (offsetMs < nowMs - 1500) continue;
            replayQueue.push({ offsetMs, msg: parsed.msg });
            addedFutureCount++;
          }
        }

        replayFetchedUntilMs = maxOffsetInChunk;
        if (replayQueue.length > 1) {
          replayQueue.sort((a, b) => a.offsetMs - b.offsetMs);
        }

        if (addedFutureCount === 0) {
          replayEmptyStreak++;
        } else {
          replayEmptyStreak = 0;
        }

        // Immediately flush any due messages from this chunk
        tickReplay(gen);
      } catch (err) {
        if (err?.name === 'AbortError' || !running || gen !== generation) return;
        activeAbortController = null;
        replayFetching = false;
        consecutiveErrors++;
        if (consecutiveErrors <= 4) {
          const backoff = Math.min(16000, 2000 * Math.pow(2, consecutiveErrors - 1));
          pollTimerId = setTimeout(() => {
            pollTimerId = null;
            if (!running || gen !== generation || !isIngestionActive()) return;
            fetchReplayChunk(gen, { isSeek, targetOffsetMs: getCurrentVideoTimeMs() });
          }, backoff);
        }
      }
    }

    function tickReplay(gen) {
      if (!running || gen !== generation || mode !== 'replay' || !isIngestionActive()) return;

      const nowMs = getCurrentVideoTimeMs();
      if (lastReplayVideoMs >= 0 && Math.abs(nowMs - lastReplayVideoMs) > 4500) {
        // Detected out-of-band jump/seek
        lastReplayVideoMs = nowMs;
        seekReplay(nowMs);
        return;
      }
      lastReplayVideoMs = nowMs;

      // Drop stale items behind current playback & collect due items
      const due = [];
      let keepIdx = 0;
      while (keepIdx < replayQueue.length) {
        const entry = replayQueue[keepIdx];
        if (entry.offsetMs < nowMs - 2500) {
          keepIdx++;
          continue;
        }
        if (entry.offsetMs <= nowMs + 320) {
          const msg = Object.assign({}, entry.msg, {
            delayMs: clamp(Math.round(entry.offsetMs - nowMs), 0, MAX_WAAPI_DELAY_MS),
          });
          due.push(msg);
          keepIdx++;
        } else {
          break;
        }
      }
      if (keepIdx > 0) {
        replayQueue.splice(0, keepIdx);
      }

      if (due.length > 0) {
        enqueueOnNextFrame(due, gen);
      }

      // Prefetch next replay chunk when buffer runs low
      const needsMore =
        !replayEnded &&
        !replayFetching &&
        !pollTimerId &&
        nextContinuation &&
        replayQueue.length < 30 &&
        replayFetchedUntilMs < nowMs + 18000;

      if (needsMore) {
        if (replayEmptyStreak >= 4) {
          // Pause briefly during long chat silences to avoid tight fetch loops
          replayEmptyStreak = 0;
          pollTimerId = setTimeout(() => {
            pollTimerId = null;
            if (!running || gen !== generation || !isIngestionActive()) return;
            fetchReplayChunk(gen, { isSeek: false });
          }, 1500);
        } else {
          fetchReplayChunk(gen, { isSeek: false });
        }
      }
    }

    function startReplayLoop(gen, doInitialSeek) {
      if (replayTickId) {
        clearInterval(replayTickId);
        replayTickId = null;
      }
      if (!running || gen !== generation || !isIngestionActive()) return;

      const nowMs = getCurrentVideoTimeMs();
      lastReplayVideoMs = nowMs;
      replayTickId = setInterval(() => tickReplay(gen), 220);

      if (doInitialSeek) {
        replayQueue = [];
        replayFetchedUntilMs = -Infinity;
        replayEnded = false;
        replayEmptyStreak = 0;
        fetchReplayChunk(gen, { isSeek: true, targetOffsetMs: nowMs });
      } else {
        tickReplay(gen);
      }
    }

    function seekReplay(offsetMs) {
      if (!running || mode !== 'replay') return;
      const gen = ++generation;
      clearTimersAndAbort();
      seenIds.clear();
      replayQueue = [];
      replayFetchedUntilMs = -Infinity;
      replayEnded = false;
      replayEmptyStreak = 0;
      lastReplayVideoMs = offsetMs;
      if (!isIngestionActive()) return;
      replayTickId = setInterval(() => tickReplay(gen), 220);
      fetchReplayChunk(gen, { isSeek: true, targetOffsetMs: offsetMs });
    }

    async function bootstrapFromLiveChatHtml(videoId, signal) {
      const res = await youtubeRequest(`/live_chat?is_popout=1&v=${encodeURIComponent(videoId)}`, {
        method: 'GET',
        signal,
      });
      if (!res.ok || !res.text) return null;
      readConfigFromText(res.text);
      const initData =
        extractJsonObjectAfter(res.text, 'window["ytInitialData"]') ||
        extractJsonObjectAfter(res.text, 'var ytInitialData');
      const contRoot = initData?.continuationContents?.liveChatContinuation;
      if (!contRoot) return null;
      const contInfo = parseInnerTubeContinuations(contRoot.continuations);
      if (!contInfo.next && !contInfo.seek) return null;
      return {
        continuation: contInfo.next || contInfo.seek,
        seekContinuation: contInfo.seek || '',
        isReplay: contInfo.isReplay === true,
      };
    }

    async function bootstrapChat(videoId, gen) {
      if (!running || gen !== generation || !videoId) return;
      const controller = new AbortController();
      activeAbortController = controller;

      try {
        let bootInfo = null;
        let nextSucceeded = false;

        try {
          const nextData = await postInnerTube('next', { videoId }, controller.signal);
          if (!running || gen !== generation) return;
          nextSucceeded = true;
          const liveChatRenderer =
            nextData?.contents?.twoColumnWatchNextResults?.conversationBar?.liveChatRenderer;

          if (liveChatRenderer) {
            const contInfo = parseInnerTubeContinuations(liveChatRenderer.continuations);
            let cont = contInfo.next || contInfo.seek || '';
            if (!cont) {
              const items =
                liveChatRenderer.header?.liveChatHeaderRenderer?.viewSelector?.sortFilterSubMenuRenderer
                  ?.subMenuItems;
              if (Array.isArray(items) && items.length > 0) {
                const preferred = items[0];
                cont =
                  preferred?.continuation?.reloadContinuationData?.continuation ||
                  items[1]?.continuation?.reloadContinuationData?.continuation ||
                  '';
              }
            }
            if (cont) {
              bootInfo = {
                continuation: cont,
                seekContinuation: contInfo.seek || '',
                isReplay: Boolean(liveChatRenderer.isReplay) || contInfo.isReplay === true,
              };
            }
          }
        } catch (err) {
          if (err?.name === 'AbortError' || !running || gen !== generation) return;
          // Fall through to HTML bootstrap
        }

        // Fallback to /live_chat HTML if /next failed or video appears live
        if (!bootInfo) {
          const video = getVideoEl();
          const maybeLive = Boolean(video && !Number.isFinite(video.duration));
          if (!nextSucceeded || maybeLive) {
            try {
              bootInfo = await bootstrapFromLiveChatHtml(videoId, controller.signal);
            } catch (err) {
              if (err?.name === 'AbortError' || !running || gen !== generation) return;
            }
          }
        }

        if (!running || gen !== generation) return;
        activeAbortController = null;

        if (!bootInfo || !bootInfo.continuation) {
          // Video has no live chat or chat replay
          noChatVideoId = videoId;
          mode = null;
          return;
        }

        initialContinuation = bootInfo.continuation;
        nextContinuation = bootInfo.continuation;
        seekContinuation = bootInfo.seekContinuation || '';
        mode = bootInfo.isReplay ? 'replay' : 'live';

        if (mode === 'replay') {
          startReplayLoop(gen, true);
        } else {
          isFirstLivePoll = true;
          pollLiveChat(gen);
        }
      } catch (err) {
        if (err?.name === 'AbortError' || !running || gen !== generation) return;
        activeAbortController = null;
        consecutiveErrors++;
        if (consecutiveErrors <= 3) {
          scheduleRebootstrap(4000 * consecutiveErrors, gen);
        }
      }
    }

    function sync() {
      const videoId = detectCurrentVideoId();
      if (videoId && videoId !== currentVideoId) {
        currentVideoId = videoId;
        noChatVideoId = '';
        running = false;
        resetVideoState();
      }

      if (!currentVideoId || currentVideoId === noChatVideoId || !isIngestionActive()) {
        if (running) {
          running = false;
          pausedAtPerf = performance.now();
          generation++;
          clearTimersAndAbort();
        }
        return;
      }

      if (running) return;
      running = true;
      const gen = ++generation;

      if (!mode) {
        bootstrapChat(currentVideoId, gen);
        return;
      }

      if (mode === 'replay') {
        startReplayLoop(gen, true);
      } else {
        // If paused for more than 12s on a live stream, re-bootstrap to jump straight to live edge
        if (pausedAtPerf > 0 && performance.now() - pausedAtPerf > 12000) {
          isFirstLivePoll = true;
          bootstrapChat(currentVideoId, gen);
        } else {
          pollLiveChat(gen);
        }
      }
    }

    function handleSeek(phase) {
      if (phase === 'seeking') {
        clearSliceTimers();
        if (mode === 'replay') {
          replayQueue = [];
          replayFetchedUntilMs = -Infinity;
        }
        return;
      }
      if (mode === 'replay' && running && isIngestionActive()) {
        seekReplay(getCurrentVideoTimeMs());
      }
    }

    function handleVideoChange() {
      const nextId = detectCurrentVideoId();
      let changed = false;
      if (nextId && nextId !== currentVideoId) {
        changed = Boolean(currentVideoId);
        currentVideoId = nextId;
        noChatVideoId = '';
        running = false;
        resetVideoState();
      }
      sync();
      return changed;
    }

    function destroy() {
      running = false;
      currentVideoId = '';
      noChatVideoId = '';
      resetVideoState();
    }

    return {
      sync,
      handleSeek,
      handleVideoChange,
      destroy,
    };
  }

  // ---------------------------------------------------------------------------
  // BRANCH 2: Top Frame / Holodex Embed (Video Overlay, Danmaku Engine & Settings)
  // ---------------------------------------------------------------------------

  function initPlayerFrame({ isEmbed = false } = {}) {
    let settings = loadSettings();
    // In Holodex embeds (including Multiview), default to OFF and keep ON/OFF independent per iframe window
    // while continuing to share visual/filter settings globally.
    let persistedEnabled = settings.enabled;
    if (isEmbed) {
      settings = Object.assign({}, settings, { enabled: false });
    }

    let playerEl = null;
    let videoEl = null;
    let overlayEl = null;
    let resizeObserver = null;
    let controlsObserver = null;
    let bootstrapObserver = null;
    let bootstrapTimeoutId = null;
    let menuStateObserver = null;
    let bottomSheetObserver = null;
    let embedControlsHostObserver = null;
    let titleLinkObserver = null;
    let videoChangeRecheckTimer = null;

    let playerWidth = 0;
    let playerHeight = 0;
    let suppressUntil = 0;
    let chatFrameWindow = null;
    let lastSentChatActive = null;

    // Virtual playback timeline (tracks video pause & playbackRate with zero C++/DOM bindings)
    let timelineTimeMs = 0;
    let timelineAnchorPerf = 0;
    let timelineRate = 1;
    let timelinePaused = false;

    // Active flowing comments: Set<{ el, anim, lane, kind, width, velocity, durationMs, delayMs, startTime, useWallClock, poolable, finished }>
    const activeComments = new Set();
    let laneLastItem = [];
    let overflowLaneCursor = 0;

    // Memory-backed caches & DOM pool (zero forced synchronous layout / minimal GC)
    const widthCache = new Map(); // comment key -> measured px width (max 4000)
    const emojiCache = new Map(); // emoji URL -> { img, status, width, height, aspectRatio } (max 100)
    const textNodePool = [];      // recycled <div class="ytfc-comment ytfc-text-only"> (max 120)
    let widthCacheFontKey = '';
    let overlayStyleCache = null;

    // UI references for live updates
    let barToggleBtn = null;
    let gearMenuItem = null;
    let gearMenuValueEl = null;
    let embedMenuValueEl = null;
    let embedModalEl = null;
    let customPanelEl = null;
    let settingsMenuEl = null;
    let isCustomPanelOpen = false;
    let savedMenuStyles = null;
    let previewThrottleTimer = null;

    // -------------------------------------------------------------------------
    // Styles
    // -------------------------------------------------------------------------

    function injectStyles() {
      if (document.getElementById('ytfc-styles')) return;

      const css = `
        /* Danmaku Overlay Container (Compositor-driven WAAPI) */
        #ytfc-overlay {
          position: absolute;
          inset: 0;
          overflow: hidden;
          pointer-events: none;
          z-index: 25;
          contain: layout style size paint;
          isolation: isolate;
          transform: translateZ(0);
          user-select: none;
          -webkit-user-select: none;
        }
        #ytfc-overlay.ytfc-hidden {
          display: none;
        }

        /* Individual Flowing Comment */
        .ytfc-comment {
          position: absolute;
          left: 0;
          top: 0;
          display: inline-flex;
          align-items: center;
          gap: 0.25em;
          white-space: nowrap;
          line-height: 1.2;
          font-weight: 700;
          font-family: var(--ytfc-font-family);
          font-size: var(--ytfc-font-size);
          color: var(--ytfc-text-color);
          text-shadow: var(--ytfc-text-shadow);
          contain: layout style;
          will-change: transform;
          backface-visibility: hidden;
          -webkit-backface-visibility: hidden;
          pointer-events: none;
        }
        .ytfc-comment.ytfc-text-only {
          display: block;
          opacity: var(--ytfc-opacity);
        }
        .ytfc-comment .ytfc-text,
        .ytfc-comment .ytfc-badge-pill,
        .ytfc-comment img.ytfc-sticker {
          opacity: var(--ytfc-opacity);
        }
        .ytfc-comment .ytfc-std-emoji,
        .ytfc-comment img.ytfc-emoji:not(.ytfc-custom-emoji) {
          opacity: var(--ytfc-standard-emoji-opacity);
        }
        .ytfc-comment img.ytfc-emoji {
          height: 1.18em;
          width: auto;
          vertical-align: -0.2em;
          object-fit: contain;
          display: inline-block;
        }
        .ytfc-comment img.ytfc-emoji.ytfc-custom-emoji {
          opacity: var(--ytfc-custom-emoji-opacity);
        }
        .ytfc-comment img.ytfc-sticker {
          height: 1.75em;
          width: auto;
          vertical-align: middle;
          object-fit: contain;
          display: inline-block;
        }

        /* Super Chat / Super Sticker / Membership Pill Styling */
        .ytfc-comment.ytfc-superchat,
        .ytfc-comment.ytfc-supersticker,
        .ytfc-comment.ytfc-membership {
          padding: 0.1em 0.48em;
          border-radius: 0.36em;
          border: 2px solid color-mix(in srgb, var(--ytfc-accent, #1e88e5) calc(var(--ytfc-opacity) * 100%), transparent);
          background-color: rgba(24, 24, 24, 0.86);
          background-color: color-mix(
            in srgb,
            color-mix(in srgb, var(--ytfc-accent, #1e88e5) 72%, rgba(0, 0, 0, 0.85)) calc(var(--ytfc-opacity) * 100%),
            transparent
          );
          box-shadow: 0 2px 10px rgba(0, 0, 0, 0.38);
          color: #ffffff;
        }
        .ytfc-badge-pill {
          display: inline-flex;
          align-items: center;
          padding: 0.04em 0.36em;
          margin-right: 0.12em;
          border-radius: 0.24em;
          background: rgba(0, 0, 0, 0.34);
          font-size: 0.84em;
          font-weight: 800;
          letter-spacing: 0.01em;
        }

        /* Player Control Bar Toggle Button */
        .ytp-button.ytfc-toggle-btn {
          position: relative;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          vertical-align: top;
          opacity: 0.9;
          transition: opacity 0.15s ease;
        }
        .ytp-button.ytfc-toggle-btn:hover {
          opacity: 1;
        }
        .ytp-button.ytfc-toggle-btn svg {
          width: 24px;
          height: 24px;
          pointer-events: none;
        }
        .ytp-button.ytfc-toggle-btn::after {
          content: "";
          position: absolute;
          left: 50%;
          bottom: 7px;
          width: 0;
          height: 3px;
          border-radius: 1.5px;
          background: #ff0033;
          transform: translateX(-50%);
          transition: width 0.15s ease;
        }
        .ytp-button.ytfc-toggle-btn[aria-pressed="true"]::after {
          width: 20px;
        }
        .ytp-button.ytfc-toggle-btn[aria-pressed="false"] svg {
          opacity: 0.55;
        }

        /* 2026 ytembeds Control Bar Quick Toggle Button */
        button.ytfc-embed-toggle-btn {
          position: relative;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 40px;
          height: 40px;
          padding: 0;
          margin: 0;
          border: none;
          background: transparent;
          color: #ffffff;
          cursor: pointer;
          opacity: 0.92;
          transition: opacity 0.15s ease;
          flex-shrink: 0;
          pointer-events: auto;
        }
        button.ytfc-embed-toggle-btn:hover {
          opacity: 1;
        }
        button.ytfc-embed-toggle-btn svg {
          width: 24px;
          height: 24px;
          pointer-events: none;
        }
        button.ytfc-embed-toggle-btn::after {
          content: "";
          position: absolute;
          left: 50%;
          bottom: 5px;
          width: 0;
          height: 3px;
          border-radius: 1.5px;
          background: #ff0033;
          transform: translateX(-50%);
          transition: width 0.15s ease;
        }
        button.ytfc-embed-toggle-btn[aria-pressed="true"]::after {
          width: 20px;
        }
        button.ytfc-embed-toggle-btn[aria-pressed="false"] svg {
          opacity: 0.52;
        }

        /* 2026 ytembeds Bottom-Sheet Gear Menu Item */
        .ytfc-embed-menu-item {
          display: flex;
          align-items: center;
          gap: 12px;
          width: 100%;
          min-height: 44px;
          padding: 8px 16px;
          border: none;
          background: transparent;
          color: #f1f1f1;
          font-family: "YouTube Noto", Roboto, Arial, "Yu Gothic UI", sans-serif;
          font-size: 14px;
          line-height: 1.3;
          text-align: left;
          cursor: pointer;
          box-sizing: border-box;
          transition: background-color 0.12s ease;
        }
        .ytfc-embed-menu-item:hover,
        .ytfc-embed-menu-item:focus-visible {
          background: rgba(255, 255, 255, 0.1);
          outline: none;
        }
        .ytfc-embed-menu-item-icon {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 24px;
          height: 24px;
          flex-shrink: 0;
        }
        .ytfc-embed-menu-item-label {
          flex: 1 1 auto;
          font-weight: 500;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .ytfc-embed-menu-item-value {
          font-size: 12px;
          color: #aaa;
          flex-shrink: 0;
        }

        /* 2026 ytembeds Floating Settings Modal */
        #ytfc-embed-modal {
          position: fixed;
          inset: 0;
          z-index: 2147483640;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 12px;
          box-sizing: border-box;
          background: rgba(0, 0, 0, 0.42);
          pointer-events: auto;
        }
        #ytfc-embed-modal[hidden] {
          display: none !important;
        }
        .ytfc-embed-modal-card {
          width: min(320px, 100%);
          max-height: 100%;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          border-radius: 12px;
          background: rgba(24, 24, 24, 0.96);
          backdrop-filter: blur(14px);
          border: 1px solid rgba(255, 255, 255, 0.14);
          box-shadow: 0 12px 36px rgba(0, 0, 0, 0.65);
        }
        .ytfc-embed-modal-card .ytp-panel.ytfc-settings-panel {
          position: relative !important;
          bottom: auto !important;
          right: auto !important;
          width: 100% !important;
          height: auto !important;
          max-height: calc(100vh - 24px);
          min-height: 0;
          overflow: hidden;
        }
        .ytfc-embed-modal-card .ytp-panel-header {
          display: flex;
          align-items: center;
          gap: 8px;
          min-height: 40px;
          padding: 6px 12px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.14);
          flex-shrink: 0;
          box-sizing: border-box;
        }
        .ytfc-embed-modal-card .ytp-panel-title {
          font-size: 13px;
          font-weight: 600;
          color: #fff;
          flex: 1 1 auto;
        }
        .ytfc-embed-modal-close {
          width: 28px;
          height: 28px;
          border: none;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.1);
          color: #fff;
          font-size: 16px;
          line-height: 1;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .ytfc-embed-modal-close:hover {
          background: rgba(255, 255, 255, 0.22);
        }

        /* Gear Menu Item Icon Alignment (preserve YouTube native table-cell/flex vertical centering) */
        .ytfc-menu-item .ytp-menuitem-icon {
          vertical-align: middle;
          text-align: center;
        }
        .ytfc-menu-item .ytp-menuitem-icon svg {
          display: block;
          margin: 0 auto;
          width: 24px;
          height: 24px;
        }

        /* Custom Settings Sub-Panel inside YouTube Gear Menu */
        .ytp-settings-menu.ytfc-custom-open {
          width: 316px !important;
          height: var(--ytfc-menu-h, 420px) !important;
          max-height: var(--ytfc-menu-h, 420px) !important;
          overflow: hidden !important;
        }
        .ytp-settings-menu.ytfc-custom-open .ytp-popup-content {
          width: 100% !important;
          height: 100% !important;
        }
        .ytp-panel.ytfc-settings-panel {
          position: relative !important;
          width: 100% !important;
          height: 100% !important;
          min-width: 0 !important;
          display: flex;
          flex-direction: column;
          box-sizing: border-box;
          color: #eee;
          font-family: "YouTube Noto", Roboto, Arial, Helvetica, "Yu Gothic UI", sans-serif;
          font-size: 12px;
        }
        .ytfc-settings-panel[hidden] {
          display: none !important;
        }
        .ytfc-panel-body {
          flex: 1 1 auto;
          min-height: 0;
          overflow-y: auto;
          padding: 8px 14px 12px;
          display: flex;
          flex-direction: column;
          gap: 11px;
          scrollbar-width: thin;
          scrollbar-color: rgba(255, 255, 255, 0.32) transparent;
        }
        .ytfc-panel-body::-webkit-scrollbar {
          width: 6px;
        }
        .ytfc-panel-body::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.3);
          border-radius: 3px;
        }

        .ytfc-row {
          display: flex;
          flex-direction: column;
          gap: 5px;
        }
        .ytfc-row-inline {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }
        .ytfc-label {
          font-size: 12px;
          font-weight: 500;
          color: #f1f1f1;
          display: flex;
          align-items: center;
          justify-content: space-between;
        }
        .ytfc-val {
          font-size: 11px;
          color: #aaa;
          font-variant-numeric: tabular-nums;
        }

        /* Toggle Switch */
        .ytfc-switch {
          position: relative;
          width: 36px;
          height: 20px;
          border-radius: 10px;
          border: none;
          padding: 0;
          cursor: pointer;
          background: rgba(255, 255, 255, 0.25);
          transition: background-color 0.15s ease;
          flex-shrink: 0;
        }
        .ytfc-switch[aria-checked="true"] {
          background: #ff0033;
        }
        .ytfc-switch::after {
          content: "";
          position: absolute;
          top: 2px;
          left: 2px;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #fff;
          transition: transform 0.15s ease;
        }
        .ytfc-switch[aria-checked="true"]::after {
          transform: translateX(16px);
        }

        /* Select & Text Input */
        .ytfc-select,
        .ytfc-text-input {
          width: 100%;
          box-sizing: border-box;
          background: rgba(255, 255, 255, 0.1);
          color: #fff;
          border: 1px solid rgba(255, 255, 255, 0.2);
          border-radius: 4px;
          padding: 5px 8px;
          font-size: 12px;
          outline: none;
        }
        .ytfc-select option {
          background: #212121;
          color: #fff;
        }
        .ytfc-select:focus,
        .ytfc-text-input:focus {
          border-color: #3ea6ff;
        }
        .ytfc-text-input::placeholder {
          color: rgba(255, 255, 255, 0.45);
        }

        /* Segmented Control (Auto Scaling vs Fixed px) */
        .ytfc-segmented {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 4px;
          background: rgba(255, 255, 255, 0.08);
          padding: 3px;
          border-radius: 5px;
        }
        .ytfc-seg-btn {
          border: none;
          background: transparent;
          color: #ccc;
          font-size: 11px;
          font-weight: 500;
          padding: 5px 6px;
          border-radius: 4px;
          cursor: pointer;
          transition: background-color 0.12s ease, color 0.12s ease;
        }
        .ytfc-seg-btn[aria-pressed="true"] {
          background: rgba(255, 255, 255, 0.22);
          color: #fff;
          font-weight: 600;
        }
        .ytfc-seg-btn:hover:not([aria-pressed="true"]) {
          background: rgba(255, 255, 255, 0.1);
          color: #fff;
        }

        /* Range Slider */
        .ytfc-range {
          width: 100%;
          height: 4px;
          accent-color: #ff0033;
          cursor: pointer;
          margin: 2px 0;
        }

        /* Color Swatches & Picker */
        .ytfc-color-bar {
          display: flex;
          align-items: center;
          gap: 5px;
          flex-wrap: wrap;
        }
        .ytfc-swatch {
          width: 20px;
          height: 20px;
          border-radius: 50%;
          border: 2px solid rgba(255, 255, 255, 0.25);
          padding: 0;
          cursor: pointer;
          box-sizing: border-box;
          transition: transform 0.1s ease, border-color 0.1s ease;
        }
        .ytfc-swatch:hover {
          transform: scale(1.12);
        }
        .ytfc-swatch.ytfc-active {
          border-color: #3ea6ff;
          box-shadow: 0 0 0 1px #3ea6ff;
        }
        .ytfc-color-picker-wrap {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          margin-left: auto;
        }
        .ytfc-color-input {
          width: 26px;
          height: 22px;
          padding: 0;
          border: 1px solid rgba(255, 255, 255, 0.3);
          border-radius: 4px;
          background: transparent;
          cursor: pointer;
        }

        /* Action Buttons Footer */
        .ytfc-actions {
          display: flex;
          gap: 6px;
          padding-top: 4px;
          border-top: 1px solid rgba(255, 255, 255, 0.12);
        }
        .ytfc-btn {
          flex: 1 1 0;
          border: 1px solid rgba(255, 255, 255, 0.2);
          background: rgba(255, 255, 255, 0.1);
          color: #fff;
          font-size: 11px;
          font-weight: 500;
          padding: 6px 8px;
          border-radius: 4px;
          cursor: pointer;
          transition: background-color 0.12s ease;
        }
        .ytfc-btn:hover {
          background: rgba(255, 255, 255, 0.2);
        }

        @media (prefers-reduced-motion: reduce) {
          .ytp-button.ytfc-toggle-btn,
          .ytp-button.ytfc-toggle-btn::after,
          .ytfc-switch,
          .ytfc-switch::after,
          .ytfc-swatch,
          .ytfc-seg-btn,
          .ytfc-btn {
            transition: none;
          }
        }
      `;

      const styleEl = document.createElement('style');
      styleEl.id = 'ytfc-styles';
      styleEl.textContent = css;
      (document.head || document.documentElement).appendChild(styleEl);
    }

    // -------------------------------------------------------------------------
    // Computed Visual Metrics & Overlay Style Sync
    // -------------------------------------------------------------------------

    function getComputedFontSizePx() {
      if (settings.sizeMode === 'fixed') {
        return settings.fontSize;
      }
      const h = playerHeight || 720;
      return Math.max(12, Math.round(h * (settings.fontSize / 720)));
    }

    function applyOverlayStyles(force = false) {
      if (!overlayEl) return;
      if (force || !overlayStyleCache || overlayStyleCache.el !== overlayEl) {
        overlayStyleCache = {
          el: overlayEl,
          enabled: null,
          fontFamily: null,
          fontSize: null,
          textColor: null,
          opacity: null,
          stdEmojiOpacity: null,
          customEmojiOpacity: null,
          shadowSize: null,
        };
      }

      const c = overlayStyleCache;
      if (c.enabled !== settings.enabled) {
        c.enabled = settings.enabled;
        overlayEl.classList.toggle('ytfc-hidden', !settings.enabled);
      }

      const fontFamily = computeFontFamily(settings);
      let fontChanged = false;
      if (c.fontFamily !== fontFamily) {
        c.fontFamily = fontFamily;
        overlayEl.style.setProperty('--ytfc-font-family', fontFamily);
        fontChanged = true;
      }

      const fontSizePx = getComputedFontSizePx();
      const fontSizeCss = `${fontSizePx}px`;
      if (c.fontSize !== fontSizeCss) {
        c.fontSize = fontSizeCss;
        overlayEl.style.setProperty('--ytfc-font-size', fontSizeCss);
        fontChanged = true;
      }

      if (fontChanged) {
        const nextFontKey = `${fontSizePx}|${fontFamily}`;
        if (nextFontKey !== widthCacheFontKey) {
          widthCacheFontKey = nextFontKey;
          widthCache.clear();
        }
      }

      if (c.textColor !== settings.textColor) {
        c.textColor = settings.textColor;
        overlayEl.style.setProperty('--ytfc-text-color', settings.textColor);
      }

      if (c.opacity !== settings.opacity) {
        c.opacity = settings.opacity;
        overlayEl.style.setProperty('--ytfc-opacity', String(settings.opacity));
      }

      if (c.stdEmojiOpacity !== settings.standardEmojiOpacity) {
        c.stdEmojiOpacity = settings.standardEmojiOpacity;
        overlayEl.style.setProperty('--ytfc-standard-emoji-opacity', String(settings.standardEmojiOpacity));
      }

      if (c.customEmojiOpacity !== settings.customEmojiOpacity) {
        c.customEmojiOpacity = settings.customEmojiOpacity;
        overlayEl.style.setProperty('--ytfc-custom-emoji-opacity', String(settings.customEmojiOpacity));
      }

      if (c.shadowSize !== settings.shadowSize) {
        c.shadowSize = settings.shadowSize;
        overlayEl.style.setProperty('--ytfc-text-shadow', buildNiconicoTextShadow(settings.shadowSize));
      }
    }

    function updateControlIndicators() {
      if (barToggleBtn) {
        barToggleBtn.setAttribute('aria-pressed', String(settings.enabled));
        barToggleBtn.title = isEmbed
          ? settings.enabled
            ? 'このウィンドウのコメント流し: ON（クリックでOFF）'
            : 'このウィンドウのコメント流し: OFF（クリックでON）'
          : settings.enabled
            ? 'コメント流し: ON（クリックでOFF）'
            : 'コメント流し: OFF（クリックでON）';
      }
      if (gearMenuValueEl) {
        gearMenuValueEl.textContent = settings.enabled ? 'ON' : 'OFF';
      }
      if (embedMenuValueEl && embedMenuValueEl.isConnected) {
        embedMenuValueEl.textContent = `${settings.enabled ? 'ON' : 'OFF'} ›`;
      }
    }

    // -------------------------------------------------------------------------
    // Memory Caches (Width: 4000, Emoji: 100) & Plain-Text DOM Pool (120)
    // -------------------------------------------------------------------------

    const measureCanvas =
      typeof OffscreenCanvas === 'function'
        ? new OffscreenCanvas(1, 1)
        : Object.assign(document.createElement('canvas'), { width: 1, height: 1 });
    const measureCtx = measureCanvas.getContext('2d');
    let lastMeasureFont = '';

    function setMeasureFont(fontStr) {
      if (lastMeasureFont !== fontStr) {
        measureCtx.font = fontStr;
        lastMeasureFont = fontStr;
      }
    }

    function touchLru(map, key, val) {
      map.delete(key);
      map.set(key, val);
    }

    function setLru(map, key, val, maxSize) {
      if (map.has(key)) {
        map.delete(key);
      } else if (map.size >= maxSize) {
        const oldestKey = map.keys().next().value;
        map.delete(oldestKey);
      }
      map.set(key, val);
    }

    function getEmojiEntry(url) {
      if (!url) return null;
      const existing = emojiCache.get(url);
      if (existing) {
        touchLru(emojiCache, url, existing);
        return existing;
      }

      // Keep decoded emoji bitmaps warm in Chromium's image cache & record aspect ratio
      const img = new Image();
      img.decoding = 'async';
      const entry = {
        img,
        status: 'loading', // 'loading' | 'ready' | 'error'
        width: 0,
        height: 0,
        aspectRatio: 1,
      };
      img.onload = () => {
        entry.status = 'ready';
        entry.width = img.naturalWidth || 0;
        entry.height = img.naturalHeight || 0;
        entry.aspectRatio = entry.width > 0 && entry.height > 0 ? entry.width / entry.height : 1;
      };
      img.onerror = () => {
        entry.status = 'error';
      };

      setLru(emojiCache, url, entry, MAX_EMOJI_CACHE);
      img.src = url;
      return entry;
    }

    function makeWidthCacheKey(msg) {
      const runs = Array.isArray(msg.runs) ? msg.runs : [];
      if (msg.kind === 'normal') {
        if (runs.length === 1 && runs[0].t === 'text') {
          return `N:${runs[0].v}`;
        }
        let key = 'NM:';
        for (let i = 0; i < runs.length; i++) {
          const r = runs[i];
          if (r.t === 'text') key += `T:${r.v}\x1f`;
          else if (r.t === 'emoji') key += `E:${r.src}\x1f`;
        }
        return key;
      }
      let key = `P:${msg.kind}:${msg.amount || ''}:${msg.badgeText || ''}:${msg.stickerUrl || ''}:`;
      for (let i = 0; i < runs.length; i++) {
        const r = runs[i];
        if (r.t === 'text') key += `T:${r.v}\x1f`;
        else if (r.t === 'emoji') key += `E:${r.src}\x1f`;
      }
      return key;
    }

    function estimateCommentWidth(msg, fontPx, fontFamily) {
      const key = makeWidthCacheKey(msg);
      const cached = widthCache.get(key);
      if (cached !== undefined) {
        touchLru(widthCache, key, cached);
        return cached;
      }

      const fontStr = `700 ${fontPx}px ${fontFamily}`;
      const isPill = msg.kind === 'superchat' || msg.kind === 'supersticker' || msg.kind === 'membership';
      const itemGap = fontPx * 0.25;
      const emojiH = fontPx * 1.18;
      const stickerH = fontPx * 1.75;

      let totalW = 0;
      let itemCount = 0;
      let allImagesReady = true;

      // Badge pill width (Super Chat amount / Membership label)
      let badgeLabel = '';
      if (msg.kind === 'superchat' || msg.kind === 'supersticker') {
        badgeLabel = msg.amount || '';
      } else if (msg.kind === 'membership') {
        badgeLabel = msg.badgeText ? `★ ${msg.badgeText}` : '★ メンバーシップ';
      }
      if (badgeLabel) {
        const badgePx = Math.max(10, Math.round(fontPx * 0.84));
        setMeasureFont(`800 ${badgePx}px ${fontFamily}`);
        totalW += measureCtx.measureText(badgeLabel).width + badgePx * 0.84;
        itemCount++;
      }

      // Super Sticker width
      if (msg.kind === 'supersticker' && msg.stickerUrl) {
        const entry = getEmojiEntry(msg.stickerUrl);
        if (entry && entry.status === 'loading') allImagesReady = false;
        const ratio = entry && entry.status === 'ready' ? entry.aspectRatio : 1;
        totalW += stickerH * ratio;
        itemCount++;
      }

      // Text & inline emoji runs
      if (Array.isArray(msg.runs) && msg.runs.length > 0) {
        setMeasureFont(fontStr);
        for (let i = 0; i < msg.runs.length; i++) {
          const run = msg.runs[i];
          if (run.t === 'text' && run.v) {
            totalW += measureCtx.measureText(run.v).width;
            itemCount++;
          } else if (run.t === 'emoji' && run.src) {
            const entry = getEmojiEntry(run.src);
            if (entry && entry.status === 'loading') allImagesReady = false;
            const ratio = entry && entry.status === 'ready' ? entry.aspectRatio : 1;
            totalW += emojiH * ratio;
            itemCount++;
          }
        }
      }

      if (itemCount > 1) {
        totalW += (itemCount - 1) * itemGap;
      }

      // Add pill padding + small safety margin so comments never clip prematurely on left edge
      const extra = isPill ? fontPx * 0.96 + 16 : 8;
      const estimated = Math.max(Math.ceil(totalW + extra), fontPx);

      if (allImagesReady) {
        setLru(widthCache, key, estimated, MAX_WIDTH_CACHE);
      }
      return estimated;
    }

    function acquirePlainTextNode(text) {
      if (textNodePool.length > 0) {
        const node = textNodePool.pop();
        node.firstChild.data = text;
        return node;
      }
      const node = document.createElement('div');
      node.className = 'ytfc-comment ytfc-text-only';
      node.appendChild(document.createTextNode(text));
      return node;
    }

    function releasePlainTextNode(node) {
      if (textNodePool.length >= MAX_TEXT_NODE_POOL) return;
      if (node.firstChild && node.firstChild.nodeType === Node.TEXT_NODE) {
        node.firstChild.data = '';
        textNodePool.push(node);
      }
    }

    // -------------------------------------------------------------------------
    // Danmaku Engine (Zero-Reflow Write-Only WAAPI + Pure-JS Virtual Timeline)
    // -------------------------------------------------------------------------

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
      if (laneLastItem[record.lane] === record) {
        laneLastItem[record.lane] = null;
      }
      record.el.remove();
      if (record.poolable) {
        releasePlainTextNode(record.el);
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

    const UNICODE_EMOJI_FAST_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u20E3]/u;
    const graphemeSegmenter =
      typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
        ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
        : null;

    function isUnicodeEmojiSegment(seg) {
      return (
        /\p{Emoji_Presentation}/u.test(seg) ||
        (/\p{Extended_Pictographic}/u.test(seg) && seg.includes('\uFE0F')) ||
        /^[\u{1F1E6}-\u{1F1FF}]{2}$/u.test(seg) ||
        /^[#*0-9]\uFE0F?\u20E3$/u.test(seg)
      );
    }

    function appendTextWithUnicodeEmojiSplit(parent, text) {
      // Fast path: skip Intl.Segmenter when emoji opacity matches text opacity or no Unicode emoji exists
      if (
        settings.standardEmojiOpacity === settings.opacity ||
        !UNICODE_EMOJI_FAST_RE.test(text)
      ) {
        const span = document.createElement('span');
        span.className = 'ytfc-text';
        span.textContent = text;
        parent.appendChild(span);
        return;
      }

      const segments = graphemeSegmenter
        ? Array.from(graphemeSegmenter.segment(text), (s) => s.segment)
        : Array.from(text);

      let buf = '';
      let bufIsEmoji = null;

      const flush = () => {
        if (!buf) return;
        const span = document.createElement('span');
        span.className = bufIsEmoji ? 'ytfc-std-emoji' : 'ytfc-text';
        span.textContent = buf;
        parent.appendChild(span);
        buf = '';
      };

      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        const isEmoji = isUnicodeEmojiSegment(seg);
        if (bufIsEmoji !== null && isEmoji !== bufIsEmoji) {
          flush();
        }
        bufIsEmoji = isEmoji;
        buf += seg;
      }
      flush();
    }

    function buildCommentElement(msg, fontPx) {
      // Ultra-fast pooled single-node path for plain-text normal comments (majority of live chat)
      if (
        msg.kind === 'normal' &&
        Array.isArray(msg.runs) &&
        msg.runs.length === 1 &&
        msg.runs[0].t === 'text' &&
        msg.runs[0].v &&
        (settings.standardEmojiOpacity === settings.opacity || !UNICODE_EMOJI_FAST_RE.test(msg.runs[0].v))
      ) {
        return { el: acquirePlainTextNode(msg.runs[0].v), poolable: true };
      }

      const node = document.createElement('div');
      let className = 'ytfc-comment';
      if (msg.kind === 'superchat') className = 'ytfc-comment ytfc-superchat';
      else if (msg.kind === 'supersticker') className = 'ytfc-comment ytfc-supersticker';
      else if (msg.kind === 'membership') className = 'ytfc-comment ytfc-membership';
      node.className = className;

      if (msg.accentColor) {
        node.style.setProperty('--ytfc-accent', msg.accentColor);
      }

      if (msg.kind === 'superchat' || msg.kind === 'supersticker') {
        if (msg.amount) {
          const badge = document.createElement('span');
          badge.className = 'ytfc-badge-pill';
          badge.textContent = msg.amount;
          node.appendChild(badge);
        }
      } else if (msg.kind === 'membership') {
        const badge = document.createElement('span');
        badge.className = 'ytfc-badge-pill';
        badge.textContent = msg.badgeText ? `★ ${msg.badgeText}` : '★ メンバーシップ';
        node.appendChild(badge);
      }

      if (msg.kind === 'supersticker' && msg.stickerUrl) {
        const entry = getEmojiEntry(msg.stickerUrl);
        const stickerImg = document.createElement('img');
        stickerImg.className = 'ytfc-sticker';
        stickerImg.src = msg.stickerUrl;
        stickerImg.alt = msg.amount || 'Super Sticker';
        stickerImg.decoding = 'async';
        const stH = Math.round(fontPx * 1.75);
        stickerImg.height = stH;
        stickerImg.width = Math.round(stH * (entry && entry.status === 'ready' ? entry.aspectRatio : 1));
        node.appendChild(stickerImg);
      }

      if (Array.isArray(msg.runs)) {
        const emojiH = Math.round(fontPx * 1.18);
        for (let i = 0; i < msg.runs.length; i++) {
          const run = msg.runs[i];
          if (run.t === 'text' && run.v) {
            appendTextWithUnicodeEmojiSplit(node, run.v);
          } else if (run.t === 'emoji' && run.src) {
            const entry = getEmojiEntry(run.src);
            const img = document.createElement('img');
            img.className = run.isCustom ? 'ytfc-emoji ytfc-custom-emoji' : 'ytfc-emoji';
            img.src = run.src;
            img.alt = run.alt || '';
            img.decoding = 'async';
            img.height = emojiH;
            img.width = Math.round(emojiH * (entry && entry.status === 'ready' ? entry.aspectRatio : 1));
            node.appendChild(img);
          }
        }
      }

      return { el: node, poolable: false };
    }

    function pickLane(itemWidth, durationMs, delayMs, laneCount, gapPx, tNow, perfNow) {
      if (laneLastItem.length !== laneCount) {
        const resized = new Array(laneCount).fill(null);
        for (let i = 0; i < Math.min(laneLastItem.length, laneCount); i++) {
          resized[i] = laneLastItem[i];
        }
        laneLastItem = resized;
      }

      const velocity = (playerWidth + itemWidth + 16) / durationMs;

      // Pass 1: find topmost collision-free lane (pure JS timeline arithmetic — zero C++ bindings)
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

    function evictOldestNormalComment() {
      for (const old of activeComments) {
        if (old.kind === 'normal') {
          disposeRecord(old);
          return true;
        }
      }
      return false;
    }

    function canAcceptMessage(msg, isPreview) {
      if (!isPreview) {
        if (!settings.enabled || document.hidden) return false;
        if (videoEl && videoEl.paused) return false;
        if (performance.now() < suppressUntil) return false;
        if ((msg.kind === 'superchat' || msg.kind === 'supersticker') && !settings.showSuperChat) {
          return false;
        }
        if (msg.kind === 'membership' && !settings.showMembership) {
          return false;
        }
      }
      return true;
    }

    function enqueueComments(messages, isPreview = false) {
      if (!overlayEl || !playerEl || !Array.isArray(messages) || messages.length === 0) return;

      if (playerWidth <= 0 || playerHeight <= 0) {
        playerWidth = Math.round(playerEl.clientWidth);
        playerHeight = Math.round(playerEl.clientHeight);
        if (playerWidth <= 0 || playerHeight <= 0) return;
        applyOverlayStyles();
      }

      const perfNow = performance.now();
      const tNow = advanceTimeline(perfNow);

      const fontPx = getComputedFontSizePx();
      const fontFamily = computeFontFamily(settings);
      const laneHeight = Math.round(fontPx * 1.32);
      const topPadding = Math.max(6, Math.round(fontPx * 0.25));
      const usableHeight = Math.max(laneHeight, playerHeight * (settings.displayArea / 100) - topPadding);
      const laneCount = Math.max(1, Math.floor(usableHeight / laneHeight));
      const gapPx = Math.max(18, Math.round(fontPx * 0.65));
      const durationMs = settings.duration * 1000;
      const rate = videoEl ? clamp(videoEl.playbackRate || 1, 0.25, 4) : 1;
      const isPaused = Boolean(videoEl && videoEl.paused);

      const frag = document.createDocumentFragment();
      const staged = [];
      let projectedCount = activeComments.size;

      // Pure Write-Only Pass: measure width via Canvas/LRU cache (ZERO offsetWidth forced reflow!)
      for (let i = 0; i < messages.length; i++) {
        const msg = messages[i];
        if (!msg || !canAcceptMessage(msg, isPreview)) continue;

        if (projectedCount >= MAX_CONCURRENT_COMMENTS) {
          if (msg.kind === 'normal' && !isPreview) {
            continue;
          }
          if (evictOldestNormalComment()) {
            projectedCount--;
          }
        }

        const itemWidth = estimateCommentWidth(msg, fontPx, fontFamily);
        const delayMs =
          !isPreview && Number.isFinite(msg.delayMs)
            ? clamp(msg.delayMs, 0, MAX_WAAPI_DELAY_MS)
            : 0;
        const lane = pickLane(itemWidth, durationMs, delayMs, laneCount, gapPx, tNow, perfNow);
        const topY = topPadding + lane * laneHeight;
        const built = buildCommentElement(msg, fontPx);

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
          poolable: built.poolable,
          finished: false,
        };

        // Reserve lane immediately so subsequent comments in the same 180ms batch avoid collision
        laneLastItem[lane] = record;
        frag.appendChild(built.el);
        staged.push({ record, topY, isPreview });
        projectedCount++;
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
          }
        );

        anim.playbackRate = preview ? 1 : rate;
        if (isPaused && !preview) {
          anim.pause();
        }

        record.anim = anim;
        activeComments.add(record);

        const onDone = () => disposeRecord(record);
        anim.onfinish = onDone;
        anim.oncancel = onDone;
      }
    }

    function spawnComment(msg, isPreview = false) {
      enqueueComments([msg], isPreview);
    }

    const PREVIEW_CUSTOM_EMOJI_URI =
      'data:image/svg+xml;charset=utf-8,' +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28">' +
          '<circle cx="14" cy="14" r="13" fill="#ffca28" stroke="#222" stroke-width="1.5"/>' +
          '<circle cx="9.5" cy="11.5" r="2" fill="#222"/>' +
          '<circle cx="18.5" cy="11.5" r="2" fill="#222"/>' +
          '<path d="M8.5 16.5c1.5 3 9.5 3 11 0" fill="none" stroke="#222" stroke-width="2" stroke-linecap="round"/>' +
        '</svg>'
      );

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
          true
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
      spawnComment(
        {
          kind: 'normal',
          runs: [
            { t: 'text', v: '通常コメントのテスト表示です 8888 ✨ ' },
            { t: 'emoji', src: PREVIEW_CUSTOM_EMOJI_URI, alt: ':preview:', isCustom: true },
          ],
        },
        true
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
            true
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
            true
          );
        }, 560);
      }
    }

    // -------------------------------------------------------------------------
    // Settings Update Helper
    // -------------------------------------------------------------------------

    function updateSettings(patch, options = {}) {
      const next = sanitizeSettings(Object.assign({}, settings, patch));
      settings = next;
      if (isEmbed) {
        const hasSharedChanges = Object.keys(patch || {}).some((k) => k !== 'enabled');
        if (hasSharedChanges) {
          // Persist shared visual/filter settings without overwriting global default `enabled`
          // or toggling other Multiview windows.
          saveSettings(Object.assign({}, settings, { enabled: persistedEnabled }));
        }
      } else {
        persistedEnabled = settings.enabled;
        saveSettings(settings);
      }
      applyOverlayStyles();
      updateControlIndicators();
      if (!settings.enabled) {
        clearAllComments();
      } else {
        if (!settings.showSuperChat) {
          clearCommentsByKind(['superchat', 'supersticker']);
        }
        if (!settings.showMembership) {
          clearCommentsByKind(['membership']);
        }
      }
      syncChatFrameState();
      if (options.preview && settings.enabled) {
        triggerPreviewComment(true);
      }
      if (options.refreshPanel) {
        syncSettingsPanelUI();
      }
    }

    // -------------------------------------------------------------------------
    // Player Control Bar Quick Toggle Button
    // -------------------------------------------------------------------------

    function observeControlBarParent(parent) {
      if (controlsObserver) {
        controlsObserver.disconnect();
        controlsObserver = null;
      }
      if (!parent) return;

      // Shallow childList observation only on the immediate control bar container
      // (never observes #ytfc-overlay or video playback DOM churn)
      controlsObserver = new MutationObserver(() => {
        if (!playerEl || !playerEl.isConnected) return;
        if (!barToggleBtn || !barToggleBtn.isConnected) {
          try {
            ensureControlBarButton();
          } catch {
            // ignore
          }
        }
      });
      controlsObserver.observe(parent, { childList: true });
    }

    function ensureControlBarButton() {
      if (!playerEl) return false;

      // Path 1: Standard YouTube desktop player (.ytp-right-controls)
      const rightControls = playerEl.querySelector('.ytp-right-controls');
      if (rightControls) {
        const existing = rightControls.querySelector('.ytfc-toggle-btn');
        if (existing) {
          barToggleBtn = existing;
          observeControlBarParent(existing.parentElement || rightControls);
          updateControlIndicators();
          return true;
        }

        const btn = el(
          'button',
          {
            type: 'button',
            className: 'ytp-button ytfc-toggle-btn',
            'aria-label': 'コメント流し',
            'aria-pressed': String(settings.enabled),
            onClick: (e) => {
              e.stopPropagation();
              updateSettings({ enabled: !settings.enabled }, { refreshPanel: true });
            },
          },
          [createFlowIconSvg(24)]
        );

        // In YouTube's modern player (ytp-delhi-modern), .ytp-settings-button may be nested
        // inside a child wrapper (e.g. .ytp-right-controls-left), not a direct child of .ytp-right-controls.
        const settingsBtn = rightControls.querySelector('.ytp-settings-button');
        const host = settingsBtn && settingsBtn.parentElement ? settingsBtn.parentElement : rightControls;
        if (settingsBtn && settingsBtn.parentElement) {
          settingsBtn.parentElement.insertBefore(btn, settingsBtn);
        } else {
          rightControls.prepend(btn);
        }

        barToggleBtn = btn;
        observeControlBarParent(host);
        updateControlIndicators();
        return true;
      }

      // Path 2: 2026 ytembeds overlay controls (#player-controls > ... > .player-controls-top-right)
      if (!isEmbed) return false;
      const embedControls = document.getElementById('player-controls');
      if (!embedControls) return false;

      const embedSettingsBtn = embedControls.querySelector('button.player-settings-icon');
      const embedTopRight =
        embedControls.querySelector('.player-controls-top-right') || embedSettingsBtn?.parentElement || null;
      if (!embedTopRight) {
        // Watch #player-controls until .player-controls-top-right renders (e.g. after Play click)
        if (!embedControlsHostObserver) {
          embedControlsHostObserver = new MutationObserver(() => {
            if (!playerEl || !playerEl.isConnected) return;
            if (!barToggleBtn || !barToggleBtn.isConnected) {
              try {
                ensureControlBarButton();
              } catch {
                // ignore
              }
            }
          });
          embedControlsHostObserver.observe(embedControls, { childList: true, subtree: true });
        }
        return false;
      }

      const existingEmbedBtn = embedTopRight.querySelector('.ytfc-embed-toggle-btn');
      if (existingEmbedBtn) {
        barToggleBtn = existingEmbedBtn;
        observeControlBarParent(existingEmbedBtn.parentElement || embedTopRight);
        updateControlIndicators();
        return true;
      }

      const embedBtn = el(
        'button',
        {
          type: 'button',
          className: 'icon-button ytfc-embed-toggle-btn',
          'aria-label': 'コメント流し',
          'aria-pressed': String(settings.enabled),
          onPointerdown: (e) => e.stopPropagation(),
          onMousedown: (e) => e.stopPropagation(),
          onClick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            updateSettings({ enabled: !settings.enabled }, { refreshPanel: true });
          },
        },
        [createFlowIconSvg(24)]
      );

      if (embedSettingsBtn && embedSettingsBtn.parentElement === embedTopRight) {
        embedTopRight.insertBefore(embedBtn, embedSettingsBtn);
      } else {
        embedTopRight.prepend(embedBtn);
      }

      barToggleBtn = embedBtn;
      observeControlBarParent(embedTopRight);
      if (embedControlsHostObserver) {
        embedControlsHostObserver.disconnect();
        embedControlsHostObserver = null;
      }
      updateControlIndicators();
      return true;
    }

    // -------------------------------------------------------------------------
    // YouTube Player Settings Gear Menu Integration
    // -------------------------------------------------------------------------

    // References inside our custom panel for live UI sync
    const panelRefs = {};

    function syncSettingsPanelUI() {
      if (!panelRefs.root) return;

      panelRefs.enabledSwitch.setAttribute('aria-checked', String(settings.enabled));
      panelRefs.enabledVal.textContent = settings.enabled ? 'ON' : 'OFF';

      panelRefs.superChatSwitch.setAttribute('aria-checked', String(settings.showSuperChat));
      panelRefs.superChatVal.textContent = settings.showSuperChat ? 'ON' : 'OFF';

      panelRefs.membershipSwitch.setAttribute('aria-checked', String(settings.showMembership));
      panelRefs.membershipVal.textContent = settings.showMembership ? 'ON' : 'OFF';

      panelRefs.fontSelect.value = settings.fontPreset;
      if (document.activeElement !== panelRefs.customFontInput) {
        panelRefs.customFontInput.value = settings.customFont;
      }

      panelRefs.modeAutoBtn.setAttribute('aria-pressed', String(settings.sizeMode === 'auto'));
      panelRefs.modeFixedBtn.setAttribute('aria-pressed', String(settings.sizeMode === 'fixed'));

      panelRefs.sizeRange.value = String(settings.fontSize);
      panelRefs.sizeVal.textContent =
        settings.sizeMode === 'auto'
          ? `基準 ${settings.fontSize}px（現在 ${getComputedFontSizePx()}px）`
          : `${settings.fontSize}px`;

      panelRefs.colorInput.value = settings.textColor;
      panelRefs.colorVal.textContent = settings.textColor.toUpperCase();
      for (const sw of panelRefs.swatches) {
        sw.classList.toggle('ytfc-active', sw.dataset.color.toLowerCase() === settings.textColor.toLowerCase());
      }

      panelRefs.shadowRange.value = String(settings.shadowSize);
      panelRefs.shadowVal.textContent =
        settings.shadowSize <= 0 ? 'なし (0px)' : `${settings.shadowSize.toFixed(1)}px`;

      panelRefs.opacityRange.value = String(Math.round(settings.opacity * 100));
      panelRefs.opacityVal.textContent = `${Math.round(settings.opacity * 100)}%`;

      panelRefs.standardEmojiOpacityRange.value = String(Math.round(settings.standardEmojiOpacity * 100));
      panelRefs.standardEmojiOpacityVal.textContent = `${Math.round(settings.standardEmojiOpacity * 100)}%`;

      panelRefs.customEmojiOpacityRange.value = String(Math.round(settings.customEmojiOpacity * 100));
      panelRefs.customEmojiOpacityVal.textContent = `${Math.round(settings.customEmojiOpacity * 100)}%`;

      panelRefs.durationRange.value = String(settings.duration);
      panelRefs.durationVal.textContent = `${settings.duration.toFixed(1)}秒`;

      panelRefs.areaSelect.value = String(settings.displayArea);
    }

    function stopHotkeyPropagation(e) {
      e.stopPropagation();
    }

    function buildCustomSettingsPanel({ isModal = false, onClose = null } = {}) {
      const panel = el('div', {
        className: 'ytp-panel ytfc-settings-panel',
        hidden: isModal ? undefined : '',
      });

      // Header matching native YouTube sub-panels (Quality / Playback speed) or modal dialog
      const headerTitle = el('span', {
        className: 'ytp-panel-title',
        textContent: 'コメント流し設定',
      });
      let header;
      if (isModal) {
        const closeBtn = el('button', {
          type: 'button',
          className: 'ytfc-embed-modal-close',
          'aria-label': '閉じる',
          textContent: '×',
          onClick: (e) => {
            e.stopPropagation();
            if (typeof onClose === 'function') onClose();
          },
        });
        header = el('div', { className: 'ytp-panel-header' }, [
          createFlowIconSvg(20),
          headerTitle,
          closeBtn,
        ]);
      } else {
        const backBtn = el('button', {
          type: 'button',
          className: 'ytp-button ytp-panel-back-button',
          'aria-label': '設定メニューに戻る',
          onClick: (e) => {
            e.stopPropagation();
            closeCustomSettingsPanel(false);
          },
        });
        header = el('div', { className: 'ytp-panel-header' }, [
          el('div', { className: 'ytp-panel-back-button-container' }, [backBtn]),
          headerTitle,
        ]);
      }

      // 1. ON/OFF Switch
      const enabledVal = el('span', { className: 'ytfc-val' });
      const enabledSwitch = el('button', {
        type: 'button',
        role: 'switch',
        className: 'ytfc-switch',
        'aria-label': 'コメント流しを有効にする',
        'aria-checked': String(settings.enabled),
        onClick: (e) => {
          e.stopPropagation();
          updateSettings({ enabled: !settings.enabled }, { refreshPanel: true });
        },
      });
      const enabledRow = el('div', { className: 'ytfc-row-inline' }, [
        el('div', { className: 'ytfc-label', style: { gap: '8px' } }, [
          isEmbed ? 'コメント流し（このウィンドウ）' : 'コメント流し',
          enabledVal,
        ]),
        enabledSwitch,
      ]);

      // 1b. Super Chat & Membership Toggles
      const superChatVal = el('span', { className: 'ytfc-val' });
      const superChatSwitch = el('button', {
        type: 'button',
        role: 'switch',
        className: 'ytfc-switch',
        'aria-label': 'スーパーチャットを流す',
        'aria-checked': String(settings.showSuperChat),
        onClick: (e) => {
          e.stopPropagation();
          updateSettings({ showSuperChat: !settings.showSuperChat }, { refreshPanel: true });
        },
      });
      const superChatRow = el('div', { className: 'ytfc-row-inline' }, [
        el('div', { className: 'ytfc-label', style: { gap: '8px' } }, ['スーパーチャットを流す', superChatVal]),
        superChatSwitch,
      ]);

      const membershipVal = el('span', { className: 'ytfc-val' });
      const membershipSwitch = el('button', {
        type: 'button',
        role: 'switch',
        className: 'ytfc-switch',
        'aria-label': 'メンバーシップを流す',
        'aria-checked': String(settings.showMembership),
        onClick: (e) => {
          e.stopPropagation();
          updateSettings({ showMembership: !settings.showMembership }, { refreshPanel: true });
        },
      });
      const membershipRow = el('div', { className: 'ytfc-row-inline' }, [
        el('div', { className: 'ytfc-label', style: { gap: '8px' } }, ['メンバーシップを流す', membershipVal]),
        membershipSwitch,
      ]);

      // 2. Font Preset + Custom Font Input
      const fontSelect = el(
        'select',
        {
          className: 'ytfc-select',
          'aria-label': 'フォントプリセット',
          onChange: (e) => {
            updateSettings({ fontPreset: e.target.value }, { preview: true, refreshPanel: true });
          },
        },
        FONT_PRESETS.map((p) => el('option', { value: p.id, textContent: p.label }))
      );

      const customFontInput = el('input', {
        type: 'text',
        className: 'ytfc-text-input',
        placeholder: '任意のフォント名を入力（空欄でプリセット適用）',
        'aria-label': '任意のフォント名',
        onKeydown: stopHotkeyPropagation,
        onKeyup: stopHotkeyPropagation,
        onKeypress: stopHotkeyPropagation,
        onInput: (e) => {
          updateSettings({ customFont: e.target.value }, { preview: true });
        },
      });

      const fontRow = el('div', { className: 'ytfc-row' }, [
        el('div', { className: 'ytfc-label', textContent: 'フォント' }),
        fontSelect,
        customFontInput,
      ]);

      // 3. Font Size Mode (Auto Scaling vs Fixed px) + Size Slider
      const sizeVal = el('span', { className: 'ytfc-val' });
      const modeAutoBtn = el('button', {
        type: 'button',
        className: 'ytfc-seg-btn',
        textContent: '自動スケーリング',
        onClick: (e) => {
          e.stopPropagation();
          updateSettings({ sizeMode: 'auto' }, { preview: true, refreshPanel: true });
        },
      });
      const modeFixedBtn = el('button', {
        type: 'button',
        className: 'ytfc-seg-btn',
        textContent: '固定 px',
        onClick: (e) => {
          e.stopPropagation();
          updateSettings({ sizeMode: 'fixed' }, { preview: true, refreshPanel: true });
        },
      });
      const sizeRange = el('input', {
        type: 'range',
        className: 'ytfc-range',
        min: '16',
        max: '72',
        step: '1',
        'aria-label': '文字サイズ',
        onInput: (e) => {
          updateSettings({ fontSize: Number(e.target.value) }, { preview: true, refreshPanel: true });
        },
      });
      const sizeRow = el('div', { className: 'ytfc-row' }, [
        el('div', { className: 'ytfc-label' }, ['文字サイズ', sizeVal]),
        el('div', { className: 'ytfc-segmented' }, [modeAutoBtn, modeFixedBtn]),
        sizeRange,
      ]);

      // 4. Text Color (Swatches + Native Color Picker)
      const colorVal = el('span', { className: 'ytfc-val' });
      const swatches = COLOR_PRESETS.map((c) => {
        const sw = el('button', {
          type: 'button',
          className: 'ytfc-swatch',
          title: `${c.label} (${c.value})`,
          'aria-label': `文字色 ${c.label}`,
          style: { backgroundColor: c.value },
          onClick: (e) => {
            e.stopPropagation();
            updateSettings({ textColor: c.value }, { preview: true, refreshPanel: true });
          },
        });
        sw.dataset.color = c.value;
        return sw;
      });

      const colorInput = el('input', {
        type: 'color',
        className: 'ytfc-color-input',
        'aria-label': 'カスタム文字色を選択',
        onInput: (e) => {
          updateSettings({ textColor: e.target.value }, { preview: true, refreshPanel: true });
        },
      });

      const colorRow = el('div', { className: 'ytfc-row' }, [
        el('div', { className: 'ytfc-label' }, ['文字色', colorVal]),
        el('div', { className: 'ytfc-color-bar' }, [
          ...swatches,
          el('div', { className: 'ytfc-color-picker-wrap' }, [colorInput]),
        ]),
      ]);

      // 5. Shadow Size (0..6px)
      const shadowVal = el('span', { className: 'ytfc-val' });
      const shadowRange = el('input', {
        type: 'range',
        className: 'ytfc-range',
        min: '0',
        max: '6',
        step: '0.5',
        'aria-label': '影の大きさ',
        onInput: (e) => {
          updateSettings({ shadowSize: Number(e.target.value) }, { preview: true, refreshPanel: true });
        },
      });
      const shadowRow = el('div', { className: 'ytfc-row' }, [
        el('div', { className: 'ytfc-label' }, ['影の大きさ（黒フチ＋影）', shadowVal]),
        shadowRange,
      ]);

      // 6. Opacity (Text 10%..100%, Standard Emoji 0%..100%, Custom Emoji 0%..100%)
      const opacityVal = el('span', { className: 'ytfc-val' });
      const opacityRange = el('input', {
        type: 'range',
        className: 'ytfc-range',
        min: '10',
        max: '100',
        step: '5',
        'aria-label': '文字の不透明度',
        onInput: (e) => {
          updateSettings({ opacity: Number(e.target.value) / 100 }, { preview: true, refreshPanel: true });
        },
      });
      const opacityRow = el('div', { className: 'ytfc-row' }, [
        el('div', { className: 'ytfc-label' }, ['文字の不透明度', opacityVal]),
        opacityRange,
      ]);

      const standardEmojiOpacityVal = el('span', { className: 'ytfc-val' });
      const standardEmojiOpacityRange = el('input', {
        type: 'range',
        className: 'ytfc-range',
        min: '0',
        max: '100',
        step: '5',
        'aria-label': '普通の絵文字の不透明度',
        onInput: (e) => {
          updateSettings({ standardEmojiOpacity: Number(e.target.value) / 100 }, { preview: true, refreshPanel: true });
        },
      });
      const standardEmojiOpacityRow = el('div', { className: 'ytfc-row' }, [
        el('div', { className: 'ytfc-label' }, ['普通の絵文字の不透明度', standardEmojiOpacityVal]),
        standardEmojiOpacityRange,
      ]);

      const customEmojiOpacityVal = el('span', { className: 'ytfc-val' });
      const customEmojiOpacityRange = el('input', {
        type: 'range',
        className: 'ytfc-range',
        min: '0',
        max: '100',
        step: '5',
        'aria-label': 'カスタム絵文字の不透明度',
        onInput: (e) => {
          updateSettings({ customEmojiOpacity: Number(e.target.value) / 100 }, { preview: true, refreshPanel: true });
        },
      });
      const customEmojiOpacityRow = el('div', { className: 'ytfc-row' }, [
        el('div', { className: 'ytfc-label' }, ['カスタム絵文字の不透明度', customEmojiOpacityVal]),
        customEmojiOpacityRange,
      ]);

      // 7. Flow Speed (Duration 3..12s)
      const durationVal = el('span', { className: 'ytfc-val' });
      const durationRange = el('input', {
        type: 'range',
        className: 'ytfc-range',
        min: '3',
        max: '12',
        step: '0.5',
        'aria-label': '流れる速度（画面通過秒数）',
        onInput: (e) => {
          updateSettings({ duration: Number(e.target.value) }, { preview: true, refreshPanel: true });
        },
      });
      const durationRow = el('div', { className: 'ytfc-row' }, [
        el('div', { className: 'ytfc-label' }, ['表示時間（速い ⇔ 遅い）', durationVal]),
        durationRange,
      ]);

      // 8. Display Area
      const areaSelect = el(
        'select',
        {
          className: 'ytfc-select',
          'aria-label': '表示領域',
          onChange: (e) => {
            updateSettings({ displayArea: Number(e.target.value) }, { preview: true, refreshPanel: true });
          },
        },
        AREA_PRESETS.map((a) => el('option', { value: String(a.value), textContent: a.label }))
      );
      const areaRow = el('div', { className: 'ytfc-row' }, [
        el('div', { className: 'ytfc-label', textContent: '表示領域' }),
        areaSelect,
      ]);

      // 9. Footer Actions (Test Comment & Reset)
      const testBtn = el('button', {
        type: 'button',
        className: 'ytfc-btn',
        textContent: 'テストコメント表示',
        onClick: (e) => {
          e.stopPropagation();
          triggerFullDemoComments();
        },
      });
      const resetBtn = el('button', {
        type: 'button',
        className: 'ytfc-btn',
        textContent: '初期設定に戻す',
        onClick: (e) => {
          e.stopPropagation();
          updateSettings(
            isEmbed ? Object.assign({}, DEFAULT_SETTINGS, { enabled: false }) : DEFAULT_SETTINGS,
            { preview: true, refreshPanel: true }
          );
        },
      });
      const actionsRow = el('div', { className: 'ytfc-actions' }, [testBtn, resetBtn]);

      const body = el('div', { className: 'ytfc-panel-body' }, [
        enabledRow,
        superChatRow,
        membershipRow,
        fontRow,
        sizeRow,
        colorRow,
        shadowRow,
        opacityRow,
        standardEmojiOpacityRow,
        customEmojiOpacityRow,
        durationRow,
        areaRow,
        actionsRow,
      ]);

      // Prevent clicks inside our panel from bubbling to YouTube's popup close handlers
      panel.addEventListener('click', (e) => e.stopPropagation());
      panel.addEventListener('mousedown', (e) => e.stopPropagation());

      panel.appendChild(header);
      panel.appendChild(body);

      Object.assign(panelRefs, {
        root: panel,
        enabledSwitch,
        enabledVal,
        superChatSwitch,
        superChatVal,
        membershipSwitch,
        membershipVal,
        fontSelect,
        customFontInput,
        modeAutoBtn,
        modeFixedBtn,
        sizeRange,
        sizeVal,
        colorInput,
        colorVal,
        swatches,
        shadowRange,
        shadowVal,
        opacityRange,
        opacityVal,
        standardEmojiOpacityRange,
        standardEmojiOpacityVal,
        customEmojiOpacityRange,
        customEmojiOpacityVal,
        durationRange,
        durationVal,
        areaSelect,
      });

      syncSettingsPanelUI();
      return panel;
    }

    function findSettingsMenu() {
      if (!playerEl) return null;

      // 1. Follow aria-controls on the gear button (most accurate when multiple popups exist)
      const settingsBtn = playerEl.querySelector('.ytp-settings-button');
      const controlsId = settingsBtn?.getAttribute('aria-controls');
      if (controlsId) {
        const linked = document.getElementById(controlsId);
        if (linked) return linked;
      }

      // 2. Look inside #movie_player for .ytp-settings-menu
      const candidates = Array.from(playerEl.querySelectorAll('.ytp-settings-menu'));
      if (candidates.length > 0) {
        const visible = candidates.find(
          (m) => m.style.display !== 'none' && window.getComputedStyle(m).display !== 'none'
        );
        return visible || candidates[0];
      }

      // 3. Fallback to document-level settings menu
      return document.querySelector('.ytp-popup.ytp-settings-menu') || document.querySelector('.ytp-settings-menu');
    }

    function findMainSettingsPanel(menu) {
      if (!menu) return null;
      const panels = Array.from(menu.querySelectorAll('.ytp-panel:not(.ytfc-settings-panel)'));
      if (panels.length === 0) return null;

      // Main menu panel has .ytp-panel-menu and NO .ytp-panel-header (sub-panels like Quality/Speed have a header)
      const mainPanel = panels.find(
        (p) => p.querySelector('.ytp-panel-menu') && !p.querySelector('.ytp-panel-header')
      );
      if (mainPanel) return mainPanel;

      return panels.find((p) => p.querySelector('.ytp-panel-menu')) || null;
    }

    function openCustomSettingsPanel() {
      if (!settingsMenuEl || !customPanelEl) return;
      if (isCustomPanelOpen) return;

      const panelHost = customPanelEl.parentElement || settingsMenuEl;
      const nativePanels = Array.from(panelHost.children).filter(
        (c) => c !== customPanelEl && c.classList.contains('ytp-panel')
      );

      savedMenuStyles = {
        width: settingsMenuEl.style.width,
        height: settingsMenuEl.style.height,
        hiddenPanels: nativePanels.map((p) => ({ el: p, display: p.style.display })),
      };

      for (const p of nativePanels) {
        p.style.display = 'none';
      }

      const availH = Math.max(140, (playerHeight || 500) - (isEmbed ? 56 : 96));
      const maxH = Math.min(460, isEmbed ? availH : Math.max(220, availH));
      settingsMenuEl.style.setProperty('--ytfc-menu-h', `${maxH}px`);
      settingsMenuEl.classList.add('ytfc-custom-open');
      settingsMenuEl.style.width = '316px';
      settingsMenuEl.style.height = `${maxH}px`;

      customPanelEl.removeAttribute('hidden');
      syncSettingsPanelUI();
      isCustomPanelOpen = true;
    }

    function adjustNativeMainMenuHeight(menu, mainPanel, panelMenu) {
      if (!menu || !mainPanel || !panelMenu || isCustomPanelOpen) return;
      const menuHidden =
        menu.style.display === 'none' || window.getComputedStyle(menu).display === 'none';
      if (menuHidden) return;

      // Only expand when the main menu containing our injected item is the visible panel
      if (!panelMenu.querySelector('.ytfc-menu-item')) return;
      if (mainPanel.querySelector('.ytp-panel-header')) return;
      if (window.getComputedStyle(mainPanel).display === 'none') return;

      const popupContent = menu.querySelector('.ytp-popup-content');
      const neededH = panelMenu.scrollHeight + 16;
      const currentH = mainPanel.clientHeight || parseFloat(menu.style.height) || 0;
      const availAllowedH = Math.max(120, (playerHeight || 500) - (isEmbed ? 56 : 88));
      const maxAllowedH = isEmbed ? availAllowedH : Math.max(200, availAllowedH);

      if (neededH > currentH + 2 && currentH < maxAllowedH) {
        const nextH = Math.min(neededH, maxAllowedH);
        menu.style.height = `${nextH}px`;
        mainPanel.style.height = `${nextH}px`;
        if (panelMenu.style.height) {
          panelMenu.style.height = `${nextH}px`;
        }
        if (popupContent && popupContent.style.height) {
          popupContent.style.height = `${nextH}px`;
        }
      }
    }

    function closeCustomSettingsPanel(menuWasClosed) {
      if (!isCustomPanelOpen || !settingsMenuEl || !customPanelEl) return;

      customPanelEl.setAttribute('hidden', '');
      settingsMenuEl.classList.remove('ytfc-custom-open');
      settingsMenuEl.style.removeProperty('--ytfc-menu-h');

      if (savedMenuStyles) {
        for (const item of savedMenuStyles.hiddenPanels) {
          if (item.el && item.el.isConnected) {
            item.el.style.display = item.display;
          }
        }
        if (!menuWasClosed) {
          settingsMenuEl.style.width = savedMenuStyles.width;
          settingsMenuEl.style.height = savedMenuStyles.height;
        }
        savedMenuStyles = null;
      }

      isCustomPanelOpen = false;
    }

    function ensureGearMenuIntegration() {
      if (!playerEl) return;
      const menu = findSettingsMenu();
      if (!menu) return;

      // If settingsMenuEl changed (e.g. SPA switch or lazy creation), reset observer
      if (settingsMenuEl && settingsMenuEl !== menu) {
        if (menuStateObserver) {
          menuStateObserver.disconnect();
          menuStateObserver = null;
        }
        isCustomPanelOpen = false;
        savedMenuStyles = null;
      }
      settingsMenuEl = menu;

      const mainPanel = findMainSettingsPanel(menu);
      if (!mainPanel) return;

      const panelMenu = mainPanel.querySelector('.ytp-panel-menu');
      if (!panelMenu) return;

      const panelHost = mainPanel.parentElement || menu;

      // Ensure our custom panel exists alongside native .ytp-panel elements
      let existingCustom = panelHost.querySelector('.ytfc-settings-panel');
      if (!existingCustom) {
        customPanelEl = buildCustomSettingsPanel();
        panelHost.appendChild(customPanelEl);
      } else {
        customPanelEl = existingCustom;
      }

      // Ensure our menu item exists in the main gear menu (right alongside Quality / Playback speed)
      if (!panelMenu.querySelector('.ytfc-menu-item')) {
        const valueEl = el('div', {
          className: 'ytp-menuitem-content',
          textContent: settings.enabled ? 'ON' : 'OFF',
        });

        const item = el(
          'div',
          {
            className: 'ytp-menuitem ytfc-menu-item',
            role: 'menuitem',
            'aria-haspopup': 'true',
            tabindex: '0',
            onClick: (e) => {
              e.preventDefault();
              e.stopPropagation();
              openCustomSettingsPanel();
            },
            onKeydown: (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                openCustomSettingsPanel();
              }
            },
          },
          [
            el('div', { className: 'ytp-menuitem-icon' }, [createFlowIconSvg(24)]),
            el('div', { className: 'ytp-menuitem-label', textContent: 'コメント流し' }),
            valueEl,
          ]
        );

        panelMenu.appendChild(item);
        gearMenuItem = item;
        gearMenuValueEl = valueEl;
      } else {
        gearMenuItem = panelMenu.querySelector('.ytfc-menu-item');
        gearMenuValueEl = gearMenuItem.querySelector('.ytp-menuitem-content');
      }

      // Watch for settings menu open/close so we restore native state and keep height unclipped
      if (!menuStateObserver) {
        let menuCheckScheduled = false;
        menuStateObserver = new MutationObserver(() => {
          if (!settingsMenuEl || menuCheckScheduled) return;
          // Fast-path exit when settings menu is closed (avoids rAF & getComputedStyle)
          if (settingsMenuEl.style.display === 'none') {
            if (isCustomPanelOpen) {
              closeCustomSettingsPanel(true);
            }
            return;
          }
          menuCheckScheduled = true;
          requestAnimationFrame(() => {
            menuCheckScheduled = false;
            if (!settingsMenuEl) return;
            const hidden =
              settingsMenuEl.style.display === 'none' ||
              window.getComputedStyle(settingsMenuEl).display === 'none';
            if (hidden && isCustomPanelOpen) {
              closeCustomSettingsPanel(true);
            } else if (!hidden) {
              const activeMainPanel = findMainSettingsPanel(settingsMenuEl);
              const activePanelMenu = activeMainPanel?.querySelector('.ytp-panel-menu');
              if (activePanelMenu && !activePanelMenu.querySelector('.ytfc-menu-item')) {
                ensureGearMenuIntegration();
              } else {
                adjustNativeMainMenuHeight(settingsMenuEl, activeMainPanel, activePanelMenu);
              }
            }
          });
        });
        menuStateObserver.observe(menu, {
          attributes: true,
          attributeFilter: ['style', 'class'],
          childList: true,
          subtree: true,
        });
      }

      adjustNativeMainMenuHeight(menu, mainPanel, panelMenu);
      updateControlIndicators();
    }

    // ---- 2026 ytembeds Bottom-Sheet Gear Menu & Floating Settings Modal ----

    function closeEmbedSettingsModal() {
      if (!embedModalEl) return;
      embedModalEl.setAttribute('hidden', '');
      isCustomPanelOpen = false;
    }

    function openEmbedSettingsModal() {
      injectStyles();
      if (!embedModalEl || !embedModalEl.isConnected) {
        const panel = buildCustomSettingsPanel({
          isModal: true,
          onClose: closeEmbedSettingsModal,
        });
        const card = el('div', { className: 'ytfc-embed-modal-card' }, [panel]);
        const modal = el(
          'div',
          {
            id: 'ytfc-embed-modal',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': 'コメント流し設定',
            onPointerdown: (e) => e.stopPropagation(),
            onMousedown: (e) => e.stopPropagation(),
            onClick: (e) => {
              e.stopPropagation();
              if (e.target === modal) {
                closeEmbedSettingsModal();
              }
            },
          },
          [card]
        );
        (document.body || document.documentElement).appendChild(modal);
        embedModalEl = modal;
        customPanelEl = panel;
      }
      embedModalEl.removeAttribute('hidden');
      syncSettingsPanelUI();
      isCustomPanelOpen = true;
    }

    function dismissEmbedBottomSheet(wrapper) {
      if (!wrapper) return;
      const closeBtn = wrapper.querySelector(
        'button.close-button, button.ytWebScrimHiddenButton, [aria-label="閉じる"], [aria-label="Close"]'
      );
      if (closeBtn && typeof closeBtn.click === 'function') {
        try {
          closeBtn.click();
        } catch {
          // ignore
        }
      }
    }

    function injectEmbedBottomSheetMenuItem(wrapper) {
      if (!wrapper) return false;
      const menu =
        wrapper.querySelector('bottom-sheet-container [role="menu"]') ||
        wrapper.querySelector('[role="menu"]');
      if (!menu) return false;

      // Only inject into the top-level settings menu (skip Quality/Speed radio submenus)
      if (menu.querySelector('[role="menuitemradio"]')) return false;
      const hasMainMenuItems =
        Boolean(menu.querySelector('yt-list-item-view-model[role="menuitem"]')) ||
        menu.querySelectorAll('[role="menuitem"]').length >= 2;
      if (!hasMainMenuItems) return false;

      const existing = menu.querySelector('.ytfc-embed-menu-item');
      if (existing) {
        embedMenuValueEl = existing.querySelector('.ytfc-embed-menu-item-value');
        updateControlIndicators();
        return true;
      }

      const valueEl = el('span', {
        className: 'ytfc-embed-menu-item-value',
        textContent: `${settings.enabled ? 'ON' : 'OFF'} ›`,
      });
      const item = el(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          className: 'ytfc-embed-menu-item',
          onPointerdown: (e) => e.stopPropagation(),
          onMousedown: (e) => e.stopPropagation(),
          onClick: (e) => {
            e.preventDefault();
            e.stopPropagation();
            dismissEmbedBottomSheet(wrapper);
            openEmbedSettingsModal();
          },
        },
        [
          el('span', { className: 'ytfc-embed-menu-item-icon' }, [createFlowIconSvg(24)]),
          el('span', { className: 'ytfc-embed-menu-item-label', textContent: 'コメント流し' }),
          valueEl,
        ]
      );

      // Prepend so the item is immediately visible without scrolling inside compact bottom sheets
      menu.prepend(item);
      embedMenuValueEl = valueEl;
      return true;
    }

    function ensureEmbedBottomSheetIntegration() {
      if (!isEmbed) return;
      const wrapper = document.getElementById('bottom-sheet-wrapper');
      if (!wrapper) return;

      injectEmbedBottomSheetMenuItem(wrapper);

      if (!bottomSheetObserver) {
        let sheetCheckScheduled = false;
        bottomSheetObserver = new MutationObserver(() => {
          if (sheetCheckScheduled) return;
          sheetCheckScheduled = true;
          requestAnimationFrame(() => {
            sheetCheckScheduled = false;
            const currentWrapper = document.getElementById('bottom-sheet-wrapper');
            if (currentWrapper) {
              injectEmbedBottomSheetMenuItem(currentWrapper);
            }
          });
        });
        bottomSheetObserver.observe(wrapper, { childList: true, subtree: true });
      }
    }

    // -------------------------------------------------------------------------
    // Video & Player Binding (Normal / Theater / Fullscreen / SPA)
    // -------------------------------------------------------------------------

    function isWatchLikePage() {
      const p = window.location.pathname;
      if (isEmbed) {
        return p.startsWith('/embed/');
      }
      return (
        p === '/watch' ||
        p.startsWith('/watch/') ||
        p === '/live' ||
        p.startsWith('/live/') ||
        p.endsWith('/live')
      );
    }

    function isChatIngestionActive() {
      if (!settings.enabled) return false;
      if (document.hidden) return false;
      if (videoEl && videoEl.paused) return false;
      return true;
    }

    const embedChatClient = isEmbed
      ? createEmbedChatClient({
          getVideoEl: () => videoEl,
          getPlayerEl: () => playerEl,
          isIngestionActive: isChatIngestionActive,
          onMessages: (batch) => {
            ensurePlayerAttached();
            enqueueComments(batch, false);
          },
        })
      : null;

    function resolveChatFrameWindow() {
      let domWin = null;
      try {
        domWin = document.querySelector('iframe#chatframe')?.contentWindow || null;
      } catch {
        domWin = null;
      }
      if (domWin) {
        if (chatFrameWindow !== domWin) {
          chatFrameWindow = domWin;
          lastSentChatActive = null;
        }
        return domWin;
      }
      try {
        if (chatFrameWindow && !chatFrameWindow.closed) {
          return chatFrameWindow;
        }
      } catch {
        // Ignore cross-frame error on detached window
      }
      chatFrameWindow = null;
      lastSentChatActive = null;
      return null;
    }

    function postToChatFrame(message) {
      const targetWin = resolveChatFrameWindow();
      if (!targetWin) return false;
      try {
        targetWin.postMessage(
          Object.assign({ [MSG_FLAG]: true }, message),
          window.location.origin
        );
        return true;
      } catch {
        // Ignore if iframe is navigating or detached
        return false;
      }
    }

    function syncChatFrameState(force = false) {
      if (embedChatClient) {
        embedChatClient.sync();
        return;
      }
      const active = isChatIngestionActive();
      const targetWin = resolveChatFrameWindow();
      if (!targetWin) return;
      if (!force && active === lastSentChatActive) return;

      if (postToChatFrame({ type: 'CHAT_CONTROL', active })) {
        lastSentChatActive = active;
      }
    }

    function notifyChatFrameSeek(phase) {
      if (embedChatClient) {
        embedChatClient.handleSeek(phase);
        return;
      }
      postToChatFrame({ type: 'CHAT_SEEK', phase });
    }

    function onEmbedVideoMetaChange() {
      if (!embedChatClient) return;
      if (embedChatClient.handleVideoChange()) {
        clearAllComments();
        suppressUntil = performance.now() + 600;
      }
      if (videoChangeRecheckTimer) {
        clearTimeout(videoChangeRecheckTimer);
      }
      videoChangeRecheckTimer = setTimeout(() => {
        videoChangeRecheckTimer = null;
        if (embedChatClient.handleVideoChange()) {
          clearAllComments();
          suppressUntil = performance.now() + 600;
        }
      }, 450);
    }

    function observeEmbedTitleLinks(player) {
      if (!embedChatClient) return;
      if (titleLinkObserver) {
        titleLinkObserver.disconnect();
        titleLinkObserver = null;
      }
      const targets = new Set();
      if (player) {
        for (const elLink of player.querySelectorAll('a.ytp-title-link, a.ytp-youtube-button')) {
          targets.add(elLink);
        }
      }
      for (const elLink of document.querySelectorAll('#player-controls a[href*="watch?v="], #player-controls a[href*="youtu.be/"]')) {
        targets.add(elLink);
      }
      if (targets.size === 0) return;
      titleLinkObserver = new MutationObserver(() => {
        if (embedChatClient.handleVideoChange()) {
          clearAllComments();
          suppressUntil = performance.now() + 600;
        }
      });
      for (const t of targets) {
        titleLinkObserver.observe(t, { attributes: true, attributeFilter: ['href'] });
      }
    }

    function bindVideoEvents(video) {
      if (videoEl === video) return;
      if (videoEl) {
        videoEl.removeEventListener('pause', onVideoPause);
        videoEl.removeEventListener('play', onVideoPlay);
        videoEl.removeEventListener('playing', onVideoPlay);
        videoEl.removeEventListener('ratechange', onVideoRateChange);
        videoEl.removeEventListener('seeking', onVideoSeeking);
        videoEl.removeEventListener('seeked', onVideoSeeked);
        if (isEmbed) {
          videoEl.removeEventListener('emptied', onEmbedVideoMetaChange);
          videoEl.removeEventListener('loadedmetadata', onEmbedVideoMetaChange);
          videoEl.removeEventListener('durationchange', onEmbedVideoMetaChange);
        }
      }
      videoEl = video;
      if (!videoEl) return;

      videoEl.addEventListener('pause', onVideoPause);
      videoEl.addEventListener('play', onVideoPlay);
      videoEl.addEventListener('playing', onVideoPlay);
      videoEl.addEventListener('ratechange', onVideoRateChange);
      videoEl.addEventListener('seeking', onVideoSeeking);
      videoEl.addEventListener('seeked', onVideoSeeked);
      if (isEmbed) {
        videoEl.addEventListener('emptied', onEmbedVideoMetaChange);
        videoEl.addEventListener('loadedmetadata', onEmbedVideoMetaChange);
        videoEl.addEventListener('durationchange', onEmbedVideoMetaChange);
      }
      syncPlaybackState();
      syncChatFrameState();
    }

    function onVideoPause() {
      syncPlaybackState();
      syncChatFrameState();
    }

    function onVideoPlay() {
      syncPlaybackState();
      syncChatFrameState();
      if (isEmbed && (!barToggleBtn || !barToggleBtn.isConnected)) {
        try {
          ensureControlBarButton();
          ensureEmbedBottomSheetIntegration();
        } catch {
          // ignore
        }
      }
    }

    function onVideoRateChange() {
      syncPlaybackState();
    }

    function onVideoSeeking() {
      clearAllComments();
      // Suppress replay chat dump for a short window after seek
      suppressUntil = performance.now() + 450;
      notifyChatFrameSeek('seeking');
    }

    function onVideoSeeked() {
      syncPlaybackState();
      syncChatFrameState();
      notifyChatFrameSeek('seeked');
    }

    function stopBootstrapObserver() {
      if (bootstrapObserver) {
        bootstrapObserver.disconnect();
        bootstrapObserver = null;
      }
      if (bootstrapTimeoutId) {
        clearTimeout(bootstrapTimeoutId);
        bootstrapTimeoutId = null;
      }
    }

    function detachFromPlayer() {
      stopBootstrapObserver();
      clearAllComments();
      if (videoChangeRecheckTimer) {
        clearTimeout(videoChangeRecheckTimer);
        videoChangeRecheckTimer = null;
      }
      if (titleLinkObserver) {
        titleLinkObserver.disconnect();
        titleLinkObserver = null;
      }
      if (embedChatClient) {
        embedChatClient.destroy();
      }
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (controlsObserver) {
        controlsObserver.disconnect();
        controlsObserver = null;
      }
      if (menuStateObserver) {
        menuStateObserver.disconnect();
        menuStateObserver = null;
      }
      if (bottomSheetObserver) {
        bottomSheetObserver.disconnect();
        bottomSheetObserver = null;
      }
      if (embedControlsHostObserver) {
        embedControlsHostObserver.disconnect();
        embedControlsHostObserver = null;
      }
      if (embedModalEl) {
        embedModalEl.remove();
        embedModalEl = null;
      }
      bindVideoEvents(null);
      playerEl = null;
      overlayEl = null;
      overlayStyleCache = null;
      barToggleBtn = null;
      gearMenuItem = null;
      gearMenuValueEl = null;
      embedMenuValueEl = null;
      settingsMenuEl = null;
      isCustomPanelOpen = false;
      savedMenuStyles = null;
      playerWidth = 0;
      playerHeight = 0;
      chatFrameWindow = null;
      lastSentChatActive = null;
    }

    function ensureOverlayElement(player) {
      if (overlayEl && overlayEl.isConnected && overlayEl.parentElement === player) {
        return overlayEl;
      }
      let existingOverlay = player.querySelector('#ytfc-overlay');
      if (existingOverlay && existingOverlay.tagName !== 'DIV') {
        existingOverlay.remove();
        existingOverlay = null;
      }
      if (!existingOverlay) {
        existingOverlay = el('div', { id: 'ytfc-overlay', 'aria-hidden': 'true' });
        player.appendChild(existingOverlay);
      }
      overlayEl = existingOverlay;
      overlayStyleCache = null;
      return overlayEl;
    }

    function attachToPlayer() {
      const player = document.getElementById('movie_player');
      if (!player) return false;

      injectStyles();

      if (playerEl !== player) {
        if (resizeObserver) {
          resizeObserver.disconnect();
          resizeObserver = null;
        }
        if (controlsObserver) {
          controlsObserver.disconnect();
          controlsObserver = null;
        }
        if (menuStateObserver) {
          menuStateObserver.disconnect();
          menuStateObserver = null;
        }
        isCustomPanelOpen = false;
        savedMenuStyles = null;
        overlayStyleCache = null;
        playerEl = player;

        ensureOverlayElement(player);

        playerWidth = Math.round(playerEl.clientWidth);
        playerHeight = Math.round(playerEl.clientHeight);
        applyOverlayStyles(true);

        resizeObserver = new ResizeObserver((entries) => {
          const entry = entries[entries.length - 1];
          if (!entry) return;
          const nextW = Math.round(entry.contentRect.width);
          const nextH = Math.round(entry.contentRect.height);
          if (nextW === playerWidth && nextH === playerHeight) return;
          playerWidth = nextW;
          playerHeight = nextH;
          applyOverlayStyles();
          if (isCustomPanelOpen) {
            syncSettingsPanelUI();
          }
        });
        resizeObserver.observe(playerEl);
      } else if (!overlayEl || !overlayEl.isConnected) {
        ensureOverlayElement(player);
        applyOverlayStyles(true);
      }

      const video = playerEl.querySelector('video.html5-main-video') || playerEl.querySelector('video');
      if (video) bindVideoEvents(video);
      if (isEmbed) {
        observeEmbedTitleLinks(playerEl);
        syncChatFrameState();
      }

      let controlBarReady = false;
      try {
        controlBarReady = ensureControlBarButton();
      } catch {
        // Isolate control bar injection from gear menu integration
      }
      try {
        ensureGearMenuIntegration();
      } catch {
        // Retry lazily when user opens gear menu
      }
      if (isEmbed) {
        try {
          ensureEmbedBottomSheetIntegration();
        } catch {
          // Retry lazily when user opens gear menu
        }
      }
      applyOverlayStyles();
      return Boolean(playerEl && videoEl && controlBarReady);
    }

    function startPlayerBootstrap() {
      stopBootstrapObserver();
      if (!isWatchLikePage()) {
        detachFromPlayer();
        return;
      }

      if (attachToPlayer()) {
        return;
      }

      // Bounded temporary observer only until #movie_player, <video>, and control bar mount
      let checkScheduled = false;
      bootstrapObserver = new MutationObserver(() => {
        if (checkScheduled) return;
        checkScheduled = true;
        requestAnimationFrame(() => {
          checkScheduled = false;
          if (!isWatchLikePage()) {
            detachFromPlayer();
            return;
          }
          if (attachToPlayer()) {
            stopBootstrapObserver();
          }
        });
      });

      const root = document.getElementById('page-manager') || document.body || document.documentElement;
      bootstrapObserver.observe(root, { childList: true, subtree: true });
      bootstrapTimeoutId = setTimeout(stopBootstrapObserver, 12000);
    }

    // -------------------------------------------------------------------------
    // Cross-Frame Message Receiver & Storage Sync
    // -------------------------------------------------------------------------

    function ensurePlayerAttached() {
      if (
        !playerEl ||
        !playerEl.isConnected ||
        !overlayEl ||
        !overlayEl.isConnected ||
        !videoEl ||
        !videoEl.isConnected
      ) {
        attachToPlayer();
      }
    }

    if (!isEmbed) {
      window.addEventListener('message', (event) => {
        if (event.origin !== window.location.origin) return;
        const data = event.data;
        if (!data || data[MSG_FLAG] !== true) return;

        if (event.source && event.source !== window) {
          if (chatFrameWindow !== event.source) {
            chatFrameWindow = event.source;
            lastSentChatActive = null;
          }
        }

        if (data.type === 'CHAT_FRAME_READY') {
          ensurePlayerAttached();
          syncChatFrameState(true);
          return;
        }

        if (data.type === 'CHAT_BATCH' && Array.isArray(data.payload)) {
          ensurePlayerAttached();
          enqueueComments(data.payload, false);
          return;
        }

        if (data.type === 'CHAT_MESSAGE' && data.payload) {
          ensurePlayerAttached();
          enqueueComments([data.payload], false);
        }
      });
    } else {
      window.addEventListener('pagehide', () => {
        detachFromPlayer();
      });
    }

    document.addEventListener('visibilitychange', () => {
      syncChatFrameState();
    });

    if (typeof GM_addValueChangeListener === 'function') {
      GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal, remote) => {
        if (!remote) return;
        const incoming = sanitizeSettings(newVal);
        persistedEnabled = incoming.enabled;
        if (isEmbed) {
          // Preserve this Multiview/embed window's independent ON/OFF toggle
          settings = Object.assign(incoming, { enabled: settings.enabled });
        } else {
          settings = incoming;
        }
        applyOverlayStyles();
        updateControlIndicators();
        if (!settings.enabled) {
          clearAllComments();
        } else {
          if (!settings.showSuperChat) {
            clearCommentsByKind(['superchat', 'supersticker']);
          }
          if (!settings.showMembership) {
            clearCommentsByKind(['membership']);
          }
        }
        syncChatFrameState();
        syncSettingsPanelUI();
      });
    }

    // Clear stale comments & re-scope observers on YouTube SPA navigation
    window.addEventListener('yt-navigate-finish', () => {
      clearAllComments();
      chatFrameWindow = null;
      lastSentChatActive = null;
      suppressUntil = performance.now() + 800;
      if (isWatchLikePage()) {
        startPlayerBootstrap();
        setTimeout(() => {
          if (isWatchLikePage()) {
            attachToPlayer();
            syncChatFrameState(true);
          }
        }, 250);
      } else {
        detachFromPlayer();
      }
    });

    // Lazily ensure gear menu item is injected & visible whenever user clicks the gear button
    document.addEventListener(
      'click',
      (e) => {
        const target = e.target;
        if (!target || typeof target.closest !== 'function') return;
        const clickedClassicGear = Boolean(target.closest('.ytp-settings-button'));
        const clickedEmbedGear = Boolean(isEmbed && target.closest('.player-settings-icon'));
        if (clickedClassicGear || clickedEmbedGear) {
          if (!playerEl || !playerEl.isConnected) {
            attachToPlayer();
          }
          const retry = () => {
            try {
              if (clickedClassicGear) {
                ensureGearMenuIntegration();
              }
              if (clickedEmbedGear) {
                ensureEmbedBottomSheetIntegration();
              }
            } catch {
              // ignore
            }
          };
          retry();
          setTimeout(retry, 50);
          setTimeout(retry, 180);
          setTimeout(retry, 350);
        }
      },
      true
    );

    if (isEmbed) {
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && isCustomPanelOpen && embedModalEl && !embedModalEl.hasAttribute('hidden')) {
          e.stopPropagation();
          closeEmbedSettingsModal();
        }
      });
    }

    // Activate only on watch/live pages (0 observers on Home / Search / Shorts / Feeds)
    if (isWatchLikePage()) {
      startPlayerBootstrap();
    }
  }

  // ---------------------------------------------------------------------------
  // Entrypoint Routing
  // ---------------------------------------------------------------------------

  const path = window.location.pathname;
  if (path.startsWith('/live_chat')) {
    initChatFrame();
  } else if (window.self === window.top && window.location.hostname === 'www.youtube.com') {
    initPlayerFrame({ isEmbed: false });
  } else if (path.startsWith('/embed/') && isEmbeddedInHolodex()) {
    initPlayerFrame({ isEmbed: true });
  }
})();
