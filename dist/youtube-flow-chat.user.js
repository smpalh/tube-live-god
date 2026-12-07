// ==UserScript==
// @name         YouTube Live God (Lightweight Engine + Flow Chat)
// @name:ja      YouTube Live 軽量化＋フローチャット統合版
// @namespace    https://github.com/youtube-flow-chat
// @version      3.0.0
// @description  Unified YouTube Live performance optimizer (virtual-scroll lightweight chat, rAF timer tamer, resource lock unholder, render/memory optimization) and Niconico-style flowing chat with Holodex embed support.
// @description:ja YouTube Live の軽量化（バーチャルスクロール独自チャット・rAF タイマー統合・リソースロック解除・描画/メモリ最適化）とニコニコ風コメント流しを1本に統合します。Holodex 埋め込み対応。
// @author       youtube-flow-chat
// @match        https://www.youtube.com/*
// @match        https://*.youtube.com/live_chat*
// @match        https://www.youtube-nocookie.com/embed/*
// @connect      www.youtube.com
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_xmlhttpRequest
// @run-at       document-start
// ==/UserScript==
(function() {
	// src/shared/constants.js
	var STORAGE_KEY = "ytfc_settings_v1";
	var MSG_FLAG = "__ytFlowChat";
	var MAX_WIDTH_CACHE = 4e3;
	var DEFAULT_ACCENT_MEMBERSHIP = "#0f9d58";
	var FONT_PRESETS = [
		{
			id: "gothic",
			label: "システム標準ゴシック",
			value: "system-ui, \"Yu Gothic UI\", \"Hiragino Kaku Gothic ProN\", \"Meiryo\", sans-serif"
		},
		{
			id: "meiryo",
			label: "メイリオ",
			value: "\"Meiryo\", \"Yu Gothic UI\", sans-serif"
		},
		{
			id: "yugothic",
			label: "游ゴシック",
			value: "\"Yu Gothic\", \"YuGothic\", \"Hiragino Kaku Gothic ProN\", sans-serif"
		},
		{
			id: "noto",
			label: "Noto Sans JP",
			value: "\"Noto Sans JP\", \"Yu Gothic UI\", sans-serif"
		},
		{
			id: "mspgothic",
			label: "MS Pゴシック",
			value: "\"MS PGothic\", \"Hiragino Kaku Gothic ProN\", sans-serif"
		},
		{
			id: "mincho",
			label: "明朝体",
			value: "\"Yu Mincho\", \"YuMincho\", \"Hiragino Mincho ProN\", serif"
		},
		{
			id: "rounded",
			label: "丸ゴシック",
			value: "\"Hiragino Maru Gothic ProN\", \"Rounded Mplus 1c\", \"BIZ UDGothic\", sans-serif"
		},
		{
			id: "mono",
			label: "等幅フォント",
			value: "\"BIZ UDGothic\", \"Consolas\", \"SFMono-Regular\", monospace"
		}
	];
	var COLOR_PRESETS = [
		{
			label: "白",
			value: "#ffffff"
		},
		{
			label: "黄",
			value: "#fff176"
		},
		{
			label: "水色",
			value: "#80deea"
		},
		{
			label: "薄緑",
			value: "#a5d6a7"
		},
		{
			label: "ピンク",
			value: "#f48fb1"
		},
		{
			label: "橙",
			value: "#ffcc80"
		},
		{
			label: "赤",
			value: "#ff8a80"
		},
		{
			label: "金",
			value: "#ffd54f"
		}
	];
	var AREA_PRESETS = [
		{
			label: "100%（全画面）",
			value: 100
		},
		{
			label: "75%（上部 3/4）",
			value: 75
		},
		{
			label: "50%（上半分）",
			value: 50
		},
		{
			label: "35%（上部 1/3）",
			value: 35
		}
	];
	var DEFAULT_SETTINGS = Object.freeze({
		enabled: true,
		showSuperChat: true,
		showMembership: true,
		fontPreset: "gothic",
		customFont: "",
		sizeMode: "auto",
		fontSize: 34,
		textColor: "#ffffff",
		shadowSize: 2,
		opacity: .9,
		standardEmojiOpacity: .9,
		customEmojiOpacity: .9,
		duration: 6,
		displayArea: 100,
		optVirtualChat: true,
		optCpuTamer: true,
		optResourceLocks: true,
		optRenderLite: true,
		optDisableTicker: true,
		optHideChatAvatars: false,
		chatFontPreset: "gothic",
		chatCustomFont: "",
		chatAvatarSize: 24,
		chatTwoLine: false,
		chatShowTime: false,
		chatShowAuthor: true,
		chatTimeFontSize: 11,
		chatAuthorFontSize: 13,
		chatMessageFontSize: 13,
		chatRowPaddingY: 3,
		chatRowPaddingX: 10,
		chatAvatarGap: 6,
		chatLineHeight: 1.25
	});
	// src/shared/utils.js
	function clamp(val, min, max) {
		return Math.min(max, Math.max(min, val));
	}
	function isHolodexOriginUrl(raw) {
		if (!raw || typeof raw !== "string") return false;
		try {
			const host = new URL(raw).hostname.toLowerCase();
			return host === "holodex.net" || host.endsWith(".holodex.net");
		} catch {
			return false;
		}
	}
	function isEmbeddedInHolodex() {
		if (window.self === window.top) return false;
		try {
			const params = new URLSearchParams(window.location.search);
			if (isHolodexOriginUrl(params.get("origin")) || isHolodexOriginUrl(params.get("widget_referrer"))) return true;
		} catch {}
		if (isHolodexOriginUrl(document.referrer)) return true;
		try {
			const ancestors = window.location.ancestorOrigins;
			if (ancestors) {
				for (let i = 0; i < ancestors.length; i++) if (isHolodexOriginUrl(ancestors[i])) return true;
			}
		} catch {}
		return false;
	}
	function normalizeRuns(runs) {
		const merged = [];
		for (let i = 0; i < runs.length; i++) {
			const r = runs[i];
			if (!r) continue;
			if (r.t === "text") {
				if (!r.v) continue;
				if (merged.length > 0 && merged[merged.length - 1].t === "text") merged[merged.length - 1].v += r.v;
				else merged.push({
					t: "text",
					v: r.v
				});
			} else merged.push(r);
		}
		if (merged.length > 0 && merged[0].t === "text") {
			merged[0].v = merged[0].v.replace(/^\s+/, "");
			if (!merged[0].v) merged.shift();
		}
		if (merged.length > 0 && merged[merged.length - 1].t === "text") {
			merged[merged.length - 1].v = merged[merged.length - 1].v.replace(/\s+$/, "");
			if (!merged[merged.length - 1].v) merged.pop();
		}
		return merged;
	}
	function hasVisibleRuns(runs) {
		return Array.isArray(runs) && runs.some((r) => r.t === "emoji" && r.src || r.t === "text" && r.v.trim().length > 0);
	}
	function normalizeHttpsUrl(url) {
		if (!url || typeof url !== "string") return "";
		return url.startsWith("//") ? `https:${url}` : url;
	}
	function extractVideoIdFromUrl(raw) {
		if (!raw || typeof raw !== "string") return "";
		const baseOrigin = typeof window !== "undefined" && window.location ? window.location.origin : "https://www.youtube.com";
		try {
			const u = new URL(raw, baseOrigin);
			const v = u.searchParams.get("v");
			if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;
			const m = u.pathname.match(/^\/(?:embed|live|shorts)\/([A-Za-z0-9_-]{11})(?:$|[/?#])/);
			if (m) return m[1];
			if (u.hostname === "youtu.be") {
				const ym = u.pathname.match(/^\/([A-Za-z0-9_-]{11})(?:$|[/?#])/);
				if (ym) return ym[1];
			}
		} catch {
			const m = raw.match(/(?:[?&]v=|\/embed\/|\/live\/)([A-Za-z0-9_-]{11})/);
			if (m) return m[1];
		}
		return "";
	}
	function extractJsonObjectAfter(text, marker) {
		if (!text || !marker) return null;
		const idx = text.indexOf(marker);
		if (idx === -1) return null;
		const start = text.indexOf("{", idx + marker.length);
		if (start === -1) return null;
		let depth = 0;
		let inString = false;
		let escaped = false;
		for (let i = start; i < text.length; i++) {
			const ch = text[i];
			if (inString) {
				if (escaped) escaped = false;
				else if (ch === "\\") escaped = true;
				else if (ch === "\"") inString = false;
				continue;
			}
			if (ch === "\"") inString = true;
			else if (ch === "{") depth++;
			else if (ch === "}") {
				depth--;
				if (depth === 0) try {
					return JSON.parse(text.slice(start, i + 1));
				} catch {
					return null;
				}
			}
		}
		return null;
	}
	// src/shared/settings.js
	function sanitizeSettings(raw) {
		const s = Object.assign({}, DEFAULT_SETTINGS, raw && typeof raw === "object" ? raw : {});
		s.enabled = Boolean(s.enabled);
		s.showSuperChat = Boolean(s.showSuperChat);
		s.showMembership = Boolean(s.showMembership);
		if (!FONT_PRESETS.some((p) => p.id === s.fontPreset)) s.fontPreset = DEFAULT_SETTINGS.fontPreset;
		s.customFont = typeof s.customFont === "string" ? s.customFont.slice(0, 120) : "";
		s.sizeMode = s.sizeMode === "fixed" ? "fixed" : "auto";
		s.fontSize = clamp(Number(s.fontSize) || DEFAULT_SETTINGS.fontSize, 16, 72);
		s.textColor = /^#[0-9a-fA-F]{6}$/.test(s.textColor) ? s.textColor : DEFAULT_SETTINGS.textColor;
		s.shadowSize = clamp(Number.isFinite(Number(s.shadowSize)) ? Number(s.shadowSize) : DEFAULT_SETTINGS.shadowSize, 0, 6);
		s.opacity = clamp(Number(s.opacity) || DEFAULT_SETTINGS.opacity, .1, 1);
		s.standardEmojiOpacity = clamp(Number.isFinite(Number(s.standardEmojiOpacity)) ? Number(s.standardEmojiOpacity) : DEFAULT_SETTINGS.standardEmojiOpacity, 0, 1);
		s.customEmojiOpacity = clamp(Number.isFinite(Number(s.customEmojiOpacity)) ? Number(s.customEmojiOpacity) : DEFAULT_SETTINGS.customEmojiOpacity, 0, 1);
		s.duration = clamp(Number(s.duration) || DEFAULT_SETTINGS.duration, 3, 12);
		s.displayArea = clamp(Number(s.displayArea) || DEFAULT_SETTINGS.displayArea, 25, 100);
		s.optVirtualChat = Boolean(s.optVirtualChat);
		s.optCpuTamer = Boolean(s.optCpuTamer);
		s.optResourceLocks = Boolean(s.optResourceLocks);
		s.optRenderLite = Boolean(s.optRenderLite);
		s.optDisableTicker = Boolean(s.optDisableTicker);
		s.optHideChatAvatars = Boolean(s.optHideChatAvatars);
		if (!FONT_PRESETS.some((p) => p.id === s.chatFontPreset)) s.chatFontPreset = DEFAULT_SETTINGS.chatFontPreset;
		s.chatCustomFont = typeof s.chatCustomFont === "string" ? s.chatCustomFont.slice(0, 120) : "";
		s.chatAvatarSize = clamp(Number(s.chatAvatarSize) || DEFAULT_SETTINGS.chatAvatarSize, 14, 40);
		s.chatTwoLine = Boolean(s.chatTwoLine);
		s.chatShowTime = Boolean(s.chatShowTime);
		s.chatShowAuthor = Boolean(s.chatShowAuthor);
		s.chatTimeFontSize = clamp(Number(s.chatTimeFontSize) || DEFAULT_SETTINGS.chatTimeFontSize, 9, 20);
		s.chatAuthorFontSize = clamp(Number(s.chatAuthorFontSize) || DEFAULT_SETTINGS.chatAuthorFontSize, 10, 24);
		s.chatMessageFontSize = clamp(Number(s.chatMessageFontSize) || DEFAULT_SETTINGS.chatMessageFontSize, 10, 28);
		s.chatRowPaddingY = clamp(Number.isFinite(Number(s.chatRowPaddingY)) ? Number(s.chatRowPaddingY) : DEFAULT_SETTINGS.chatRowPaddingY, 0, 10);
		s.chatRowPaddingX = clamp(Number.isFinite(Number(s.chatRowPaddingX)) ? Number(s.chatRowPaddingX) : DEFAULT_SETTINGS.chatRowPaddingX, 4, 20);
		s.chatAvatarGap = clamp(Number.isFinite(Number(s.chatAvatarGap)) ? Number(s.chatAvatarGap) : DEFAULT_SETTINGS.chatAvatarGap, 2, 14);
		s.chatLineHeight = clamp(Number.isFinite(Number(s.chatLineHeight)) ? Number(s.chatLineHeight) : DEFAULT_SETTINGS.chatLineHeight, 1.05, 1.6);
		return s;
	}
	function loadSettings() {
		try {
			return sanitizeSettings(typeof GM_getValue === "function" ? GM_getValue(STORAGE_KEY, null) : null);
		} catch {
			return sanitizeSettings(null);
		}
	}
	function saveSettings(settings) {
		try {
			if (typeof GM_setValue === "function") GM_setValue(STORAGE_KEY, settings);
		} catch {}
	}
	function computeFontFamily(settings) {
		const preset = FONT_PRESETS.find((p) => p.id === settings.fontPreset) || FONT_PRESETS[0];
		const custom = settings.customFont.trim();
		if (!custom) return preset.value;
		const cleaned = custom.replace(/["';{}<>]/g, "").trim();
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
		if (s <= .05) return "none";
		const outlineColor = "rgba(0, 0, 0, 0.92)";
		const dropColor = "rgba(0, 0, 0, 0.82)";
		const r = (s * .72).toFixed(2);
		const dropOffset = (s * .75).toFixed(2);
		const dropBlur = (s * .85).toFixed(2);
		return [
			`${r}px 0 0 ${outlineColor}`,
			`-${r}px 0 0 ${outlineColor}`,
			`0 ${r}px 0 ${outlineColor}`,
			`0 -${r}px 0 ${outlineColor}`,
			`${dropOffset}px ${dropOffset}px ${dropBlur}px ${dropColor}`
		].join(", ");
	}
	// src/chat/dom-parser.js
	function extractRuns(root) {
		const runs = [];
		if (!root) return runs;
		const walk = (node) => {
			if (!node) return;
			if (node.nodeType === Node.TEXT_NODE) {
				const text = node.textContent;
				if (text) runs.push({
					t: "text",
					v: text
				});
				return;
			}
			if (node.nodeType !== Node.ELEMENT_NODE) return;
			const tag = node.tagName;
			if (tag === "BST-TOOLTIP" || node.classList?.contains("bst-tooltip")) return;
			if (tag === "IMG") {
				const src = node.getAttribute("src") || node.src || "";
				const alt = node.getAttribute("alt") || "";
				if (src) {
					const customAttr = node.getAttribute("is-custom-emoji");
					const isCustom = customAttr === "true" || customAttr !== "false" && /yt3\.(ggpht|googleusercontent)\.com/i.test(src);
					runs.push({
						t: "emoji",
						src,
						alt,
						isCustom
					});
				} else if (alt) runs.push({
					t: "text",
					v: alt
				});
				return;
			}
			if (tag === "BR") {
				runs.push({
					t: "text",
					v: " "
				});
				return;
			}
			for (const child of node.childNodes) walk(child);
		};
		walk(root);
		return normalizeRuns(runs);
	}
	function extractCssUrl(val) {
		if (!val) return "";
		const m = val.match(/url\(\s*["']?([^"')]+)["']?\s*\)/i);
		return m ? m[1] : "";
	}
	function getCssVar(node, prop) {
		if (!node) return "";
		const inline = node.style ? node.style.getPropertyValue(prop).trim() : "";
		if (inline) return inline;
		try {
			return window.getComputedStyle(node).getPropertyValue(prop).trim();
		} catch {
			return "";
		}
	}
	function parseBoostEntry(entry, { isSeenId, rememberId }) {
		if (!entry || entry.nodeType !== Node.ELEMENT_NODE) return null;
		if (!entry.classList.contains("bst-message-entry")) return null;
		if (entry.classList.contains("bst-viewer-engagement-message")) return null;
		if (entry.classList.contains("bst-profile-card")) return null;
		const uid = entry.getAttribute("message-uid") || "";
		const msgId = entry.getAttribute("message-id") || "";
		const dedupeKey = uid || msgId ? `bst:${msgId || uid}` : "";
		if (isSeenId(dedupeKey)) return null;
		if (entry.classList.contains("bst-paid-message")) {
			const amount = entry.querySelector(".bst-paid-amount")?.textContent?.trim() || "";
			const runs = extractRuns(entry.querySelector(".bst-message-body"));
			const accentColor = getCssVar(entry, "--yt-live-chat-paid-message-primary-color") || getCssVar(entry, "--yt-live-chat-paid-message-secondary-color") || "#1e88e5";
			if (!amount && !hasVisibleRuns(runs)) return null;
			if (dedupeKey) rememberId(dedupeKey);
			return {
				id: msgId || uid || void 0,
				kind: "superchat",
				amount,
				accentColor,
				runs
			};
		}
		if (entry.classList.contains("bst-paid-sticker")) {
			const amount = entry.querySelector(".bst-paid-amount")?.textContent?.trim() || "";
			const stickerUrl = extractCssUrl(getCssVar(entry.querySelector(".bst-message-entry-highlight"), "--bst-paid-sticker-bg"));
			const accentColor = getCssVar(entry, "--yt-live-chat-paid-sticker-background-color") || getCssVar(entry, "--yt-live-chat-paid-sticker-chip-background-color") || "#1e88e5";
			if (!amount && !stickerUrl) return null;
			if (dedupeKey) rememberId(dedupeKey);
			return {
				id: msgId || uid || void 0,
				kind: "supersticker",
				amount,
				stickerUrl,
				accentColor,
				runs: []
			};
		}
		if (entry.classList.contains("bst-membership-message")) {
			const headerText = entry.querySelector(".bst-message-entry-header .bst-message-body")?.textContent?.trim() || "";
			const runs = extractRuns(entry.querySelector(".bst-message-entry-body .bst-message-body"));
			if (!headerText && !hasVisibleRuns(runs)) return null;
			if (dedupeKey) rememberId(dedupeKey);
			return {
				id: msgId || uid || void 0,
				kind: "membership",
				badgeText: headerText || "メンバーシップ",
				accentColor: DEFAULT_ACCENT_MEMBERSHIP,
				runs
			};
		}
		if (entry.classList.contains("bst-sponsorship-purchase") || entry.classList.contains("bst-gift-message")) {
			const runs = extractRuns(entry.querySelector(".bst-message-body"));
			if (!hasVisibleRuns(runs)) return null;
			if (dedupeKey) rememberId(dedupeKey);
			return {
				id: msgId || uid || void 0,
				kind: "membership",
				badgeText: entry.classList.contains("bst-sponsorship-purchase") ? "ギフト" : "メンバー",
				accentColor: DEFAULT_ACCENT_MEMBERSHIP,
				runs
			};
		}
		const runs = extractRuns(entry.querySelector(".bst-message-body"));
		if (!hasVisibleRuns(runs)) return null;
		if (dedupeKey) rememberId(dedupeKey);
		return {
			id: msgId || uid || void 0,
			kind: "normal",
			runs
		};
	}
	function parseStandardEntry(node, { isSeenId, rememberId }) {
		if (!node || node.nodeType !== Node.ELEMENT_NODE) return null;
		const tag = node.tagName;
		const msgId = node.getAttribute("id") || "";
		const dedupeKey = msgId ? `std:${msgId}` : "";
		if (tag === "YT-LIVE-CHAT-TEXT-MESSAGE-RENDERER") {
			if (isSeenId(dedupeKey)) return null;
			const runs = extractRuns(node.querySelector("#message"));
			if (!hasVisibleRuns(runs)) return null;
			if (dedupeKey) rememberId(dedupeKey);
			return {
				id: msgId || void 0,
				kind: "normal",
				runs
			};
		}
		if (tag === "YT-LIVE-CHAT-PAID-MESSAGE-RENDERER") {
			if (isSeenId(dedupeKey)) return null;
			const amount = node.querySelector("#purchase-amount")?.textContent?.trim() || "";
			const runs = extractRuns(node.querySelector("#message"));
			const accentColor = getCssVar(node, "--yt-live-chat-paid-message-primary-color") || getCssVar(node, "--yt-live-chat-paid-message-secondary-color") || "#1e88e5";
			if (!amount && !hasVisibleRuns(runs)) return null;
			if (dedupeKey) rememberId(dedupeKey);
			return {
				id: msgId || void 0,
				kind: "superchat",
				amount,
				accentColor,
				runs
			};
		}
		if (tag === "YT-LIVE-CHAT-PAID-STICKER-RENDERER") {
			if (isSeenId(dedupeKey)) return null;
			const amount = node.querySelector("#purchase-amount-chip")?.textContent?.trim() || "";
			const stickerImg = node.querySelector("#sticker img");
			const stickerUrl = stickerImg ? stickerImg.getAttribute("src") || stickerImg.src || "" : "";
			const accentColor = getCssVar(node, "--yt-live-chat-paid-sticker-background-color") || getCssVar(node, "--yt-live-chat-paid-sticker-chip-background-color") || "#1e88e5";
			if (!amount && !stickerUrl) return null;
			if (dedupeKey) rememberId(dedupeKey);
			return {
				id: msgId || void 0,
				kind: "supersticker",
				amount,
				stickerUrl,
				accentColor,
				runs: []
			};
		}
		if (tag === "YT-LIVE-CHAT-MEMBERSHIP-ITEM-RENDERER") {
			if (isSeenId(dedupeKey)) return null;
			const headerPrimary = node.querySelector("#header-primary-text")?.textContent?.trim() || "";
			const headerSub = node.querySelector("#header-subtext")?.textContent?.trim() || "";
			const runs = extractRuns(node.querySelector("#message"));
			const badgeText = headerPrimary || headerSub || "メンバーシップ";
			if (!headerPrimary && !headerSub && !hasVisibleRuns(runs)) return null;
			if (dedupeKey) rememberId(dedupeKey);
			return {
				id: msgId || void 0,
				kind: "membership",
				badgeText,
				accentColor: DEFAULT_ACCENT_MEMBERSHIP,
				runs
			};
		}
		if (tag === "YTD-SPONSORSHIPS-LIVE-CHAT-GIFT-PURCHASE-ANNOUNCEMENT-RENDERER" || tag === "YTD-SPONSORSHIPS-LIVE-CHAT-GIFT-REDEMPTION-ANNOUNCEMENT-RENDERER") {
			if (isSeenId(dedupeKey)) return null;
			const runs = extractRuns(node.querySelector("#primary-text") || node.querySelector("#message"));
			if (!hasVisibleRuns(runs)) return null;
			if (dedupeKey) rememberId(dedupeKey);
			return {
				id: msgId || void 0,
				kind: "membership",
				badgeText: tag.includes("PURCHASE") ? "ギフト" : "メンバー",
				accentColor: DEFAULT_ACCENT_MEMBERSHIP,
				runs
			};
		}
		return null;
	}
	// src/optimizer/page-env.js
	/**
	* Returns the page's main-world window (`unsafeWindow` in Tampermonkey/Violentmonkey,
	* falling back to `window` in page-context or test environments).
	*/
	function getPageWindow() {
		if (typeof unsafeWindow !== "undefined" && unsafeWindow) return unsafeWindow;
		return typeof window !== "undefined" ? window : globalThis;
	}
	var pageWin = getPageWindow();
	var nativeSetTimeout = pageWin.setTimeout.bind(pageWin);
	var nativeClearTimeout = pageWin.clearTimeout.bind(pageWin);
	var nativeSetInterval = pageWin.setInterval.bind(pageWin);
	var nativeClearInterval = pageWin.clearInterval.bind(pageWin);
	var nativeRAF = typeof pageWin.requestAnimationFrame === "function" ? pageWin.requestAnimationFrame.bind(pageWin) : (cb) => nativeSetTimeout(() => cb(Date.now()), 16);
	var nativeCancelRAF = typeof pageWin.cancelAnimationFrame === "function" ? pageWin.cancelAnimationFrame.bind(pageWin) : (id) => nativeClearTimeout(id);
	typeof pageWin.fetch === "function" && pageWin.fetch.bind(pageWin);
	// src/styles/virtual-chat.css?raw
	var virtual_chat_default = "/* ---------------------------------------------------------------------------\n * Virtual-Scroll Lightweight Live Chat Styles (/live_chat & /live_chat_replay)\n * --------------------------------------------------------------------------- */\n\n/* Hide YouTube's heavy Polymer item list while keeping header, ticker, polls & input intact */\nhtml.ytvc-active yt-live-chat-item-list-renderer {\n  display: none !important;\n}\n@supports (content-visibility: hidden) {\n  html.ytvc-active yt-live-chat-item-list-renderer {\n    content-visibility: hidden !important;\n  }\n}\n\nhtml.ytvc-active #item-list {\n  position: relative !important;\n  display: flex !important;\n  flex-direction: column !important;\n  flex: 1 1 auto !important;\n  min-height: 0 !important;\n  overflow: hidden !important;\n}\n\n/* Virtual Chat Root & Scroll Viewport */\n#ytvc-root {\n  --ytvc-bg: var(--yt-live-chat-background-color, #ffffff);\n  --ytvc-fg: var(--yt-live-chat-primary-text-color, #0f0f0f);\n  --ytvc-muted: var(--yt-live-chat-secondary-text-color, #606060);\n  --ytvc-hover: rgba(0, 0, 0, 0.04);\n  --ytvc-owner-bg: #ffd600;\n  --ytvc-owner-fg: #111111;\n  --ytvc-mod-fg: #5e84f1;\n  --ytvc-member-fg: #107516;\n  --ytvc-deleted-fg: rgba(96, 96, 96, 0.7);\n  --ytvc-btn-bg: rgba(15, 15, 15, 0.88);\n  --ytvc-btn-fg: #ffffff;\n  --ytvc-font-family: 'Roboto', 'YouTube Noto', Arial, 'Yu Gothic UI', sans-serif;\n  --ytvc-avatar-size: 24px;\n  --ytvc-time-size: 11px;\n  --ytvc-author-size: 13px;\n  --ytvc-msg-size: 13px;\n  --ytvc-row-py: 3px;\n  --ytvc-row-px: 10px;\n  --ytvc-avatar-gap: 6px;\n  --ytvc-line-height: 1.25;\n\n  position: relative;\n  z-index: 2;\n  flex: 1 1 auto;\n  width: 100%;\n  height: 100%;\n  min-height: 0;\n  overflow: hidden;\n  background: var(--ytvc-bg);\n  color: var(--ytvc-fg);\n  font-family: var(--ytvc-font-family);\n  font-size: var(--ytvc-msg-size);\n  line-height: var(--ytvc-line-height);\n  contain: strict;\n  box-sizing: border-box;\n}\n\nhtml[dark] #ytvc-root {\n  --ytvc-bg: var(--yt-live-chat-background-color, #0f0f0f);\n  --ytvc-fg: var(--yt-live-chat-primary-text-color, #f1f1f1);\n  --ytvc-muted: var(--yt-live-chat-secondary-text-color, rgba(255, 255, 255, 0.7));\n  --ytvc-hover: rgba(255, 255, 255, 0.05);\n  --ytvc-mod-fg: #5e84f1;\n  --ytvc-member-fg: #2ba640;\n  --ytvc-deleted-fg: rgba(255, 255, 255, 0.45);\n  --ytvc-btn-bg: rgba(62, 166, 255, 0.92);\n  --ytvc-btn-fg: #0f0f0f;\n}\n\n.ytvc-viewport {\n  position: absolute;\n  inset: 0;\n  overflow-y: auto;\n  overflow-x: hidden;\n  overscroll-behavior: contain;\n  overflow-anchor: none;\n  scrollbar-width: thin;\n  scrollbar-color: rgba(144, 144, 144, 0.4) transparent;\n}\n.ytvc-viewport::-webkit-scrollbar {\n  width: 8px;\n}\n.ytvc-viewport::-webkit-scrollbar-thumb {\n  background: rgba(144, 144, 144, 0.35);\n  border-radius: 4px;\n}\n\n.ytvc-spacer {\n  position: relative;\n  width: 100%;\n  min-height: 100%;\n}\n\n/* Individual Virtualized Row (absolutely positioned via translate3d for zero reflow) */\n.ytvc-row {\n  position: absolute;\n  top: 0;\n  left: 0;\n  right: 0;\n  padding: var(--ytvc-row-py) var(--ytvc-row-px);\n  box-sizing: border-box;\n  contain: layout style;\n  word-wrap: break-word;\n  overflow-wrap: anywhere;\n}\n.ytvc-row:hover {\n  background: var(--ytvc-hover);\n}\n\n/* Normal text message layout */\n.ytvc-normal {\n  display: flex;\n  align-items: flex-start;\n  gap: var(--ytvc-avatar-gap);\n}\n#ytvc-root.ytvc-two-line .ytvc-normal {\n  align-items: center;\n}\n.ytvc-avatar {\n  width: var(--ytvc-avatar-size);\n  height: var(--ytvc-avatar-size);\n  border-radius: 50%;\n  flex: 0 0 var(--ytvc-avatar-size);\n  object-fit: cover;\n  margin-top: 1px;\n  background: rgba(128, 128, 128, 0.2);\n}\n#ytvc-root.ytvc-two-line .ytvc-avatar {\n  margin-top: 0;\n}\n#ytvc-root.ytvc-hide-avatars .ytvc-avatar {\n  display: none;\n}\n\n.ytvc-content {\n  flex: 1 1 auto;\n  min-width: 0;\n}\n\n.ytvc-meta {\n  display: inline;\n}\n#ytvc-root.ytvc-two-line .ytvc-meta {\n  display: block;\n  line-height: 1.15;\n  margin-bottom: 1px;\n}\n#ytvc-root.ytvc-two-line .ytvc-msg {\n  display: block;\n}\n\n.ytvc-time {\n  font-size: var(--ytvc-time-size);\n  color: var(--ytvc-muted);\n  margin-right: 4px;\n  font-variant-numeric: tabular-nums;\n}\n#ytvc-root.ytvc-hide-time .ytvc-time {\n  display: none;\n}\n\n.ytvc-author {\n  font-size: var(--ytvc-author-size);\n  font-weight: 500;\n  color: var(--ytvc-muted);\n  margin-right: 5px;\n}\n#ytvc-root.ytvc-hide-author .ytvc-author,\n#ytvc-root.ytvc-hide-author .ytvc-badge-icon,\n#ytvc-root.ytvc-hide-author .ytvc-badge-tag,\n#ytvc-root.ytvc-hide-author .ytvc-card-author {\n  display: none;\n}\n#ytvc-root.ytvc-hide-time.ytvc-hide-author .ytvc-meta {\n  display: none;\n}\n.ytvc-author-owner {\n  background: var(--ytvc-owner-bg);\n  color: var(--ytvc-owner-fg);\n  padding: 1px 5px;\n  border-radius: 3px;\n  font-weight: 700;\n}\n.ytvc-author-moderator {\n  color: var(--ytvc-mod-fg);\n  font-weight: 600;\n}\n.ytvc-author-member {\n  color: var(--ytvc-member-fg);\n  font-weight: 600;\n}\n\n.ytvc-badge-icon {\n  display: inline-block;\n  width: calc(var(--ytvc-author-size) * 1.08);\n  height: calc(var(--ytvc-author-size) * 1.08);\n  vertical-align: -2px;\n  margin-right: 4px;\n  object-fit: contain;\n}\n.ytvc-badge-tag {\n  display: inline-block;\n  font-size: calc(var(--ytvc-author-size) * 0.78);\n  font-weight: 700;\n  line-height: 1.2;\n  padding: 1px 4px;\n  border-radius: 3px;\n  margin-right: 4px;\n  vertical-align: 1px;\n  background: rgba(94, 132, 241, 0.18);\n  color: var(--ytvc-mod-fg);\n}\n\n.ytvc-msg {\n  font-size: var(--ytvc-msg-size);\n  color: var(--ytvc-fg);\n}\n.ytvc-deleted {\n  font-size: var(--ytvc-msg-size);\n  color: var(--ytvc-deleted-fg);\n  font-style: italic;\n}\n\n.ytvc-emoji {\n  width: calc(var(--ytvc-msg-size) * 1.48);\n  height: calc(var(--ytvc-msg-size) * 1.48);\n  vertical-align: -0.22em;\n  margin: 0 1px;\n  object-fit: contain;\n  display: inline-block;\n}\n\n/* Super Chat / Super Sticker / Membership Cards (compact & zero-shadow for minimal paint cost) */\n.ytvc-card {\n  border-radius: 4px;\n  overflow: hidden;\n  contain: layout style paint;\n}\n.ytvc-card .ytvc-avatar {\n  width: calc(var(--ytvc-avatar-size) * 0.85);\n  height: calc(var(--ytvc-avatar-size) * 0.85);\n  flex: 0 0 calc(var(--ytvc-avatar-size) * 0.85);\n  margin-top: 0;\n}\n.ytvc-card-header {\n  display: flex;\n  align-items: center;\n  gap: var(--ytvc-avatar-gap);\n  padding: 3px 8px;\n  font-weight: 600;\n  line-height: 1.2;\n}\n.ytvc-card-meta {\n  display: flex;\n  flex-direction: row;\n  align-items: baseline;\n  gap: 6px;\n  min-width: 0;\n  flex: 1 1 auto;\n}\n.ytvc-card-author {\n  font-size: var(--ytvc-author-size);\n  opacity: 0.92;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  min-width: 0;\n}\n.ytvc-card-amount {\n  font-size: var(--ytvc-msg-size);\n  font-weight: 700;\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n.ytvc-card-body {\n  padding: 3px 8px 4px;\n  font-size: var(--ytvc-msg-size);\n  line-height: var(--ytvc-line-height);\n}\n.ytvc-sticker-img {\n  width: 30px;\n  height: 30px;\n  object-fit: contain;\n  flex-shrink: 0;\n}\n\n/* Floating Jump-to-Bottom Pill Button */\n.ytvc-scroll-btn {\n  position: absolute;\n  left: 50%;\n  bottom: 12px;\n  transform: translateX(-50%);\n  z-index: 10;\n  border: none;\n  border-radius: 999px;\n  padding: 6px 14px;\n  background: var(--ytvc-btn-bg);\n  color: var(--ytvc-btn-fg);\n  font-family: inherit;\n  font-size: 12px;\n  font-weight: 600;\n  cursor: pointer;\n  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n}\n.ytvc-scroll-btn[hidden] {\n  display: none !important;\n}\n.ytvc-scroll-btn:hover {\n  filter: brightness(1.08);\n}\n";
	// src/chat/virtual-chat.js
	var VIRTUAL_CHAT_STYLE_ID = "ytvc-styles";
	var OVERSCAN_PX = 240;
	var BOTTOM_CLAMP_TOLERANCE_PX = 3;
	var REENGAGE_BOTTOM_THRESHOLD_PX = 10;
	var RESIZE_SCROLL_GRACE_MS = 300;
	var FLOOD_THROTTLE_THRESHOLD = 18;
	var FLOOD_BATCH_MS = 64;
	var MAX_REPLAY_QUEUE = 4e3;
	function createVirtualScrollModel({ maxHistory = 400, overscanPx = OVERSCAN_PX } = {}) {
		let nextUid = 1;
		const items = [];
		const idToUid = /* @__PURE__ */ new Map();
		let offsets = [0];
		let dirtyOffsetFrom = 0;
		function ensureOffsets() {
			if (dirtyOffsetFrom > items.length) return;
			if (offsets.length !== items.length + 1) offsets.length = items.length + 1;
			if (dirtyOffsetFrom === 0) offsets[0] = 0;
			for (let i = dirtyOffsetFrom; i < items.length; i++) offsets[i + 1] = offsets[i] + items[i].estHeight;
			dirtyOffsetFrom = items.length + 1;
		}
		function appendItems(newItems) {
			if (!Array.isArray(newItems) || newItems.length === 0) return {
				added: [],
				evictedHeight: 0
			};
			const added = [];
			const appendStartIdx = items.length;
			for (let i = 0; i < newItems.length; i++) {
				const raw = newItems[i];
				if (!raw) continue;
				if (raw.id && idToUid.has(raw.id)) continue;
				const uid = nextUid++;
				const entry = Object.assign({}, raw, {
					uid,
					estHeight: Number.isFinite(raw.estHeight) && raw.estHeight > 12 ? raw.estHeight : 32,
					measured: false,
					deleted: Boolean(raw.deleted)
				});
				items.push(entry);
				if (entry.id) idToUid.set(entry.id, uid);
				added.push(entry);
			}
			if (added.length === 0) return {
				added,
				evictedHeight: 0
			};
			if (dirtyOffsetFrom > appendStartIdx) dirtyOffsetFrom = appendStartIdx;
			let evictedHeight = 0;
			if (items.length > maxHistory) {
				const overflow = items.length - maxHistory;
				for (let i = 0; i < overflow; i++) {
					const evicted = items[i];
					evictedHeight += evicted.estHeight;
					if (evicted.id && idToUid.get(evicted.id) === evicted.uid) idToUid.delete(evicted.id);
				}
				items.splice(0, overflow);
				dirtyOffsetFrom = 0;
			}
			ensureOffsets();
			return {
				added,
				evictedHeight
			};
		}
		function setItemHeight(index, measuredHeight) {
			if (index < 0 || index >= items.length) return false;
			const h = Math.max(20, Math.round(measuredHeight));
			const item = items[index];
			item.measured = true;
			if (item.estHeight === h) return false;
			item.estHeight = h;
			if (dirtyOffsetFrom > index) dirtyOffsetFrom = index;
			return true;
		}
		function getTotalHeight() {
			ensureOffsets();
			return offsets[items.length] || 0;
		}
		function getItemOffset(index) {
			ensureOffsets();
			return offsets[index] || 0;
		}
		/**
		* Binary searches cumulative offsets to find `[startIndex, endIndex]` (inclusive)
		* covering `[scrollTop - overscanPx, scrollTop + viewportHeight + overscanPx]`.
		*/
		function getVisibleRange(scrollTop, viewportHeight) {
			const count = items.length;
			if (count === 0) return {
				start: 0,
				end: -1
			};
			ensureOffsets();
			const minTop = Math.max(0, scrollTop - overscanPx);
			const maxBottom = Math.max(0, scrollTop + Math.max(0, viewportHeight) + overscanPx);
			let lo = 0;
			let hi = count - 1;
			let start = count - 1;
			while (lo <= hi) {
				const mid = lo + hi >>> 1;
				if (offsets[mid + 1] > minTop) {
					start = mid;
					hi = mid - 1;
				} else lo = mid + 1;
			}
			lo = start;
			hi = count - 1;
			let end = start;
			while (lo <= hi) {
				const mid = lo + hi >>> 1;
				if (offsets[mid] < maxBottom) {
					end = mid;
					lo = mid + 1;
				} else hi = mid - 1;
			}
			return {
				start,
				end
			};
		}
		function markDeletedById(targetId) {
			if (!targetId) return false;
			let changed = false;
			for (let i = items.length - 1; i >= 0; i--) if (items[i].id === targetId && !items[i].deleted) {
				items[i].deleted = true;
				items[i].measured = false;
				changed = true;
				break;
			}
			return changed;
		}
		function markDeletedByAuthor(channelId) {
			if (!channelId) return false;
			let changed = false;
			for (let i = 0; i < items.length; i++) if (items[i].authorExternalChannelId === channelId && !items[i].deleted) {
				items[i].deleted = true;
				items[i].measured = false;
				changed = true;
			}
			return changed;
		}
		function replaceById(targetId, replacement) {
			if (!targetId || !replacement) return false;
			for (let i = items.length - 1; i >= 0; i--) if (items[i].id === targetId) {
				const oldUid = items[i].uid;
				items[i] = Object.assign({}, replacement, {
					uid: oldUid,
					estHeight: items[i].estHeight,
					measured: false,
					deleted: false
				});
				return true;
			}
			return false;
		}
		function clear() {
			items.length = 0;
			idToUid.clear();
			offsets = [0];
			dirtyOffsetFrom = 0;
		}
		return {
			items,
			appendItems,
			setItemHeight,
			ensureOffsets,
			getTotalHeight,
			getItemOffset,
			getVisibleRange,
			markDeletedById,
			markDeletedByAuthor,
			replaceById,
			clear
		};
	}
	function appendRunsToContainer(doc, container, runs) {
		for (let i = 0; i < runs.length; i++) {
			const r = runs[i];
			if (r.t === "text") container.appendChild(doc.createTextNode(r.v));
			else if (r.t === "emoji" && r.src) {
				const img = doc.createElement("img");
				img.className = "ytvc-emoji";
				img.src = r.src;
				img.alt = r.alt || "";
				img.decoding = "async";
				img.loading = "lazy";
				img.referrerPolicy = "no-referrer";
				container.appendChild(img);
			}
		}
	}
	function appendBadgesToContainer(doc, container, badges) {
		if (!Array.isArray(badges) || badges.length === 0) return;
		for (let i = 0; i < badges.length; i++) {
			const b = badges[i];
			if (b.type === "img" && b.src) {
				const img = doc.createElement("img");
				img.className = "ytvc-badge-icon";
				img.src = b.src;
				img.alt = b.label || "";
				img.title = b.label || "";
				img.decoding = "async";
				img.referrerPolicy = "no-referrer";
				container.appendChild(img);
			} else if (b.type === "icon" && b.iconType === "MODERATOR") {
				const tag = doc.createElement("span");
				tag.className = "ytvc-badge-tag";
				tag.textContent = "MOD";
				tag.title = b.label || "Moderator";
				container.appendChild(tag);
			}
		}
	}
	function populateRowElement(doc, rowEl, item) {
		rowEl.textContent = "";
		if (item.deleted) {
			const wrap = doc.createElement("div");
			wrap.className = "ytvc-normal ytvc-deleted";
			wrap.textContent = "[削除されたメッセージ]";
			rowEl.appendChild(wrap);
			return;
		}
		if (item.kind === "superchat" || item.kind === "supersticker" || item.kind === "membership") {
			const card = doc.createElement("div");
			card.className = "ytvc-card";
			const header = doc.createElement("div");
			header.className = "ytvc-card-header";
			header.style.backgroundColor = item.headerColor || "#1e88e5";
			header.style.color = item.headerTextColor || "#ffffff";
			if (item.authorPhoto) {
				const avatar = doc.createElement("img");
				avatar.className = "ytvc-avatar";
				avatar.src = item.authorPhoto;
				avatar.alt = "";
				avatar.decoding = "async";
				avatar.loading = "lazy";
				avatar.referrerPolicy = "no-referrer";
				header.appendChild(avatar);
			}
			const meta = doc.createElement("div");
			meta.className = "ytvc-card-meta";
			if (item.authorName) {
				const authorEl = doc.createElement("span");
				authorEl.className = "ytvc-card-author";
				authorEl.textContent = item.authorName;
				meta.appendChild(authorEl);
			}
			const primaryLine = doc.createElement("span");
			primaryLine.className = "ytvc-card-amount";
			primaryLine.textContent = item.kind === "membership" ? item.badgeText || "メンバーシップ" : item.amount || "";
			meta.appendChild(primaryLine);
			header.appendChild(meta);
			if (item.kind === "supersticker" && item.stickerUrl) {
				const sticker = doc.createElement("img");
				sticker.className = "ytvc-sticker-img";
				sticker.src = item.stickerUrl;
				sticker.alt = item.amount || "Super Sticker";
				sticker.decoding = "async";
				sticker.referrerPolicy = "no-referrer";
				header.appendChild(sticker);
			}
			card.appendChild(header);
			if (item.runs && item.runs.length > 0) {
				const body = doc.createElement("div");
				body.className = "ytvc-card-body";
				body.style.backgroundColor = item.bodyColor || item.headerColor || "#1e88e5";
				body.style.color = item.bodyTextColor || "#ffffff";
				appendRunsToContainer(doc, body, item.runs);
				card.appendChild(body);
			}
			rowEl.appendChild(card);
			return;
		}
		const wrap = doc.createElement("div");
		wrap.className = "ytvc-normal";
		if (item.authorPhoto) {
			const avatar = doc.createElement("img");
			avatar.className = "ytvc-avatar";
			avatar.src = item.authorPhoto;
			avatar.alt = "";
			avatar.decoding = "async";
			avatar.loading = "lazy";
			avatar.referrerPolicy = "no-referrer";
			wrap.appendChild(avatar);
		}
		const content = doc.createElement("div");
		content.className = "ytvc-content";
		const meta = doc.createElement("span");
		meta.className = "ytvc-meta";
		if (item.timestampText) {
			const timeEl = doc.createElement("span");
			timeEl.className = "ytvc-time";
			timeEl.textContent = item.timestampText;
			meta.appendChild(timeEl);
		}
		appendBadgesToContainer(doc, meta, item.badges);
		if (item.authorName) {
			const authorEl = doc.createElement("span");
			authorEl.className = item.authorType ? `ytvc-author ytvc-author-${item.authorType}` : "ytvc-author";
			authorEl.textContent = item.authorName;
			meta.appendChild(authorEl);
		}
		content.appendChild(meta);
		const msgEl = doc.createElement("span");
		msgEl.className = "ytvc-msg";
		appendRunsToContainer(doc, msgEl, item.runs || []);
		content.appendChild(msgEl);
		wrap.appendChild(content);
		rowEl.appendChild(wrap);
	}
	function createVirtualChatController({ doc = document, designSettings = null, onFlowMessages = null } = {}) {
		const model = createVirtualScrollModel();
		let rootEl = null;
		let viewportEl = null;
		let spacerEl = null;
		let scrollBtnEl = null;
		let resizeObserver = null;
		let mountObserver = null;
		let mountObserverMode = "none";
		let mountedHostEl = null;
		let viewportHeight = 480;
		let viewportWidth = 0;
		let lastScrollClientHeight = 0;
		let lastViewportResizeAt = 0;
		let wasHiddenBySize = false;
		let autoScroll = true;
		let needsBottomSnap = true;
		let lastScrollTop = 0;
		let isMounted = false;
		function normalizeDesign(raw) {
			return {
				fontFamily: computeFontFamily({
					fontPreset: raw?.chatFontPreset || "gothic",
					customFont: raw?.chatCustomFont || ""
				}),
				hideAvatars: Boolean(raw?.optHideChatAvatars),
				avatarSize: Number(raw?.chatAvatarSize) || 24,
				twoLine: Boolean(raw?.chatTwoLine),
				showTime: Boolean(raw?.chatShowTime),
				showAuthor: raw?.chatShowAuthor !== false,
				timeFontSize: Number(raw?.chatTimeFontSize) || 11,
				authorFontSize: Number(raw?.chatAuthorFontSize) || 13,
				messageFontSize: Number(raw?.chatMessageFontSize) || 13,
				rowPaddingY: Number.isFinite(Number(raw?.chatRowPaddingY)) ? Number(raw.chatRowPaddingY) : 3,
				rowPaddingX: Number.isFinite(Number(raw?.chatRowPaddingX)) ? Number(raw.chatRowPaddingX) : 10,
				avatarGap: Number.isFinite(Number(raw?.chatAvatarGap)) ? Number(raw.chatAvatarGap) : 6,
				lineHeight: Number.isFinite(Number(raw?.chatLineHeight)) ? Number(raw.chatLineHeight) : 1.25
			};
		}
		let design = normalizeDesign(designSettings);
		const activeRows = /* @__PURE__ */ new Map();
		const rowPool = [];
		let pendingAdds = [];
		let pendingRender = false;
		let renderRafId = 0;
		let floodTimerId = null;
		let replayQueue = [];
		let replayCursor = 0;
		const replaySeenIds = /* @__PURE__ */ new Set();
		const flowSeenIds = /* @__PURE__ */ new Set();
		let replayTickTimerId = null;
		let replayFallbackClockTimerId = null;
		let hasPlaybackSync = false;
		let clockBaseVideoMs = 0;
		let clockBasePerfMs = 0;
		let clockRate = 1;
		let clockPaused = false;
		let lastFlowSentAt = 0;
		function ensureStyleInjected() {
			if (!doc.documentElement || doc.getElementById(VIRTUAL_CHAT_STYLE_ID)) return;
			const styleEl = doc.createElement("style");
			styleEl.id = VIRTUAL_CHAT_STYLE_ID;
			styleEl.textContent = virtual_chat_default;
			(doc.head || doc.documentElement).appendChild(styleEl);
		}
		function acquireRowEl() {
			if (rowPool.length > 0) return rowPool.pop();
			const row = doc.createElement("div");
			row.className = "ytvc-row";
			return row;
		}
		function releaseRowEl(el) {
			el.remove();
			if (rowPool.length < 48) {
				el.textContent = "";
				rowPool.push(el);
			}
		}
		function getNowMs() {
			return typeof performance !== "undefined" && typeof performance.now === "function" ? performance.now() : Date.now();
		}
		function markViewportResized(nextH) {
			lastViewportResizeAt = getNowMs();
			if (nextH > 0) lastScrollClientHeight = nextH;
		}
		function clearResizeGraceOnUserInput() {
			lastViewportResizeAt = 0;
		}
		function getBottomScrollTop(totalHeight, vh) {
			const contentH = Math.max(viewportEl?.scrollHeight || 0, totalHeight || 0);
			return Math.max(0, contentH - Math.max(0, vh || 0));
		}
		function setViewportScrollTop(nextTop) {
			if (!viewportEl) return;
			const clamped = Math.max(0, nextTop);
			if (Math.abs(viewportEl.scrollTop - clamped) < .5) {
				lastScrollTop = viewportEl.scrollTop;
				return;
			}
			viewportEl.scrollTop = clamped;
			lastScrollTop = viewportEl.scrollTop;
		}
		function syncDesignToRoot() {
			if (!rootEl) return;
			rootEl.classList.toggle("ytvc-hide-avatars", design.hideAvatars);
			rootEl.classList.toggle("ytvc-two-line", design.twoLine);
			rootEl.classList.toggle("ytvc-hide-time", !design.showTime);
			rootEl.classList.toggle("ytvc-hide-author", !design.showAuthor);
			rootEl.style.setProperty("--ytvc-font-family", design.fontFamily);
			rootEl.style.setProperty("--ytvc-avatar-size", `${design.avatarSize}px`);
			rootEl.style.setProperty("--ytvc-time-size", `${design.timeFontSize}px`);
			rootEl.style.setProperty("--ytvc-author-size", `${design.authorFontSize}px`);
			rootEl.style.setProperty("--ytvc-msg-size", `${design.messageFontSize}px`);
			rootEl.style.setProperty("--ytvc-row-py", `${design.rowPaddingY}px`);
			rootEl.style.setProperty("--ytvc-row-px", `${design.rowPaddingX}px`);
			rootEl.style.setProperty("--ytvc-avatar-gap", `${design.avatarGap}px`);
			rootEl.style.setProperty("--ytvc-line-height", String(design.lineHeight));
		}
		function buildDom() {
			if (rootEl) return rootEl;
			rootEl = doc.createElement("div");
			rootEl.id = "ytvc-root";
			syncDesignToRoot();
			viewportEl = doc.createElement("div");
			viewportEl.className = "ytvc-viewport";
			spacerEl = doc.createElement("div");
			spacerEl.className = "ytvc-spacer";
			viewportEl.appendChild(spacerEl);
			scrollBtnEl = doc.createElement("button");
			scrollBtnEl.type = "button";
			scrollBtnEl.className = "ytvc-scroll-btn";
			scrollBtnEl.textContent = "↓ 新着メッセージ";
			scrollBtnEl.hidden = true;
			scrollBtnEl.addEventListener("click", () => {
				autoScroll = true;
				needsBottomSnap = true;
				scrollBtnEl.hidden = true;
				if (viewportEl) {
					const vh = viewportEl.clientHeight || viewportHeight;
					setViewportScrollTop(getBottomScrollTop(model.getTotalHeight(), vh));
				}
				scheduleRender();
			});
			viewportEl.addEventListener("pointerdown", clearResizeGraceOnUserInput, { passive: true });
			viewportEl.addEventListener("mousedown", clearResizeGraceOnUserInput, { passive: true });
			viewportEl.addEventListener("touchstart", clearResizeGraceOnUserInput, { passive: true });
			viewportEl.addEventListener("keydown", clearResizeGraceOnUserInput, { passive: true });
			viewportEl.addEventListener("wheel", (e) => {
				clearResizeGraceOnUserInput();
				if (!viewportEl || e.deltaY >= 0 || !autoScroll) return;
				const vh = viewportEl.clientHeight || viewportHeight;
				if (!(Math.max(viewportEl.scrollHeight || 0, model.getTotalHeight()) > vh + 2)) return;
				autoScroll = false;
				needsBottomSnap = false;
				if (scrollBtnEl) scrollBtnEl.hidden = false;
			}, { passive: true });
			viewportEl.addEventListener("scroll", () => {
				if (!viewportEl || viewportEl.clientHeight <= 0) return;
				const now = getNowMs();
				const curScrollTop = viewportEl.scrollTop;
				const prevScrollTop = lastScrollTop;
				lastScrollTop = curScrollTop;
				const curClientH = viewportEl.clientHeight;
				const heightChanged = curClientH !== (lastScrollClientHeight || viewportHeight);
				if (heightChanged) markViewportResized(curClientH);
				const vh = curClientH || viewportHeight;
				const distFromBottom = getBottomScrollTop(model.getTotalHeight(), vh) - curScrollTop;
				const withinResizeGrace = heightChanged || lastViewportResizeAt > 0 && now - lastViewportResizeAt < RESIZE_SCROLL_GRACE_MS;
				if (autoScroll && withinResizeGrace) {
					needsBottomSnap = true;
					scheduleRender();
					return;
				}
				if (curScrollTop < prevScrollTop - 1 && distFromBottom > BOTTOM_CLAMP_TOLERANCE_PX || curScrollTop < prevScrollTop - .1 && distFromBottom > REENGAGE_BOTTOM_THRESHOLD_PX) {
					if (autoScroll) {
						autoScroll = false;
						needsBottomSnap = false;
						if (scrollBtnEl) scrollBtnEl.hidden = false;
					}
				} else if (curScrollTop > prevScrollTop + 1 && distFromBottom <= REENGAGE_BOTTOM_THRESHOLD_PX) {
					if (!autoScroll) {
						autoScroll = true;
						if (scrollBtnEl) scrollBtnEl.hidden = true;
					}
				}
				scheduleRender();
			}, { passive: true });
			rootEl.appendChild(viewportEl);
			rootEl.appendChild(scrollBtnEl);
			return rootEl;
		}
		function findActiveItemListHost() {
			if (typeof doc.querySelectorAll === "function") {
				const candidates = doc.querySelectorAll("#item-list");
				if (candidates.length > 1) {
					for (let i = candidates.length - 1; i >= 0; i--) if (!candidates[i].closest?.("[hidden]")) return candidates[i];
					return candidates[candidates.length - 1];
				}
				if (candidates.length === 1) return candidates[0];
			}
			return typeof doc.getElementById === "function" ? doc.getElementById("item-list") : null;
		}
		function disconnectMountObserver() {
			if (mountObserver) {
				mountObserver.disconnect();
				mountObserver = null;
			}
			mountObserverMode = "none";
		}
		function attachShallowHostWatchers(itemListHost) {
			disconnectMountObserver();
			if (!itemListHost || typeof MutationObserver !== "function") return;
			const targets = /* @__PURE__ */ new Set();
			let cursor = itemListHost;
			while (cursor && cursor !== doc) {
				targets.add(cursor);
				cursor = cursor.parentElement;
			}
			if (targets.size === 0) return;
			mountObserver = new MutationObserver(() => {
				const currentHost = findActiveItemListHost();
				if (!(!rootEl || !rootEl.isConnected || !currentHost || rootEl.parentElement !== currentHost)) return;
				if (currentHost) mountIntoHost();
				else startBootstrapMountObserver();
			});
			for (const target of targets) if (target === itemListHost) mountObserver.observe(target, {
				childList: true,
				attributes: true,
				attributeFilter: ["hidden"]
			});
			else mountObserver.observe(target, { childList: true });
			mountObserverMode = "shallow";
		}
		function startBootstrapMountObserver() {
			if (mountObserverMode === "bootstrap") return;
			disconnectMountObserver();
			if (typeof MutationObserver !== "function" || !doc.documentElement) return;
			mountObserver = new MutationObserver(() => {
				if (mountIntoHost()) {}
			});
			mountObserver.observe(doc.documentElement, {
				childList: true,
				subtree: true
			});
			mountObserverMode = "bootstrap";
		}
		function mountIntoHost() {
			const itemListHost = findActiveItemListHost();
			if (!itemListHost) return false;
			ensureStyleInjected();
			buildDom();
			const reattached = !rootEl.isConnected || rootEl.parentElement !== itemListHost;
			if (rootEl.parentElement !== itemListHost) itemListHost.appendChild(rootEl);
			doc.documentElement.classList.add("ytvc-active");
			isMounted = true;
			const hostChanged = mountedHostEl !== itemListHost;
			mountedHostEl = itemListHost;
			if (hostChanged || mountObserverMode !== "shallow") attachShallowHostWatchers(itemListHost);
			const measuredH = viewportEl.clientHeight;
			if (measuredH > 0) {
				viewportHeight = measuredH;
				lastScrollClientHeight = measuredH;
			}
			const measuredW = viewportEl.clientWidth;
			if (measuredW > 0) viewportWidth = measuredW;
			if (reattached) {
				lastScrollTop = viewportEl.scrollTop;
				if (autoScroll) needsBottomSnap = true;
			}
			if (!resizeObserver && typeof ResizeObserver === "function") {
				resizeObserver = new ResizeObserver((entries) => {
					const rect = entries[0]?.contentRect;
					if (!rect || rect.height <= 0) {
						wasHiddenBySize = true;
						return;
					}
					const nextH = Math.round(rect.height);
					const nextW = Math.round(rect.width || 0);
					const restoredFromHidden = wasHiddenBySize;
					wasHiddenBySize = false;
					const heightChanged = nextH !== viewportHeight;
					const widthChanged = nextW > 0 && nextW !== viewportWidth;
					if (heightChanged || widthChanged || restoredFromHidden) {
						if (heightChanged || restoredFromHidden) markViewportResized(nextH);
						viewportHeight = nextH;
						if (nextW > 0) viewportWidth = nextW;
						if (autoScroll || restoredFromHidden) {
							autoScroll = true;
							needsBottomSnap = true;
							if (scrollBtnEl) scrollBtnEl.hidden = true;
						}
						if (widthChanged || restoredFromHidden) for (let i = 0; i < model.items.length; i++) model.items[i].measured = false;
						scheduleRender();
					}
				});
				resizeObserver.observe(viewportEl);
			}
			scheduleRender();
			return true;
		}
		function startMountWatcher() {
			if (!mountIntoHost()) startBootstrapMountObserver();
		}
		function flushPendingAdds() {
			if (pendingAdds.length === 0) return;
			const incoming = pendingAdds;
			pendingAdds = [];
			const { added, evictedHeight } = model.appendItems(incoming);
			if (added.length > 0 && autoScroll) needsBottomSnap = true;
			if (!autoScroll && evictedHeight > 0 && viewportEl) setViewportScrollTop(Math.max(0, viewportEl.scrollTop - evictedHeight));
		}
		function renderFrame() {
			renderRafId = 0;
			pendingRender = false;
			flushPendingAdds();
			if (rootEl && !rootEl.isConnected) mountIntoHost();
			if (!isMounted || !viewportEl || !spacerEl || doc.hidden) return;
			const liveViewportH = viewportEl.clientHeight;
			if (liveViewportH <= 0) {
				wasHiddenBySize = true;
				return;
			}
			if (liveViewportH !== viewportHeight) {
				markViewportResized(liveViewportH);
				viewportHeight = liveViewportH;
				if (autoScroll) needsBottomSnap = true;
			} else if (lastScrollClientHeight === 0) lastScrollClientHeight = liveViewportH;
			const totalBefore = model.getTotalHeight();
			spacerEl.style.height = `${totalBefore}px`;
			if (autoScroll && needsBottomSnap) {
				needsBottomSnap = false;
				setViewportScrollTop(getBottomScrollTop(totalBefore, viewportHeight));
			} else if (autoScroll) lastScrollTop = viewportEl.scrollTop;
			const scrollTop = viewportEl.scrollTop;
			const { start, end } = model.getVisibleRange(scrollTop, viewportHeight);
			const neededUids = /* @__PURE__ */ new Set();
			const newlyMeasured = [];
			const frag = doc.createDocumentFragment();
			for (let i = start; i <= end; i++) {
				const item = model.items[i];
				if (!item) continue;
				neededUids.add(item.uid);
				const y = model.getItemOffset(i);
				let record = activeRows.get(item.uid);
				if (!record) {
					const el = acquireRowEl();
					populateRowElement(doc, el, item);
					el.style.transform = `translate3d(0, ${y}px, 0)`;
					frag.appendChild(el);
					record = {
						el,
						y,
						deleted: item.deleted
					};
					activeRows.set(item.uid, record);
					newlyMeasured.push({
						index: i,
						el
					});
				} else {
					if (record.deleted !== item.deleted) {
						populateRowElement(doc, record.el, item);
						record.deleted = item.deleted;
						newlyMeasured.push({
							index: i,
							el: record.el
						});
					} else if (!item.measured) newlyMeasured.push({
						index: i,
						el: record.el
					});
					if (record.y !== y) {
						record.el.style.transform = `translate3d(0, ${y}px, 0)`;
						record.y = y;
					}
				}
			}
			if (frag.childNodes.length > 0) spacerEl.appendChild(frag);
			for (const [uid, record] of activeRows.entries()) if (!neededUids.has(uid)) {
				releaseRowEl(record.el);
				activeRows.delete(uid);
			}
			let heightsChanged = false;
			for (let i = 0; i < newlyMeasured.length; i++) {
				const { index, el } = newlyMeasured[i];
				const h = el.offsetHeight;
				if (h > 0 && model.setItemHeight(index, h)) heightsChanged = true;
			}
			if (heightsChanged) {
				const totalAfter = model.getTotalHeight();
				spacerEl.style.height = `${totalAfter}px`;
				for (let i = start; i <= end; i++) {
					const item = model.items[i];
					if (!item) continue;
					const record = activeRows.get(item.uid);
					if (!record) continue;
					const nextY = model.getItemOffset(i);
					if (record.y !== nextY) {
						record.el.style.transform = `translate3d(0, ${nextY}px, 0)`;
						record.y = nextY;
					}
				}
				if (autoScroll) setViewportScrollTop(getBottomScrollTop(totalAfter, viewportHeight));
			}
			if (scrollBtnEl) scrollBtnEl.hidden = autoScroll;
		}
		function scheduleRender() {
			if (doc.hidden) return;
			if (pendingRender) return;
			pendingRender = true;
			if (pendingAdds.length >= FLOOD_THROTTLE_THRESHOLD && !floodTimerId) {
				floodTimerId = nativeSetTimeout(() => {
					floodTimerId = null;
					if (!renderRafId) renderRafId = nativeRAF(renderFrame);
				}, FLOOD_BATCH_MS);
				return;
			}
			if (!renderRafId) renderRafId = nativeRAF(renderFrame);
		}
		function rememberFlowId(id) {
			if (!id) return true;
			if (flowSeenIds.has(id)) return false;
			flowSeenIds.add(id);
			if (flowSeenIds.size > 3e3) {
				let removed = 0;
				for (const key of flowSeenIds) {
					flowSeenIds.delete(key);
					if (++removed >= 1e3) break;
				}
			}
			return true;
		}
		function getFlowDedupeId(item) {
			if (!item) return "";
			if (item.id) return item.id;
			if (item.timestampUsec && item.authorName) return `ts:${item.timestampUsec}:${item.authorName}:${item.kind || ""}`;
			return "";
		}
		function emitToFlowChat(items) {
			if (typeof onFlowMessages !== "function" || !items || items.length === 0) return;
			const now = performance.now();
			const batch = [];
			for (let i = 0; i < items.length; i++) {
				const item = items[i];
				const flowMsg = item?.flowMsg;
				if (!flowMsg) continue;
				const dedupeId = getFlowDedupeId(item);
				if (dedupeId && !rememberFlowId(dedupeId)) continue;
				batch.push(Object.assign({}, flowMsg, {
					id: dedupeId || void 0,
					delayMs: items.length > 1 ? Math.min(180, Math.round(i / items.length * 160)) : 0
				}));
			}
			if (batch.length > 0) {
				lastFlowSentAt = now;
				onFlowMessages(batch);
			}
		}
		const REPLAY_FLOW_WINDOW_MS = 2500;
		const MAX_REPLAY_FLOW_BURST = 32;
		function getCurrentReplayTimeMs() {
			if (clockPaused || clockBasePerfMs === 0) return clockBaseVideoMs;
			return clockBaseVideoMs + (performance.now() - clockBasePerfMs) * clockRate;
		}
		function stopReplayTimer() {
			if (replayTickTimerId !== null) {
				nativeClearTimeout(replayTickTimerId);
				replayTickTimerId = null;
			}
		}
		function clearFallbackClockTimer() {
			if (replayFallbackClockTimerId !== null) {
				nativeClearTimeout(replayFallbackClockTimerId);
				replayFallbackClockTimerId = null;
			}
		}
		function enqueueReplayEntries(entries) {
			if (!Array.isArray(entries) || entries.length === 0) return;
			let needsSort = false;
			let lastOffset = replayQueue.length > replayCursor ? replayQueue[replayQueue.length - 1].offsetMs : -1e400;
			for (let i = 0; i < entries.length; i++) {
				const entry = entries[i];
				if (!entry || !entry.item) continue;
				const id = entry.item.id;
				if (id) {
					if (replaySeenIds.has(id)) continue;
					replaySeenIds.add(id);
					if (replaySeenIds.size > 3e3) {
						let removed = 0;
						for (const key of replaySeenIds) {
							replaySeenIds.delete(key);
							if (++removed >= 1e3) break;
						}
					}
				}
				if (entry.offsetMs < lastOffset) needsSort = true;
				lastOffset = entry.offsetMs;
				replayQueue.push(entry);
			}
			if (needsSort && replayQueue.length - replayCursor > 1) {
				if (replayCursor > 0) {
					replayQueue = replayQueue.slice(replayCursor);
					replayCursor = 0;
				}
				replayQueue.sort((a, b) => a.offsetMs - b.offsetMs);
			}
			if (replayQueue.length > MAX_REPLAY_QUEUE) {
				replayQueue = replayQueue.slice(replayQueue.length - MAX_REPLAY_QUEUE);
				replayCursor = 0;
			}
		}
		function drainReplayQueue() {
			stopReplayTimer();
			if (clockPaused) return;
			if (replayCursor >= replayQueue.length) {
				replayQueue = [];
				replayCursor = 0;
				return;
			}
			const curMs = getCurrentReplayTimeMs();
			const panelItems = [];
			const flowCandidates = [];
			while (replayCursor < replayQueue.length && replayQueue[replayCursor].offsetMs <= curMs + 180) {
				const entry = replayQueue[replayCursor];
				panelItems.push(entry.item);
				if (entry.offsetMs >= curMs - REPLAY_FLOW_WINDOW_MS) flowCandidates.push(entry.item);
				replayCursor++;
			}
			if (panelItems.length > 0) {
				pendingAdds.push(...panelItems);
				scheduleRender();
			}
			if (flowCandidates.length > 0) emitToFlowChat(flowCandidates.length > MAX_REPLAY_FLOW_BURST ? flowCandidates.slice(flowCandidates.length - MAX_REPLAY_FLOW_BURST) : flowCandidates);
			if (replayCursor > 256) {
				replayQueue = replayQueue.slice(replayCursor);
				replayCursor = 0;
			}
			if (replayCursor < replayQueue.length && !clockPaused) {
				const nextOffsetMs = replayQueue[replayCursor].offsetMs;
				replayTickTimerId = nativeSetTimeout(drainReplayQueue, Math.max(40, Math.min(500, Math.round((nextOffsetMs - curMs) / clockRate))));
			}
		}
		function syncPlaybackClock({ currentTimeMs, playbackRate = 1, paused = false }) {
			if (!Number.isFinite(currentTimeMs)) return;
			clearFallbackClockTimer();
			const prevMs = hasPlaybackSync ? getCurrentReplayTimeMs() : currentTimeMs;
			hasPlaybackSync = true;
			clockBaseVideoMs = currentTimeMs;
			clockBasePerfMs = performance.now();
			clockRate = Math.max(.25, Math.min(4, Number(playbackRate) || 1));
			clockPaused = Boolean(paused);
			if (currentTimeMs < prevMs - 3e3) {
				replaySeenIds.clear();
				flowSeenIds.clear();
			}
			if (!clockPaused && replayCursor < replayQueue.length) drainReplayQueue();
			else if (clockPaused) stopReplayTimer();
		}
		function handleSeek(phase = "seeking") {
			if (phase === "seeked") {
				if (!clockPaused && replayCursor < replayQueue.length) drainReplayQueue();
				return;
			}
			stopReplayTimer();
			replayQueue = [];
			replayCursor = 0;
			replaySeenIds.clear();
			flowSeenIds.clear();
			pendingAdds = [];
			model.clear();
			for (const record of activeRows.values()) releaseRowEl(record.el);
			activeRows.clear();
			autoScroll = true;
			needsBottomSnap = true;
			scheduleRender();
		}
		function handleInterceptedPayload(payload) {
			if (!payload) return;
			if (payload.adds && payload.adds.length > 0) {
				pendingAdds.push(...payload.adds);
				scheduleRender();
				if (payload.isInitial) for (let i = 0; i < payload.adds.length; i++) {
					const id = getFlowDedupeId(payload.adds[i]);
					if (id) rememberFlowId(id);
				}
				else emitToFlowChat(payload.adds);
			}
			if (payload.replayAdds && payload.replayAdds.length > 0) {
				if (payload.isInitial) {
					const curMs = hasPlaybackSync ? getCurrentReplayTimeMs() : 0;
					const pastItems = [];
					const futureEntries = [];
					for (let i = 0; i < payload.replayAdds.length; i++) {
						const entry = payload.replayAdds[i];
						if (hasPlaybackSync && entry.offsetMs <= curMs - 200) {
							pastItems.push(entry.item);
							if (entry.item.id) replaySeenIds.add(entry.item.id);
						} else if (!hasPlaybackSync && entry.offsetMs <= 0) {
							pastItems.push(entry.item);
							if (entry.item.id) replaySeenIds.add(entry.item.id);
						} else futureEntries.push(entry);
					}
					if (pastItems.length > 0) {
						pendingAdds.push(...pastItems);
						scheduleRender();
					}
					if (futureEntries.length > 0) enqueueReplayEntries(futureEntries);
				} else enqueueReplayEntries(payload.replayAdds);
				if (hasPlaybackSync || clockBasePerfMs > 0) {
					if (!clockPaused) drainReplayQueue();
				} else if (replayFallbackClockTimerId === null) {
					const firstOffset = Math.max(0, payload.replayAdds[0].offsetMs);
					replayFallbackClockTimerId = nativeSetTimeout(() => {
						replayFallbackClockTimerId = null;
						if (!hasPlaybackSync && clockBasePerfMs === 0) {
							clockBaseVideoMs = firstOffset < 6e4 ? 0 : firstOffset;
							clockBasePerfMs = performance.now();
							drainReplayQueue();
						}
					}, 500);
				}
			}
			let mutatedExisting = false;
			if (payload.deletesById) {
				for (let i = 0; i < payload.deletesById.length; i++) if (model.markDeletedById(payload.deletesById[i])) mutatedExisting = true;
			}
			if (payload.deletesByAuthor) {
				for (let i = 0; i < payload.deletesByAuthor.length; i++) if (model.markDeletedByAuthor(payload.deletesByAuthor[i])) mutatedExisting = true;
			}
			if (payload.replacements) for (let i = 0; i < payload.replacements.length; i++) {
				const rep = payload.replacements[i];
				if (model.replaceById(rep.targetItemId, rep.item)) mutatedExisting = true;
			}
			if (mutatedExisting) scheduleRender();
		}
		const onVisibilityChange = () => {
			if (!doc.hidden) scheduleRender();
		};
		doc.addEventListener("visibilitychange", onVisibilityChange, { passive: true });
		function applyDesignSettings(nextSettings) {
			if (!nextSettings || typeof nextSettings !== "object") return;
			const next = normalizeDesign(nextSettings);
			const changed = next.fontFamily !== design.fontFamily || next.hideAvatars !== design.hideAvatars || next.avatarSize !== design.avatarSize || next.twoLine !== design.twoLine || next.showTime !== design.showTime || next.showAuthor !== design.showAuthor || next.timeFontSize !== design.timeFontSize || next.authorFontSize !== design.authorFontSize || next.messageFontSize !== design.messageFontSize || next.rowPaddingY !== design.rowPaddingY || next.rowPaddingX !== design.rowPaddingX || next.avatarGap !== design.avatarGap || next.lineHeight !== design.lineHeight;
			design = next;
			syncDesignToRoot();
			if (changed) {
				for (let i = 0; i < model.items.length; i++) model.items[i].measured = false;
				if (autoScroll) needsBottomSnap = true;
				scheduleRender();
			}
		}
		function refreshViewport() {
			if (!rootEl || !rootEl.isConnected) mountIntoHost();
			if (!viewportEl) return;
			const liveH = viewportEl.clientHeight;
			if (liveH > 0) {
				viewportHeight = liveH;
				wasHiddenBySize = false;
			}
			if (autoScroll) needsBottomSnap = true;
			for (let i = 0; i < model.items.length; i++) model.items[i].measured = false;
			scheduleRender();
		}
		function start() {
			if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", startMountWatcher, { once: true });
			else startMountWatcher();
		}
		function destroy() {
			stopReplayTimer();
			clearFallbackClockTimer();
			if (renderRafId) {
				nativeCancelRAF(renderRafId);
				renderRafId = 0;
			}
			if (floodTimerId !== null) {
				nativeClearTimeout(floodTimerId);
				floodTimerId = null;
			}
			disconnectMountObserver();
			mountedHostEl = null;
			if (resizeObserver) {
				resizeObserver.disconnect();
				resizeObserver = null;
			}
			doc.removeEventListener("visibilitychange", onVisibilityChange);
			doc.documentElement?.classList.remove("ytvc-active");
			rootEl?.remove();
			isMounted = false;
		}
		return {
			start,
			destroy,
			handleInterceptedPayload,
			syncPlaybackClock,
			handleSeek,
			applyDesignSettings,
			refreshViewport,
			getStats: () => ({
				historyCount: model.items.length,
				renderedDomRows: activeRows.size,
				pooledRows: rowPool.length,
				lastFlowSentAt
			})
		};
	}
	// src/chat/chat-frame.js
	function isEmbeddedInSameOriginYouTube() {
		if (window.self === window.top) return false;
		try {
			const embedDomain = new URLSearchParams(window.location.search).get("embed_domain");
			if (embedDomain && !/(^|\.)youtube\.com$/i.test(embedDomain)) return false;
		} catch {}
		try {
			const ancestors = window.location.ancestorOrigins;
			if (ancestors && ancestors.length > 0 && ancestors[0] !== window.location.origin) return false;
		} catch {
			if (document.referrer && !/^https:\/\/([^/]+\.)?youtube\.com(\/|$)/i.test(document.referrer)) return false;
		}
		return true;
	}
	function initChatFrame({ chatInterceptor = null, initialSettings = null } = {}) {
		const canBridgeToParent = isEmbeddedInSameOriginYouTube();
		const startSettings = initialSettings || loadSettings();
		const bootedWithVirtualChat = Boolean(chatInterceptor && chatInterceptor.isActive());
		let reloadingForMode = false;
		function reloadIfVirtualModeChanged(nextOptVirtualChat) {
			if (reloadingForMode) return;
			if (Boolean(nextOptVirtualChat) === bootedWithVirtualChat) return;
			reloadingForMode = true;
			try {
				window.location.reload();
			} catch {
				reloadingForMode = false;
			}
		}
		if (bootedWithVirtualChat) {
			let settingsEnabled = startSettings.enabled;
			let parentActive = true;
			let frameHidden = document.hidden;
			const shouldSendFlow = () => canBridgeToParent && settingsEnabled && parentActive && !frameHidden;
			function sendVirtualBatchToParent(batch) {
				if (!shouldSendFlow() || !batch || batch.length === 0) return;
				try {
					window.parent.postMessage({
						[MSG_FLAG]: true,
						type: "CHAT_BATCH",
						payload: batch
					}, window.location.origin);
				} catch {}
			}
			const virtualChat = createVirtualChatController({
				doc: document,
				designSettings: startSettings,
				onFlowMessages: sendVirtualBatchToParent
			});
			chatInterceptor.setConsumer((payload) => {
				virtualChat.handleInterceptedPayload(payload);
			});
			virtualChat.start();
			if (canBridgeToParent) {
				let hasAuthoritativeSync = false;
				let lastNativeProgressMs = -1;
				window.addEventListener("message", (event) => {
					if (event.source !== window.parent || event.origin !== window.location.origin) return;
					const data = event.data;
					if (!data) return;
					if (data["__ytFlowChat"] === true) {
						if (data.type === "CHAT_CONTROL") {
							const nextActive = Boolean(data.active);
							const becameActive = !parentActive && nextActive;
							parentActive = nextActive;
							if (becameActive) virtualChat.refreshViewport();
							return;
						}
						if (data.type === "CHAT_SEEK") {
							virtualChat.handleSeek(data.phase);
							return;
						}
						if (data.type === "CHAT_PLAYBACK_SYNC") {
							hasAuthoritativeSync = true;
							virtualChat.syncPlaybackClock(data);
							return;
						}
						if (data.type === "CHAT_DESIGN_SYNC" && data.settings) {
							virtualChat.applyDesignSettings(sanitizeSettings(data.settings));
							return;
						}
						if (data.type === "CHAT_RELOAD_FOR_MODE") reloadIfVirtualModeChanged(data.optVirtualChat);
						return;
					}
					if (!hasAuthoritativeSync && typeof data === "object" && typeof data["yt-player-video-progress"] === "number" && Number.isFinite(data["yt-player-video-progress"])) {
						const progressMs = Math.round(data["yt-player-video-progress"] * 1e3);
						const isStalledOrPaused = lastNativeProgressMs >= 0 && progressMs === lastNativeProgressMs;
						lastNativeProgressMs = progressMs;
						virtualChat.syncPlaybackClock({
							currentTimeMs: progressMs,
							paused: isStalledOrPaused
						});
					}
				});
				try {
					window.parent.postMessage({
						[MSG_FLAG]: true,
						type: "CHAT_FRAME_READY"
					}, window.location.origin);
				} catch {}
			}
			document.addEventListener("visibilitychange", () => {
				frameHidden = document.hidden;
			});
			if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal) => {
				const next = sanitizeSettings(newVal);
				settingsEnabled = next.enabled;
				reloadIfVirtualModeChanged(next.optVirtualChat);
				virtualChat.applyDesignSettings(next);
			});
			return;
		}
		if (!canBridgeToParent) {
			if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal) => {
				reloadIfVirtualModeChanged(sanitizeSettings(newVal).optVirtualChat);
			});
			return;
		}
		let processedNodes = /* @__PURE__ */ new WeakSet();
		const seenIds = /* @__PURE__ */ new Set();
		const MAX_SEEN_IDS = 2e3;
		const STANDARD_BOOST_GRACE_MS = 1e4;
		let activeContainer = null;
		let activeMode = null;
		let everSawBoost = false;
		let listObserver = null;
		let detachObserver = null;
		let rootObserver = null;
		let rootObserverActive = false;
		let standardGraceTimer = null;
		let seekRescanTimers = [];
		let containerAttachedAt = 0;
		let ignoredInitialBurst = false;
		let settingsEnabled = loadSettings().enabled;
		let parentActive = true;
		let frameHidden = document.hidden;
		let isObserving = false;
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
		const dedupeHelpers = {
			isSeenId,
			rememberId
		};
		function sendBatchToParent(batch) {
			if (!batch || batch.length === 0) return;
			try {
				window.parent.postMessage({
					[MSG_FLAG]: true,
					type: "CHAT_BATCH",
					payload: batch
				}, window.location.origin);
			} catch {}
		}
		function notifyParentReady() {
			try {
				window.parent.postMessage({
					[MSG_FLAG]: true,
					type: "CHAT_FRAME_READY"
				}, window.location.origin);
			} catch {}
		}
		function markExistingAsSeen(container, mode) {
			for (const child of container.children) {
				processedNodes.add(child);
				if (mode === "boost") {
					const uid = child.getAttribute?.("message-uid") || "";
					const msgId = child.getAttribute?.("message-id") || "";
					if (uid || msgId) rememberId(`bst:${msgId || uid}`);
				} else {
					const msgId = child.getAttribute?.("id") || "";
					if (msgId) rememberId(`std:${msgId}`);
				}
			}
		}
		function clearSeekRescanTimers() {
			if (seekRescanTimers.length === 0) return;
			for (let i = 0; i < seekRescanTimers.length; i++) clearTimeout(seekRescanTimers[i]);
			seekRescanTimers = [];
		}
		function schedulePostSeekRescan() {
			clearSeekRescanTimers();
			if (!isObserving) return;
			const delays = [300, 1e3];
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
				const parsed = mode === "boost" ? parseBoostEntry(entry.node, dedupeHelpers) : parseStandardEntry(entry.node, dedupeHelpers);
				if (parsed) {
					parsed.delayMs = clamp(Math.round(entry.arrivedAt - baseTime), 0, 180);
					batch.push(parsed);
				}
			}
			if (batch.length > 0) sendBatchToParent(batch);
		}
		function queueNodesForFlush(nodes, mode) {
			if (pendingMode && pendingMode !== mode) pendingNodes = [];
			pendingMode = mode;
			const arrivedAt = performance.now();
			for (let i = 0; i < nodes.length; i++) {
				const node = nodes[i];
				if (processedNodes.has(node)) continue;
				processedNodes.add(node);
				pendingNodes.push({
					node,
					arrivedAt
				});
			}
			if (pendingNodes.length > 0 && !flushTimerId && !flushRafId && !flushFallbackTimerId) flushTimerId = setTimeout(() => {
				flushTimerId = null;
				if (!shouldObserve() || !isObserving || pendingNodes.length === 0) {
					clearPendingFlush();
					return;
				}
				flushRafId = requestAnimationFrame(flushPendingNodes);
				flushFallbackTimerId = setTimeout(flushPendingNodes, 50);
			}, 180);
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
			if (!rootObserver) rootObserver = new MutationObserver((mutations) => {
				if (!isObserving) {
					stopRootObserver();
					return;
				}
				if (activeMode === "boost" && activeContainer && activeContainer.isConnected) {
					stopRootObserver();
					return;
				}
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
			rootObserver.observe(document.documentElement, {
				childList: true,
				subtree: true
			});
			rootObserverActive = true;
		}
		function findPreferredContainer(selector) {
			const nodes = document.querySelectorAll(selector);
			if (nodes.length === 0) return null;
			if (nodes.length === 1) return nodes[0];
			for (let i = nodes.length - 1; i >= 0; i--) if (!nodes[i].closest("[hidden]")) return nodes[i];
			return nodes[nodes.length - 1];
		}
		function verifyContainerHealth() {
			if (!isObserving) return;
			const detached = !activeContainer || !activeContainer.isConnected;
			const preferredBoost = findPreferredContainer(".bst-message-list");
			const boostAvailable = Boolean(preferredBoost);
			const boostSwitched = boostAvailable && (activeMode !== "boost" || preferredBoost !== activeContainer);
			const preferredStd = !boostAvailable ? findPreferredContainer("yt-live-chat-item-list-renderer #items") : null;
			if (!detached && !boostSwitched && !(!boostAvailable && Boolean(preferredStd) && preferredStd !== activeContainer)) return;
			if (detached) {
				if (listObserver) {
					listObserver.disconnect();
					listObserver = null;
				}
				activeContainer = null;
				activeMode = null;
			}
			scanForChatContainer();
			if (!activeContainer || activeMode === "standard" && everSawBoost) startRootObserver();
		}
		function attachDetachWatcher(container) {
			if (detachObserver) {
				detachObserver.disconnect();
				detachObserver = null;
			}
			const targets = /* @__PURE__ */ new Set();
			let ancestor = container.parentElement;
			while (ancestor) {
				targets.add(ancestor);
				ancestor = ancestor.parentElement;
			}
			const itemListHost = document.getElementById("item-list");
			if (itemListHost && itemListHost !== container) targets.add(itemListHost);
			const chatHost = document.getElementById("chat");
			if (chatHost && chatHost !== container) targets.add(chatHost);
			if (targets.size === 0) return;
			detachObserver = new MutationObserver(() => {
				verifyContainerHealth();
			});
			for (const t of targets) detachObserver.observe(t, { childList: true });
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
			if (mode === "boost") everSawBoost = true;
			processedNodes = /* @__PURE__ */ new WeakSet();
			containerAttachedAt = performance.now();
			ignoredInitialBurst = container.children.length > 0;
			markExistingAsSeen(container, mode);
			listObserver = new MutationObserver((mutations) => {
				if (!shouldObserve() || !isObserving) return;
				const addedElements = [];
				for (let i = 0; i < mutations.length; i++) {
					const removed = mutations[i].removedNodes;
					for (let j = 0; j < removed.length; j++) {
						const node = removed[j];
						if (node.nodeType === Node.ELEMENT_NODE) processedNodes.delete(node);
					}
					const added = mutations[i].addedNodes;
					for (let j = 0; j < added.length; j++) {
						const node = added[j];
						if (node.nodeType === Node.ELEMENT_NODE && !processedNodes.has(node)) {
							if (mode === "boost") {
								if (node.classList.contains("bst-message-entry")) addedElements.push(node);
							} else if (node.tagName && node.tagName.includes("LIVE-CHAT")) addedElements.push(node);
						}
					}
				}
				if (addedElements.length === 0) return;
				const elapsed = performance.now() - containerAttachedAt;
				if (!ignoredInitialBurst && elapsed < 2500 && addedElements.length >= 6) {
					ignoredInitialBurst = true;
					for (let i = 0; i < addedElements.length; i++) {
						const node = addedElements[i];
						processedNodes.add(node);
						if (mode === "boost") {
							const uid = node.getAttribute("message-uid") || "";
							const msgId = node.getAttribute("message-id") || "";
							if (uid || msgId) rememberId(`bst:${msgId || uid}`);
						} else {
							const msgId = node.getAttribute("id") || "";
							if (msgId) rememberId(`std:${msgId}`);
						}
					}
					return;
				}
				queueNodesForFlush(addedElements, mode);
			});
			listObserver.observe(container, { childList: true });
			attachDetachWatcher(container);
			if (mode === "boost") stopRootObserver();
			else {
				startRootObserver();
				if (!everSawBoost) standardGraceTimer = setTimeout(() => {
					standardGraceTimer = null;
					if (activeMode === "standard" && !everSawBoost && activeContainer && activeContainer.isConnected) stopRootObserver();
				}, STANDARD_BOOST_GRACE_MS);
			}
		}
		function scanForChatContainer() {
			if (!isObserving) return;
			const bstList = findPreferredContainer(".bst-message-list");
			if (bstList) {
				attachToContainer(bstList, "boost");
				return;
			}
			const stdList = findPreferredContainer("yt-live-chat-item-list-renderer #items");
			if (stdList && (stdList !== activeContainer || activeMode !== "standard")) attachToContainer(stdList, "standard");
		}
		function stopObserving() {
			if (!isObserving && !listObserver && !detachObserver && !rootObserverActive && seekRescanTimers.length === 0) return;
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
			processedNodes = /* @__PURE__ */ new WeakSet();
		}
		function startObserving() {
			if (isObserving) return;
			isObserving = true;
			scanForChatContainer();
			if (activeMode !== "boost") startRootObserver();
		}
		function syncActiveState() {
			if (shouldObserve()) startObserving();
			else stopObserving();
		}
		window.addEventListener("message", (event) => {
			if (event.source !== window.parent || event.origin !== window.location.origin) return;
			const data = event.data;
			if (!data || data["__ytFlowChat"] !== true) return;
			if (data.type === "CHAT_CONTROL") {
				parentActive = Boolean(data.active);
				syncActiveState();
				return;
			}
			if (data.type === "CHAT_RELOAD_FOR_MODE") {
				reloadIfVirtualModeChanged(data.optVirtualChat);
				return;
			}
			if (data.type === "CHAT_SEEK") {
				seenIds.clear();
				clearPendingFlush();
				if (isObserving) {
					verifyContainerHealth();
					schedulePostSeekRescan();
				}
			}
		});
		document.addEventListener("visibilitychange", () => {
			frameHidden = document.hidden;
			syncActiveState();
		});
		if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal) => {
			const next = sanitizeSettings(newVal);
			settingsEnabled = next.enabled;
			reloadIfVirtualModeChanged(next.optVirtualChat);
			syncActiveState();
		});
		syncActiveState();
		notifyParentReady();
	}
	// src/embed/innertube-parser.js
	function argbIntToCssColor(val) {
		if (typeof val !== "number" || !Number.isFinite(val)) return "";
		const n = val >>> 0;
		return `rgb(${n >>> 16 & 255}, ${n >>> 8 & 255}, ${n & 255})`;
	}
	function extractPlainTextFromInnerTube(obj) {
		if (!obj || typeof obj !== "object") return "";
		if (typeof obj.simpleText === "string") return obj.simpleText.trim();
		if (Array.isArray(obj.runs)) {
			let out = "";
			for (let i = 0; i < obj.runs.length; i++) {
				const r = obj.runs[i];
				if (typeof r?.text === "string") out += r.text;
				else if (r?.emoji) out += r.emoji.shortcuts?.[0] || r.emoji.emojiId || "";
			}
			return out.trim();
		}
		return "";
	}
	function extractRunsFromInnerTube(obj) {
		if (!obj || typeof obj !== "object") return [];
		const rawRuns = [];
		if (typeof obj.simpleText === "string") {
			if (obj.simpleText) rawRuns.push({
				t: "text",
				v: obj.simpleText
			});
			return normalizeRuns(rawRuns);
		}
		if (!Array.isArray(obj.runs)) return [];
		for (let i = 0; i < obj.runs.length; i++) {
			const r = obj.runs[i];
			if (!r || typeof r !== "object") continue;
			if (typeof r.text === "string") {
				const cleaned = r.text.replace(/\r?\n+/g, " ");
				if (cleaned) rawRuns.push({
					t: "text",
					v: cleaned
				});
			} else if (r.emoji) {
				const thumbs = r.emoji.image?.thumbnails;
				const src = normalizeHttpsUrl((Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1] : null)?.url || "");
				const alt = r.emoji.shortcuts?.[0] || r.emoji.image?.accessibility?.accessibilityData?.label || r.emoji.emojiId || "";
				if (src) {
					const isCustom = Boolean(r.emoji.isCustomEmoji) || /yt3\.(ggpht|googleusercontent)\.com/i.test(src);
					rawRuns.push({
						t: "emoji",
						src,
						alt,
						isCustom
					});
				} else if (r.emoji.emojiId) rawRuns.push({
					t: "text",
					v: r.emoji.emojiId
				});
			}
		}
		return normalizeRuns(rawRuns);
	}
	function parseInnerTubeChatItem(item) {
		if (!item || typeof item !== "object") return null;
		if (item.liveChatTextMessageRenderer) {
			const r = item.liveChatTextMessageRenderer;
			const runs = extractRunsFromInnerTube(r.message);
			if (!hasVisibleRuns(runs)) return null;
			return {
				id: r.id || "",
				timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
				msg: {
					kind: "normal",
					runs
				}
			};
		}
		if (item.liveChatPaidMessageRenderer) {
			const r = item.liveChatPaidMessageRenderer;
			const amount = extractPlainTextFromInnerTube(r.purchaseAmountText);
			const runs = extractRunsFromInnerTube(r.message);
			const accentColor = argbIntToCssColor(r.bodyBackgroundColor) || argbIntToCssColor(r.headerBackgroundColor) || "#1e88e5";
			if (!amount && !hasVisibleRuns(runs)) return null;
			return {
				id: r.id || "",
				timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
				msg: {
					kind: "superchat",
					amount,
					accentColor,
					runs
				}
			};
		}
		if (item.liveChatPaidStickerRenderer) {
			const r = item.liveChatPaidStickerRenderer;
			const amount = extractPlainTextFromInnerTube(r.purchaseAmountText);
			const thumbs = r.sticker?.thumbnails;
			const stickerUrl = normalizeHttpsUrl((Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1] : null)?.url || "");
			const accentColor = argbIntToCssColor(r.backgroundColor) || argbIntToCssColor(r.moneyChipBackgroundColor) || "#1e88e5";
			if (!amount && !stickerUrl) return null;
			return {
				id: r.id || "",
				timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
				msg: {
					kind: "supersticker",
					amount,
					stickerUrl,
					accentColor,
					runs: []
				}
			};
		}
		if (item.liveChatMembershipItemRenderer) {
			const r = item.liveChatMembershipItemRenderer;
			const headerPrimary = extractPlainTextFromInnerTube(r.headerPrimaryText);
			const headerSub = extractPlainTextFromInnerTube(r.headerSubtext);
			const runs = extractRunsFromInnerTube(r.message);
			const badgeText = headerPrimary || headerSub || "メンバーシップ";
			if (!headerPrimary && !headerSub && !hasVisibleRuns(runs)) return null;
			return {
				id: r.id || "",
				timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
				msg: {
					kind: "membership",
					badgeText,
					accentColor: DEFAULT_ACCENT_MEMBERSHIP,
					runs
				}
			};
		}
		if (item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer) {
			const r = item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer;
			const runs = extractRunsFromInnerTube((r.header?.liveChatSponsorshipsHeaderRenderer || r.header?.liveChatSponsorshipsHeader || null)?.primaryText || r.primaryText);
			if (!hasVisibleRuns(runs)) return null;
			return {
				id: r.id || "",
				timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
				msg: {
					kind: "membership",
					badgeText: "ギフト",
					accentColor: DEFAULT_ACCENT_MEMBERSHIP,
					runs
				}
			};
		}
		if (item.liveChatSponsorshipsGiftRedemptionAnnouncementRenderer) {
			const r = item.liveChatSponsorshipsGiftRedemptionAnnouncementRenderer;
			const runs = extractRunsFromInnerTube(r.message || r.primaryText);
			if (!hasVisibleRuns(runs)) return null;
			return {
				id: r.id || "",
				timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
				msg: {
					kind: "membership",
					badgeText: "メンバー",
					accentColor: DEFAULT_ACCENT_MEMBERSHIP,
					runs
				}
			};
		}
		return null;
	}
	function parseInnerTubeContinuations(continuations) {
		const result = {
			next: null,
			seek: null,
			timeoutMs: 3e3,
			isReplay: null,
			isInvalidation: false
		};
		if (!Array.isArray(continuations)) return result;
		for (let i = 0; i < continuations.length; i++) {
			const c = continuations[i];
			if (!c || typeof c !== "object") continue;
			if (c.invalidationContinuationData?.continuation) {
				result.next = c.invalidationContinuationData.continuation;
				result.timeoutMs = Number(c.invalidationContinuationData.timeoutMs) || 3e3;
				result.isReplay = false;
				result.isInvalidation = true;
			} else if (c.timedContinuationData?.continuation) {
				result.next = c.timedContinuationData.continuation;
				result.timeoutMs = Number(c.timedContinuationData.timeoutMs) || 3e3;
				result.isReplay = false;
			} else if (c.liveChatReplayContinuationData?.continuation) {
				result.next = c.liveChatReplayContinuationData.continuation;
				result.timeoutMs = Number(c.liveChatReplayContinuationData.timeUntilLastMessageMsec) || 3e3;
				result.isReplay = true;
			} else if (c.playerSeekContinuationData?.continuation) {
				result.seek = c.playerSeekContinuationData.continuation;
				result.isReplay = true;
			} else if (c.reloadContinuationData?.continuation && !result.next) result.next = c.reloadContinuationData.continuation;
		}
		return result;
	}
	// src/chat/chat-data-parser.js
	var DEFAULT_ROW_HEIGHT_NORMAL = 32;
	var DEFAULT_ROW_HEIGHT_SUPERCHAT = 74;
	var DEFAULT_ROW_HEIGHT_SUPERSTICKER = 82;
	var DEFAULT_ROW_HEIGHT_MEMBERSHIP = 62;
	/**
	* Downscales YouTube avatar URLs to 32px so Virtual Chat downloads minimal bytes.
	*/
	function optimizeAvatarUrl(url) {
		const normalized = normalizeHttpsUrl(url);
		if (!normalized) return "";
		return normalized.replace(/=s\d+-c-k-c0x00ffffff-no-rj/i, "=s32-c-k-c0x00ffffff-no-rj");
	}
	function extractAvatarUrl(authorPhoto) {
		const thumbs = authorPhoto?.thumbnails;
		if (!Array.isArray(thumbs) || thumbs.length === 0) return "";
		return optimizeAvatarUrl(thumbs[0]?.url || "");
	}
	function extractAuthorBadges(authorBadges) {
		const badges = [];
		let authorType = "";
		if (!Array.isArray(authorBadges)) return {
			badges,
			authorType
		};
		for (let i = 0; i < authorBadges.length; i++) {
			const b = authorBadges[i]?.liveChatAuthorBadgeRenderer;
			if (!b) continue;
			const label = b.tooltip || b.accessibility?.accessibilityData?.label || "";
			const iconType = b.icon?.iconType || "";
			const customThumbs = b.customThumbnail?.thumbnails;
			if (iconType === "OWNER") {
				authorType = "owner";
				badges.push({
					type: "icon",
					iconType: "OWNER",
					label: label || "Owner"
				});
			} else if (iconType === "MODERATOR") {
				if (authorType !== "owner") authorType = "moderator";
				badges.push({
					type: "icon",
					iconType: "MODERATOR",
					label: label || "Moderator"
				});
			} else if (iconType === "VERIFIED") badges.push({
				type: "icon",
				iconType: "VERIFIED",
				label: label || "Verified"
			});
			else if (Array.isArray(customThumbs) && customThumbs.length > 0) {
				if (!authorType) authorType = "member";
				const src = normalizeHttpsUrl(customThumbs[0]?.url || "");
				if (src) badges.push({
					type: "img",
					src,
					label
				});
			}
		}
		return {
			badges,
			authorType
		};
	}
	function formatTimestampText(renderer) {
		const direct = extractPlainTextFromInnerTube(renderer?.timestampText);
		if (direct) return direct;
		const usec = Number(renderer?.timestampUsec);
		if (Number.isFinite(usec) && usec > 0) try {
			const d = new Date(Math.floor(usec / 1e3));
			return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
		} catch {
			return "";
		}
		return "";
	}
	/**
	* Parses an InnerTube chat `item` object into a rich Virtual Chat record
	* plus a compact Flow Chat message payload (`flowMsg`).
	*/
	function parseVirtualChatItem(item) {
		if (!item || typeof item !== "object") return null;
		if (item.liveChatTextMessageRenderer) {
			const r = item.liveChatTextMessageRenderer;
			const runs = extractRunsFromInnerTube(r.message);
			if (!hasVisibleRuns(runs)) return null;
			const { badges, authorType } = extractAuthorBadges(r.authorBadges);
			return {
				id: r.id || "",
				authorExternalChannelId: r.authorExternalChannelId || "",
				kind: "normal",
				authorName: extractPlainTextFromInnerTube(r.authorName),
				authorPhoto: extractAvatarUrl(r.authorPhoto),
				authorType,
				badges,
				timestampText: formatTimestampText(r),
				timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
				runs,
				estHeight: DEFAULT_ROW_HEIGHT_NORMAL,
				flowMsg: {
					kind: "normal",
					runs
				}
			};
		}
		if (item.liveChatPaidMessageRenderer) {
			const r = item.liveChatPaidMessageRenderer;
			const amount = extractPlainTextFromInnerTube(r.purchaseAmountText);
			const runs = extractRunsFromInnerTube(r.message);
			if (!amount && !hasVisibleRuns(runs)) return null;
			const { badges, authorType } = extractAuthorBadges(r.authorBadges);
			const headerColor = argbIntToCssColor(r.headerBackgroundColor) || "#1e88e5";
			const bodyColor = argbIntToCssColor(r.bodyBackgroundColor) || headerColor;
			const headerTextColor = argbIntToCssColor(r.headerTextColor) || "#ffffff";
			const bodyTextColor = argbIntToCssColor(r.bodyTextColor) || "#ffffff";
			return {
				id: r.id || "",
				authorExternalChannelId: r.authorExternalChannelId || "",
				kind: "superchat",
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
					kind: "superchat",
					amount,
					accentColor: bodyColor || headerColor,
					runs
				}
			};
		}
		if (item.liveChatPaidStickerRenderer) {
			const r = item.liveChatPaidStickerRenderer;
			const amount = extractPlainTextFromInnerTube(r.purchaseAmountText);
			const thumbs = r.sticker?.thumbnails;
			const stickerUrl = normalizeHttpsUrl((Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1] : null)?.url || "");
			if (!amount && !stickerUrl) return null;
			const { badges, authorType } = extractAuthorBadges(r.authorBadges);
			const bodyColor = argbIntToCssColor(r.backgroundColor) || argbIntToCssColor(r.moneyChipBackgroundColor) || "#1e88e5";
			const bodyTextColor = argbIntToCssColor(r.moneyChipTextColor) || "#ffffff";
			return {
				id: r.id || "",
				authorExternalChannelId: r.authorExternalChannelId || "",
				kind: "supersticker",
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
					kind: "supersticker",
					amount,
					stickerUrl,
					accentColor: bodyColor,
					runs: []
				}
			};
		}
		if (item.liveChatMembershipItemRenderer) {
			const r = item.liveChatMembershipItemRenderer;
			const headerPrimary = extractPlainTextFromInnerTube(r.headerPrimaryText);
			const headerSub = extractPlainTextFromInnerTube(r.headerSubtext);
			const runs = extractRunsFromInnerTube(r.message);
			const badgeText = headerPrimary || headerSub || "メンバーシップ";
			if (!headerPrimary && !headerSub && !hasVisibleRuns(runs)) return null;
			const { badges, authorType } = extractAuthorBadges(r.authorBadges);
			return {
				id: r.id || "",
				authorExternalChannelId: r.authorExternalChannelId || "",
				kind: "membership",
				authorName: extractPlainTextFromInnerTube(r.authorName),
				authorPhoto: extractAvatarUrl(r.authorPhoto),
				authorType: authorType || "member",
				badges,
				timestampText: formatTimestampText(r),
				timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
				badgeText,
				subText: headerPrimary && headerSub ? headerSub : "",
				headerColor: DEFAULT_ACCENT_MEMBERSHIP,
				bodyColor: DEFAULT_ACCENT_MEMBERSHIP,
				headerTextColor: "#ffffff",
				bodyTextColor: "#ffffff",
				runs,
				estHeight: DEFAULT_ROW_HEIGHT_MEMBERSHIP,
				flowMsg: {
					kind: "membership",
					badgeText,
					accentColor: DEFAULT_ACCENT_MEMBERSHIP,
					runs
				}
			};
		}
		if (item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer) {
			const r = item.liveChatSponsorshipsGiftPurchaseAnnouncementRenderer;
			const header = r.header?.liveChatSponsorshipsHeaderRenderer || r.header?.liveChatSponsorshipsHeader || null;
			const runs = extractRunsFromInnerTube(header?.primaryText || r.primaryText);
			if (!hasVisibleRuns(runs)) return null;
			const { badges, authorType } = extractAuthorBadges(header?.authorBadges);
			return {
				id: r.id || "",
				authorExternalChannelId: r.authorExternalChannelId || "",
				kind: "membership",
				authorName: extractPlainTextFromInnerTube(header?.authorName),
				authorPhoto: extractAvatarUrl(header?.authorPhoto),
				authorType: authorType || "member",
				badges,
				timestampText: formatTimestampText(r),
				timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
				badgeText: "ギフト",
				subText: "",
				headerColor: DEFAULT_ACCENT_MEMBERSHIP,
				bodyColor: DEFAULT_ACCENT_MEMBERSHIP,
				headerTextColor: "#ffffff",
				bodyTextColor: "#ffffff",
				runs,
				estHeight: DEFAULT_ROW_HEIGHT_MEMBERSHIP,
				flowMsg: {
					kind: "membership",
					badgeText: "ギフト",
					accentColor: DEFAULT_ACCENT_MEMBERSHIP,
					runs
				}
			};
		}
		if (item.liveChatSponsorshipsGiftRedemptionAnnouncementRenderer) {
			const r = item.liveChatSponsorshipsGiftRedemptionAnnouncementRenderer;
			const runs = extractRunsFromInnerTube(r.message || r.primaryText);
			if (!hasVisibleRuns(runs)) return null;
			const { badges, authorType } = extractAuthorBadges(r.authorBadges);
			return {
				id: r.id || "",
				authorExternalChannelId: r.authorExternalChannelId || "",
				kind: "membership",
				authorName: extractPlainTextFromInnerTube(r.authorName),
				authorPhoto: extractAvatarUrl(r.authorPhoto),
				authorType: authorType || "member",
				badges,
				timestampText: formatTimestampText(r),
				timestampUsec: r.timestampUsec ? Number(r.timestampUsec) : 0,
				badgeText: "メンバー",
				subText: "",
				headerColor: DEFAULT_ACCENT_MEMBERSHIP,
				bodyColor: DEFAULT_ACCENT_MEMBERSHIP,
				headerTextColor: "#ffffff",
				bodyTextColor: "#ffffff",
				runs,
				estHeight: DEFAULT_ROW_HEIGHT_MEMBERSHIP,
				flowMsg: {
					kind: "membership",
					badgeText: "メンバー",
					accentColor: DEFAULT_ACCENT_MEMBERSHIP,
					runs
				}
			};
		}
		return null;
	}
	/**
	* Extracts structured operations from a raw InnerTube `actions` array and optionally
	* returns a stripped `remainingActions` array with heavy message-list actions removed
	* so YouTube's Polymer renderer does zero work for chat rows while keeping polls/banners/input alive.
	*/
	function extractAndStripChatActions(actions, { stripForPolymer = true, stripTicker = true } = {}) {
		const adds = [];
		const replayAdds = [];
		const deletesById = [];
		const deletesByAuthor = [];
		const replacements = [];
		const remainingActions = [];
		if (!Array.isArray(actions)) return {
			adds,
			replayAdds,
			deletesById,
			deletesByAuthor,
			replacements,
			remainingActions
		};
		function processSingleAction(action, replayOffsetMs) {
			if (!action || typeof action !== "object") return false;
			if (action.addChatItemAction?.item) {
				const parsed = parseVirtualChatItem(action.addChatItemAction.item);
				if (parsed) {
					if (replayOffsetMs !== null) replayAdds.push({
						offsetMs: replayOffsetMs,
						item: parsed
					});
					else adds.push(parsed);
				}
				return true;
			}
			if (action.addLiveChatTickerItemAction) return Boolean(stripTicker);
			if (action.markChatItemAsDeletedAction?.targetItemId) {
				deletesById.push(action.markChatItemAsDeletedAction.targetItemId);
				return true;
			}
			if (action.markChatItemsByAuthorAsDeletedAction?.externalChannelId) {
				deletesByAuthor.push(action.markChatItemsByAuthorAsDeletedAction.externalChannelId);
				return true;
			}
			if (action.replaceChatItemAction?.targetItemId && action.replaceChatItemAction.replacementItem) {
				const replacement = parseVirtualChatItem(action.replaceChatItemAction.replacementItem);
				if (replacement) replacements.push({
					targetItemId: action.replaceChatItemAction.targetItemId,
					item: replacement
				});
				return true;
			}
			return false;
		}
		let lastStrippedReplayOffsetRaw = null;
		let lastKeptReplayOffsetMs = -1e400;
		for (let i = 0; i < actions.length; i++) {
			const action = actions[i];
			if (!action || typeof action !== "object") continue;
			if (action.replayChatItemAction && Array.isArray(action.replayChatItemAction.actions)) {
				const rawOffsetStr = action.replayChatItemAction.videoOffsetTimeMsec;
				const rawOffset = Number(rawOffsetStr);
				const offsetMs = Number.isFinite(rawOffset) ? rawOffset : 0;
				const keptSubActions = [];
				for (let j = 0; j < action.replayChatItemAction.actions.length; j++) {
					const sub = action.replayChatItemAction.actions[j];
					const consumed = processSingleAction(sub, offsetMs);
					if (!stripForPolymer || !consumed) keptSubActions.push(sub);
				}
				if (!stripForPolymer) remainingActions.push(action);
				else if (keptSubActions.length > 0) {
					if (offsetMs > lastKeptReplayOffsetMs) lastKeptReplayOffsetMs = offsetMs;
					remainingActions.push({ replayChatItemAction: Object.assign({}, action.replayChatItemAction, { actions: keptSubActions }) });
				} else if (rawOffsetStr !== void 0 && rawOffsetStr !== null) lastStrippedReplayOffsetRaw = String(rawOffsetStr);
				continue;
			}
			const consumed = processSingleAction(action, null);
			if (!stripForPolymer || !consumed) remainingActions.push(action);
		}
		if (stripForPolymer && lastStrippedReplayOffsetRaw !== null && Number(lastStrippedReplayOffsetRaw) > lastKeptReplayOffsetMs) remainingActions.push({ replayChatItemAction: {
			videoOffsetTimeMsec: lastStrippedReplayOffsetRaw,
			actions: []
		} });
		return {
			adds,
			replayAdds,
			deletesById,
			deletesByAuthor,
			replacements,
			remainingActions
		};
	}
	// src/chat/chat-interceptor.js
	var LIVE_CHAT_API_RE = /\/youtubei\/v1\/live_chat\/(get_live_chat|get_live_chat_replay|send_message)(?:\?|$)/i;
	function getRequestUrl(input) {
		if (typeof input === "string") return input;
		if (input && typeof input.url === "string") return input.url;
		if (input && typeof input.href === "string") return input.href;
		return "";
	}
	/**
	* Installs `ytInitialData` + `fetch` interception on `targetWin` inside `/live_chat*`.
	* Callbacks can be attached later via `setConsumer(fn)` — early events arriving before
	* DOM mount are buffered in order and replayed when the consumer attaches.
	*/
	function installLiveChatInterceptor(targetWin, { enabled = true, stripTicker = true } = {}) {
		if (!targetWin) return {
			setEnabled() {},
			setStripTicker() {},
			setConsumer() {},
			isActive: () => false,
			uninstall() {}
		};
		if (targetWin.__ytfcChatInterceptor) {
			targetWin.__ytfcChatInterceptor.setEnabled(enabled);
			targetWin.__ytfcChatInterceptor.setStripTicker(stripTicker);
			return targetWin.__ytfcChatInterceptor;
		}
		let isEnabled = Boolean(enabled);
		let shouldStripTicker = Boolean(stripTicker);
		let consumer = null;
		let bufferedPayloads = [];
		let lastInterceptedInitial = null;
		function emitPayload(payload) {
			if (payload.adds.length === 0 && payload.replayAdds.length === 0 && payload.deletesById.length === 0 && payload.deletesByAuthor.length === 0 && payload.replacements.length === 0) return;
			if (consumer) try {
				consumer(payload);
			} catch {}
			else {
				bufferedPayloads.push(payload);
				if (bufferedPayloads.length > 20) bufferedPayloads.shift();
			}
		}
		function processLiveChatContainer(container, source, isInitial) {
			if (!container || !Array.isArray(container.actions)) return false;
			const extracted = extractAndStripChatActions(container.actions, {
				stripForPolymer: isEnabled,
				stripTicker: shouldStripTicker
			});
			if (isEnabled || shouldStripTicker) container.actions.splice(0, container.actions.length, ...extracted.remainingActions);
			emitPayload({
				source,
				isInitial,
				adds: extracted.adds,
				replayAdds: extracted.replayAdds,
				deletesById: extracted.deletesById,
				deletesByAuthor: extracted.deletesByAuthor,
				replacements: extracted.replacements
			});
			return true;
		}
		function interceptDataObject(data, source, isInitial) {
			if (!data || typeof data !== "object") return false;
			let mutated = false;
			const initialRenderer = data.contents?.liveChatRenderer;
			if (initialRenderer && Array.isArray(initialRenderer.actions)) {
				if (processLiveChatContainer(initialRenderer, source, isInitial)) mutated = true;
			}
			const cont = data.continuationContents?.liveChatContinuation;
			if (cont && Array.isArray(cont.actions)) {
				if (processLiveChatContainer(cont, source, isInitial)) mutated = true;
			}
			if (Array.isArray(data.actions)) {
				if (processLiveChatContainer(data, source, isInitial)) mutated = true;
			}
			if (Array.isArray(data.onResponseReceivedActions)) {
				if (processLiveChatContainer({ actions: data.onResponseReceivedActions }, source, isInitial)) mutated = true;
			}
			return mutated;
		}
		let storedInitialData = targetWin.ytInitialData;
		if (storedInitialData && typeof storedInitialData === "object") {
			lastInterceptedInitial = storedInitialData;
			interceptDataObject(storedInitialData, "initial", true);
		} else try {
			Object.defineProperty(targetWin, "ytInitialData", {
				configurable: true,
				enumerable: true,
				get() {
					return storedInitialData;
				},
				set(val) {
					storedInitialData = val;
					if (val && typeof val === "object" && val !== lastInterceptedInitial) {
						lastInterceptedInitial = val;
						interceptDataObject(val, "initial", true);
					}
				}
			});
		} catch {}
		const origFetch = typeof targetWin.fetch === "function" ? targetWin.fetch.bind(targetWin) : null;
		if (origFetch) {
			const patchedFetch = async function patchedChatFetch(input, init) {
				const url = getRequestUrl(input);
				const match = LIVE_CHAT_API_RE.exec(url);
				if (!match || !isEnabled && !shouldStripTicker) return origFetch(input, init);
				const apiKind = match[1];
				const response = await origFetch(input, init);
				if (!response || !response.ok) return response;
				try {
					const json = await response.clone().json();
					if (!interceptDataObject(json, apiKind, false)) return response;
					const HeadersCtor = targetWin.Headers || Headers;
					const ResponseCtor = targetWin.Response || Response;
					const headers = new HeadersCtor(response.headers);
					headers.delete("content-length");
					headers.delete("content-encoding");
					return new ResponseCtor(JSON.stringify(json), {
						status: response.status,
						statusText: response.statusText,
						headers
					});
				} catch {
					return response;
				}
			};
			try {
				targetWin.fetch = patchedFetch;
			} catch {}
		}
		const XhrCtor = targetWin.XMLHttpRequest;
		const xhrProto = XhrCtor && XhrCtor.prototype;
		let origXhrOpen = null;
		let origXhrSend = null;
		if (xhrProto && typeof xhrProto.open === "function" && typeof xhrProto.send === "function") {
			origXhrOpen = xhrProto.open;
			origXhrSend = xhrProto.send;
			const responseTextDesc = Object.getOwnPropertyDescriptor(xhrProto, "responseText");
			const responseDesc = Object.getOwnPropertyDescriptor(xhrProto, "response");
			const origResponseTextGet = responseTextDesc && responseTextDesc.get;
			const origResponseGet = responseDesc && responseDesc.get;
			xhrProto.open = function patchedXhrOpen(method, url, ...rest) {
				try {
					const match = LIVE_CHAT_API_RE.exec(String(url || ""));
					this.__ytfcApiKind = match ? match[1] : "";
					this.__ytfcIntercepted = false;
					this.__ytfcPatchedText = null;
					this.__ytfcPatchedJson = null;
				} catch {}
				return origXhrOpen.call(this, method, url, ...rest);
			};
			xhrProto.send = function patchedXhrSend(...args) {
				const apiKind = this.__ytfcApiKind;
				if (apiKind && (isEnabled || shouldStripTicker) && (origResponseTextGet || origResponseGet)) {
					const xhr = this;
					const ensureIntercepted = () => {
						if (xhr.__ytfcIntercepted || xhr.readyState !== 4) return;
						xhr.__ytfcIntercepted = true;
						if (xhr.status < 200 || xhr.status >= 300) return;
						try {
							const respType = xhr.responseType || "";
							let json = null;
							if (respType === "json" && origResponseGet) {
								const rawObj = origResponseGet.call(xhr);
								if (rawObj && typeof rawObj === "object") json = rawObj;
							} else if ((respType === "" || respType === "text") && origResponseTextGet) {
								const rawText = origResponseTextGet.call(xhr);
								if (typeof rawText === "string" && rawText.length > 0) {
									const cleaned = rawText.startsWith(")]}'") ? rawText.slice(rawText.indexOf("\n") + 1) : rawText;
									json = JSON.parse(cleaned);
								}
							}
							if (json && interceptDataObject(json, apiKind, false)) {
								xhr.__ytfcPatchedJson = json;
								xhr.__ytfcPatchedText = JSON.stringify(json);
							}
						} catch {}
					};
					if (origResponseTextGet) try {
						Object.defineProperty(xhr, "responseText", {
							configurable: true,
							get() {
								ensureIntercepted();
								if (xhr.__ytfcPatchedText !== null) return xhr.__ytfcPatchedText;
								return origResponseTextGet.call(xhr);
							}
						});
					} catch {}
					if (origResponseGet) try {
						Object.defineProperty(xhr, "response", {
							configurable: true,
							get() {
								ensureIntercepted();
								if (xhr.responseType === "json" && xhr.__ytfcPatchedJson !== null) return xhr.__ytfcPatchedJson;
								if ((!xhr.responseType || xhr.responseType === "text") && xhr.__ytfcPatchedText !== null) return xhr.__ytfcPatchedText;
								return origResponseGet.call(xhr);
							}
						});
					} catch {}
					if (typeof xhr.addEventListener === "function") xhr.addEventListener("load", ensureIntercepted, { once: true });
				}
				return origXhrSend.apply(this, args);
			};
		}
		const controller = {
			setEnabled(next) {
				isEnabled = Boolean(next);
			},
			setStripTicker(next) {
				shouldStripTicker = Boolean(next);
			},
			setConsumer(fn) {
				consumer = typeof fn === "function" ? fn : null;
				if (consumer && targetWin.ytInitialData && typeof targetWin.ytInitialData === "object" && targetWin.ytInitialData !== lastInterceptedInitial) {
					lastInterceptedInitial = targetWin.ytInitialData;
					interceptDataObject(targetWin.ytInitialData, "initial", true);
				}
				if (consumer && bufferedPayloads.length > 0) {
					const queued = bufferedPayloads;
					bufferedPayloads = [];
					for (let i = 0; i < queued.length; i++) try {
						consumer(queued[i]);
					} catch {}
				}
			},
			isActive() {
				return isEnabled && Boolean(origFetch || origXhrOpen);
			},
			uninstall() {
				consumer = null;
				bufferedPayloads = [];
				if (origFetch) try {
					targetWin.fetch = origFetch;
				} catch {}
				if (xhrProto && origXhrOpen && origXhrSend) try {
					xhrProto.open = origXhrOpen;
					xhrProto.send = origXhrSend;
				} catch {}
				try {
					delete targetWin.__ytfcChatInterceptor;
				} catch {}
			}
		};
		try {
			targetWin.__ytfcChatInterceptor = controller;
		} catch {}
		return controller;
	}
	// src/optimizer/cpu-tamer.js
	var BG_MIN_INTERVAL_MS = 1e3;
	var BG_MIN_TIMEOUT_MS = 250;
	var VISIBLE_MIN_INTERVAL_MS = 32;
	var RAF_SAFETY_FALLBACK_MS = 120;
	var COALESCE_WINDOW_MS = 8;
	function invokeTimerCallback(targetWin, fn, args) {
		if (typeof fn === "function") {
			fn.apply(targetWin, args);
			return;
		}
		if (typeof fn === "string" && typeof targetWin.eval === "function") targetWin.eval(fn);
	}
	/**
	* Installs coalesced rAF timer scheduling on `targetWin`.
	* Returns a controller `{ setEnabled, getStats, uninstall }`.
	*/
	function installCpuTamer(targetWin, { enabled = true } = {}) {
		if (!targetWin || typeof targetWin.setTimeout !== "function") return {
			setEnabled() {},
			getStats: () => ({
				activeTimers: 0,
				flushes: 0
			}),
			uninstall() {}
		};
		if (targetWin.__ytfcCpuTamerController) {
			targetWin.__ytfcCpuTamerController.setEnabled(enabled);
			return targetWin.__ytfcCpuTamerController;
		}
		const origSetTimeout = targetWin.setTimeout.bind(targetWin);
		const origClearTimeout = targetWin.clearTimeout.bind(targetWin);
		const origSetInterval = targetWin.setInterval.bind(targetWin);
		const origClearInterval = targetWin.clearInterval.bind(targetWin);
		const origRAF = typeof targetWin.requestAnimationFrame === "function" ? targetWin.requestAnimationFrame.bind(targetWin) : (cb) => origSetTimeout(() => cb(nowMs()), 16);
		const origCancelRAF = typeof targetWin.cancelAnimationFrame === "function" ? targetWin.cancelAnimationFrame.bind(targetWin) : (id) => origClearTimeout(id);
		const perf = targetWin.performance;
		const nowMs = () => perf && typeof perf.now === "function" ? perf.now() : Date.now();
		const isHidden = () => Boolean(targetWin.document && targetWin.document.hidden);
		let isEnabled = Boolean(enabled);
		let nextSyntheticId = 1e6;
		const tasks = /* @__PURE__ */ new Map();
		let wakeTimerId = null;
		let wakeTargetAt = 1e400;
		let rafPendingId = 0;
		let rafFallbackId = null;
		let flushCount = 0;
		function clearWakeSchedule() {
			if (wakeTimerId !== null) {
				origClearTimeout(wakeTimerId);
				wakeTimerId = null;
				wakeTargetAt = 1e400;
			}
		}
		function clearRafSchedule() {
			if (rafPendingId) {
				origCancelRAF(rafPendingId);
				rafPendingId = 0;
			}
			if (rafFallbackId !== null) {
				origClearTimeout(rafFallbackId);
				rafFallbackId = null;
			}
		}
		function schedulePump() {
			if (tasks.size === 0) {
				clearWakeSchedule();
				clearRafSchedule();
				return;
			}
			let earliest = 1e400;
			for (const task of tasks.values()) if (task.dueAt < earliest) earliest = task.dueAt;
			const now = nowMs();
			const waitMs = Math.max(0, earliest - now);
			if (waitMs <= COALESCE_WINDOW_MS) {
				clearWakeSchedule();
				scheduleFrameFlush();
				return;
			}
			if (wakeTimerId === null || earliest + 2 < wakeTargetAt) {
				clearWakeSchedule();
				wakeTargetAt = earliest;
				wakeTimerId = origSetTimeout(() => {
					wakeTimerId = null;
					wakeTargetAt = 1e400;
					scheduleFrameFlush();
				}, waitMs);
			}
		}
		function scheduleFrameFlush() {
			if (tasks.size === 0) return;
			if (isHidden()) {
				if (rafPendingId || rafFallbackId !== null) return;
				rafFallbackId = origSetTimeout(() => {
					rafFallbackId = null;
					flushDueTasks();
				}, 0);
				return;
			}
			if (rafPendingId) return;
			rafPendingId = origRAF(() => {
				rafPendingId = 0;
				if (rafFallbackId !== null) {
					origClearTimeout(rafFallbackId);
					rafFallbackId = null;
				}
				flushDueTasks();
			});
			if (rafFallbackId === null) rafFallbackId = origSetTimeout(() => {
				rafFallbackId = null;
				if (rafPendingId) {
					origCancelRAF(rafPendingId);
					rafPendingId = 0;
				}
				flushDueTasks();
			}, RAF_SAFETY_FALLBACK_MS);
		}
		function flushDueTasks() {
			if (tasks.size === 0) return;
			flushCount++;
			const now = nowMs();
			const hidden = isHidden();
			const dueList = [];
			for (const task of tasks.values()) if (task.dueAt <= now + COALESCE_WINDOW_MS) dueList.push(task);
			for (let i = 0; i < dueList.length; i++) {
				const task = dueList[i];
				if (!tasks.has(task.id)) continue;
				if (task.isInterval) task.dueAt = now + (hidden ? Math.max(task.interval, BG_MIN_INTERVAL_MS) : Math.max(task.interval, VISIBLE_MIN_INTERVAL_MS));
				else tasks.delete(task.id);
				try {
					invokeTimerCallback(targetWin, task.fn, task.args);
				} catch (err) {
					origSetTimeout(() => {
						throw err;
					}, 0);
				}
			}
			schedulePump();
		}
		function normalizeDelay(delay) {
			const n = Number(delay);
			return Number.isFinite(n) && n > 0 ? n : 0;
		}
		function patchedSetTimeout(fn, delay = 0, ...args) {
			if (!isEnabled) return origSetTimeout(fn, delay, ...args);
			const rawDelay = normalizeDelay(delay);
			const hidden = isHidden();
			if (rawDelay === 0 && !hidden) return origSetTimeout(fn, 0, ...args);
			const effectiveDelay = hidden && rawDelay > 0 ? Math.max(rawDelay, BG_MIN_TIMEOUT_MS) : rawDelay;
			const id = ++nextSyntheticId;
			tasks.set(id, {
				id,
				fn,
				args,
				interval: 0,
				dueAt: nowMs() + effectiveDelay,
				isInterval: false
			});
			schedulePump();
			return id;
		}
		function patchedSetInterval(fn, delay = 0, ...args) {
			if (!isEnabled) return origSetInterval(fn, delay, ...args);
			const rawDelay = normalizeDelay(delay);
			const effectiveDelay = isHidden() ? Math.max(rawDelay, BG_MIN_INTERVAL_MS) : Math.max(rawDelay, VISIBLE_MIN_INTERVAL_MS);
			const id = ++nextSyntheticId;
			tasks.set(id, {
				id,
				fn,
				args,
				interval: rawDelay,
				dueAt: nowMs() + effectiveDelay,
				isInterval: true
			});
			schedulePump();
			return id;
		}
		function patchedClearTimer(id) {
			if (tasks.delete(id)) {
				if (tasks.size === 0) {
					clearWakeSchedule();
					clearRafSchedule();
				}
				return;
			}
			origClearTimeout(id);
			origClearInterval(id);
		}
		const onVisibilityChange = () => {
			if (tasks.size === 0) return;
			if (!isHidden()) {
				clearRafSchedule();
				clearWakeSchedule();
				const now = nowMs();
				for (const task of tasks.values()) if (task.isInterval && task.dueAt > now + Math.max(task.interval, VISIBLE_MIN_INTERVAL_MS)) task.dueAt = now + Math.max(task.interval, VISIBLE_MIN_INTERVAL_MS);
				schedulePump();
			} else {
				clearRafSchedule();
				schedulePump();
			}
		};
		if (targetWin.document && typeof targetWin.document.addEventListener === "function") targetWin.document.addEventListener("visibilitychange", onVisibilityChange, { passive: true });
		try {
			targetWin.setTimeout = patchedSetTimeout;
			targetWin.clearTimeout = patchedClearTimer;
			targetWin.setInterval = patchedSetInterval;
			targetWin.clearInterval = patchedClearTimer;
		} catch {}
		const controller = {
			setEnabled(next) {
				isEnabled = Boolean(next);
				if (!isEnabled && tasks.size > 0) schedulePump();
			},
			getStats() {
				return {
					enabled: isEnabled,
					activeTimers: tasks.size,
					flushes: flushCount
				};
			},
			uninstall() {
				clearWakeSchedule();
				clearRafSchedule();
				tasks.clear();
				if (targetWin.document && typeof targetWin.document.removeEventListener === "function") targetWin.document.removeEventListener("visibilitychange", onVisibilityChange);
				try {
					targetWin.setTimeout = origSetTimeout;
					targetWin.clearTimeout = origClearTimeout;
					targetWin.setInterval = origSetInterval;
					targetWin.clearInterval = origClearInterval;
					delete targetWin.__ytfcCpuTamerController;
				} catch {}
			}
		};
		try {
			targetWin.__ytfcCpuTamerController = controller;
		} catch {}
		return controller;
	}
	// src/styles/render-lite.css?raw
	var render_lite_default = "/* ---------------------------------------------------------------------------\n * Render & Memory Lightweighting Styles (scoped to html.ytfc-render-lite)\n * Follows Modern Web Guidance: content-visibility + contain-intrinsic-size\n * with @supports fallbacks, never applied to above-the-fold player elements.\n * --------------------------------------------------------------------------- */\n\n/* 1. Disable Ambient Mode / Cinematics GPU canvas completely */\nhtml.ytfc-render-lite #cinematics,\nhtml.ytfc-render-lite #cinematics-container,\nhtml.ytfc-render-lite canvas.ytp-cinematics-canvas {\n  display: none !important;\n  visibility: hidden !important;\n  pointer-events: none !important;\n}\n@supports (content-visibility: hidden) {\n  html.ytfc-render-lite #cinematics,\n  html.ytfc-render-lite #cinematics-container {\n    content-visibility: hidden !important;\n  }\n}\n\n/* 2. Stop live viewer/like rolling-number animation churn */\nhtml.ytfc-render-lite yt-animated-rolling-number,\nhtml.ytfc-render-lite yt-animated-rolling-number *,\nhtml.ytfc-render-lite yt-animated-rolling-character,\nhtml.ytfc-render-lite yt-animated-rolling-character * {\n  animation: none !important;\n  transition: none !important;\n  will-change: auto !important;\n}\n\n/* 3. Defer rendering & isolate layout for below-the-fold heavy sections */\nhtml.ytfc-render-lite #comments ytd-comment-thread-renderer,\nhtml.ytfc-render-lite #related ytd-compact-video-renderer,\nhtml.ytfc-render-lite #related yt-lockup-view-model,\nhtml.ytfc-render-lite ytd-rich-grid-renderer ytd-rich-item-renderer {\n  content-visibility: auto;\n  contain-intrinsic-size: auto none auto 110px;\n}\n\nhtml.ytfc-render-lite ytd-comments#comments {\n  content-visibility: auto;\n  contain-intrinsic-size: auto none auto 600px;\n}\n\n@supports not (content-visibility: auto) {\n  html.ytfc-render-lite #comments ytd-comment-thread-renderer,\n  html.ytfc-render-lite #related ytd-compact-video-renderer,\n  html.ytfc-render-lite #related yt-lockup-view-model,\n  html.ytfc-render-lite ytd-rich-grid-renderer ytd-rich-item-renderer,\n  html.ytfc-render-lite ytd-comments#comments {\n    contain: layout style paint;\n  }\n}\n\n/* 4. Reduce GPU layer / repaint waste in Live Chat chrome & fallback native list */\nhtml.ytfc-hide-ticker yt-live-chat-ticker-renderer {\n  display: none !important;\n}\n@supports (content-visibility: hidden) {\n  html.ytfc-hide-ticker yt-live-chat-ticker-renderer {\n    content-visibility: hidden !important;\n  }\n}\n\nhtml.ytfc-render-lite yt-live-chat-ticker-renderer yt-live-chat-ticker-paid-message-item-renderer,\nhtml.ytfc-render-lite yt-live-chat-ticker-renderer yt-live-chat-ticker-sponsor-item-renderer {\n  contain: layout style paint;\n  will-change: auto !important;\n}\n\nhtml.ytfc-render-lite yt-live-chat-item-list-renderer #items > * {\n  contain: layout style;\n  will-change: auto !important;\n}\n\nhtml.ytfc-render-lite yt-live-chat-renderer #action-panel,\nhtml.ytfc-render-lite yt-live-chat-renderer #panel-pages {\n  contain: layout style;\n}\n\n/* 5. Remove expensive animated thumbnail hover preview overlays & skeleton shimmers */\nhtml.ytfc-render-lite ytd-moving-thumbnail-renderer,\nhtml.ytfc-render-lite .ytp-ce-element-shadow {\n  display: none !important;\n}\n\nhtml.ytfc-render-lite .yt-spec-touch-feedback-shape__fill,\nhtml.ytfc-render-lite tp-yt-paper-ripple {\n  transition: none !important;\n  animation: none !important;\n}\n\n/* 6. Background Tab Super-Saver: freeze all non-essential CSS animations while hidden */\nhtml.ytfc-render-lite.ytfc-tab-hidden *,\nhtml.ytfc-render-lite.ytfc-tab-hidden *::before,\nhtml.ytfc-render-lite.ytfc-tab-hidden *::after {\n  animation-play-state: paused !important;\n  transition: none !important;\n}\n";
	// src/optimizer/engine-tamer.js
	var RENDER_LITE_STYLE_ID = "ytfc-render-lite-styles";
	var RENDER_LITE_CLASS = "ytfc-render-lite";
	var HIDE_TICKER_CLASS = "ytfc-hide-ticker";
	var TAB_HIDDEN_CLASS = "ytfc-tab-hidden";
	var MEMORY_SWEEP_INTERVAL_MS = 15e3;
	var MAX_TICKER_ITEMS = 12;
	function isCinematicsCanvas(canvas) {
		if (!canvas || typeof canvas !== "object") return false;
		try {
			if (canvas.classList && canvas.classList.contains("ytp-cinematics-canvas")) return true;
			if (typeof canvas.closest === "function" && canvas.closest("#cinematics, #cinematics-container")) return true;
		} catch {}
		return false;
	}
	/**
	* Installs lightweight rendering CSS, Ambient Mode canvas draw short-circuiting,
	* background animation suspension, and periodic safe DOM/media memory hygiene.
	*/
	function installRenderLiteOptimizer(targetWin, { enabled = true, disableTicker = true } = {}) {
		if (!targetWin || !targetWin.document) return {
			setEnabled() {},
			setDisableTicker() {},
			runMemorySweep() {},
			getStats: () => ({
				enabled: false,
				skippedCanvasDraws: 0
			}),
			uninstall() {}
		};
		if (targetWin.__ytfcRenderLiteController) {
			targetWin.__ytfcRenderLiteController.setEnabled(enabled);
			targetWin.__ytfcRenderLiteController.setDisableTicker(disableTicker);
			return targetWin.__ytfcRenderLiteController;
		}
		const doc = targetWin.document;
		let isEnabled = Boolean(enabled);
		let isTickerDisabled = Boolean(disableTicker);
		let skippedCanvasDraws = 0;
		let sweepTimerId = null;
		function ensureStyleInjected() {
			if (!doc.documentElement) return;
			if (doc.getElementById(RENDER_LITE_STYLE_ID)) return;
			try {
				const styleEl = doc.createElement("style");
				styleEl.id = RENDER_LITE_STYLE_ID;
				styleEl.textContent = render_lite_default;
				(doc.head || doc.documentElement).appendChild(styleEl);
			} catch {}
		}
		function syncRootClasses() {
			const root = doc.documentElement;
			if (!root) return;
			root.classList.toggle(RENDER_LITE_CLASS, isEnabled);
			root.classList.toggle(HIDE_TICKER_CLASS, isTickerDisabled);
			root.classList.toggle(TAB_HIDDEN_CLASS, isEnabled && Boolean(doc.hidden));
		}
		function clearNativeTickerItems() {
			if (!isTickerDisabled || !doc.body) return;
			try {
				const tickerItems = doc.querySelector("yt-live-chat-ticker-renderer #items");
				if (tickerItems && tickerItems.children.length > 0) tickerItems.textContent = "";
			} catch {}
		}
		let origDrawImage = null;
		const ctx2dProto = targetWin.CanvasRenderingContext2D && targetWin.CanvasRenderingContext2D.prototype;
		if (ctx2dProto && typeof ctx2dProto.drawImage === "function") {
			origDrawImage = ctx2dProto.drawImage;
			try {
				ctx2dProto.drawImage = function patchedDrawImage(...args) {
					if (isEnabled && this && isCinematicsCanvas(this.canvas)) {
						skippedCanvasDraws++;
						return;
					}
					return origDrawImage.apply(this, args);
				};
			} catch {
				origDrawImage = null;
			}
		}
		function runMemorySweep() {
			if (!isEnabled || !doc.body) return;
			try {
				const imgs = doc.querySelectorAll("#related img:not([decoding=\"async\"]), #comments img:not([decoding=\"async\"]), ytd-thumbnail img:not([decoding=\"async\"])");
				for (let i = 0; i < imgs.length; i++) {
					const img = imgs[i];
					img.decoding = "async";
					if (!img.getAttribute("loading")) img.setAttribute("loading", "lazy");
				}
				const tickerItems = doc.querySelector("yt-live-chat-ticker-renderer #items");
				if (tickerItems) {
					if (isTickerDisabled) {
						if (tickerItems.children.length > 0) tickerItems.textContent = "";
					} else if (tickerItems.children.length > MAX_TICKER_ITEMS) while (tickerItems.children.length > MAX_TICKER_ITEMS) tickerItems.lastElementChild?.remove();
				}
			} catch {}
		}
		function releasePreviewVideos() {
			if (!isEnabled || !doc.body) return;
			try {
				const previews = doc.querySelectorAll("ytd-video-preview video");
				for (let i = 0; i < previews.length; i++) {
					const v = previews[i];
					if (!v.paused) v.pause();
					v.removeAttribute("src");
					v.load();
				}
			} catch {}
		}
		const onVisibilityChange = () => {
			syncRootClasses();
			if (isEnabled && doc.hidden) releasePreviewVideos();
		};
		const onDomReady = () => {
			ensureStyleInjected();
			syncRootClasses();
			runMemorySweep();
		};
		const onNavigateFinish = () => {
			if (!isEnabled) return;
			releasePreviewVideos();
			runMemorySweep();
		};
		if (doc.documentElement) {
			ensureStyleInjected();
			syncRootClasses();
		}
		if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", onDomReady, { once: true });
		doc.addEventListener("visibilitychange", onVisibilityChange, { passive: true });
		if (typeof targetWin.addEventListener === "function") targetWin.addEventListener("yt-navigate-finish", onNavigateFinish, { passive: true });
		function syncSweepTimer() {
			if (isEnabled && sweepTimerId === null) sweepTimerId = nativeSetInterval(() => {
				if (!doc.hidden) runMemorySweep();
			}, MEMORY_SWEEP_INTERVAL_MS);
			else if (!isEnabled && sweepTimerId !== null) {
				nativeClearInterval(sweepTimerId);
				sweepTimerId = null;
			}
		}
		syncSweepTimer();
		const controller = {
			setEnabled(next) {
				isEnabled = Boolean(next);
				ensureStyleInjected();
				syncRootClasses();
				syncSweepTimer();
				if (isEnabled) runMemorySweep();
			},
			setDisableTicker(next) {
				isTickerDisabled = Boolean(next);
				ensureStyleInjected();
				syncRootClasses();
				if (isTickerDisabled) clearNativeTickerItems();
			},
			runMemorySweep,
			getStats() {
				return {
					enabled: isEnabled,
					skippedCanvasDraws
				};
			},
			uninstall() {
				if (sweepTimerId !== null) {
					nativeClearInterval(sweepTimerId);
					sweepTimerId = null;
				}
				doc.removeEventListener("visibilitychange", onVisibilityChange);
				if (typeof targetWin.removeEventListener === "function") targetWin.removeEventListener("yt-navigate-finish", onNavigateFinish);
				if (ctx2dProto && origDrawImage) try {
					ctx2dProto.drawImage = origDrawImage;
				} catch {}
				const root = doc.documentElement;
				if (root) root.classList.remove(RENDER_LITE_CLASS, HIDE_TICKER_CLASS, TAB_HIDDEN_CLASS);
				doc.getElementById(RENDER_LITE_STYLE_ID)?.remove();
				try {
					delete targetWin.__ytfcRenderLiteController;
				} catch {}
			}
		};
		try {
			targetWin.__ytfcRenderLiteController = controller;
		} catch {}
		return controller;
	}
	// src/optimizer/resource-locks.js
	var IDB_IDLE_CLOSE_DELAY_MS = 4e3;
	var IDB_RECENT_TX_GRACE_MS = 2500;
	/**
	* Installs Web Locks bypass & idle IndexedDB handle auto-closing on `targetWin`.
	* Returns a controller `{ setEnabled, releaseIdleDatabases, getStats, uninstall }`.
	*/
	function installResourceLocksUnholder(targetWin, { enabled = true } = {}) {
		if (!targetWin) return {
			setEnabled() {},
			releaseIdleDatabases() {},
			getStats: () => ({
				enabled: false,
				trackedDbs: 0,
				releasedLocks: 0,
				closedDbs: 0
			}),
			uninstall() {}
		};
		if (targetWin.__ytfcResourceLocksController) {
			targetWin.__ytfcResourceLocksController.setEnabled(enabled);
			return targetWin.__ytfcResourceLocksController;
		}
		const origSetTimeout = targetWin.setTimeout.bind(targetWin);
		const origClearTimeout = targetWin.clearTimeout.bind(targetWin);
		let isEnabled = Boolean(enabled);
		let releasedLocksCount = 0;
		let closedDbsCount = 0;
		let hideCloseTimerId = null;
		let origLocksRequest = null;
		let origLocksQuery = null;
		const locksObj = targetWin.navigator && targetWin.navigator.locks;
		if (locksObj && typeof locksObj.request === "function") {
			origLocksRequest = locksObj.request.bind(locksObj);
			if (typeof locksObj.query === "function") origLocksQuery = locksObj.query.bind(locksObj);
			const patchedRequest = function request(name, optionsOrCallback, maybeCallback) {
				if (!isEnabled) return origLocksRequest(name, optionsOrCallback, maybeCallback);
				let options = {};
				let callback = null;
				if (typeof optionsOrCallback === "function") callback = optionsOrCallback;
				else {
					options = optionsOrCallback && typeof optionsOrCallback === "object" ? optionsOrCallback : {};
					callback = maybeCallback;
				}
				if (typeof callback !== "function") return origLocksRequest(name, optionsOrCallback, maybeCallback);
				if (options.signal && options.signal.aborted) {
					const abortErr = options.signal.reason || /* @__PURE__ */ new Error("The lock request is aborted.");
					return Promise.reject(abortErr);
				}
				releasedLocksCount++;
				const syntheticLock = Object.freeze({
					name: String(name),
					mode: options.mode === "shared" ? "shared" : "exclusive"
				});
				return Promise.resolve().then(() => callback(syntheticLock));
			};
			const patchedQuery = function query() {
				if (!isEnabled && origLocksQuery) return origLocksQuery();
				return Promise.resolve({
					held: [],
					pending: []
				});
			};
			try {
				Object.defineProperty(locksObj, "request", {
					value: patchedRequest,
					configurable: true,
					writable: true
				});
				if (origLocksQuery) Object.defineProperty(locksObj, "query", {
					value: patchedQuery,
					configurable: true,
					writable: true
				});
			} catch {
				try {
					locksObj.request = patchedRequest;
					if (origLocksQuery) locksObj.query = patchedQuery;
				} catch {}
			}
		}
		const hasWeakRef = typeof WeakRef === "function";
		const trackedDbs = /* @__PURE__ */ new Set();
		const idbObj = targetWin.indexedDB;
		let origIdbOpen = null;
		function trackDatabase(db) {
			if (!db || typeof db.close !== "function" || db.__ytfcTracked) return;
			const entry = {
				ref: hasWeakRef ? new WeakRef(db) : db,
				lastActivityAt: Date.now(),
				closed: false
			};
			trackedDbs.add(entry);
			try {
				db.__ytfcTracked = true;
			} catch {}
			if (typeof db.transaction === "function") {
				const origTx = db.transaction.bind(db);
				try {
					db.transaction = function patchedTransaction(...args) {
						entry.lastActivityAt = Date.now();
						return origTx(...args);
					};
				} catch {}
			}
			if (typeof db.addEventListener === "function") db.addEventListener("close", () => {
				entry.closed = true;
				trackedDbs.delete(entry);
			}, { once: true });
		}
		if (idbObj && typeof idbObj.open === "function") {
			origIdbOpen = idbObj.open.bind(idbObj);
			const patchedOpen = function open(...args) {
				const req = origIdbOpen(...args);
				if (req && typeof req.addEventListener === "function") req.addEventListener("success", () => {
					if (req.result) trackDatabase(req.result);
				}, { once: true });
				return req;
			};
			try {
				Object.defineProperty(idbObj, "open", {
					value: patchedOpen,
					configurable: true,
					writable: true
				});
			} catch {
				try {
					idbObj.open = patchedOpen;
				} catch {}
			}
		}
		function releaseIdleDatabases(force = false) {
			if (!isEnabled) return 0;
			const now = Date.now();
			let closedNow = 0;
			for (const entry of Array.from(trackedDbs)) {
				const db = hasWeakRef ? entry.ref.deref() : entry.ref;
				if (!db || entry.closed) {
					trackedDbs.delete(entry);
					continue;
				}
				if (!force && now - entry.lastActivityAt < IDB_RECENT_TX_GRACE_MS) continue;
				try {
					db.close();
					entry.closed = true;
					trackedDbs.delete(entry);
					closedDbsCount++;
					closedNow++;
				} catch {
					trackedDbs.delete(entry);
				}
			}
			return closedNow;
		}
		function clearHideTimer() {
			if (hideCloseTimerId !== null) {
				origClearTimeout(hideCloseTimerId);
				hideCloseTimerId = null;
			}
		}
		const onVisibilityChange = () => {
			clearHideTimer();
			if (!isEnabled) return;
			if (targetWin.document && targetWin.document.hidden) hideCloseTimerId = origSetTimeout(() => {
				hideCloseTimerId = null;
				if (targetWin.document && targetWin.document.hidden) releaseIdleDatabases(false);
			}, IDB_IDLE_CLOSE_DELAY_MS);
		};
		const onPageHideOrFreeze = () => {
			clearHideTimer();
			releaseIdleDatabases(true);
		};
		if (targetWin.document && typeof targetWin.document.addEventListener === "function") {
			targetWin.document.addEventListener("visibilitychange", onVisibilityChange, { passive: true });
			targetWin.document.addEventListener("freeze", onPageHideOrFreeze, { passive: true });
		}
		if (typeof targetWin.addEventListener === "function") targetWin.addEventListener("pagehide", onPageHideOrFreeze, { passive: true });
		const controller = {
			setEnabled(next) {
				isEnabled = Boolean(next);
				if (!isEnabled) clearHideTimer();
			},
			releaseIdleDatabases,
			getStats() {
				return {
					enabled: isEnabled,
					trackedDbs: trackedDbs.size,
					releasedLocks: releasedLocksCount,
					closedDbs: closedDbsCount
				};
			},
			uninstall() {
				clearHideTimer();
				if (targetWin.document && typeof targetWin.document.removeEventListener === "function") {
					targetWin.document.removeEventListener("visibilitychange", onVisibilityChange);
					targetWin.document.removeEventListener("freeze", onPageHideOrFreeze);
				}
				if (typeof targetWin.removeEventListener === "function") targetWin.removeEventListener("pagehide", onPageHideOrFreeze);
				if (locksObj && origLocksRequest) try {
					locksObj.request = origLocksRequest;
					if (origLocksQuery) locksObj.query = origLocksQuery;
				} catch {}
				if (idbObj && origIdbOpen) try {
					idbObj.open = origIdbOpen;
				} catch {}
				try {
					delete targetWin.__ytfcResourceLocksController;
				} catch {}
			}
		};
		try {
			targetWin.__ytfcResourceLocksController = controller;
		} catch {}
		return controller;
	}
	// src/optimizer/bootstrap.js
	function initOptimizers() {
		const pageWin = getPageWindow();
		const initialSettings = loadSettings();
		const isLiveChatFrame = window.location.pathname.startsWith("/live_chat");
		const cpuTamer = installCpuTamer(pageWin, { enabled: initialSettings.optCpuTamer });
		const resourceLocks = installResourceLocksUnholder(pageWin, { enabled: initialSettings.optResourceLocks });
		const renderLite = installRenderLiteOptimizer(pageWin, {
			enabled: initialSettings.optRenderLite,
			disableTicker: initialSettings.optDisableTicker
		});
		const chatInterceptor = isLiveChatFrame ? installLiveChatInterceptor(pageWin, {
			enabled: initialSettings.optVirtualChat,
			stripTicker: initialSettings.optDisableTicker
		}) : null;
		function applySettings(nextRaw) {
			const s = sanitizeSettings(nextRaw);
			cpuTamer.setEnabled(s.optCpuTamer);
			resourceLocks.setEnabled(s.optResourceLocks);
			renderLite.setEnabled(s.optRenderLite);
			renderLite.setDisableTicker(s.optDisableTicker);
			if (chatInterceptor) chatInterceptor.setStripTicker(s.optDisableTicker);
		}
		if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal) => {
			applySettings(newVal);
		});
		return {
			initialSettings,
			cpuTamer,
			resourceLocks,
			renderLite,
			chatInterceptor,
			applySettings
		};
	}
	// src/embed/embed-chat-client.js
	var VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
	function readCookie(name) {
		try {
			const raw = typeof document !== "undefined" ? document.cookie : "";
			if (!raw) return "";
			const prefix = `${name}=`;
			const parts = raw.split(";");
			for (let i = 0; i < parts.length; i++) {
				const part = parts[i].trim();
				if (part.startsWith(prefix)) return part.slice(prefix.length);
			}
		} catch {}
		return "";
	}
	async function buildSapisidHash(origin) {
		const sapisid = readCookie("SAPISID") || readCookie("__Secure-3PAPISID");
		if (!sapisid) return "";
		const subtle = globalThis.crypto?.subtle;
		if (!subtle || typeof subtle.digest !== "function" || typeof TextEncoder !== "function") return "";
		try {
			const ts = Math.floor(Date.now() / 1e3);
			const data = new TextEncoder().encode(`${ts} ${sapisid} ${origin}`);
			const digest = await subtle.digest("SHA-1", data);
			const bytes = new Uint8Array(digest);
			let hex = "";
			for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
			return `SAPISIDHASH ${ts}_${hex}`;
		} catch {
			return "";
		}
	}
	function createEmbedChatClient({ isEmbed = true, getVideoEl, getPlayerEl, isIngestionActive, onMessages }) {
		const MAX_SEEN_IDS = 2e3;
		const seenIds = /* @__PURE__ */ new Set();
		let currentVideoId = "";
		let noChatVideoId = "";
		let mode = null;
		let running = false;
		let generation = 0;
		let apiKey = "";
		let clientVersion = "";
		let visitorData = "";
		let hl = "";
		let gl = "";
		let authUser = "";
		let delegatedSessionId = "";
		let initialContinuation = "";
		let nextContinuation = "";
		let seekContinuation = "";
		let isFirstLivePoll = true;
		let pausedAtPerf = 0;
		let consecutiveErrors = 0;
		let replayQueue = [];
		let replayFetchedUntilMs = -1e400;
		let replayEnded = false;
		let replayFetching = false;
		let replayEmptyStreak = 0;
		let lastReplayVideoMs = -1;
		let activeAbortController = null;
		let pollTimerId = null;
		let replayTickId = null;
		let pendingFlushRafId = 0;
		let pendingFlushQueue = [];
		const sliceTimerIds = /* @__PURE__ */ new Set();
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
			if (typeof ver === "string" && /^2\.\d{8}\.\d+\.\d+/.test(ver)) return ver;
			if (typeof ver === "string" && /^1\.(\d{8}\.\d+\.\d+)/.test(ver)) return `2.${ver.slice(2)}`;
			const d = /* @__PURE__ */ new Date();
			return `2.${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}${String(d.getUTCDate()).padStart(2, "0")}.01.00`;
		}
		function readConfigFromText(text) {
			if (!text || typeof text !== "string") return;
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
			if (!authUser) {
				const m = text.match(/"SESSION_INDEX"\s*:\s*"([^"]+)"/);
				if (m) authUser = m[1];
			}
			if (!delegatedSessionId) {
				const m = text.match(/"DELEGATED_SESSION_ID"\s*:\s*"([^"]+)"/);
				if (m) delegatedSessionId = m[1];
			}
		}
		function readConfigFromYtcfg(cfg) {
			if (!cfg || typeof cfg.get !== "function") return;
			if (!apiKey) apiKey = cfg.get("INNERTUBE_API_KEY") || "";
			if (!clientVersion) {
				const rawVer = cfg.get("INNERTUBE_CLIENT_VERSION") || "";
				if (rawVer) clientVersion = normalizeWebClientVersion(rawVer);
			}
			if (!visitorData) visitorData = cfg.get("VISITOR_DATA") || "";
			if (!hl) hl = cfg.get("HL") || "";
			if (!gl) gl = cfg.get("GL") || "";
			if (!authUser) {
				const idx = cfg.get("SESSION_INDEX");
				if (idx !== void 0 && idx !== null && idx !== "") authUser = String(idx);
			}
			if (!delegatedSessionId) delegatedSessionId = cfg.get("DELEGATED_SESSION_ID") || "";
		}
		function ensureClientConfig() {
			if (apiKey && clientVersion) return;
			try {
				const pageWin = getPageWindow();
				if (pageWin && pageWin.ytcfg) readConfigFromYtcfg(pageWin.ytcfg);
			} catch {}
			if (!apiKey || !clientVersion) try {
				readConfigFromYtcfg(globalThis.ytcfg);
			} catch {}
			if (!apiKey || !clientVersion) {
				const scripts = typeof document !== "undefined" ? document.scripts : null;
				if (scripts) for (let i = 0; i < scripts.length; i++) {
					const text = scripts[i].textContent;
					if (!text || !text.includes("INNERTUBE_API_KEY")) continue;
					readConfigFromText(text);
					if (apiKey && clientVersion) break;
				}
			}
			if (!clientVersion) clientVersion = normalizeWebClientVersion("");
		}
		function buildWebContext() {
			ensureClientConfig();
			const client = {
				clientName: "WEB",
				clientVersion,
				hl: hl || document.documentElement.lang || navigator.language || "ja",
				gl: gl || "JP"
			};
			if (visitorData) client.visitorData = visitorData;
			return { client };
		}
		function youtubeRequest(path, { method = "GET", body = null, headers = {}, signal = null } = {}) {
			const fullUrl = `https://www.youtube.com${path}`;
			if (window.location.origin === "https://www.youtube.com") {
				const fetchOptions = {
					method,
					headers,
					credentials: "same-origin",
					signal
				};
				if (body !== null && body !== void 0) fetchOptions.body = body;
				return fetch(fullUrl, fetchOptions).then(async (res) => ({
					ok: res.ok,
					status: res.status,
					text: await res.text()
				}));
			}
			if (typeof GM_xmlhttpRequest === "function") return new Promise((resolve, reject) => {
				if (signal?.aborted) {
					reject(new DOMException("Aborted", "AbortError"));
					return;
				}
				let settled = false;
				const req = GM_xmlhttpRequest({
					method,
					url: fullUrl,
					headers,
					data: body || void 0,
					onload: (res) => {
						if (settled) return;
						settled = true;
						resolve({
							ok: res.status >= 200 && res.status < 300,
							status: res.status,
							text: res.responseText || ""
						});
					},
					onerror: () => {
						if (settled) return;
						settled = true;
						reject(/* @__PURE__ */ new Error("Network error"));
					},
					onabort: () => {
						if (settled) return;
						settled = true;
						reject(new DOMException("Aborted", "AbortError"));
					},
					ontimeout: () => {
						if (settled) return;
						settled = true;
						reject(/* @__PURE__ */ new Error("Timeout"));
					}
				});
				if (signal) signal.addEventListener("abort", () => {
					if (settled) return;
					settled = true;
					try {
						req?.abort?.();
					} catch {}
					reject(new DOMException("Aborted", "AbortError"));
				}, { once: true });
			});
			const fetchOptions = {
				method,
				headers,
				credentials: "same-origin",
				signal
			};
			if (body !== null && body !== void 0) fetchOptions.body = body;
			return fetch(`${window.location.origin}${path}`, fetchOptions).then(async (res) => ({
				ok: res.ok,
				status: res.status,
				text: await res.text()
			}));
		}
		async function postInnerTube(endpoint, payload, signal) {
			ensureClientConfig();
			const query = apiKey ? `?key=${encodeURIComponent(apiKey)}&prettyPrint=false` : "?prettyPrint=false";
			const headers = {
				"Content-Type": "application/json",
				"X-YouTube-Client-Name": "1",
				"X-YouTube-Client-Version": clientVersion
			};
			if (!isEmbed && window.location.origin === "https://www.youtube.com") {
				const authHeader = await buildSapisidHash("https://www.youtube.com");
				if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
				if (authHeader) {
					headers.Authorization = authHeader;
					headers["X-Origin"] = "https://www.youtube.com";
					if (authUser) headers["X-Goog-AuthUser"] = authUser;
					if (delegatedSessionId) headers["X-Goog-PageId"] = delegatedSessionId;
				}
			}
			const res = await youtubeRequest(`/youtubei/v1/${endpoint}${query}`, {
				method: "POST",
				headers,
				body: JSON.stringify(Object.assign({ context: buildWebContext() }, payload)),
				signal
			});
			if (!res.ok) {
				const err = /* @__PURE__ */ new Error(`InnerTube HTTP ${res.status}`);
				err.status = res.status;
				throw err;
			}
			return JSON.parse(res.text);
		}
		function clearSliceTimers() {
			for (const id of sliceTimerIds) clearTimeout(id);
			sliceTimerIds.clear();
			if (pendingFlushRafId) {
				cancelAnimationFrame(pendingFlushRafId);
				pendingFlushRafId = 0;
			}
			pendingFlushQueue = [];
		}
		function enqueueOnNextFrame(batch, gen) {
			if (!batch || batch.length === 0) return;
			for (let i = 0; i < batch.length; i++) pendingFlushQueue.push(batch[i]);
			if (pendingFlushRafId) return;
			const flush = () => {
				pendingFlushRafId = 0;
				const toEmit = pendingFlushQueue;
				pendingFlushQueue = [];
				if (!running || gen !== generation || !isIngestionActive() || toEmit.length === 0) return;
				onMessages(toEmit);
			};
			if (typeof requestAnimationFrame === "function") pendingFlushRafId = requestAnimationFrame(flush);
			else flush();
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
				} catch {}
				activeAbortController = null;
			}
			replayFetching = false;
		}
		function resetVideoState() {
			generation++;
			clearTimersAndAbort();
			mode = null;
			initialContinuation = "";
			nextContinuation = "";
			seekContinuation = "";
			isFirstLivePoll = true;
			pausedAtPerf = 0;
			consecutiveErrors = 0;
			seenIds.clear();
			replayQueue = [];
			replayFetchedUntilMs = -1e400;
			replayEnded = false;
			replayEmptyStreak = 0;
			lastReplayVideoMs = -1;
		}
		function detectCurrentVideoId() {
			const player = getPlayerEl();
			if (!isEmbed) {
				const urlId = extractVideoIdFromUrl(window.location.href);
				if (urlId) return urlId;
				if (typeof document !== "undefined" && typeof document.querySelector === "function") {
					const flexyId = document.querySelector("ytd-watch-flexy")?.getAttribute?.("video-id") || "";
					if (VIDEO_ID_RE.test(flexyId)) return flexyId;
				}
				try {
					const playerVid = (getPageWindow()?.document?.getElementById?.("movie_player") || player)?.getVideoData?.()?.video_id || "";
					if (VIDEO_ID_RE.test(playerVid)) return playerVid;
				} catch {}
				if (typeof document !== "undefined" && typeof document.querySelector === "function") {
					const canonicalId = extractVideoIdFromUrl(document.querySelector("link[rel=\"canonical\"]")?.getAttribute?.("href") || "");
					if (canonicalId) return canonicalId;
				}
			}
			const selectors = "a.ytp-title-link, a.ytp-youtube-button, #player-controls a[href*=\"watch?v=\"], #player-controls a[href*=\"youtu.be/\"]";
			const scope = document;
			if (player && typeof player.querySelectorAll === "function") {
				const playerLinks = player.querySelectorAll("a.ytp-title-link, a.ytp-youtube-button");
				for (let i = 0; i < playerLinks.length; i++) {
					const id = extractVideoIdFromUrl(playerLinks[i].getAttribute("href") || "");
					if (id) return id;
				}
			}
			if (scope && typeof scope.querySelectorAll === "function") {
				const links = scope.querySelectorAll(selectors);
				for (let i = 0; i < links.length; i++) {
					const id = extractVideoIdFromUrl(links[i].getAttribute("href") || "");
					if (id) return id;
				}
			}
			return extractVideoIdFromUrl(window.location.href);
		}
		function dispatchLiveItemsSmoothly(items, windowMs, gen) {
			if (!items || items.length === 0) return;
			if (items.length <= 2) {
				enqueueOnNextFrame(items.map((it, idx) => Object.assign({}, it.msg, {
					id: it.id || void 0,
					delayMs: idx * 90
				})), gen);
				return;
			}
			let minTs = 1e400;
			let maxTs = -1e400;
			for (let i = 0; i < items.length; i++) {
				const ts = items[i].timestampUsec;
				if (ts > 0) {
					if (ts < minTs) minTs = ts;
					if (ts > maxTs) maxTs = ts;
				}
			}
			const spanMs = Number.isFinite(minTs) && maxTs > minTs ? (maxTs - minTs) / 1e3 : 0;
			const targetSpreadMs = clamp(Math.min(spanMs || windowMs, windowMs, 3200), 0, 3200);
			if (targetSpreadMs <= 480) {
				enqueueOnNextFrame(items.map((it, idx) => {
					const ratio = spanMs > 0 && it.timestampUsec > 0 ? clamp((it.timestampUsec - minTs) / (maxTs - minTs), 0, 1) : idx / Math.max(1, items.length - 1);
					return Object.assign({}, it.msg, {
						id: it.id || void 0,
						delayMs: clamp(Math.round(ratio * targetSpreadMs), 0, 600)
					});
				}), gen);
				return;
			}
			const buckets = /* @__PURE__ */ new Map();
			for (let i = 0; i < items.length; i++) {
				const it = items[i];
				const relMs = (spanMs > 0 && it.timestampUsec > 0 ? clamp((it.timestampUsec - minTs) / (maxTs - minTs), 0, 1) : i / Math.max(1, items.length - 1)) * targetSpreadMs;
				const bucketIdx = Math.floor(relMs / 480);
				const withinBucketMs = Math.round(relMs - bucketIdx * 480);
				const msg = Object.assign({}, it.msg, {
					id: it.id || void 0,
					delayMs: clamp(withinBucketMs, 0, 600)
				});
				if (!buckets.has(bucketIdx)) buckets.set(bucketIdx, [msg]);
				else buckets.get(bucketIdx).push(msg);
			}
			for (const [bucketIdx, batch] of buckets.entries()) {
				const fireAt = bucketIdx * 480;
				if (fireAt <= 0) enqueueOnNextFrame(batch, gen);
				else {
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
				const data = await postInnerTube("live_chat/get_live_chat", { continuation: nextContinuation }, controller.signal);
				if (!running || gen !== generation) return;
				activeAbortController = null;
				consecutiveErrors = 0;
				const contRoot = data?.continuationContents?.liveChatContinuation;
				if (!contRoot) {
					scheduleRebootstrap(1e4, gen);
					return;
				}
				const contInfo = parseInnerTubeContinuations(contRoot.continuations);
				if (contInfo.isReplay === true) {
					mode = "replay";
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
					const dedupeKey = parsed.id ? `api:${parsed.id}` : "";
					if (dedupeKey && !rememberId(dedupeKey)) continue;
					freshItems.push(parsed);
				}
				const pollDelayMs = contInfo.isInvalidation ? clamp(contInfo.timeoutMs, 1e3, 3500) : clamp(contInfo.timeoutMs, 1e3, 6e3);
				if (isFirstLivePoll) isFirstLivePoll = false;
				else if (freshItems.length > 0 && isIngestionActive()) dispatchLiveItemsSmoothly(freshItems, pollDelayMs, gen);
				if (contInfo.next) {
					nextContinuation = contInfo.next;
					scheduleLivePoll(pollDelayMs, gen);
				} else scheduleRebootstrap(15e3, gen);
			} catch (err) {
				if (err?.name === "AbortError" || !running || gen !== generation) return;
				activeAbortController = null;
				consecutiveErrors++;
				if (consecutiveErrors <= 5) scheduleLivePoll(Math.min(24e3, 2500 * Math.pow(2, consecutiveErrors - 1)), gen);
				else scheduleRebootstrap(3e4, gen);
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
			return Math.max(0, Math.floor(video.currentTime * 1e3));
		}
		async function fetchReplayChunk(gen, { isSeek = false, targetOffsetMs = 0, _retriedSeek = false } = {}) {
			if (!running || gen !== generation || replayFetching) return;
			const usedSeekToken = Boolean(isSeek && seekContinuation);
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
				if (isSeek) payload.currentPlayerState = { playerOffsetMs: String(Math.max(0, Math.floor(targetOffsetMs))) };
				const data = await postInnerTube("live_chat/get_live_chat_replay", payload, controller.signal);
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
				if (contInfo.next) nextContinuation = contInfo.next;
				else {
					nextContinuation = "";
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
						const dedupeKey = parsed.id ? `api:${parsed.id}` : "";
						if (dedupeKey && !rememberId(dedupeKey)) continue;
						if (offsetMs < nowMs - 1500) continue;
						replayQueue.push({
							offsetMs,
							msg: Object.assign({}, parsed.msg, { id: parsed.id || void 0 })
						});
						addedFutureCount++;
					}
				}
				if (!_retriedSeek && seekContinuation && nowMs > 5e3 && maxOffsetInChunk < nowMs - 5e3 && (!usedSeekToken || maxOffsetInChunk < nowMs - 15e3)) {
					seenIds.clear();
					replayQueue = [];
					replayFetchedUntilMs = -1e400;
					replayEnded = false;
					replayEmptyStreak = 0;
					fetchReplayChunk(gen, {
						isSeek: true,
						targetOffsetMs: nowMs,
						_retriedSeek: true
					});
					return;
				}
				replayFetchedUntilMs = maxOffsetInChunk;
				if (replayQueue.length > 1) replayQueue.sort((a, b) => a.offsetMs - b.offsetMs);
				if (addedFutureCount === 0) replayEmptyStreak++;
				else replayEmptyStreak = 0;
				tickReplay(gen);
			} catch (err) {
				if (err?.name === "AbortError" || !running || gen !== generation) return;
				activeAbortController = null;
				replayFetching = false;
				consecutiveErrors++;
				if (consecutiveErrors <= 4) {
					const backoff = Math.min(16e3, 2e3 * Math.pow(2, consecutiveErrors - 1));
					pollTimerId = setTimeout(() => {
						pollTimerId = null;
						if (!running || gen !== generation || !isIngestionActive()) return;
						fetchReplayChunk(gen, {
							isSeek,
							targetOffsetMs: getCurrentVideoTimeMs()
						});
					}, backoff);
				}
			}
		}
		function tickReplay(gen) {
			if (!running || gen !== generation || mode !== "replay" || !isIngestionActive()) return;
			const nowMs = getCurrentVideoTimeMs();
			if (lastReplayVideoMs >= 0 && Math.abs(nowMs - lastReplayVideoMs) > 4500) {
				lastReplayVideoMs = nowMs;
				seekReplay(nowMs);
				return;
			}
			lastReplayVideoMs = nowMs;
			const due = [];
			let keepIdx = 0;
			while (keepIdx < replayQueue.length) {
				const entry = replayQueue[keepIdx];
				if (entry.offsetMs < nowMs - 2500) {
					keepIdx++;
					continue;
				}
				if (entry.offsetMs <= nowMs + 320) {
					const msg = Object.assign({}, entry.msg, { delayMs: clamp(Math.round(entry.offsetMs - nowMs), 0, 600) });
					due.push(msg);
					keepIdx++;
				} else break;
			}
			if (keepIdx > 0) replayQueue.splice(0, keepIdx);
			if (due.length > 0) enqueueOnNextFrame(due, gen);
			if (!replayEnded && !replayFetching && !pollTimerId && nextContinuation && replayQueue.length < 30 && replayFetchedUntilMs < nowMs + 18e3) {
				if (replayEmptyStreak >= 4) {
					replayEmptyStreak = 0;
					pollTimerId = setTimeout(() => {
						pollTimerId = null;
						if (!running || gen !== generation || !isIngestionActive()) return;
						fetchReplayChunk(gen, { isSeek: false });
					}, 1500);
				} else fetchReplayChunk(gen, { isSeek: false });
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
				seenIds.clear();
				replayQueue = [];
				replayFetchedUntilMs = -1e400;
				replayEnded = false;
				replayEmptyStreak = 0;
				fetchReplayChunk(gen, {
					isSeek: true,
					targetOffsetMs: nowMs
				});
			} else tickReplay(gen);
		}
		function seekReplay(offsetMs) {
			if (!running || mode !== "replay") return;
			const gen = ++generation;
			clearTimersAndAbort();
			seenIds.clear();
			replayQueue = [];
			replayFetchedUntilMs = -1e400;
			replayEnded = false;
			replayEmptyStreak = 0;
			lastReplayVideoMs = offsetMs;
			if (!isIngestionActive()) return;
			replayTickId = setInterval(() => tickReplay(gen), 220);
			fetchReplayChunk(gen, {
				isSeek: true,
				targetOffsetMs: offsetMs
			});
		}
		async function bootstrapFromLiveChatHtml(videoId, signal) {
			const res = await youtubeRequest(`/live_chat?is_popout=1&v=${encodeURIComponent(videoId)}`, {
				method: "GET",
				signal
			});
			if (!res.ok || !res.text) return null;
			readConfigFromText(res.text);
			const contRoot = (extractJsonObjectAfter(res.text, "window[\"ytInitialData\"]") || extractJsonObjectAfter(res.text, "var ytInitialData"))?.continuationContents?.liveChatContinuation;
			if (!contRoot) return null;
			const contInfo = parseInnerTubeContinuations(contRoot.continuations);
			if (!contInfo.next && !contInfo.seek) return null;
			return {
				continuation: contInfo.next || contInfo.seek,
				seekContinuation: contInfo.seek || "",
				isReplay: contInfo.isReplay === true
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
					const nextData = await postInnerTube("next", { videoId }, controller.signal);
					if (!running || gen !== generation) return;
					nextSucceeded = true;
					const liveChatRenderer = nextData?.contents?.twoColumnWatchNextResults?.conversationBar?.liveChatRenderer;
					if (liveChatRenderer) {
						const contInfo = parseInnerTubeContinuations(liveChatRenderer.continuations);
						let cont = contInfo.next || contInfo.seek || "";
						if (!cont) {
							const items = liveChatRenderer.header?.liveChatHeaderRenderer?.viewSelector?.sortFilterSubMenuRenderer?.subMenuItems;
							if (Array.isArray(items) && items.length > 0) cont = items[0]?.continuation?.reloadContinuationData?.continuation || items[1]?.continuation?.reloadContinuationData?.continuation || "";
						}
						if (cont) bootInfo = {
							continuation: cont,
							seekContinuation: contInfo.seek || "",
							isReplay: Boolean(liveChatRenderer.isReplay) || contInfo.isReplay === true
						};
					}
				} catch (err) {
					if (err?.name === "AbortError" || !running || gen !== generation) return;
				}
				if (!bootInfo) {
					const video = getVideoEl();
					const maybeLive = Boolean(video && !Number.isFinite(video.duration));
					if (!nextSucceeded || maybeLive) try {
						bootInfo = await bootstrapFromLiveChatHtml(videoId, controller.signal);
					} catch (err) {
						if (err?.name === "AbortError" || !running || gen !== generation) return;
					}
				}
				if (!running || gen !== generation) return;
				activeAbortController = null;
				if (!bootInfo || !bootInfo.continuation) {
					noChatVideoId = videoId;
					mode = null;
					return;
				}
				initialContinuation = bootInfo.continuation;
				nextContinuation = bootInfo.continuation;
				seekContinuation = bootInfo.seekContinuation || "";
				mode = bootInfo.isReplay ? "replay" : "live";
				if (mode === "replay") startReplayLoop(gen, true);
				else {
					isFirstLivePoll = true;
					pollLiveChat(gen);
				}
			} catch (err) {
				if (err?.name === "AbortError" || !running || gen !== generation) return;
				activeAbortController = null;
				consecutiveErrors++;
				if (consecutiveErrors <= 3) scheduleRebootstrap(4e3 * consecutiveErrors, gen);
			}
		}
		function sync() {
			const videoId = detectCurrentVideoId();
			if (videoId && videoId !== currentVideoId) {
				currentVideoId = videoId;
				noChatVideoId = "";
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
			if (mode === "replay") startReplayLoop(gen, true);
			else if (pausedAtPerf > 0 && performance.now() - pausedAtPerf > 12e3) {
				isFirstLivePoll = true;
				bootstrapChat(currentVideoId, gen);
			} else pollLiveChat(gen);
		}
		function handleSeek(phase) {
			if (phase === "seeking") {
				clearSliceTimers();
				if (mode === "replay") {
					replayQueue = [];
					replayFetchedUntilMs = -1e400;
				}
				return;
			}
			if (mode === "replay" && running && isIngestionActive()) seekReplay(getCurrentVideoTimeMs());
		}
		function handleVideoChange() {
			const nextId = detectCurrentVideoId();
			let changed = false;
			if (nextId && nextId !== currentVideoId) {
				changed = Boolean(currentVideoId);
				currentVideoId = nextId;
				noChatVideoId = "";
				running = false;
				resetVideoState();
			}
			sync();
			return changed;
		}
		function destroy() {
			running = false;
			currentVideoId = "";
			noChatVideoId = "";
			resetVideoState();
		}
		return {
			sync,
			handleSeek,
			handleVideoChange,
			destroy
		};
	}
	// src/shared/dom.js
	var SVG_NS = "http://www.w3.org/2000/svg";
	function el(tag, attrs, children) {
		const node = document.createElement(tag);
		if (attrs) for (const [k, v] of Object.entries(attrs)) {
			if (v === void 0 || v === null) continue;
			if (k === "className") node.className = v;
			else if (k === "textContent") node.textContent = v;
			else if (k === "style" && typeof v === "object") Object.assign(node.style, v);
			else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2).toLowerCase(), v);
			else node.setAttribute(k, String(v));
		}
		if (children) for (const child of children) {
			if (child === null || child === void 0 || child === false) continue;
			node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
		}
		return node;
	}
	function createFlowIconSvg(size = 24) {
		const svg = document.createElementNS(SVG_NS, "svg");
		svg.setAttribute("viewBox", "0 0 24 24");
		svg.setAttribute("width", String(size));
		svg.setAttribute("height", String(size));
		svg.setAttribute("fill", "currentColor");
		svg.setAttribute("aria-hidden", "true");
		for (const d of [
			"M4 5.5C4 4.67 4.67 4 5.5 4h13c.83 0 1.5.67 1.5 1.5v10c0 .83-.67 1.5-1.5 1.5H10l-3.8 3.1c-.46.37-1.2.05-1.2-.55V17H5.5C4.67 17 4 16.33 4 15.5v-10zm1.8.3v9.4h1v1.85l2.55-2.05h8.85V5.8H5.8z",
			"M7.2 8.2h7.6v1.5H7.2z",
			"M9.6 11.4h7.2v1.5H9.6z"
		]) {
			const p = document.createElementNS(SVG_NS, "path");
			p.setAttribute("d", d);
			svg.appendChild(p);
		}
		return svg;
	}
	// src/styles/inject.js
	var COMBINED_CSS = `/* Danmaku Overlay Container (Compositor-driven WAAPI) */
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
  height: 1.35em;
  width: auto;
  vertical-align: middle;
  object-fit: contain;
  display: inline-block;
}

/* Super Chat / Super Sticker / Membership Pill Styling (compact & shadow-free for low CPU/GPU cost) */
.ytfc-comment.ytfc-superchat,
.ytfc-comment.ytfc-supersticker,
.ytfc-comment.ytfc-membership {
  padding: 0.04em 0.34em;
  border-radius: 0.28em;
  border: 1.5px solid
    color-mix(in srgb, var(--ytfc-accent, #1e88e5) calc(var(--ytfc-opacity) * 100%), transparent);
  background-color: rgba(24, 24, 24, 0.84);
  background-color: color-mix(
    in srgb,
    color-mix(in srgb, var(--ytfc-accent, #1e88e5) 70%, rgba(0, 0, 0, 0.85))
      calc(var(--ytfc-opacity) * 100%),
    transparent
  );
  color: #ffffff;
}
.ytfc-badge-pill {
  display: inline-flex;
  align-items: center;
  padding: 0.02em 0.3em;
  margin-right: 0.1em;
  border-radius: 0.22em;
  background: rgba(0, 0, 0, 0.34);
  font-size: 0.8em;
  font-weight: 800;
  letter-spacing: 0.01em;
}
\n/* Player Control Bar Toggle Button */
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
  content: '';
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
.ytp-button.ytfc-toggle-btn[aria-pressed='true']::after {
  width: 20px;
}
.ytp-button.ytfc-toggle-btn[aria-pressed='false'] svg {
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
  content: '';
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
button.ytfc-embed-toggle-btn[aria-pressed='true']::after {
  width: 20px;
}
button.ytfc-embed-toggle-btn[aria-pressed='false'] svg {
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
  font-family: 'YouTube Noto', Roboto, Arial, 'Yu Gothic UI', sans-serif;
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
.ytfc-menu-item .ytp-menuitem-label {
  white-space: nowrap;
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
  font-family: 'YouTube Noto', Roboto, Arial, Helvetica, 'Yu Gothic UI', sans-serif;
  font-size: 12px;
}
.ytfc-settings-panel[hidden] {
  display: none !important;
}
/* Settings Panel Top Tabs */
.ytfc-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  padding: 6px 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  flex-shrink: 0;
}
.ytfc-tab-btn {
  border: none;
  background: transparent;
  color: #bbb;
  font-size: 11px;
  font-weight: 500;
  padding: 5px 4px;
  border-radius: 5px;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}
.ytfc-tab-btn[aria-selected='true'] {
  background: rgba(255, 255, 255, 0.18);
  color: #fff;
  font-weight: 600;
}
.ytfc-tab-btn:hover:not([aria-selected='true']) {
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
}
.ytfc-tab-pane {
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.ytfc-tab-pane[hidden] {
  display: none !important;
}
.ytfc-opt-item {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}
.ytfc-opt-desc {
  font-size: 10.5px;
  line-height: 1.38;
  color: rgba(255, 255, 255, 0.62);
}
.ytfc-opt-note {
  font-size: 10.5px;
  line-height: 1.4;
  color: #80deea;
  background: rgba(128, 222, 234, 0.1);
  border: 1px solid rgba(128, 222, 234, 0.22);
  border-radius: 5px;
  padding: 6px 8px;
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
.ytfc-switch[aria-checked='true'] {
  background: #ff0033;
}
.ytfc-switch::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.15s ease;
}
.ytfc-switch[aria-checked='true']::after {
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
  transition:
    background-color 0.12s ease,
    color 0.12s ease;
}
.ytfc-seg-btn[aria-pressed='true'] {
  background: rgba(255, 255, 255, 0.22);
  color: #fff;
  font-weight: 600;
}
.ytfc-seg-btn:hover:not([aria-pressed='true']) {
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
  transition:
    transform 0.1s ease,
    border-color 0.1s ease;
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
  .ytfc-tab-btn,
  .ytfc-btn {
    transition: none;
  }
}
`;
	function injectStyles() {
		if (document.getElementById("ytfc-styles")) return;
		const styleEl = document.createElement("style");
		styleEl.id = "ytfc-styles";
		styleEl.textContent = COMBINED_CSS;
		(document.head || document.documentElement).appendChild(styleEl);
	}
	// src/player/comment-builder.js
	var UNICODE_EMOJI_FAST_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]|\u20E3/u;
	var graphemeSegmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function" ? new Intl.Segmenter(void 0, { granularity: "grapheme" }) : null;
	function isUnicodeEmojiSegment(seg) {
		return /\p{Emoji_Presentation}/u.test(seg) || /\p{Extended_Pictographic}/u.test(seg) && seg.includes("️") || /^[\u{1F1E6}-\u{1F1FF}]{2}$/u.test(seg) || /^[#*0-9]\uFE0F?\u20E3$/u.test(seg);
	}
	function appendTextWithUnicodeEmojiSplit(parent, text, settings) {
		if (settings.standardEmojiOpacity === settings.opacity || !UNICODE_EMOJI_FAST_RE.test(text)) {
			const span = document.createElement("span");
			span.className = "ytfc-text";
			span.textContent = text;
			parent.appendChild(span);
			return;
		}
		const segments = graphemeSegmenter ? Array.from(graphemeSegmenter.segment(text), (s) => s.segment) : Array.from(text);
		let buf = "";
		let bufIsEmoji = null;
		const flush = () => {
			if (!buf) return;
			const span = document.createElement("span");
			span.className = bufIsEmoji ? "ytfc-std-emoji" : "ytfc-text";
			span.textContent = buf;
			parent.appendChild(span);
			buf = "";
		};
		for (let i = 0; i < segments.length; i++) {
			const seg = segments[i];
			const isEmoji = isUnicodeEmojiSegment(seg);
			if (bufIsEmoji !== null && isEmoji !== bufIsEmoji) flush();
			bufIsEmoji = isEmoji;
			buf += seg;
		}
		flush();
	}
	function buildCommentElement(msg, fontPx, settings, metricsCache) {
		if (msg.kind === "normal" && Array.isArray(msg.runs) && msg.runs.length === 1 && msg.runs[0].t === "text" && msg.runs[0].v && (settings.standardEmojiOpacity === settings.opacity || !UNICODE_EMOJI_FAST_RE.test(msg.runs[0].v))) return {
			el: metricsCache.acquirePlainTextNode(msg.runs[0].v),
			poolable: true
		};
		const node = document.createElement("div");
		let className = "ytfc-comment";
		if (msg.kind === "superchat") className = "ytfc-comment ytfc-superchat";
		else if (msg.kind === "supersticker") className = "ytfc-comment ytfc-supersticker";
		else if (msg.kind === "membership") className = "ytfc-comment ytfc-membership";
		node.className = className;
		if (msg.accentColor) node.style.setProperty("--ytfc-accent", msg.accentColor);
		if (msg.kind === "superchat" || msg.kind === "supersticker") {
			if (msg.amount) {
				const badge = document.createElement("span");
				badge.className = "ytfc-badge-pill";
				badge.textContent = msg.amount;
				node.appendChild(badge);
			}
		} else if (msg.kind === "membership") {
			const badge = document.createElement("span");
			badge.className = "ytfc-badge-pill";
			badge.textContent = msg.badgeText ? `★ ${msg.badgeText}` : "★ メンバーシップ";
			node.appendChild(badge);
		}
		if (msg.kind === "supersticker" && msg.stickerUrl) {
			const entry = metricsCache.getEmojiEntry(msg.stickerUrl);
			const stickerImg = document.createElement("img");
			stickerImg.className = "ytfc-sticker";
			stickerImg.src = msg.stickerUrl;
			stickerImg.alt = msg.amount || "Super Sticker";
			stickerImg.decoding = "async";
			const stH = Math.round(fontPx * 1.35);
			stickerImg.height = stH;
			stickerImg.width = Math.round(stH * (entry && entry.status === "ready" ? entry.aspectRatio : 1));
			node.appendChild(stickerImg);
		}
		if (Array.isArray(msg.runs)) {
			const emojiH = Math.round(fontPx * 1.18);
			for (let i = 0; i < msg.runs.length; i++) {
				const run = msg.runs[i];
				if (run.t === "text" && run.v) appendTextWithUnicodeEmojiSplit(node, run.v, settings);
				else if (run.t === "emoji" && run.src) {
					const entry = metricsCache.getEmojiEntry(run.src);
					const img = document.createElement("img");
					img.className = run.isCustom ? "ytfc-emoji ytfc-custom-emoji" : "ytfc-emoji";
					img.src = run.src;
					img.alt = run.alt || "";
					img.decoding = "async";
					img.height = emojiH;
					img.width = Math.round(emojiH * (entry && entry.status === "ready" ? entry.aspectRatio : 1));
					node.appendChild(img);
				}
			}
		}
		return {
			el: node,
			poolable: false
		};
	}
	// src/player/danmaku-engine.js
	var PREVIEW_CUSTOM_EMOJI_URI = "data:image/svg+xml;charset=utf-8," + encodeURIComponent("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 28 28\"><circle cx=\"14\" cy=\"14\" r=\"13\" fill=\"#ffca28\" stroke=\"#222\" stroke-width=\"1.5\"/><circle cx=\"9.5\" cy=\"11.5\" r=\"2\" fill=\"#222\"/><circle cx=\"18.5\" cy=\"11.5\" r=\"2\" fill=\"#222\"/><path d=\"M8.5 16.5c1.5 3 9.5 3 11 0\" fill=\"none\" stroke=\"#222\" stroke-width=\"2\" stroke-linecap=\"round\"/></svg>");
	function createDanmakuEngine({ getSettings, getPlayerEl, getVideoEl, getOverlayEl, ensurePlayerDimensions, getComputedFontSizePx, metricsCache }) {
		let timelineTimeMs = 0;
		let timelineAnchorPerf = 0;
		let timelineRate = 1;
		let timelinePaused = false;
		let suppressUntil = 0;
		const activeComments = /* @__PURE__ */ new Set();
		let laneLastItem = [];
		let overflowLaneCursor = 0;
		let previewThrottleTimer = null;
		function suppressFor(durationMs) {
			suppressUntil = performance.now() + durationMs;
		}
		function advanceTimeline(perfNow = performance.now()) {
			if (timelineAnchorPerf === 0) {
				timelineAnchorPerf = perfNow;
				return timelineTimeMs;
			}
			if (!timelinePaused) timelineTimeMs += (perfNow - timelineAnchorPerf) * timelineRate;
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
				} catch {}
				record.anim = null;
			}
			activeComments.delete(record);
			if (laneLastItem[record.lane] === record) laneLastItem[record.lane] = null;
			record.el.remove();
			if (record.poolable) metricsCache.releasePlainTextNode(record.el);
		}
		function clearAllComments() {
			for (const item of Array.from(activeComments)) disposeRecord(item);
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
			timelineRate = clamp(videoEl.playbackRate || 1, .25, 4);
			for (const item of activeComments) {
				if (item.useWallClock) continue;
				try {
					item.anim.playbackRate = timelineRate;
					if (timelinePaused) item.anim.pause();
					else if (item.anim.playState === "paused") item.anim.play();
				} catch {}
			}
		}
		function pickLane(itemWidth, durationMs, delayMs, laneCount, gapPx, playerWidth, tNow, perfNow) {
			if (laneLastItem.length !== laneCount) {
				const resized = Array.from({ length: laneCount }, () => null);
				for (let i = 0; i < Math.min(laneLastItem.length, laneCount); i++) resized[i] = laneLastItem[i];
				laneLastItem = resized;
			}
			const velocity = (playerWidth + itemWidth + 16) / durationMs;
			for (let i = 0; i < laneCount; i++) {
				const prev = laneLastItem[i];
				if (!prev || prev.finished) return i;
				const prevElapsedAtCurrStart = (prev.useWallClock ? perfNow : tNow) - prev.startTime - prev.delayMs + delayMs;
				if (prevElapsedAtCurrStart <= 0) continue;
				if (!(prev.velocity * prevElapsedAtCurrStart >= prev.width + gapPx)) continue;
				if (!(velocity * Math.max(0, prev.durationMs - prevElapsedAtCurrStart) > playerWidth - gapPx)) return i;
			}
			let bestLane = overflowLaneCursor % laneCount;
			let bestProgress = -1e400;
			for (let i = 0; i < laneCount; i++) {
				const prev = laneLastItem[i];
				if (!prev || prev.finished) return i;
				const progress = ((prev.useWallClock ? perfNow : tNow) - prev.startTime - prev.delayMs + delayMs) / prev.durationMs;
				if (progress > bestProgress) {
					bestProgress = progress;
					bestLane = i;
				}
			}
			overflowLaneCursor = (bestLane + 1) % laneCount;
			return bestLane;
		}
		function evictOldestNormalComment() {
			for (const old of activeComments) if (old.kind === "normal") {
				disposeRecord(old);
				return true;
			}
			return false;
		}
		function canAcceptMessage(msg, isPreview) {
			if (!isPreview) {
				const settings = getSettings();
				const videoEl = getVideoEl();
				if (!settings.enabled || document.hidden) return false;
				if (videoEl && videoEl.paused) return false;
				if (performance.now() < suppressUntil) return false;
				if ((msg.kind === "superchat" || msg.kind === "supersticker") && !settings.showSuperChat) return false;
				if (msg.kind === "membership" && !settings.showMembership) return false;
			}
			return true;
		}
		function enqueueComments(messages, isPreview = false) {
			const overlayEl = getOverlayEl();
			const playerEl = getPlayerEl();
			if (!overlayEl || !playerEl || !Array.isArray(messages) || messages.length === 0) return;
			const dims = ensurePlayerDimensions();
			if (!dims) return;
			const { width: playerWidth, height: playerHeight } = dims;
			const settings = getSettings();
			const videoEl = getVideoEl();
			const perfNow = performance.now();
			const tNow = advanceTimeline(perfNow);
			const fontPx = getComputedFontSizePx();
			const fontFamily = computeFontFamily(settings);
			const laneHeight = Math.round(fontPx * 1.32);
			const topPadding = Math.max(6, Math.round(fontPx * .25));
			const usableHeight = Math.max(laneHeight, playerHeight * (settings.displayArea / 100) - topPadding);
			const laneCount = Math.max(1, Math.floor(usableHeight / laneHeight));
			const gapPx = Math.max(18, Math.round(fontPx * .65));
			const durationMs = settings.duration * 1e3;
			const rate = videoEl ? clamp(videoEl.playbackRate || 1, .25, 4) : 1;
			const isPaused = Boolean(videoEl && videoEl.paused);
			const frag = document.createDocumentFragment();
			const staged = [];
			let projectedCount = activeComments.size;
			for (let i = 0; i < messages.length; i++) {
				const msg = messages[i];
				if (!msg || !canAcceptMessage(msg, isPreview)) continue;
				if (projectedCount >= 120) {
					if (msg.kind === "normal" && !isPreview) continue;
					if (evictOldestNormalComment()) projectedCount--;
				}
				const itemWidth = metricsCache.estimateCommentWidth(msg, fontPx, fontFamily);
				const delayMs = !isPreview && Number.isFinite(msg.delayMs) ? clamp(msg.delayMs, 0, 600) : 0;
				const lane = pickLane(itemWidth, durationMs, delayMs, laneCount, gapPx, playerWidth, tNow, perfNow);
				const topY = topPadding + lane * laneHeight;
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
					poolable: built.poolable,
					finished: false
				};
				laneLastItem[lane] = record;
				frag.appendChild(built.el);
				staged.push({
					record,
					topY,
					isPreview
				});
				projectedCount++;
			}
			if (staged.length === 0) return;
			overlayEl.appendChild(frag);
			for (let i = 0; i < staged.length; i++) {
				const { record, topY, isPreview: preview } = staged[i];
				const anim = record.el.animate([{ transform: `translate3d(${playerWidth}px, ${topY}px, 0)` }, { transform: `translate3d(${-record.width - 16}px, ${topY}px, 0)` }], {
					duration: record.durationMs,
					delay: record.delayMs,
					easing: "linear",
					fill: "both"
				});
				anim.playbackRate = preview ? 1 : rate;
				if (isPaused && !preview) anim.pause();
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
		function triggerPreviewComment(throttled = true) {
			const fire = () => {
				spawnComment({
					kind: "normal",
					runs: [{
						t: "text",
						v: "テストコメント：プレビュー ✨ "
					}, {
						t: "emoji",
						src: PREVIEW_CUSTOM_EMOJI_URI,
						alt: ":preview:",
						isCustom: true
					}]
				}, true);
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
			spawnComment({
				kind: "normal",
				runs: [{
					t: "text",
					v: "通常コメントのテスト表示です 8888 ✨ "
				}, {
					t: "emoji",
					src: PREVIEW_CUSTOM_EMOJI_URI,
					alt: ":preview:",
					isCustom: true
				}]
			}, true);
			if (settings.showSuperChat) setTimeout(() => {
				spawnComment({
					kind: "superchat",
					amount: "¥1,000",
					accentColor: "#e65100",
					runs: [{
						t: "text",
						v: "スーパーチャットのテスト表示！"
					}]
				}, true);
			}, 280);
			if (settings.showMembership) setTimeout(() => {
				spawnComment({
					kind: "membership",
					badgeText: "メンバー歴 6か月",
					accentColor: DEFAULT_ACCENT_MEMBERSHIP,
					runs: [{
						t: "text",
						v: "メンバーシップのテスト表示です！"
					}]
				}, true);
			}, 560);
		}
		return {
			suppressFor,
			clearAllComments,
			clearCommentsByKind,
			syncPlaybackState,
			enqueueComments,
			spawnComment,
			triggerPreviewComment,
			triggerFullDemoComments
		};
	}
	// src/player/metrics-cache.js
	function touchLru(map, key, val) {
		map.delete(key);
		map.set(key, val);
	}
	function setLru(map, key, val, maxSize) {
		if (map.has(key)) map.delete(key);
		else if (map.size >= maxSize) {
			const oldestKey = map.keys().next().value;
			map.delete(oldestKey);
		}
		map.set(key, val);
	}
	function makeWidthCacheKey(msg) {
		const runs = Array.isArray(msg.runs) ? msg.runs : [];
		if (msg.kind === "normal") {
			if (runs.length === 1 && runs[0].t === "text") return `N:${runs[0].v}`;
			let key = "NM:";
			for (let i = 0; i < runs.length; i++) {
				const r = runs[i];
				if (r.t === "text") key += `T:${r.v}\x1f`;
				else if (r.t === "emoji") key += `E:${r.src}\x1f`;
			}
			return key;
		}
		let key = `P:${msg.kind}:${msg.amount || ""}:${msg.badgeText || ""}:${msg.stickerUrl || ""}:`;
		for (let i = 0; i < runs.length; i++) {
			const r = runs[i];
			if (r.t === "text") key += `T:${r.v}\x1f`;
			else if (r.t === "emoji") key += `E:${r.src}\x1f`;
		}
		return key;
	}
	function createMetricsCache() {
		const widthCache = /* @__PURE__ */ new Map();
		const emojiCache = /* @__PURE__ */ new Map();
		const textNodePool = [];
		let widthCacheFontKey = "";
		const measureCtx = (typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1) : Object.assign(document.createElement("canvas"), {
			width: 1,
			height: 1
		})).getContext("2d");
		let lastMeasureFont = "";
		function setMeasureFont(fontStr) {
			if (lastMeasureFont !== fontStr) {
				measureCtx.font = fontStr;
				lastMeasureFont = fontStr;
			}
		}
		function syncWidthCacheFont(fontPx, fontFamily) {
			const nextFontKey = `${fontPx}|${fontFamily}`;
			if (nextFontKey !== widthCacheFontKey) {
				widthCacheFontKey = nextFontKey;
				widthCache.clear();
			}
		}
		function getEmojiEntry(url) {
			if (!url) return null;
			const existing = emojiCache.get(url);
			if (existing) {
				touchLru(emojiCache, url, existing);
				return existing;
			}
			const img = new Image();
			img.decoding = "async";
			const entry = {
				img,
				status: "loading",
				width: 0,
				height: 0,
				aspectRatio: 1
			};
			img.onload = () => {
				entry.status = "ready";
				entry.width = img.naturalWidth || 0;
				entry.height = img.naturalHeight || 0;
				entry.aspectRatio = entry.width > 0 && entry.height > 0 ? entry.width / entry.height : 1;
			};
			img.onerror = () => {
				entry.status = "error";
			};
			setLru(emojiCache, url, entry, 100);
			img.src = url;
			return entry;
		}
		function estimateCommentWidth(msg, fontPx, fontFamily) {
			const key = makeWidthCacheKey(msg);
			const cached = widthCache.get(key);
			if (cached !== void 0) {
				touchLru(widthCache, key, cached);
				return cached;
			}
			const fontStr = `700 ${fontPx}px ${fontFamily}`;
			const isPill = msg.kind === "superchat" || msg.kind === "supersticker" || msg.kind === "membership";
			const itemGap = fontPx * .25;
			const emojiH = fontPx * 1.18;
			const stickerH = fontPx * 1.75;
			let totalW = 0;
			let itemCount = 0;
			let allImagesReady = true;
			let badgeLabel = "";
			if (msg.kind === "superchat" || msg.kind === "supersticker") badgeLabel = msg.amount || "";
			else if (msg.kind === "membership") badgeLabel = msg.badgeText ? `★ ${msg.badgeText}` : "★ メンバーシップ";
			if (badgeLabel) {
				const badgePx = Math.max(10, Math.round(fontPx * .84));
				setMeasureFont(`800 ${badgePx}px ${fontFamily}`);
				totalW += measureCtx.measureText(badgeLabel).width + badgePx * .84;
				itemCount++;
			}
			if (msg.kind === "supersticker" && msg.stickerUrl) {
				const entry = getEmojiEntry(msg.stickerUrl);
				if (entry && entry.status === "loading") allImagesReady = false;
				const ratio = entry && entry.status === "ready" ? entry.aspectRatio : 1;
				totalW += stickerH * ratio;
				itemCount++;
			}
			if (Array.isArray(msg.runs) && msg.runs.length > 0) {
				setMeasureFont(fontStr);
				for (let i = 0; i < msg.runs.length; i++) {
					const run = msg.runs[i];
					if (run.t === "text" && run.v) {
						totalW += measureCtx.measureText(run.v).width;
						itemCount++;
					} else if (run.t === "emoji" && run.src) {
						const entry = getEmojiEntry(run.src);
						if (entry && entry.status === "loading") allImagesReady = false;
						const ratio = entry && entry.status === "ready" ? entry.aspectRatio : 1;
						totalW += emojiH * ratio;
						itemCount++;
					}
				}
			}
			if (itemCount > 1) totalW += (itemCount - 1) * itemGap;
			const extra = isPill ? fontPx * .96 + 16 : 8;
			const estimated = Math.max(Math.ceil(totalW + extra), fontPx);
			if (allImagesReady) setLru(widthCache, key, estimated, MAX_WIDTH_CACHE);
			return estimated;
		}
		function acquirePlainTextNode(text) {
			if (textNodePool.length > 0) {
				const node = textNodePool.pop();
				node.firstChild.data = text;
				return node;
			}
			const node = document.createElement("div");
			node.className = "ytfc-comment ytfc-text-only";
			node.appendChild(document.createTextNode(text));
			return node;
		}
		function releasePlainTextNode(node) {
			if (textNodePool.length >= 120) return;
			if (node.firstChild && node.firstChild.nodeType === Node.TEXT_NODE) {
				node.firstChild.data = "";
				textNodePool.push(node);
			}
		}
		return {
			syncWidthCacheFont,
			getEmojiEntry,
			estimateCommentWidth,
			acquirePlainTextNode,
			releasePlainTextNode
		};
	}
	// src/player/player-ui.js
	function createPlayerUIController({ isEmbed, getSettings, getPlayerEl, getPlayerHeight, updateSettings, settingsPanel }) {
		let controlsObserver = null;
		let menuStateObserver = null;
		let bottomSheetObserver = null;
		let embedControlsHostObserver = null;
		let barToggleBtn = null;
		let gearMenuItem = null;
		let gearMenuValueEl = null;
		let embedMenuValueEl = null;
		let embedModalEl = null;
		let customPanelEl = null;
		let settingsMenuEl = null;
		let isCustomPanelOpen = false;
		let savedMenuStyles = null;
		function updateControlIndicators() {
			const settings = getSettings();
			if (barToggleBtn) {
				barToggleBtn.setAttribute("aria-pressed", String(settings.enabled));
				barToggleBtn.title = isEmbed ? settings.enabled ? "このウィンドウのコメント流し: ON（クリックでOFF）" : "このウィンドウのコメント流し: OFF（クリックでON）" : settings.enabled ? "コメント流し: ON（クリックでOFF）" : "コメント流し: OFF（クリックでON）";
			}
			if (gearMenuValueEl) gearMenuValueEl.textContent = settings.enabled ? "ON" : "OFF";
			if (embedMenuValueEl && embedMenuValueEl.isConnected) embedMenuValueEl.textContent = `${settings.enabled ? "ON" : "OFF"} ›`;
		}
		function observeControlBarParent(parent) {
			if (controlsObserver) {
				controlsObserver.disconnect();
				controlsObserver = null;
			}
			if (!parent) return;
			controlsObserver = new MutationObserver(() => {
				const playerEl = getPlayerEl();
				if (!playerEl || !playerEl.isConnected) return;
				if (!barToggleBtn || !barToggleBtn.isConnected) try {
					ensureControlBarButton();
				} catch {}
			});
			controlsObserver.observe(parent, { childList: true });
		}
		function ensureControlBarButton() {
			const playerEl = getPlayerEl();
			if (!playerEl) return false;
			const settings = getSettings();
			const rightControls = playerEl.querySelector(".ytp-right-controls");
			if (rightControls) {
				const existing = rightControls.querySelector(".ytfc-toggle-btn");
				if (existing) {
					barToggleBtn = existing;
					observeControlBarParent(existing.parentElement || rightControls);
					updateControlIndicators();
					return true;
				}
				const btn = el("button", {
					type: "button",
					className: "ytp-button ytfc-toggle-btn",
					"aria-label": "コメント流し",
					"aria-pressed": String(settings.enabled),
					onClick: (e) => {
						e.stopPropagation();
						updateSettings({ enabled: !getSettings().enabled }, { refreshPanel: true });
					}
				}, [createFlowIconSvg(24)]);
				const settingsBtn = rightControls.querySelector(".ytp-settings-button");
				const host = settingsBtn && settingsBtn.parentElement ? settingsBtn.parentElement : rightControls;
				if (settingsBtn && settingsBtn.parentElement) settingsBtn.parentElement.insertBefore(btn, settingsBtn);
				else rightControls.prepend(btn);
				barToggleBtn = btn;
				observeControlBarParent(host);
				updateControlIndicators();
				return true;
			}
			if (!isEmbed) return false;
			const embedControls = document.getElementById("player-controls");
			if (!embedControls) return false;
			const embedSettingsBtn = embedControls.querySelector("button.player-settings-icon");
			const embedTopRight = embedControls.querySelector(".player-controls-top-right") || embedSettingsBtn?.parentElement || null;
			if (!embedTopRight) {
				if (!embedControlsHostObserver) {
					embedControlsHostObserver = new MutationObserver(() => {
						const currentPlayer = getPlayerEl();
						if (!currentPlayer || !currentPlayer.isConnected) return;
						if (!barToggleBtn || !barToggleBtn.isConnected) try {
							ensureControlBarButton();
						} catch {}
					});
					embedControlsHostObserver.observe(embedControls, {
						childList: true,
						subtree: true
					});
				}
				return false;
			}
			const existingEmbedBtn = embedTopRight.querySelector(".ytfc-embed-toggle-btn");
			if (existingEmbedBtn) {
				barToggleBtn = existingEmbedBtn;
				observeControlBarParent(existingEmbedBtn.parentElement || embedTopRight);
				updateControlIndicators();
				return true;
			}
			const embedBtn = el("button", {
				type: "button",
				className: "icon-button ytfc-embed-toggle-btn",
				"aria-label": "コメント流し",
				"aria-pressed": String(settings.enabled),
				onPointerdown: (e) => e.stopPropagation(),
				onMousedown: (e) => e.stopPropagation(),
				onClick: (e) => {
					e.preventDefault();
					e.stopPropagation();
					updateSettings({ enabled: !getSettings().enabled }, { refreshPanel: true });
				}
			}, [createFlowIconSvg(24)]);
			if (embedSettingsBtn && embedSettingsBtn.parentElement === embedTopRight) embedTopRight.insertBefore(embedBtn, embedSettingsBtn);
			else embedTopRight.prepend(embedBtn);
			barToggleBtn = embedBtn;
			observeControlBarParent(embedTopRight);
			if (embedControlsHostObserver) {
				embedControlsHostObserver.disconnect();
				embedControlsHostObserver = null;
			}
			updateControlIndicators();
			return true;
		}
		function findSettingsMenu() {
			const playerEl = getPlayerEl();
			if (!playerEl) return null;
			const controlsId = playerEl.querySelector(".ytp-settings-button")?.getAttribute("aria-controls");
			if (controlsId) {
				const linked = document.getElementById(controlsId);
				if (linked) return linked;
			}
			const candidates = Array.from(playerEl.querySelectorAll(".ytp-settings-menu"));
			if (candidates.length > 0) return candidates.find((m) => m.style.display !== "none" && window.getComputedStyle(m).display !== "none") || candidates[0];
			return document.querySelector(".ytp-popup.ytp-settings-menu") || document.querySelector(".ytp-settings-menu");
		}
		function findMainSettingsPanel(menu) {
			if (!menu) return null;
			const panels = Array.from(menu.querySelectorAll(".ytp-panel:not(.ytfc-settings-panel)"));
			if (panels.length === 0) return null;
			const mainPanel = panels.find((p) => p.querySelector(".ytp-panel-menu") && !p.querySelector(".ytp-panel-header"));
			if (mainPanel) return mainPanel;
			return panels.find((p) => p.querySelector(".ytp-panel-menu")) || null;
		}
		function openCustomSettingsPanel() {
			if (!settingsMenuEl || !customPanelEl) return;
			if (isCustomPanelOpen) return;
			const panelHost = customPanelEl.parentElement || settingsMenuEl;
			const nativePanels = Array.from(panelHost.children).filter((c) => c !== customPanelEl && c.classList.contains("ytp-panel"));
			savedMenuStyles = {
				width: settingsMenuEl.style.width,
				height: settingsMenuEl.style.height,
				hiddenPanels: nativePanels.map((p) => ({
					el: p,
					display: p.style.display
				}))
			};
			for (const p of nativePanels) p.style.display = "none";
			const playerHeight = getPlayerHeight();
			const availH = Math.max(140, (playerHeight || 500) - (isEmbed ? 56 : 96));
			const maxH = Math.min(460, isEmbed ? availH : Math.max(220, availH));
			settingsMenuEl.style.setProperty("--ytfc-menu-h", `${maxH}px`);
			settingsMenuEl.classList.add("ytfc-custom-open");
			settingsMenuEl.style.width = "316px";
			settingsMenuEl.style.height = `${maxH}px`;
			customPanelEl.removeAttribute("hidden");
			settingsPanel.syncSettingsPanelUI();
			isCustomPanelOpen = true;
		}
		function adjustNativeMainMenuHeight(menu, mainPanel, panelMenu) {
			if (!menu || !mainPanel || !panelMenu || isCustomPanelOpen) return;
			if (menu.style.display === "none" || window.getComputedStyle(menu).display === "none") return;
			if (!panelMenu.querySelector(".ytfc-menu-item")) return;
			if (mainPanel.querySelector(".ytp-panel-header")) return;
			if (window.getComputedStyle(mainPanel).display === "none") return;
			const popupContent = menu.querySelector(".ytp-popup-content");
			let itemsTotalH = 0;
			const children = panelMenu.children;
			for (let i = 0; i < children.length; i++) {
				const child = children[i];
				if (child.hidden || child.style.display === "none") continue;
				itemsTotalH += child.offsetHeight;
			}
			if (itemsTotalH <= 0) return;
			const panelMenuStyle = window.getComputedStyle(panelMenu);
			const padV = (parseFloat(panelMenuStyle.paddingTop) || 0) + (parseFloat(panelMenuStyle.paddingBottom) || 0);
			const neededH = Math.ceil(itemsTotalH + padV);
			const currentH = mainPanel.clientHeight || parseFloat(menu.style.height) || 0;
			const playerHeight = getPlayerHeight();
			const availAllowedH = Math.max(120, (playerHeight || 500) - (isEmbed ? 56 : 88));
			const maxAllowedH = isEmbed ? availAllowedH : Math.max(200, availAllowedH);
			if (neededH > currentH + 2 && currentH < maxAllowedH) {
				const nextH = Math.min(neededH, maxAllowedH);
				if (Math.abs(nextH - currentH) <= 2) return;
				menu.style.height = `${nextH}px`;
				mainPanel.style.height = `${nextH}px`;
				if (popupContent && popupContent.style.height) popupContent.style.height = `${nextH}px`;
			}
		}
		function closeCustomSettingsPanel(menuWasClosed) {
			if (!isCustomPanelOpen || !settingsMenuEl || !customPanelEl) return;
			customPanelEl.setAttribute("hidden", "");
			settingsMenuEl.classList.remove("ytfc-custom-open");
			settingsMenuEl.style.removeProperty("--ytfc-menu-h");
			if (savedMenuStyles) {
				for (const item of savedMenuStyles.hiddenPanels) if (item.el && item.el.isConnected) item.el.style.display = item.display;
				if (!menuWasClosed) {
					settingsMenuEl.style.width = savedMenuStyles.width;
					settingsMenuEl.style.height = savedMenuStyles.height;
				}
				savedMenuStyles = null;
			}
			isCustomPanelOpen = false;
		}
		function ensureGearMenuIntegration() {
			if (!getPlayerEl()) return;
			const menu = findSettingsMenu();
			if (!menu) return;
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
			const panelMenu = mainPanel.querySelector(".ytp-panel-menu");
			if (!panelMenu) return;
			const panelHost = mainPanel.parentElement || menu;
			const existingCustom = panelHost.querySelector(".ytfc-settings-panel");
			if (!existingCustom) {
				customPanelEl = settingsPanel.buildCustomSettingsPanel();
				panelHost.appendChild(customPanelEl);
			} else customPanelEl = existingCustom;
			if (!panelMenu.querySelector(".ytfc-menu-item")) {
				const valueEl = el("div", {
					className: "ytp-menuitem-content",
					textContent: getSettings().enabled ? "ON" : "OFF"
				});
				const item = el("div", {
					className: "ytp-menuitem ytfc-menu-item",
					role: "menuitem",
					"aria-haspopup": "true",
					tabindex: "0",
					onClick: (e) => {
						e.preventDefault();
						e.stopPropagation();
						openCustomSettingsPanel();
					},
					onKeydown: (e) => {
						if (e.key === "Enter" || e.key === " ") {
							e.preventDefault();
							e.stopPropagation();
							openCustomSettingsPanel();
						}
					}
				}, [
					el("div", { className: "ytp-menuitem-icon" }, [createFlowIconSvg(24)]),
					el("div", {
						className: "ytp-menuitem-label",
						textContent: "コメント流し・軽量化"
					}),
					valueEl
				]);
				panelMenu.appendChild(item);
				gearMenuItem = item;
				gearMenuValueEl = valueEl;
			} else {
				gearMenuItem = panelMenu.querySelector(".ytfc-menu-item");
				gearMenuValueEl = gearMenuItem.querySelector(".ytp-menuitem-content");
			}
			if (!menuStateObserver) {
				let menuCheckScheduled = false;
				menuStateObserver = new MutationObserver(() => {
					if (!settingsMenuEl || menuCheckScheduled) return;
					if (settingsMenuEl.style.display === "none") {
						if (isCustomPanelOpen) closeCustomSettingsPanel(true);
						return;
					}
					menuCheckScheduled = true;
					requestAnimationFrame(() => {
						menuCheckScheduled = false;
						if (!settingsMenuEl) return;
						const hidden = settingsMenuEl.style.display === "none" || window.getComputedStyle(settingsMenuEl).display === "none";
						if (hidden && isCustomPanelOpen) closeCustomSettingsPanel(true);
						else if (!hidden) {
							const activeMainPanel = findMainSettingsPanel(settingsMenuEl);
							const activePanelMenu = activeMainPanel?.querySelector(".ytp-panel-menu");
							if (activePanelMenu && !activePanelMenu.querySelector(".ytfc-menu-item")) ensureGearMenuIntegration();
							else adjustNativeMainMenuHeight(settingsMenuEl, activeMainPanel, activePanelMenu);
						}
					});
				});
				menuStateObserver.observe(menu, {
					attributes: true,
					attributeFilter: ["style", "class"],
					childList: true,
					subtree: true
				});
			}
			adjustNativeMainMenuHeight(menu, mainPanel, panelMenu);
			updateControlIndicators();
		}
		function closeEmbedSettingsModal() {
			if (!embedModalEl) return;
			embedModalEl.setAttribute("hidden", "");
			isCustomPanelOpen = false;
		}
		function openEmbedSettingsModal() {
			injectStyles();
			if (!embedModalEl || !embedModalEl.isConnected) {
				const panel = settingsPanel.buildCustomSettingsPanel({
					isModal: true,
					onClose: closeEmbedSettingsModal
				});
				const modal = el("div", {
					id: "ytfc-embed-modal",
					role: "dialog",
					"aria-modal": "true",
					"aria-label": "コメント流し・軽量化設定",
					onPointerdown: (e) => e.stopPropagation(),
					onMousedown: (e) => e.stopPropagation(),
					onClick: (e) => {
						e.stopPropagation();
						if (e.target === modal) closeEmbedSettingsModal();
					}
				}, [el("div", { className: "ytfc-embed-modal-card" }, [panel])]);
				(document.body || document.documentElement).appendChild(modal);
				embedModalEl = modal;
				customPanelEl = panel;
			}
			embedModalEl.removeAttribute("hidden");
			settingsPanel.syncSettingsPanelUI();
			isCustomPanelOpen = true;
		}
		function dismissEmbedBottomSheet(wrapper) {
			if (!wrapper) return;
			const closeBtn = wrapper.querySelector("button.close-button, button.ytWebScrimHiddenButton, [aria-label=\"閉じる\"], [aria-label=\"Close\"]");
			if (closeBtn && typeof closeBtn.click === "function") try {
				closeBtn.click();
			} catch {}
		}
		function injectEmbedBottomSheetMenuItem(wrapper) {
			if (!wrapper) return false;
			const menu = wrapper.querySelector("bottom-sheet-container [role=\"menu\"]") || wrapper.querySelector("[role=\"menu\"]");
			if (!menu) return false;
			if (menu.querySelector("[role=\"menuitemradio\"]")) return false;
			if (!(Boolean(menu.querySelector("yt-list-item-view-model[role=\"menuitem\"]")) || menu.querySelectorAll("[role=\"menuitem\"]").length >= 2)) return false;
			const existing = menu.querySelector(".ytfc-embed-menu-item");
			if (existing) {
				embedMenuValueEl = existing.querySelector(".ytfc-embed-menu-item-value");
				updateControlIndicators();
				return true;
			}
			const valueEl = el("span", {
				className: "ytfc-embed-menu-item-value",
				textContent: `${getSettings().enabled ? "ON" : "OFF"} ›`
			});
			const item = el("button", {
				type: "button",
				role: "menuitem",
				className: "ytfc-embed-menu-item",
				onPointerdown: (e) => e.stopPropagation(),
				onMousedown: (e) => e.stopPropagation(),
				onClick: (e) => {
					e.preventDefault();
					e.stopPropagation();
					dismissEmbedBottomSheet(wrapper);
					openEmbedSettingsModal();
				}
			}, [
				el("span", { className: "ytfc-embed-menu-item-icon" }, [createFlowIconSvg(24)]),
				el("span", {
					className: "ytfc-embed-menu-item-label",
					textContent: "コメント流し・軽量化"
				}),
				valueEl
			]);
			menu.prepend(item);
			embedMenuValueEl = valueEl;
			return true;
		}
		function ensureEmbedBottomSheetIntegration() {
			if (!isEmbed) return;
			const wrapper = document.getElementById("bottom-sheet-wrapper");
			if (!wrapper) return;
			injectEmbedBottomSheetMenuItem(wrapper);
			if (!bottomSheetObserver) {
				let sheetCheckScheduled = false;
				bottomSheetObserver = new MutationObserver(() => {
					if (sheetCheckScheduled) return;
					sheetCheckScheduled = true;
					requestAnimationFrame(() => {
						sheetCheckScheduled = false;
						const currentWrapper = document.getElementById("bottom-sheet-wrapper");
						if (currentWrapper) injectEmbedBottomSheetMenuItem(currentWrapper);
					});
				});
				bottomSheetObserver.observe(wrapper, {
					childList: true,
					subtree: true
				});
			}
		}
		function handlePlayerChanged() {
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
		}
		function handleResize() {
			if (isCustomPanelOpen) settingsPanel.syncSettingsPanelUI();
		}
		function handleEscapeKey(e) {
			if (e.key === "Escape" && isCustomPanelOpen && embedModalEl && !embedModalEl.hasAttribute("hidden")) {
				e.stopPropagation();
				closeEmbedSettingsModal();
			}
		}
		function isControlBarButtonConnected() {
			return Boolean(barToggleBtn && barToggleBtn.isConnected);
		}
		function detach() {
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
			barToggleBtn = null;
			gearMenuItem = null;
			gearMenuValueEl = null;
			embedMenuValueEl = null;
			settingsMenuEl = null;
			isCustomPanelOpen = false;
			savedMenuStyles = null;
		}
		return {
			updateControlIndicators,
			ensureControlBarButton,
			ensureGearMenuIntegration,
			ensureEmbedBottomSheetIntegration,
			closeCustomSettingsPanel,
			handlePlayerChanged,
			handleResize,
			handleEscapeKey,
			isControlBarButtonConnected,
			detach
		};
	}
	// src/player/settings-panel.js
	function stopHotkeyPropagation(e) {
		e.stopPropagation();
	}
	function createSettingsPanelController({ isEmbed, getSettings, getComputedFontSizePx, updateSettings, onTriggerDemo, onRequestCloseClassic }) {
		const panelRefs = {};
		function syncSettingsPanelUI() {
			if (!panelRefs.root) return;
			const settings = getSettings();
			panelRefs.enabledSwitch.setAttribute("aria-checked", String(settings.enabled));
			panelRefs.enabledVal.textContent = settings.enabled ? "ON" : "OFF";
			panelRefs.superChatSwitch.setAttribute("aria-checked", String(settings.showSuperChat));
			panelRefs.superChatVal.textContent = settings.showSuperChat ? "ON" : "OFF";
			panelRefs.membershipSwitch.setAttribute("aria-checked", String(settings.showMembership));
			panelRefs.membershipVal.textContent = settings.showMembership ? "ON" : "OFF";
			panelRefs.fontSelect.value = settings.fontPreset;
			if (document.activeElement !== panelRefs.customFontInput) panelRefs.customFontInput.value = settings.customFont;
			panelRefs.modeAutoBtn.setAttribute("aria-pressed", String(settings.sizeMode === "auto"));
			panelRefs.modeFixedBtn.setAttribute("aria-pressed", String(settings.sizeMode === "fixed"));
			panelRefs.sizeRange.value = String(settings.fontSize);
			panelRefs.sizeVal.textContent = settings.sizeMode === "auto" ? `基準 ${settings.fontSize}px（現在 ${getComputedFontSizePx()}px）` : `${settings.fontSize}px`;
			panelRefs.colorInput.value = settings.textColor;
			panelRefs.colorVal.textContent = settings.textColor.toUpperCase();
			for (const sw of panelRefs.swatches) sw.classList.toggle("ytfc-active", sw.dataset.color.toLowerCase() === settings.textColor.toLowerCase());
			panelRefs.shadowRange.value = String(settings.shadowSize);
			panelRefs.shadowVal.textContent = settings.shadowSize <= 0 ? "なし (0px)" : `${settings.shadowSize.toFixed(1)}px`;
			panelRefs.opacityRange.value = String(Math.round(settings.opacity * 100));
			panelRefs.opacityVal.textContent = `${Math.round(settings.opacity * 100)}%`;
			panelRefs.standardEmojiOpacityRange.value = String(Math.round(settings.standardEmojiOpacity * 100));
			panelRefs.standardEmojiOpacityVal.textContent = `${Math.round(settings.standardEmojiOpacity * 100)}%`;
			panelRefs.customEmojiOpacityRange.value = String(Math.round(settings.customEmojiOpacity * 100));
			panelRefs.customEmojiOpacityVal.textContent = `${Math.round(settings.customEmojiOpacity * 100)}%`;
			panelRefs.durationRange.value = String(settings.duration);
			panelRefs.durationVal.textContent = `${settings.duration.toFixed(1)}秒`;
			panelRefs.areaSelect.value = String(settings.displayArea);
			panelRefs.optVirtualChatSwitch.setAttribute("aria-checked", String(settings.optVirtualChat));
			panelRefs.optVirtualChatVal.textContent = settings.optVirtualChat ? "ON" : "OFF";
			panelRefs.optCpuTamerSwitch.setAttribute("aria-checked", String(settings.optCpuTamer));
			panelRefs.optCpuTamerVal.textContent = settings.optCpuTamer ? "ON" : "OFF";
			panelRefs.optResourceLocksSwitch.setAttribute("aria-checked", String(settings.optResourceLocks));
			panelRefs.optResourceLocksVal.textContent = settings.optResourceLocks ? "ON" : "OFF";
			panelRefs.optRenderLiteSwitch.setAttribute("aria-checked", String(settings.optRenderLite));
			panelRefs.optRenderLiteVal.textContent = settings.optRenderLite ? "ON" : "OFF";
			panelRefs.optDisableTickerSwitch.setAttribute("aria-checked", String(settings.optDisableTicker));
			panelRefs.optDisableTickerVal.textContent = settings.optDisableTicker ? "ON" : "OFF";
			panelRefs.chatFontSelect.value = settings.chatFontPreset;
			if (document.activeElement !== panelRefs.chatCustomFontInput) panelRefs.chatCustomFontInput.value = settings.chatCustomFont;
			const showAvatars = !settings.optHideChatAvatars;
			panelRefs.chatShowAvatarsSwitch.setAttribute("aria-checked", String(showAvatars));
			panelRefs.chatShowAvatarsVal.textContent = showAvatars ? "ON" : "OFF";
			panelRefs.chatAvatarSizeRange.value = String(settings.chatAvatarSize);
			panelRefs.chatAvatarSizeVal.textContent = `${settings.chatAvatarSize}px`;
			panelRefs.chatTwoLineSwitch.setAttribute("aria-checked", String(settings.chatTwoLine));
			panelRefs.chatTwoLineVal.textContent = settings.chatTwoLine ? "2行" : "1行";
			panelRefs.chatShowTimeSwitch.setAttribute("aria-checked", String(settings.chatShowTime));
			panelRefs.chatShowTimeVal.textContent = settings.chatShowTime ? "表示" : "非表示";
			panelRefs.chatShowAuthorSwitch.setAttribute("aria-checked", String(settings.chatShowAuthor));
			panelRefs.chatShowAuthorVal.textContent = settings.chatShowAuthor ? "表示" : "非表示";
			panelRefs.chatTimeFontSizeRange.value = String(settings.chatTimeFontSize);
			panelRefs.chatTimeFontSizeVal.textContent = `${settings.chatTimeFontSize}px`;
			panelRefs.chatAuthorFontSizeRange.value = String(settings.chatAuthorFontSize);
			panelRefs.chatAuthorFontSizeVal.textContent = `${settings.chatAuthorFontSize}px`;
			panelRefs.chatMessageFontSizeRange.value = String(settings.chatMessageFontSize);
			panelRefs.chatMessageFontSizeVal.textContent = `${settings.chatMessageFontSize}px`;
			panelRefs.chatRowPaddingYRange.value = String(settings.chatRowPaddingY);
			panelRefs.chatRowPaddingYVal.textContent = `${settings.chatRowPaddingY}px`;
			panelRefs.chatRowPaddingXRange.value = String(settings.chatRowPaddingX);
			panelRefs.chatRowPaddingXVal.textContent = `${settings.chatRowPaddingX}px`;
			panelRefs.chatAvatarGapRange.value = String(settings.chatAvatarGap);
			panelRefs.chatAvatarGapVal.textContent = `${settings.chatAvatarGap}px`;
			panelRefs.chatLineHeightRange.value = String(settings.chatLineHeight);
			panelRefs.chatLineHeightVal.textContent = `${settings.chatLineHeight.toFixed(2)}`;
		}
		function buildCustomSettingsPanel({ isModal = false, onClose = null } = {}) {
			const settings = getSettings();
			const panel = el("div", {
				className: "ytp-panel ytfc-settings-panel",
				hidden: isModal ? void 0 : ""
			});
			const headerTitle = el("span", {
				className: "ytp-panel-title",
				textContent: "コメント流し・軽量化"
			});
			let header;
			if (isModal) {
				const closeBtn = el("button", {
					type: "button",
					className: "ytfc-embed-modal-close",
					"aria-label": "閉じる",
					textContent: "×",
					onClick: (e) => {
						e.stopPropagation();
						if (typeof onClose === "function") onClose();
					}
				});
				header = el("div", { className: "ytp-panel-header" }, [
					createFlowIconSvg(20),
					headerTitle,
					closeBtn
				]);
			} else header = el("div", { className: "ytp-panel-header" }, [el("div", { className: "ytp-panel-back-button-container" }, [el("button", {
				type: "button",
				className: "ytp-button ytp-panel-back-button",
				"aria-label": "設定メニューに戻る",
				onClick: (e) => {
					e.stopPropagation();
					onRequestCloseClassic();
				}
			})]), headerTitle]);
			const enabledVal = el("span", { className: "ytfc-val" });
			const enabledSwitch = el("button", {
				type: "button",
				role: "switch",
				className: "ytfc-switch",
				"aria-label": "コメント流しを有効にする",
				"aria-checked": String(settings.enabled),
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({ enabled: !getSettings().enabled }, { refreshPanel: true });
				}
			});
			const enabledRow = el("div", { className: "ytfc-row-inline" }, [el("div", {
				className: "ytfc-label",
				style: { gap: "8px" }
			}, [isEmbed ? "コメント流し（このウィンドウ）" : "コメント流し", enabledVal]), enabledSwitch]);
			const superChatVal = el("span", { className: "ytfc-val" });
			const superChatSwitch = el("button", {
				type: "button",
				role: "switch",
				className: "ytfc-switch",
				"aria-label": "スーパーチャットを流す",
				"aria-checked": String(settings.showSuperChat),
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({ showSuperChat: !getSettings().showSuperChat }, { refreshPanel: true });
				}
			});
			const superChatRow = el("div", { className: "ytfc-row-inline" }, [el("div", {
				className: "ytfc-label",
				style: { gap: "8px" }
			}, ["スーパーチャットを流す", superChatVal]), superChatSwitch]);
			const membershipVal = el("span", { className: "ytfc-val" });
			const membershipSwitch = el("button", {
				type: "button",
				role: "switch",
				className: "ytfc-switch",
				"aria-label": "メンバーシップを流す",
				"aria-checked": String(settings.showMembership),
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({ showMembership: !getSettings().showMembership }, { refreshPanel: true });
				}
			});
			const membershipRow = el("div", { className: "ytfc-row-inline" }, [el("div", {
				className: "ytfc-label",
				style: { gap: "8px" }
			}, ["メンバーシップを流す", membershipVal]), membershipSwitch]);
			const fontSelect = el("select", {
				className: "ytfc-select",
				"aria-label": "フォントプリセット",
				onChange: (e) => {
					updateSettings({ fontPreset: e.target.value }, {
						preview: true,
						refreshPanel: true
					});
				}
			}, FONT_PRESETS.map((p) => el("option", {
				value: p.id,
				textContent: p.label
			})));
			const customFontInput = el("input", {
				type: "text",
				className: "ytfc-text-input",
				placeholder: "任意のフォント名を入力（空欄でプリセット適用）",
				"aria-label": "任意のフォント名",
				onKeydown: stopHotkeyPropagation,
				onKeyup: stopHotkeyPropagation,
				onKeypress: stopHotkeyPropagation,
				onInput: (e) => {
					updateSettings({ customFont: e.target.value }, { preview: true });
				}
			});
			const fontRow = el("div", { className: "ytfc-row" }, [
				el("div", {
					className: "ytfc-label",
					textContent: "フォント"
				}),
				fontSelect,
				customFontInput
			]);
			const sizeVal = el("span", { className: "ytfc-val" });
			const modeAutoBtn = el("button", {
				type: "button",
				className: "ytfc-seg-btn",
				textContent: "自動スケーリング",
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({ sizeMode: "auto" }, {
						preview: true,
						refreshPanel: true
					});
				}
			});
			const modeFixedBtn = el("button", {
				type: "button",
				className: "ytfc-seg-btn",
				textContent: "固定 px",
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({ sizeMode: "fixed" }, {
						preview: true,
						refreshPanel: true
					});
				}
			});
			const sizeRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "16",
				max: "72",
				step: "1",
				"aria-label": "文字サイズ",
				onInput: (e) => {
					updateSettings({ fontSize: Number(e.target.value) }, {
						preview: true,
						refreshPanel: true
					});
				}
			});
			const sizeRow = el("div", { className: "ytfc-row" }, [
				el("div", { className: "ytfc-label" }, ["文字サイズ", sizeVal]),
				el("div", { className: "ytfc-segmented" }, [modeAutoBtn, modeFixedBtn]),
				sizeRange
			]);
			const colorVal = el("span", { className: "ytfc-val" });
			const swatches = COLOR_PRESETS.map((c) => {
				const sw = el("button", {
					type: "button",
					className: "ytfc-swatch",
					title: `${c.label} (${c.value})`,
					"aria-label": `文字色 ${c.label}`,
					style: { backgroundColor: c.value },
					onClick: (e) => {
						e.stopPropagation();
						updateSettings({ textColor: c.value }, {
							preview: true,
							refreshPanel: true
						});
					}
				});
				sw.dataset.color = c.value;
				return sw;
			});
			const colorInput = el("input", {
				type: "color",
				className: "ytfc-color-input",
				"aria-label": "カスタム文字色を選択",
				onInput: (e) => {
					updateSettings({ textColor: e.target.value }, {
						preview: true,
						refreshPanel: true
					});
				}
			});
			const colorRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["文字色", colorVal]), el("div", { className: "ytfc-color-bar" }, [...swatches, el("div", { className: "ytfc-color-picker-wrap" }, [colorInput])])]);
			const shadowVal = el("span", { className: "ytfc-val" });
			const shadowRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "0",
				max: "6",
				step: "0.5",
				"aria-label": "影の大きさ",
				onInput: (e) => {
					updateSettings({ shadowSize: Number(e.target.value) }, {
						preview: true,
						refreshPanel: true
					});
				}
			});
			const shadowRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["影の大きさ（黒フチ＋影）", shadowVal]), shadowRange]);
			const opacityVal = el("span", { className: "ytfc-val" });
			const opacityRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "10",
				max: "100",
				step: "5",
				"aria-label": "文字の不透明度",
				onInput: (e) => {
					updateSettings({ opacity: Number(e.target.value) / 100 }, {
						preview: true,
						refreshPanel: true
					});
				}
			});
			const opacityRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["文字の不透明度", opacityVal]), opacityRange]);
			const standardEmojiOpacityVal = el("span", { className: "ytfc-val" });
			const standardEmojiOpacityRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "0",
				max: "100",
				step: "5",
				"aria-label": "普通の絵文字の不透明度",
				onInput: (e) => {
					updateSettings({ standardEmojiOpacity: Number(e.target.value) / 100 }, {
						preview: true,
						refreshPanel: true
					});
				}
			});
			const standardEmojiOpacityRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["普通の絵文字の不透明度", standardEmojiOpacityVal]), standardEmojiOpacityRange]);
			const customEmojiOpacityVal = el("span", { className: "ytfc-val" });
			const customEmojiOpacityRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "0",
				max: "100",
				step: "5",
				"aria-label": "カスタム絵文字の不透明度",
				onInput: (e) => {
					updateSettings({ customEmojiOpacity: Number(e.target.value) / 100 }, {
						preview: true,
						refreshPanel: true
					});
				}
			});
			const customEmojiOpacityRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["カスタム絵文字の不透明度", customEmojiOpacityVal]), customEmojiOpacityRange]);
			const durationVal = el("span", { className: "ytfc-val" });
			const durationRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "3",
				max: "12",
				step: "0.5",
				"aria-label": "流れる速度（画面通過秒数）",
				onInput: (e) => {
					updateSettings({ duration: Number(e.target.value) }, {
						preview: true,
						refreshPanel: true
					});
				}
			});
			const durationRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["表示時間（速い ⇔ 遅い）", durationVal]), durationRange]);
			const areaSelect = el("select", {
				className: "ytfc-select",
				"aria-label": "表示領域",
				onChange: (e) => {
					updateSettings({ displayArea: Number(e.target.value) }, {
						preview: true,
						refreshPanel: true
					});
				}
			}, AREA_PRESETS.map((a) => el("option", {
				value: String(a.value),
				textContent: a.label
			})));
			const areaRow = el("div", { className: "ytfc-row" }, [el("div", {
				className: "ytfc-label",
				textContent: "表示領域"
			}), areaSelect]);
			const actionsRow = el("div", { className: "ytfc-actions" }, [el("button", {
				type: "button",
				className: "ytfc-btn",
				textContent: "テストコメント表示",
				onClick: (e) => {
					e.stopPropagation();
					onTriggerDemo();
				}
			}), el("button", {
				type: "button",
				className: "ytfc-btn",
				textContent: "初期設定に戻す",
				onClick: (e) => {
					e.stopPropagation();
					updateSettings(isEmbed ? Object.assign({}, DEFAULT_SETTINGS, { enabled: false }) : DEFAULT_SETTINGS, {
						preview: true,
						refreshPanel: true
					});
				}
			})]);
			function buildOptimizerSwitchRow(key, label, desc) {
				const valEl = el("span", { className: "ytfc-val" });
				const switchEl = el("button", {
					type: "button",
					role: "switch",
					className: "ytfc-switch",
					"aria-label": label,
					"aria-checked": String(settings[key]),
					onClick: (e) => {
						e.stopPropagation();
						updateSettings({ [key]: !getSettings()[key] }, { refreshPanel: true });
					}
				});
				return {
					row: el("div", { className: "ytfc-opt-item" }, [el("div", { className: "ytfc-row-inline" }, [el("div", {
						className: "ytfc-label",
						style: { gap: "8px" }
					}, [label, valEl]), switchEl]), el("div", {
						className: "ytfc-opt-desc",
						textContent: desc
					})]),
					switchEl,
					valEl
				};
			}
			const optVirtualChat = buildOptimizerSwitchRow("optVirtualChat", "軽量バーチャルチャット", "Polymer チャット描画を停止し、バーチャルスクロール独自チャットに置換＋弾幕へ直接連携します（切替時にチャット欄のみ自動で切り替わります）。");
			const optCpuTamer = buildOptimizerSwitchRow("optCpuTamer", "CPU タイマー最適化", "YouTube 全体の setTimeout / setInterval を描画フレーム（rAF）へ統合し、バックグラウンドタブの負荷を大幅に抑制します。");
			const optResourceLocks = buildOptimizerSwitchRow("optResourceLocks", "リソースロック解除", "Web Locks の保持を回避し、非アクティブ時に待機 IndexedDB を閉じてブラウザのタブスリープを有効化します。");
			const optRenderLite = buildOptimizerSwitchRow("optRenderLite", "描画・メモリ軽量化", "アンビエント（背景発光）描画停止・画面外コメント/関連動画の遅延描画・視聴者数アニメ停止・背景タブのアニメ凍結を行います。");
			const optDisableTicker = buildOptimizerSwitchRow("optDisableTicker", "スパチャティッカー停止", "チャット上部に固定されるスパチャ・メンシの進行バー再描画ループを停止し、スパチャ発生時の CPU 上昇を抑えます（本文はチャット欄へ表示）。");
			const chatFontSelect = el("select", {
				className: "ytfc-select",
				"aria-label": "チャットのフォントプリセット",
				onChange: (e) => {
					updateSettings({ chatFontPreset: e.target.value }, { refreshPanel: true });
				}
			}, FONT_PRESETS.map((p) => el("option", {
				value: p.id,
				textContent: p.label
			})));
			const chatCustomFontInput = el("input", {
				type: "text",
				className: "ytfc-text-input",
				placeholder: "任意のフォント名（空欄でプリセット適用）",
				"aria-label": "チャットの任意のフォント名",
				onKeydown: stopHotkeyPropagation,
				onKeyup: stopHotkeyPropagation,
				onKeypress: stopHotkeyPropagation,
				onInput: (e) => {
					updateSettings({ chatCustomFont: e.target.value });
				}
			});
			const chatFontRow = el("div", { className: "ytfc-row" }, [
				el("div", {
					className: "ytfc-label",
					textContent: "フォント"
				}),
				chatFontSelect,
				chatCustomFontInput
			]);
			const chatTwoLineVal = el("span", { className: "ytfc-val" });
			const chatTwoLineSwitch = el("button", {
				type: "button",
				role: "switch",
				className: "ytfc-switch",
				"aria-label": "チャットを2行表示にする",
				"aria-checked": String(settings.chatTwoLine),
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({ chatTwoLine: !getSettings().chatTwoLine }, { refreshPanel: true });
				}
			});
			const chatTwoLineRow = el("div", { className: "ytfc-opt-item" }, [el("div", { className: "ytfc-row-inline" }, [el("div", {
				className: "ytfc-label",
				style: { gap: "8px" }
			}, ["2行レイアウト", chatTwoLineVal]), chatTwoLineSwitch]), el("div", {
				className: "ytfc-opt-desc",
				textContent: "1行目に時間とユーザー名、2行目にチャット本文を表示します。"
			})]);
			const chatShowAvatarsVal = el("span", { className: "ytfc-val" });
			const chatShowAvatarsSwitch = el("button", {
				type: "button",
				role: "switch",
				className: "ytfc-switch",
				"aria-label": "ユーザーアイコンを表示",
				"aria-checked": String(!settings.optHideChatAvatars),
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({ optHideChatAvatars: !getSettings().optHideChatAvatars }, { refreshPanel: true });
				}
			});
			const chatShowAvatarsRow = el("div", { className: "ytfc-row-inline" }, [el("div", {
				className: "ytfc-label",
				style: { gap: "8px" }
			}, ["アイコンを表示", chatShowAvatarsVal]), chatShowAvatarsSwitch]);
			const chatAvatarSizeVal = el("span", { className: "ytfc-val" });
			const chatAvatarSizeRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "14",
				max: "40",
				step: "2",
				"aria-label": "アイコンサイズ",
				onInput: (e) => {
					updateSettings({ chatAvatarSize: Number(e.target.value) }, { refreshPanel: true });
				}
			});
			const chatAvatarSizeRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["アイコンサイズ", chatAvatarSizeVal]), chatAvatarSizeRange]);
			const chatShowTimeVal = el("span", { className: "ytfc-val" });
			const chatShowTimeSwitch = el("button", {
				type: "button",
				role: "switch",
				className: "ytfc-switch",
				"aria-label": "時間を表示",
				"aria-checked": String(settings.chatShowTime),
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({ chatShowTime: !getSettings().chatShowTime }, { refreshPanel: true });
				}
			});
			const chatShowTimeRow = el("div", { className: "ytfc-row-inline" }, [el("div", {
				className: "ytfc-label",
				style: { gap: "8px" }
			}, ["時間を表示", chatShowTimeVal]), chatShowTimeSwitch]);
			const chatShowAuthorVal = el("span", { className: "ytfc-val" });
			const chatShowAuthorSwitch = el("button", {
				type: "button",
				role: "switch",
				className: "ytfc-switch",
				"aria-label": "ユーザー名を表示",
				"aria-checked": String(settings.chatShowAuthor),
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({ chatShowAuthor: !getSettings().chatShowAuthor }, { refreshPanel: true });
				}
			});
			const chatShowAuthorRow = el("div", { className: "ytfc-row-inline" }, [el("div", {
				className: "ytfc-label",
				style: { gap: "8px" }
			}, ["ユーザー名を表示", chatShowAuthorVal]), chatShowAuthorSwitch]);
			const chatTimeFontSizeVal = el("span", { className: "ytfc-val" });
			const chatTimeFontSizeRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "9",
				max: "20",
				step: "1",
				"aria-label": "時間の文字サイズ",
				onInput: (e) => {
					updateSettings({ chatTimeFontSize: Number(e.target.value) }, { refreshPanel: true });
				}
			});
			const chatTimeFontSizeRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["時間のフォントサイズ", chatTimeFontSizeVal]), chatTimeFontSizeRange]);
			const chatAuthorFontSizeVal = el("span", { className: "ytfc-val" });
			const chatAuthorFontSizeRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "10",
				max: "24",
				step: "1",
				"aria-label": "ユーザー名の文字サイズ",
				onInput: (e) => {
					updateSettings({ chatAuthorFontSize: Number(e.target.value) }, { refreshPanel: true });
				}
			});
			const chatAuthorFontSizeRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["ユーザー名のフォントサイズ", chatAuthorFontSizeVal]), chatAuthorFontSizeRange]);
			const chatMessageFontSizeVal = el("span", { className: "ytfc-val" });
			const chatMessageFontSizeRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "10",
				max: "28",
				step: "1",
				"aria-label": "チャット本文の文字サイズ",
				onInput: (e) => {
					updateSettings({ chatMessageFontSize: Number(e.target.value) }, { refreshPanel: true });
				}
			});
			const chatMessageFontSizeRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["チャット本文のフォントサイズ", chatMessageFontSizeVal]), chatMessageFontSizeRange]);
			const chatRowPaddingYVal = el("span", { className: "ytfc-val" });
			const chatRowPaddingYRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "0",
				max: "10",
				step: "1",
				"aria-label": "行の上下余白",
				onInput: (e) => {
					updateSettings({ chatRowPaddingY: Number(e.target.value) }, { refreshPanel: true });
				}
			});
			const chatRowPaddingYRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["行の上下余白（詰め具合）", chatRowPaddingYVal]), chatRowPaddingYRange]);
			const chatRowPaddingXVal = el("span", { className: "ytfc-val" });
			const chatRowPaddingXRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "4",
				max: "20",
				step: "1",
				"aria-label": "左右の余白",
				onInput: (e) => {
					updateSettings({ chatRowPaddingX: Number(e.target.value) }, { refreshPanel: true });
				}
			});
			const chatRowPaddingXRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["左右の余白", chatRowPaddingXVal]), chatRowPaddingXRange]);
			const chatAvatarGapVal = el("span", { className: "ytfc-val" });
			const chatAvatarGapRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "2",
				max: "14",
				step: "1",
				"aria-label": "アイコンとテキストの間隔",
				onInput: (e) => {
					updateSettings({ chatAvatarGap: Number(e.target.value) }, { refreshPanel: true });
				}
			});
			const chatAvatarGapRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["アイコンとテキストの間隔", chatAvatarGapVal]), chatAvatarGapRange]);
			const chatLineHeightVal = el("span", { className: "ytfc-val" });
			const chatLineHeightRange = el("input", {
				type: "range",
				className: "ytfc-range",
				min: "1.05",
				max: "1.6",
				step: "0.05",
				"aria-label": "行間",
				onInput: (e) => {
					updateSettings({ chatLineHeight: Number(e.target.value) }, { refreshPanel: true });
				}
			});
			const chatLineHeightRow = el("div", { className: "ytfc-row" }, [el("div", { className: "ytfc-label" }, ["テキストの行間", chatLineHeightVal]), chatLineHeightRange]);
			const chatDesignResetBtn = el("button", {
				type: "button",
				className: "ytfc-btn",
				textContent: "チャットデザインを初期化",
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({
						chatFontPreset: DEFAULT_SETTINGS.chatFontPreset,
						chatCustomFont: DEFAULT_SETTINGS.chatCustomFont,
						optHideChatAvatars: DEFAULT_SETTINGS.optHideChatAvatars,
						chatAvatarSize: DEFAULT_SETTINGS.chatAvatarSize,
						chatTwoLine: DEFAULT_SETTINGS.chatTwoLine,
						chatShowTime: DEFAULT_SETTINGS.chatShowTime,
						chatShowAuthor: DEFAULT_SETTINGS.chatShowAuthor,
						chatTimeFontSize: DEFAULT_SETTINGS.chatTimeFontSize,
						chatAuthorFontSize: DEFAULT_SETTINGS.chatAuthorFontSize,
						chatMessageFontSize: DEFAULT_SETTINGS.chatMessageFontSize,
						chatRowPaddingY: DEFAULT_SETTINGS.chatRowPaddingY,
						chatRowPaddingX: DEFAULT_SETTINGS.chatRowPaddingX,
						chatAvatarGap: DEFAULT_SETTINGS.chatAvatarGap,
						chatLineHeight: DEFAULT_SETTINGS.chatLineHeight
					}, { refreshPanel: true });
				}
			});
			const optAllOnBtn = el("button", {
				type: "button",
				className: "ytfc-btn",
				textContent: "軽量化をすべて ON",
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({
						optVirtualChat: true,
						optCpuTamer: true,
						optResourceLocks: true,
						optRenderLite: true,
						optDisableTicker: true
					}, { refreshPanel: true });
				}
			});
			const optAllOffBtn = el("button", {
				type: "button",
				className: "ytfc-btn",
				textContent: "軽量化をすべて OFF",
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({
						optVirtualChat: false,
						optCpuTamer: false,
						optResourceLocks: false,
						optRenderLite: false,
						optDisableTicker: false
					}, { refreshPanel: true });
				}
			});
			const optNote = el("div", {
				className: "ytfc-opt-note",
				textContent: "※ 軽量化エンジンは YouTube 全体（視聴・チャット・背景タブ・Holodex 埋め込み）に適用されます。バーチャルチャット切替時はチャット欄のみ自動で再読込します（動画再生は中断されません）。"
			});
			const flowPane = el("div", {
				className: "ytfc-tab-pane",
				role: "tabpanel"
			}, [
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
				actionsRow
			]);
			const chatPane = el("div", {
				className: "ytfc-tab-pane",
				role: "tabpanel",
				hidden: ""
			}, [
				chatFontRow,
				chatTwoLineRow,
				chatShowAvatarsRow,
				chatAvatarSizeRow,
				chatShowTimeRow,
				chatShowAuthorRow,
				chatTimeFontSizeRow,
				chatAuthorFontSizeRow,
				chatMessageFontSizeRow,
				chatRowPaddingYRow,
				chatRowPaddingXRow,
				chatAvatarGapRow,
				chatLineHeightRow,
				el("div", { className: "ytfc-actions" }, [chatDesignResetBtn])
			]);
			const optPane = el("div", {
				className: "ytfc-tab-pane",
				role: "tabpanel",
				hidden: ""
			}, [
				optVirtualChat.row,
				optDisableTicker.row,
				optCpuTamer.row,
				optResourceLocks.row,
				optRenderLite.row,
				optNote,
				el("div", { className: "ytfc-actions" }, [optAllOnBtn, optAllOffBtn])
			]);
			let activeTab = "flow";
			function selectTab(nextTab) {
				activeTab = nextTab === "chat" || nextTab === "opt" ? nextTab : "flow";
				flowTabBtn.setAttribute("aria-selected", String(activeTab === "flow"));
				chatTabBtn.setAttribute("aria-selected", String(activeTab === "chat"));
				optTabBtn.setAttribute("aria-selected", String(activeTab === "opt"));
				flowPane.hidden = activeTab !== "flow";
				chatPane.hidden = activeTab !== "chat";
				optPane.hidden = activeTab !== "opt";
				body.scrollTop = 0;
			}
			const flowTabBtn = el("button", {
				type: "button",
				role: "tab",
				className: "ytfc-tab-btn",
				"aria-selected": "true",
				textContent: "コメント流し",
				onClick: (e) => {
					e.stopPropagation();
					selectTab("flow");
				}
			});
			const chatTabBtn = el("button", {
				type: "button",
				role: "tab",
				className: "ytfc-tab-btn",
				"aria-selected": "false",
				textContent: "チャット",
				onClick: (e) => {
					e.stopPropagation();
					selectTab("chat");
				}
			});
			const optTabBtn = el("button", {
				type: "button",
				role: "tab",
				className: "ytfc-tab-btn",
				"aria-selected": "false",
				textContent: "軽量化",
				onClick: (e) => {
					e.stopPropagation();
					selectTab("opt");
				}
			});
			const tabsBar = el("div", {
				className: "ytfc-tabs",
				role: "tablist"
			}, [
				flowTabBtn,
				chatTabBtn,
				optTabBtn
			]);
			const body = el("div", { className: "ytfc-panel-body" }, [
				flowPane,
				chatPane,
				optPane
			]);
			panel.addEventListener("click", (e) => e.stopPropagation());
			panel.addEventListener("mousedown", (e) => e.stopPropagation());
			panel.appendChild(header);
			panel.appendChild(tabsBar);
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
				optVirtualChatSwitch: optVirtualChat.switchEl,
				optVirtualChatVal: optVirtualChat.valEl,
				optCpuTamerSwitch: optCpuTamer.switchEl,
				optCpuTamerVal: optCpuTamer.valEl,
				optResourceLocksSwitch: optResourceLocks.switchEl,
				optResourceLocksVal: optResourceLocks.valEl,
				optRenderLiteSwitch: optRenderLite.switchEl,
				optRenderLiteVal: optRenderLite.valEl,
				optDisableTickerSwitch: optDisableTicker.switchEl,
				optDisableTickerVal: optDisableTicker.valEl,
				chatFontSelect,
				chatCustomFontInput,
				chatTwoLineSwitch,
				chatTwoLineVal,
				chatShowAvatarsSwitch,
				chatShowAvatarsVal,
				chatAvatarSizeRange,
				chatAvatarSizeVal,
				chatShowTimeSwitch,
				chatShowTimeVal,
				chatShowAuthorSwitch,
				chatShowAuthorVal,
				chatTimeFontSizeRange,
				chatTimeFontSizeVal,
				chatAuthorFontSizeRange,
				chatAuthorFontSizeVal,
				chatMessageFontSizeRange,
				chatMessageFontSizeVal,
				chatRowPaddingYRange,
				chatRowPaddingYVal,
				chatRowPaddingXRange,
				chatRowPaddingXVal,
				chatAvatarGapRange,
				chatAvatarGapVal,
				chatLineHeightRange,
				chatLineHeightVal
			});
			syncSettingsPanelUI();
			return panel;
		}
		return {
			buildCustomSettingsPanel,
			syncSettingsPanelUI
		};
	}
	// src/player/watch-chat-state.js
	var LIVE_CHAT_SRC_RE = /\/live_chat(?:_replay)?(?:[?#]|$)/i;
	var CHAT_CONTAINER_SELECTORS = [
		"#chat-container",
		"#panels-full-bleed-container",
		"#secondary-inner"
	];
	var PENDING_FALLBACK_DELAY_MS = 2e3;
	var NAV_RECHECK_DELAYS_MS = [
		250,
		900,
		2200
	];
	function queryAll(root, selector) {
		if (!root || typeof root.querySelectorAll !== "function") return [];
		try {
			return Array.from(root.querySelectorAll(selector));
		} catch {
			return [];
		}
	}
	function isElementHiddenInline(el) {
		if (!el) return true;
		if (el.hidden === true || typeof el.hasAttribute === "function" && el.hasAttribute("hidden")) return true;
		if (el.style && el.style.display === "none") return true;
		return false;
	}
	function isHostCollapsed(host) {
		if (!host) return false;
		if (typeof host.hasAttribute === "function" && host.hasAttribute("collapsed")) return true;
		return Boolean(host.collapsed === true);
	}
	function hasShowHideControl(host) {
		if (!host || typeof host.querySelector !== "function") return false;
		return Boolean(host.querySelector("#show-hide-button button, #show-hide-button yt-button-shape, #show-hide-button a"));
	}
	function getLiveChatRendererFromWatchData(data, expectedVideoId) {
		if (!data || typeof data !== "object") return null;
		if (expectedVideoId) {
			const dataVid = data.currentVideoEndpoint?.watchEndpoint?.videoId || data.videoDetails?.videoId || "";
			if (dataVid && dataVid !== expectedVideoId) return null;
		}
		return data.contents?.twoColumnWatchNextResults?.conversationBar?.liveChatRenderer || null;
	}
	function hasPageLiveChatData({ doc = document, pageWin = null, videoId = "" } = {}) {
		const win = pageWin || getPageWindow();
		if (doc && typeof doc.querySelector === "function") {
			try {
				const flexy = doc.querySelector("ytd-watch-flexy");
				if (flexy) {
					const flexyVid = flexy.getAttribute?.("video-id") || "";
					if (!videoId || !flexyVid || flexyVid === videoId) {
						const candidates = [
							flexy.data,
							flexy.__data?.watchNextData,
							flexy.__data?.data
						];
						for (let i = 0; i < candidates.length; i++) if (getLiveChatRendererFromWatchData(candidates[i], videoId)) return true;
					}
				}
			} catch {}
			const hosts = queryAll(doc, "ytd-live-chat-frame");
			for (let i = 0; i < hosts.length; i++) try {
				const hostData = hosts[i].data || hosts[i].__data?.data || null;
				if (hostData && typeof hostData === "object") {
					if (hostData.continuations || hostData.header || hostData.isReplay !== void 0 || hostData.liveChatRenderer) return true;
				}
			} catch {}
		}
		try {
			const initial = win?.ytInitialData;
			if (initial && typeof initial === "object") {
				const initVid = initial.currentVideoEndpoint?.watchEndpoint?.videoId || "";
				if ((!videoId || initVid === videoId) && getLiveChatRendererFromWatchData(initial, videoId)) return true;
			}
		} catch {}
		return false;
	}
	function isLiveChatIframeActive(iframe) {
		if (!iframe || iframe.isConnected === false) return false;
		if (isElementHiddenInline(iframe)) return false;
		const src = (typeof iframe.getAttribute === "function" ? iframe.getAttribute("src") : "") || iframe.src || "";
		if (!LIVE_CHAT_SRC_RE.test(src)) return false;
		try {
			if ("contentWindow" in iframe) {
				const cw = iframe.contentWindow;
				if (!cw || cw.closed) return false;
			}
		} catch {
			return false;
		}
		const host = typeof iframe.closest === "function" ? iframe.closest("ytd-live-chat-frame") : null;
		if (host) {
			if (isHostCollapsed(host) || isElementHiddenInline(host)) return false;
		}
		const panel = typeof iframe.closest === "function" ? iframe.closest("ytd-engagement-panel-section-list-renderer") : null;
		if (panel) {
			if ((typeof panel.getAttribute === "function" ? panel.getAttribute("visibility") : "") === "ENGAGEMENT_PANEL_VISIBILITY_HIDDEN" || isElementHiddenInline(panel)) return false;
		}
		return true;
	}
	function isLiveBroadcastIndicatorActive({ playerEl = null, videoEl = null, pathname = "" } = {}) {
		if (typeof pathname === "string" && (pathname.startsWith("/live/") || pathname.endsWith("/live"))) return true;
		if (playerEl && typeof playerEl.querySelector === "function") {
			const badge = playerEl.querySelector(".ytp-live-badge");
			if (badge && !isElementHiddenInline(badge) && !badge.disabled) try {
				if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
					const disp = window.getComputedStyle(badge).display;
					if (disp && disp !== "none") return true;
				} else return true;
			} catch {
				return true;
			}
		}
		if (videoEl && videoEl.readyState >= 1 && !Number.isFinite(videoEl.duration)) return true;
		return false;
	}
	/**
	* Pure inspector returning the current watch page chat state:
	* - 'iframe-active': visible /live_chat* iframe is active -> use existing chat-frame bridge
	* - 'hidden-with-chat': chat is explicitly collapsed/hidden on a chat-capable video -> start direct fallback now
	* - 'pending': chat frame is expanded/loading or chat-capable page hasn't mounted chat iframe yet -> wait briefly
	* - 'no-chat': regular video without chat -> do nothing (zero requests)
	*/
	function inspectWatchChatState({ doc = document, pageWin = null, playerEl = null, videoEl = null, videoId = "", pathname = typeof window !== "undefined" ? window.location.pathname : "" } = {}) {
		const iframes = queryAll(doc, "iframe#chatframe");
		for (let i = 0; i < iframes.length; i++) if (isLiveChatIframeActive(iframes[i])) return {
			state: "iframe-active",
			chatHosts: queryAll(doc, "ytd-live-chat-frame"),
			iframes
		};
		const chatHosts = queryAll(doc, "ytd-live-chat-frame");
		const isFullscreen = Boolean(doc && doc.fullscreenElement);
		let cachedPageHasChat = null;
		const checkPageHasChat = () => {
			if (cachedPageHasChat === null) cachedPageHasChat = hasPageLiveChatData({
				doc,
				pageWin,
				videoId
			});
			return cachedPageHasChat;
		};
		let hasCollapsedHost = false;
		let hasExpandedHost = false;
		for (let i = 0; i < chatHosts.length; i++) {
			const host = chatHosts[i];
			const hidden = isElementHiddenInline(host);
			const collapsed = isHostCollapsed(host);
			const panel = typeof host.closest === "function" ? host.closest("ytd-engagement-panel-section-list-renderer") : null;
			const panelHidden = Boolean(panel && (typeof panel.getAttribute === "function" && panel.getAttribute("visibility") === "ENGAGEMENT_PANEL_VISIBILITY_HIDDEN" || isElementHiddenInline(panel)));
			if (collapsed || panelHidden) {
				if (!hidden || checkPageHasChat() || isFullscreen && hasShowHideControl(host)) hasCollapsedHost = true;
			} else if (!hidden) hasExpandedHost = true;
		}
		if (hasCollapsedHost) return {
			state: "hidden-with-chat",
			chatHosts,
			iframes
		};
		if (hasExpandedHost) return {
			state: "pending",
			chatHosts,
			iframes
		};
		if (checkPageHasChat() || isLiveBroadcastIndicatorActive({
			playerEl,
			videoEl,
			pathname
		})) return {
			state: "pending",
			chatHosts,
			iframes
		};
		return {
			state: "no-chat",
			chatHosts,
			iframes
		};
	}
	/**
	* Lightweight event/MutationObserver monitor for official YouTube watch pages.
	* Watches only chat host containers & `ytd-live-chat-frame` attributes (zero subtree churn).
	*/
	function createWatchChatMonitor({ doc = document, pageWin = null, getPlayerEl = () => null, getVideoEl = () => null, getVideoId = () => "", isWatchPage = () => true, pendingDelayMs = PENDING_FALLBACK_DELAY_MS, onFallbackChange = () => {} } = {}) {
		let active = false;
		let useDirectFallback = false;
		let pendingTimerId = null;
		let evalRafId = 0;
		let navTimers = [];
		let containerObserver = null;
		let hostObserver = null;
		let observedContainers = /* @__PURE__ */ new Set();
		let observedHosts = /* @__PURE__ */ new Set();
		let observedIframes = /* @__PURE__ */ new Set();
		function clearPendingTimer() {
			if (pendingTimerId !== null) {
				clearTimeout(pendingTimerId);
				pendingTimerId = null;
			}
		}
		function clearNavTimers() {
			for (let i = 0; i < navTimers.length; i++) clearTimeout(navTimers[i]);
			navTimers = [];
		}
		function setFallback(next) {
			const boolNext = Boolean(next);
			if (useDirectFallback === boolNext) return;
			useDirectFallback = boolNext;
			onFallbackChange(useDirectFallback);
		}
		function sameElementSet(prevSet, nextList) {
			if (prevSet.size !== nextList.length) return false;
			for (let i = 0; i < nextList.length; i++) if (!prevSet.has(nextList[i])) return false;
			return true;
		}
		function syncObservers(chatHosts, iframes) {
			if (!active || typeof MutationObserver !== "function") return;
			const containers = [];
			for (let i = 0; i < CHAT_CONTAINER_SELECTORS.length; i++) {
				const el = doc?.querySelector?.(CHAT_CONTAINER_SELECTORS[i]);
				if (el) containers.push(el);
			}
			if (!sameElementSet(observedContainers, containers)) {
				if (containerObserver) {
					containerObserver.disconnect();
					containerObserver = null;
				}
				observedContainers = new Set(containers);
				if (containers.length > 0) {
					containerObserver = new MutationObserver(scheduleEvaluate);
					for (let i = 0; i < containers.length; i++) containerObserver.observe(containers[i], { childList: true });
				}
			}
			const hostsChanged = !sameElementSet(observedHosts, chatHosts);
			const iframesChanged = !sameElementSet(observedIframes, iframes);
			if (hostsChanged || iframesChanged) {
				if (hostObserver) {
					hostObserver.disconnect();
					hostObserver = null;
				}
				observedHosts = new Set(chatHosts);
				observedIframes = new Set(iframes);
				if (chatHosts.length > 0 || iframes.length > 0) {
					hostObserver = new MutationObserver(scheduleEvaluate);
					const observedPanels = /* @__PURE__ */ new Set();
					for (let i = 0; i < chatHosts.length; i++) {
						hostObserver.observe(chatHosts[i], {
							attributes: true,
							attributeFilter: [
								"collapsed",
								"hidden",
								"style"
							],
							childList: true,
							subtree: true
						});
						const panel = typeof chatHosts[i].closest === "function" ? chatHosts[i].closest("ytd-engagement-panel-section-list-renderer") : null;
						if (panel && !observedPanels.has(panel)) {
							observedPanels.add(panel);
							hostObserver.observe(panel, {
								attributes: true,
								attributeFilter: [
									"visibility",
									"hidden",
									"style"
								]
							});
						}
					}
					for (let i = 0; i < iframes.length; i++) {
						hostObserver.observe(iframes[i], {
							attributes: true,
							attributeFilter: [
								"src",
								"hidden",
								"style"
							]
						});
						const parent = iframes[i].parentElement;
						if (parent && !observedHosts.has(parent) && !observedContainers.has(parent)) hostObserver.observe(parent, { childList: true });
					}
				}
			}
		}
		function evaluateNow() {
			if (!active || !isWatchPage()) {
				clearPendingTimer();
				setFallback(false);
				return;
			}
			const result = inspectWatchChatState({
				doc,
				pageWin,
				playerEl: getPlayerEl(),
				videoEl: getVideoEl(),
				videoId: getVideoId(),
				pathname: typeof window !== "undefined" ? window.location.pathname : ""
			});
			syncObservers(result.chatHosts, result.iframes);
			if (result.state === "iframe-active") {
				clearPendingTimer();
				setFallback(false);
				return;
			}
			if (result.state === "hidden-with-chat") {
				clearPendingTimer();
				setFallback(true);
				return;
			}
			if (result.state === "pending") {
				if (!useDirectFallback && pendingTimerId === null) pendingTimerId = setTimeout(() => {
					pendingTimerId = null;
					if (!active || !isWatchPage()) return;
					const recheck = inspectWatchChatState({
						doc,
						pageWin,
						playerEl: getPlayerEl(),
						videoEl: getVideoEl(),
						videoId: getVideoId(),
						pathname: typeof window !== "undefined" ? window.location.pathname : ""
					});
					syncObservers(recheck.chatHosts, recheck.iframes);
					if (recheck.state === "iframe-active" || recheck.state === "no-chat") setFallback(false);
					else setFallback(true);
				}, pendingDelayMs);
				return;
			}
			clearPendingTimer();
			setFallback(false);
		}
		function scheduleEvaluate() {
			if (!active) return;
			if (evalRafId) return;
			if (typeof requestAnimationFrame === "function") evalRafId = requestAnimationFrame(() => {
				evalRafId = 0;
				evaluateNow();
			});
			else evaluateNow();
		}
		function onFullscreenChange() {
			scheduleEvaluate();
		}
		function scheduleNavRechecks() {
			clearNavTimers();
			for (let i = 0; i < NAV_RECHECK_DELAYS_MS.length; i++) {
				const id = setTimeout(() => {
					navTimers = navTimers.filter((t) => t !== id);
					evaluateNow();
				}, NAV_RECHECK_DELAYS_MS[i]);
				navTimers.push(id);
			}
		}
		function start() {
			if (!active) {
				active = true;
				doc?.addEventListener?.("fullscreenchange", onFullscreenChange);
				scheduleNavRechecks();
			}
			evaluateNow();
		}
		function resetForNavigation() {
			clearPendingTimer();
			clearNavTimers();
			setFallback(false);
			if (active) scheduleNavRechecks();
		}
		function notifyChatFrameReady() {
			clearPendingTimer();
			if (!active) return;
			const result = inspectWatchChatState({
				doc,
				pageWin,
				playerEl: getPlayerEl(),
				videoEl: getVideoEl(),
				videoId: getVideoId(),
				pathname: typeof window !== "undefined" ? window.location.pathname : ""
			});
			syncObservers(result.chatHosts, result.iframes);
			if (result.state === "hidden-with-chat") setFallback(true);
			else setFallback(false);
		}
		function stop() {
			active = false;
			clearPendingTimer();
			clearNavTimers();
			if (evalRafId && typeof cancelAnimationFrame === "function") {
				cancelAnimationFrame(evalRafId);
				evalRafId = 0;
			}
			if (containerObserver) {
				containerObserver.disconnect();
				containerObserver = null;
			}
			if (hostObserver) {
				hostObserver.disconnect();
				hostObserver = null;
			}
			observedContainers.clear();
			observedHosts.clear();
			observedIframes.clear();
			doc?.removeEventListener?.("fullscreenchange", onFullscreenChange);
			setFallback(false);
		}
		return {
			start,
			stop,
			evaluateNow,
			resetForNavigation,
			notifyChatFrameReady,
			isFallbackActive: () => useDirectFallback
		};
	}
	// src/player/player-frame.js
	function initPlayerFrame({ isEmbed = false, onOptimizerSettingsChange = null } = {}) {
		let settings = loadSettings();
		let persistedEnabled = settings.enabled;
		if (isEmbed) settings = Object.assign({}, settings, { enabled: false });
		let playerEl = null;
		let videoEl = null;
		let overlayEl = null;
		let resizeObserver = null;
		let bootstrapObserver = null;
		let bootstrapTimeoutId = null;
		let titleLinkObserver = null;
		let videoChangeRecheckTimer = null;
		let playerWidth = 0;
		let playerHeight = 0;
		let chatFrameWindow = null;
		let lastSentChatActive = null;
		let lastPlaybackSyncPerf = 0;
		let overlayStyleCache = null;
		const seenFlowMsgIds = /* @__PURE__ */ new Set();
		function filterUniqueFlowMessages(batch) {
			if (!Array.isArray(batch) || batch.length === 0) return [];
			const out = [];
			for (let i = 0; i < batch.length; i++) {
				const msg = batch[i];
				if (!msg) continue;
				if (msg.id) {
					if (seenFlowMsgIds.has(msg.id)) continue;
					seenFlowMsgIds.add(msg.id);
					if (seenFlowMsgIds.size > 3e3) {
						let removed = 0;
						for (const key of seenFlowMsgIds) {
							seenFlowMsgIds.delete(key);
							if (++removed >= 1e3) break;
						}
					}
				}
				out.push(msg);
			}
			return out;
		}
		const metricsCache = createMetricsCache();
		function getComputedFontSizePx() {
			if (settings.sizeMode === "fixed") return settings.fontSize;
			return Math.max(12, Math.round((playerHeight || 720) * (settings.fontSize / 720)));
		}
		function applyOverlayStyles(force = false) {
			if (!overlayEl) return;
			if (force || !overlayStyleCache || overlayStyleCache.el !== overlayEl) overlayStyleCache = {
				el: overlayEl,
				enabled: null,
				fontFamily: null,
				fontSize: null,
				textColor: null,
				opacity: null,
				stdEmojiOpacity: null,
				customEmojiOpacity: null,
				shadowSize: null
			};
			const c = overlayStyleCache;
			if (c.enabled !== settings.enabled) {
				c.enabled = settings.enabled;
				overlayEl.classList.toggle("ytfc-hidden", !settings.enabled);
			}
			const fontFamily = computeFontFamily(settings);
			let fontChanged = false;
			if (c.fontFamily !== fontFamily) {
				c.fontFamily = fontFamily;
				overlayEl.style.setProperty("--ytfc-font-family", fontFamily);
				fontChanged = true;
			}
			const fontSizePx = getComputedFontSizePx();
			const fontSizeCss = `${fontSizePx}px`;
			if (c.fontSize !== fontSizeCss) {
				c.fontSize = fontSizeCss;
				overlayEl.style.setProperty("--ytfc-font-size", fontSizeCss);
				fontChanged = true;
			}
			if (fontChanged) metricsCache.syncWidthCacheFont(fontSizePx, fontFamily);
			if (c.textColor !== settings.textColor) {
				c.textColor = settings.textColor;
				overlayEl.style.setProperty("--ytfc-text-color", settings.textColor);
			}
			if (c.opacity !== settings.opacity) {
				c.opacity = settings.opacity;
				overlayEl.style.setProperty("--ytfc-opacity", String(settings.opacity));
			}
			if (c.stdEmojiOpacity !== settings.standardEmojiOpacity) {
				c.stdEmojiOpacity = settings.standardEmojiOpacity;
				overlayEl.style.setProperty("--ytfc-standard-emoji-opacity", String(settings.standardEmojiOpacity));
			}
			if (c.customEmojiOpacity !== settings.customEmojiOpacity) {
				c.customEmojiOpacity = settings.customEmojiOpacity;
				overlayEl.style.setProperty("--ytfc-custom-emoji-opacity", String(settings.customEmojiOpacity));
			}
			if (c.shadowSize !== settings.shadowSize) {
				c.shadowSize = settings.shadowSize;
				overlayEl.style.setProperty("--ytfc-text-shadow", buildNiconicoTextShadow(settings.shadowSize));
			}
		}
		function ensurePlayerDimensions() {
			if (!playerEl) return null;
			if (playerWidth <= 0 || playerHeight <= 0) {
				playerWidth = Math.round(playerEl.clientWidth);
				playerHeight = Math.round(playerEl.clientHeight);
				if (playerWidth <= 0 || playerHeight <= 0) return null;
				applyOverlayStyles();
			}
			return {
				width: playerWidth,
				height: playerHeight
			};
		}
		const danmaku = createDanmakuEngine({
			getSettings: () => settings,
			getPlayerEl: () => playerEl,
			getVideoEl: () => videoEl,
			getOverlayEl: () => overlayEl,
			ensurePlayerDimensions,
			getComputedFontSizePx,
			metricsCache
		});
		let playerUI = null;
		const settingsPanel = createSettingsPanelController({
			isEmbed,
			getSettings: () => settings,
			getComputedFontSizePx,
			updateSettings,
			onTriggerDemo: () => danmaku.triggerFullDemoComments(),
			onRequestCloseClassic: () => playerUI?.closeCustomSettingsPanel(false)
		});
		playerUI = createPlayerUIController({
			isEmbed,
			getSettings: () => settings,
			getPlayerEl: () => playerEl,
			getPlayerHeight: () => playerHeight,
			updateSettings,
			settingsPanel
		});
		function reloadChatFrameForMode(nextOptVirtualChat) {
			if (isEmbed) return;
			if (postToChatFrame({
				type: "CHAT_RELOAD_FOR_MODE",
				optVirtualChat: nextOptVirtualChat
			})) return;
			try {
				const iframe = document.querySelector("iframe#chatframe");
				if (iframe?.contentWindow) iframe.contentWindow.location.reload();
			} catch {}
		}
		function updateSettings(patch, options = {}) {
			const prevOptVirtualChat = settings.optVirtualChat;
			settings = sanitizeSettings(Object.assign({}, settings, patch));
			if (isEmbed) {
				if (Object.keys(patch || {}).some((k) => k !== "enabled")) saveSettings(Object.assign({}, settings, { enabled: persistedEnabled }));
			} else {
				persistedEnabled = settings.enabled;
				saveSettings(settings);
			}
			if (typeof onOptimizerSettingsChange === "function") onOptimizerSettingsChange(settings);
			if (prevOptVirtualChat !== settings.optVirtualChat) reloadChatFrameForMode(settings.optVirtualChat);
			else postToChatFrame({
				type: "CHAT_DESIGN_SYNC",
				settings
			});
			applyOverlayStyles();
			playerUI.updateControlIndicators();
			if (!settings.enabled) danmaku.clearAllComments();
			else {
				if (!settings.showSuperChat) danmaku.clearCommentsByKind(["superchat", "supersticker"]);
				if (!settings.showMembership) danmaku.clearCommentsByKind(["membership"]);
			}
			syncChatFrameState();
			if (options.preview && settings.enabled) danmaku.triggerPreviewComment(true);
			if (options.refreshPanel) settingsPanel.syncSettingsPanelUI();
		}
		function isWatchLikePage() {
			const p = window.location.pathname;
			if (isEmbed) return p.startsWith("/embed/");
			return p === "/watch" || p.startsWith("/watch/") || p === "/live" || p.startsWith("/live/") || p.endsWith("/live");
		}
		function isChatIngestionActive() {
			if (!settings.enabled) return false;
			if (document.hidden) return false;
			if (videoEl && videoEl.paused) return false;
			return true;
		}
		function getCurrentWatchVideoId() {
			const fromUrl = extractVideoIdFromUrl(window.location.href);
			if (fromUrl) return fromUrl;
			const flexyId = document.querySelector("ytd-watch-flexy")?.getAttribute("video-id") || "";
			if (flexyId) return flexyId;
			return "";
		}
		let watchChatMonitor = null;
		const directChatClient = createEmbedChatClient({
			isEmbed,
			getVideoEl: () => videoEl,
			getPlayerEl: () => playerEl,
			isIngestionActive: () => isChatIngestionActive() && (isEmbed || Boolean(watchChatMonitor?.isFallbackActive())),
			onMessages: (batch) => {
				ensurePlayerAttached();
				const uniqueBatch = filterUniqueFlowMessages(batch);
				if (uniqueBatch.length > 0) danmaku.enqueueComments(uniqueBatch, false);
			}
		});
		if (!isEmbed) watchChatMonitor = createWatchChatMonitor({
			getPlayerEl: () => playerEl,
			getVideoEl: () => videoEl,
			getVideoId: getCurrentWatchVideoId,
			isWatchPage: isWatchLikePage,
			onFallbackChange: () => {
				syncChatFrameState(true);
			}
		});
		function resolveChatFrameWindow() {
			let domWin = null;
			try {
				const iframes = document.querySelectorAll("iframe#chatframe");
				for (let i = 0; i < iframes.length; i++) if (isLiveChatIframeActive(iframes[i]) && iframes[i].contentWindow) {
					domWin = iframes[i].contentWindow;
					break;
				}
				if (!domWin) for (let i = 0; i < iframes.length; i++) {
					const cw = iframes[i].contentWindow;
					if (cw && !cw.closed) {
						domWin = cw;
						break;
					}
				}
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
				if (chatFrameWindow && !chatFrameWindow.closed) return chatFrameWindow;
			} catch {}
			chatFrameWindow = null;
			lastSentChatActive = null;
			return null;
		}
		function postToChatFrame(message) {
			const targetWin = resolveChatFrameWindow();
			if (!targetWin) return false;
			try {
				targetWin.postMessage(Object.assign({ [MSG_FLAG]: true }, message), window.location.origin);
				return true;
			} catch {
				return false;
			}
		}
		function postPlaybackSync(force = false) {
			if (isEmbed || !videoEl) return;
			const now = performance.now();
			if (!force && now - lastPlaybackSyncPerf < 1500) return;
			if (postToChatFrame({
				type: "CHAT_PLAYBACK_SYNC",
				currentTimeMs: Math.round((Number(videoEl.currentTime) || 0) * 1e3),
				playbackRate: videoEl.playbackRate || 1,
				paused: Boolean(videoEl.paused || videoEl.ended)
			})) lastPlaybackSyncPerf = now;
		}
		function syncChatFrameState(force = false) {
			if (isEmbed) {
				directChatClient.sync();
				return;
			}
			const useDirect = Boolean(watchChatMonitor?.isFallbackActive());
			const active = isChatIngestionActive();
			directChatClient.sync();
			const iframeActive = active && !useDirect;
			if (!resolveChatFrameWindow()) return;
			if (!force && iframeActive === lastSentChatActive) return;
			if (postToChatFrame({
				type: "CHAT_CONTROL",
				active: iframeActive
			})) lastSentChatActive = iframeActive;
			if (force) postPlaybackSync(true);
		}
		function notifyChatFrameSeek(phase) {
			if (isEmbed) {
				directChatClient.handleSeek(phase);
				return;
			}
			if (watchChatMonitor?.isFallbackActive()) directChatClient.handleSeek(phase);
			postToChatFrame({
				type: "CHAT_SEEK",
				phase
			});
		}
		function onEmbedVideoMetaChange() {
			if (!isEmbed) return;
			if (directChatClient.handleVideoChange()) {
				danmaku.clearAllComments();
				danmaku.suppressFor(600);
			}
			if (videoChangeRecheckTimer) clearTimeout(videoChangeRecheckTimer);
			videoChangeRecheckTimer = setTimeout(() => {
				videoChangeRecheckTimer = null;
				if (directChatClient.handleVideoChange()) {
					danmaku.clearAllComments();
					danmaku.suppressFor(600);
				}
			}, 450);
		}
		function observeEmbedTitleLinks(player) {
			if (!isEmbed) return;
			if (titleLinkObserver) {
				titleLinkObserver.disconnect();
				titleLinkObserver = null;
			}
			const targets = /* @__PURE__ */ new Set();
			if (player) for (const elLink of player.querySelectorAll("a.ytp-title-link, a.ytp-youtube-button")) targets.add(elLink);
			for (const elLink of document.querySelectorAll("#player-controls a[href*=\"watch?v=\"], #player-controls a[href*=\"youtu.be/\"]")) targets.add(elLink);
			if (targets.size === 0) return;
			titleLinkObserver = new MutationObserver(() => {
				if (directChatClient.handleVideoChange()) {
					danmaku.clearAllComments();
					danmaku.suppressFor(600);
				}
			});
			for (const t of targets) titleLinkObserver.observe(t, {
				attributes: true,
				attributeFilter: ["href"]
			});
		}
		function onVideoPause() {
			danmaku.syncPlaybackState();
			syncChatFrameState();
			postPlaybackSync(true);
		}
		function onVideoPlay() {
			danmaku.syncPlaybackState();
			syncChatFrameState();
			postPlaybackSync(true);
			if (isEmbed && !playerUI.isControlBarButtonConnected()) try {
				playerUI.ensureControlBarButton();
				playerUI.ensureEmbedBottomSheetIntegration();
			} catch {}
		}
		function onVideoRateChange() {
			danmaku.syncPlaybackState();
			postPlaybackSync(true);
		}
		function onVideoTimeUpdate() {
			postPlaybackSync(false);
		}
		function onVideoSeeking() {
			seenFlowMsgIds.clear();
			danmaku.clearAllComments();
			danmaku.suppressFor(450);
			notifyChatFrameSeek("seeking");
		}
		function onVideoSeeked() {
			danmaku.syncPlaybackState();
			syncChatFrameState();
			notifyChatFrameSeek("seeked");
			postPlaybackSync(true);
		}
		function bindVideoEvents(video) {
			if (videoEl === video) return;
			if (videoEl) {
				videoEl.removeEventListener("pause", onVideoPause);
				videoEl.removeEventListener("ended", onVideoPause);
				videoEl.removeEventListener("play", onVideoPlay);
				videoEl.removeEventListener("playing", onVideoPlay);
				videoEl.removeEventListener("ratechange", onVideoRateChange);
				videoEl.removeEventListener("timeupdate", onVideoTimeUpdate);
				videoEl.removeEventListener("seeking", onVideoSeeking);
				videoEl.removeEventListener("seeked", onVideoSeeked);
				if (isEmbed) {
					videoEl.removeEventListener("emptied", onEmbedVideoMetaChange);
					videoEl.removeEventListener("loadedmetadata", onEmbedVideoMetaChange);
					videoEl.removeEventListener("durationchange", onEmbedVideoMetaChange);
				}
			}
			videoEl = video;
			if (!videoEl) return;
			videoEl.addEventListener("pause", onVideoPause);
			videoEl.addEventListener("ended", onVideoPause);
			videoEl.addEventListener("play", onVideoPlay);
			videoEl.addEventListener("playing", onVideoPlay);
			videoEl.addEventListener("ratechange", onVideoRateChange);
			videoEl.addEventListener("timeupdate", onVideoTimeUpdate);
			videoEl.addEventListener("seeking", onVideoSeeking);
			videoEl.addEventListener("seeked", onVideoSeeked);
			if (isEmbed) {
				videoEl.addEventListener("emptied", onEmbedVideoMetaChange);
				videoEl.addEventListener("loadedmetadata", onEmbedVideoMetaChange);
				videoEl.addEventListener("durationchange", onEmbedVideoMetaChange);
			}
			danmaku.syncPlaybackState();
			syncChatFrameState();
			postPlaybackSync(true);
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
			danmaku.clearAllComments();
			if (videoChangeRecheckTimer) {
				clearTimeout(videoChangeRecheckTimer);
				videoChangeRecheckTimer = null;
			}
			if (titleLinkObserver) {
				titleLinkObserver.disconnect();
				titleLinkObserver = null;
			}
			if (watchChatMonitor) watchChatMonitor.stop();
			directChatClient.destroy();
			if (resizeObserver) {
				resizeObserver.disconnect();
				resizeObserver = null;
			}
			playerUI.detach();
			bindVideoEvents(null);
			playerEl = null;
			overlayEl = null;
			overlayStyleCache = null;
			playerWidth = 0;
			playerHeight = 0;
			chatFrameWindow = null;
			lastSentChatActive = null;
		}
		function ensureOverlayElement(player) {
			if (overlayEl && overlayEl.isConnected && overlayEl.parentElement === player) return overlayEl;
			let existingOverlay = player.querySelector("#ytfc-overlay");
			if (existingOverlay && existingOverlay.tagName !== "DIV") {
				existingOverlay.remove();
				existingOverlay = null;
			}
			if (!existingOverlay) {
				existingOverlay = el("div", {
					id: "ytfc-overlay",
					"aria-hidden": "true"
				});
				player.appendChild(existingOverlay);
			}
			overlayEl = existingOverlay;
			overlayStyleCache = null;
			return overlayEl;
		}
		function attachToPlayer() {
			const player = document.getElementById("movie_player");
			if (!player) return false;
			injectStyles();
			if (playerEl !== player) {
				if (resizeObserver) {
					resizeObserver.disconnect();
					resizeObserver = null;
				}
				playerUI.handlePlayerChanged();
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
					playerUI.handleResize();
				});
				resizeObserver.observe(playerEl);
			} else if (!overlayEl || !overlayEl.isConnected) {
				ensureOverlayElement(player);
				applyOverlayStyles(true);
			}
			const video = playerEl.querySelector("video.html5-main-video") || playerEl.querySelector("video");
			if (video) bindVideoEvents(video);
			if (isEmbed) {
				observeEmbedTitleLinks(playerEl);
				syncChatFrameState();
			} else if (watchChatMonitor) watchChatMonitor.start();
			let controlBarReady = false;
			try {
				controlBarReady = playerUI.ensureControlBarButton();
			} catch {}
			try {
				playerUI.ensureGearMenuIntegration();
			} catch {}
			if (isEmbed) try {
				playerUI.ensureEmbedBottomSheetIntegration();
			} catch {}
			applyOverlayStyles();
			return Boolean(playerEl && videoEl && controlBarReady);
		}
		function startPlayerBootstrap() {
			stopBootstrapObserver();
			if (!isWatchLikePage()) {
				detachFromPlayer();
				return;
			}
			if (attachToPlayer()) return;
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
					if (attachToPlayer()) stopBootstrapObserver();
				});
			});
			const root = document.getElementById("page-manager") || document.body || document.documentElement;
			bootstrapObserver.observe(root, {
				childList: true,
				subtree: true
			});
			bootstrapTimeoutId = setTimeout(stopBootstrapObserver, 12e3);
		}
		function ensurePlayerAttached() {
			if (!playerEl || !playerEl.isConnected || !overlayEl || !overlayEl.isConnected || !videoEl || !videoEl.isConnected) attachToPlayer();
		}
		if (!isEmbed) window.addEventListener("message", (event) => {
			if (event.origin !== window.location.origin) return;
			const data = event.data;
			if (!data || data["__ytFlowChat"] !== true) return;
			if (event.source && event.source !== window) {
				if (chatFrameWindow !== event.source) {
					chatFrameWindow = event.source;
					lastSentChatActive = null;
				}
			}
			if (data.type === "CHAT_FRAME_READY") {
				watchChatMonitor?.notifyChatFrameReady();
				ensurePlayerAttached();
				syncChatFrameState(true);
				return;
			}
			if (data.type === "CHAT_BATCH" && Array.isArray(data.payload)) {
				ensurePlayerAttached();
				const uniqueBatch = filterUniqueFlowMessages(data.payload);
				if (uniqueBatch.length > 0) danmaku.enqueueComments(uniqueBatch, false);
				return;
			}
			if (data.type === "CHAT_MESSAGE" && data.payload) {
				ensurePlayerAttached();
				const unique = filterUniqueFlowMessages([data.payload]);
				if (unique.length > 0) danmaku.enqueueComments(unique, false);
			}
		});
		else window.addEventListener("pagehide", () => {
			detachFromPlayer();
		});
		document.addEventListener("visibilitychange", () => {
			syncChatFrameState();
		});
		if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal, remote) => {
			if (!remote) return;
			const incoming = sanitizeSettings(newVal);
			persistedEnabled = incoming.enabled;
			if (isEmbed) settings = Object.assign(incoming, { enabled: settings.enabled });
			else settings = incoming;
			applyOverlayStyles();
			playerUI.updateControlIndicators();
			if (!settings.enabled) danmaku.clearAllComments();
			else {
				if (!settings.showSuperChat) danmaku.clearCommentsByKind(["superchat", "supersticker"]);
				if (!settings.showMembership) danmaku.clearCommentsByKind(["membership"]);
			}
			syncChatFrameState();
			settingsPanel.syncSettingsPanelUI();
		});
		if (!isEmbed) window.addEventListener("yt-navigate-start", () => {
			watchChatMonitor?.resetForNavigation();
			directChatClient.sync();
		});
		window.addEventListener("yt-navigate-finish", () => {
			seenFlowMsgIds.clear();
			danmaku.clearAllComments();
			chatFrameWindow = null;
			lastSentChatActive = null;
			danmaku.suppressFor(800);
			if (isWatchLikePage()) {
				watchChatMonitor?.resetForNavigation();
				directChatClient.handleVideoChange();
				startPlayerBootstrap();
				setTimeout(() => {
					if (isWatchLikePage()) {
						attachToPlayer();
						watchChatMonitor?.evaluateNow();
						syncChatFrameState(true);
					}
				}, 250);
			} else detachFromPlayer();
		});
		document.addEventListener("click", (e) => {
			const target = e.target;
			if (!target || typeof target.closest !== "function") return;
			const clickedClassicGear = Boolean(target.closest(".ytp-settings-button"));
			const clickedEmbedGear = Boolean(isEmbed && target.closest(".player-settings-icon"));
			if (clickedClassicGear || clickedEmbedGear) {
				if (!playerEl || !playerEl.isConnected) attachToPlayer();
				const retry = () => {
					try {
						if (clickedClassicGear) playerUI.ensureGearMenuIntegration();
						if (clickedEmbedGear) playerUI.ensureEmbedBottomSheetIntegration();
					} catch {}
				};
				retry();
				setTimeout(retry, 50);
				setTimeout(retry, 180);
				setTimeout(retry, 350);
			}
		}, true);
		if (isEmbed) document.addEventListener("keydown", (e) => {
			playerUI.handleEscapeKey(e);
		});
		if (isWatchLikePage()) startPlayerBootstrap();
	}
	// src/index.js
	var optimizerCtx = initOptimizers();
	function initInteractiveModules() {
		const path = window.location.pathname;
		if (path.startsWith("/live_chat")) initChatFrame({
			chatInterceptor: optimizerCtx.chatInterceptor,
			initialSettings: optimizerCtx.initialSettings
		});
		else if (window.self === window.top && window.location.hostname === "www.youtube.com") initPlayerFrame({
			isEmbed: false,
			onOptimizerSettingsChange: optimizerCtx.applySettings
		});
		else if (path.startsWith("/embed/") && isEmbeddedInHolodex()) initPlayerFrame({
			isEmbed: true,
			onOptimizerSettingsChange: optimizerCtx.applySettings
		});
	}
	if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initInteractiveModules, { once: true });
	else initInteractiveModules();
})();
