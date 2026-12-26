// ==UserScript==
// @name         YouTube Live God (Lightweight Engine + Flow Chat)
// @name:ja      YouTube Live 軽量化＋フローチャット統合版
// @namespace    https://github.com/youtube-flow-chat
// @version      3.5.0
// @updateURL    https://raw.githubusercontent.com/smpalh/tube-live-god/main/dist/youtube-flow-chat.user.js
// @downloadURL  https://raw.githubusercontent.com/smpalh/tube-live-god/main/dist/youtube-flow-chat.user.js
// @description  Unified YouTube Live performance optimizer (virtual-scroll lightweight chat, rAF timer tamer, resource lock unholder, render/memory optimization) and Niconico-style flowing chat with Holodex embed support.
// @description:ja 通常コメントを優先して動画上に流し、関連動画プレビューやチャットの描画負荷を抑えます。視聴履歴の送信は YouTube に任せます。Holodex 埋め込み対応。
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
	var MAX_WIDTH_CACHE = 3e4;
	var MAX_EMOJI_CACHE = 1e3;
	var DEFAULT_ACCENT_MEMBERSHIP = "#0f9d58";
	var CHAT_WIDTH_PRESETS = [
		{
			label: "細め (300px)",
			value: 300
		},
		{
			label: "標準 (402px)",
			value: 402
		},
		{
			label: "広め (480px)",
			value: 480
		}
	];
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
			label: "75%",
			value: 75
		},
		{
			label: "50%",
			value: 50
		},
		{
			label: "35%",
			value: 35
		}
	];
	var DEFAULT_SETTINGS = Object.freeze({
		enabled: true,
		showSuperChat: false,
		showMembership: false,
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
		flowAlign: "top",
		optVirtualChat: true,
		optLowCpu: true,
		optCpuTamer: true,
		optResourceLocks: true,
		optRenderLite: true,
		optDisableTicker: true,
		optHideChatAvatars: false,
		theaterHideHeader: true,
		hideScrollbar: true,
		disableHoverDimming: false,
		holodexAutoHide: false,
		autoLikeSubscribed: true,
		chatPanelWidth: 402,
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
	/**
	* Two-generation Map cache: O(1) read-only hit path (zero delete+set LRU churn)
	* and O(1) bulk rotation when full, trading extra memory for minimal CPU overhead.
	*/
	function createGenerationalMap(maxEntries) {
		let curr = /* @__PURE__ */ new Map();
		let prev = /* @__PURE__ */ new Map();
		return {
			get(key) {
				let val = curr.get(key);
				if (val !== void 0 || curr.has(key)) return val;
				if (prev.size > 0) {
					val = prev.get(key);
					if (val !== void 0 || prev.has(key)) {
						if (curr.size >= maxEntries) {
							prev = curr;
							curr = /* @__PURE__ */ new Map();
						}
						curr.set(key, val);
						return val;
					}
				}
			},
			set(key, val) {
				if (curr.size >= maxEntries && !curr.has(key)) {
					prev = curr;
					curr = /* @__PURE__ */ new Map();
				}
				curr.set(key, val);
			},
			clear() {
				curr.clear();
				prev.clear();
			},
			get size() {
				return curr.size + prev.size;
			}
		};
	}
	/**
	* Two-generation Set cache for high-frequency deduplication without O(K) eviction loops.
	*/
	function createGenerationalSet(maxEntries) {
		let curr = /* @__PURE__ */ new Set();
		let prev = /* @__PURE__ */ new Set();
		return {
			has(key) {
				return curr.has(key) || prev.has(key);
			},
			add(key) {
				if (curr.has(key)) return;
				if (curr.size >= maxEntries) {
					prev = curr;
					curr = /* @__PURE__ */ new Set();
				}
				curr.add(key);
			},
			remember(key) {
				if (!key) return true;
				if (curr.has(key) || prev.has(key)) return false;
				if (curr.size >= maxEntries) {
					prev = curr;
					curr = /* @__PURE__ */ new Set();
				}
				curr.add(key);
				return true;
			},
			clear() {
				curr.clear();
				prev.clear();
			},
			get size() {
				return curr.size + prev.size;
			}
		};
	}
	function isWatchPagePath(path) {
		return path === "/watch" || path.startsWith("/watch/") || path === "/live" || path.startsWith("/live/") || path.endsWith("/live");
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
		const len = runs.length;
		if (len === 0) return [];
		if (len === 1) {
			const first = runs[0];
			if (!first) return [];
			if (first.t === "text") {
				const trimmed = first.v ? first.v.trim() : "";
				return trimmed ? [{
					t: "text",
					v: trimmed
				}] : [];
			}
			return [first];
		}
		const merged = [];
		for (let i = 0; i < len; i++) {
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
			merged[0].v = merged[0].v.trimStart();
			if (!merged[0].v) merged.shift();
		}
		if (merged.length > 0 && merged[merged.length - 1].t === "text") {
			merged[merged.length - 1].v = merged[merged.length - 1].v.trimEnd();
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
	var VIRTUAL_CHAT_MODE_HINT_KEY = "ytfc_virtual_chat_mode_hint";
	var VIRTUAL_CHAT_MODE_HINT_TTL_MS = 15e3;
	function writeVirtualChatModeHint(enabled) {
		try {
			if (typeof sessionStorage !== "undefined") sessionStorage.setItem(VIRTUAL_CHAT_MODE_HINT_KEY, JSON.stringify({
				enabled: Boolean(enabled),
				ts: Date.now()
			}));
		} catch {}
	}
	function readVirtualChatModeHint(maxAgeMs = VIRTUAL_CHAT_MODE_HINT_TTL_MS) {
		try {
			if (typeof sessionStorage === "undefined") return null;
			const raw = sessionStorage.getItem(VIRTUAL_CHAT_MODE_HINT_KEY);
			if (!raw) return null;
			const parsed = JSON.parse(raw);
			if (!parsed || typeof parsed.enabled !== "boolean" || typeof parsed.ts !== "number" || Date.now() - parsed.ts > maxAgeMs) return null;
			return parsed.enabled;
		} catch {
			return null;
		}
	}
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
		s.flowAlign = s.flowAlign === "bottom" ? "bottom" : "top";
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
		s.chatPanelWidth = Math.round(clamp(Number.isFinite(Number(s.chatPanelWidth)) ? Number(s.chatPanelWidth) : 402, 240, 600));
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
	function shouldShowFlowMessage(kind, settings) {
		if (kind === "superchat" || kind === "supersticker") return settings.showSuperChat;
		if (kind === "membership") return settings.showMembership;
		return true;
	}
	function loadSettings() {
		try {
			const sanitized = sanitizeSettings(typeof GM_getValue === "function" ? GM_getValue(STORAGE_KEY, null) : null);
			const modeHint = readVirtualChatModeHint();
			if (modeHint !== null) sanitized.optVirtualChat = modeHint;
			return sanitized;
		} catch {
			const fallback = sanitizeSettings(null);
			const modeHint = readVirtualChatModeHint();
			if (modeHint !== null) fallback.optVirtualChat = modeHint;
			return fallback;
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
	function formatShadowOffsetPx(value) {
		const rounded = Math.round(value * 100) / 100;
		if (rounded === 0) return "0";
		return `${rounded.toFixed(2).replace(/\.?0+$/, "")}px`;
	}
	/**
	* Build crisp Niconico-style black outline + drop shadow CSS `text-shadow` value.
	* Uses adaptive concentric 0px-blur circular rings (multiples of 8 directions so cardinal
	* and 45-degree diagonals are always covered) plus 1 lightly blurred drop shadow.
	* Keeps corners rounded and gap-free even at larger shadow sizes (e.g. 3.5px–6px) while
	* avoiding kanji miter spikes and keeping Skia blur work to a single pass.
	*/
	function buildNiconicoTextShadow(shadowSize) {
		const s = clamp(Number(shadowSize) || 0, 0, 6);
		if (s <= .05) return "none";
		const outlineColor = "rgba(0, 0, 0, 0.92)";
		const dropColor = "rgba(0, 0, 0, 0.82)";
		const r = s * .72;
		const ringCount = Math.max(1, Math.ceil(r / 1.5));
		const shadows = [];
		for (let ring = 1; ring <= ringCount; ring++) {
			const radius = r * ring / ringCount;
			const steps = ring * 8;
			for (let i = 0; i < steps; i++) {
				const angle = 2 * Math.PI * i / steps;
				const x = formatShadowOffsetPx(Math.cos(angle) * radius);
				const y = formatShadowOffsetPx(Math.sin(angle) * radius);
				shadows.push(`${x} ${y} 0 ${outlineColor}`);
			}
		}
		const dropOffset = formatShadowOffsetPx(s * .75);
		const dropBlur = formatShadowOffsetPx(s * .85);
		shadows.push(`${dropOffset} ${dropOffset} ${dropBlur} ${dropColor}`);
		return shadows.join(", ");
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
	// src/styles/chat-header-menu.css?raw
	var chat_header_menu_default = "/* ---------------------------------------------------------------------------\n * Chat Header Three-Dot Menu Toggle (/live_chat & /live_chat_replay)\n * --------------------------------------------------------------------------- */\n\n:root {\n  --ytvc-menu-fg: var(--yt-spec-text-primary, var(--yt-live-chat-primary-text-color, #0f0f0f));\n  --ytvc-menu-icon: var(--yt-spec-icon-inactive, var(--yt-live-chat-secondary-text-color, #606060));\n  --ytvc-menu-hover: var(--yt-spec-10-percent-layer, rgba(0, 0, 0, 0.05));\n  --ytvc-menu-divider: var(--yt-spec-10-percent-layer, rgba(0, 0, 0, 0.1));\n  --ytvc-menu-focus: #065fd4;\n  --ytvc-menu-switch-bg: rgba(0, 0, 0, 0.24);\n  --ytvc-menu-switch-on: #ff0033;\n  --ytvc-menu-switch-thumb: #ffffff;\n}\n\nhtml[dark] {\n  --ytvc-menu-fg: var(--yt-spec-text-primary, var(--yt-live-chat-primary-text-color, #f1f1f1));\n  --ytvc-menu-icon: var(--yt-spec-icon-inactive, var(--yt-live-chat-secondary-text-color, #aaaaaa));\n  --ytvc-menu-hover: var(--yt-spec-10-percent-layer, rgba(255, 255, 255, 0.1));\n  --ytvc-menu-divider: var(--yt-spec-10-percent-layer, rgba(255, 255, 255, 0.14));\n  --ytvc-menu-focus: #3ea6ff;\n  --ytvc-menu-switch-bg: rgba(255, 255, 255, 0.28);\n  --ytvc-menu-switch-on: #ff0033;\n  --ytvc-menu-switch-thumb: #ffffff;\n}\n\n/* Expand header overflow popup so added toggle never gets cramped or clipped by IronFitBehavior */\n.ytvc-header-menu-popup,\n.ytvc-header-menu-popup #contentWrapper,\n.ytvc-header-menu-popup ytd-menu-popup-renderer,\n.ytvc-header-menu-popup yt-sheet-view-model,\n.ytvc-header-menu-popup yt-contextual-sheet-layout {\n  width: auto !important;\n  height: auto !important;\n  max-height: calc(100vh - 56px) !important;\n  max-width: calc(100vw - 16px) !important;\n  box-sizing: border-box !important;\n}\n\n.ytvc-header-menu-popup ytd-menu-popup-renderer,\n.ytvc-header-menu-popup yt-sheet-view-model,\n.ytvc-header-menu-popup tp-yt-paper-listbox#items,\n.ytvc-header-menu-popup yt-list-view-model,\nytd-menu-popup-renderer.ytvc-header-menu-popup,\nyt-sheet-view-model.ytvc-header-menu-popup {\n  width: auto !important;\n  min-width: min(268px, calc(100vw - 16px)) !important;\n}\n\n.ytvc-header-menu-popup tp-yt-paper-listbox#items,\n.ytvc-header-menu-popup yt-list-view-model {\n  height: auto !important;\n  max-height: calc(100vh - 64px) !important;\n  overflow-y: auto !important;\n  overflow-x: hidden !important;\n}\n\n.ytvc-header-menu-item {\n  display: flex;\n  align-items: center;\n  gap: 12px;\n  width: 100%;\n  min-height: 44px;\n  margin: 4px 0 0;\n  padding: 10px 16px;\n  border: none;\n  border-top: 1px solid var(--ytvc-menu-divider);\n  background: transparent;\n  color: var(--ytvc-menu-fg);\n  font-family: 'Roboto', 'YouTube Noto', Arial, 'Yu Gothic UI', sans-serif;\n  font-size: 14px;\n  font-weight: 500;\n  line-height: 20px;\n  text-align: left;\n  cursor: pointer;\n  box-sizing: border-box;\n  user-select: none;\n  -webkit-user-select: none;\n  transition: background-color 0.12s ease;\n}\n\n.ytvc-header-menu-item:hover {\n  background: var(--ytvc-menu-hover);\n}\n\n.ytvc-header-menu-item:focus-visible {\n  background: var(--ytvc-menu-hover);\n  outline: 2px solid var(--ytvc-menu-focus);\n  outline-offset: -2px;\n}\n\n.ytvc-header-menu-icon {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 24px;\n  height: 24px;\n  flex: 0 0 24px;\n  color: var(--ytvc-menu-icon);\n}\n\n.ytvc-header-menu-icon svg {\n  display: block;\n  width: 20px;\n  height: 20px;\n}\n\n.ytvc-header-menu-label {\n  flex: 1 1 auto;\n  min-width: 0;\n  white-space: nowrap;\n  overflow: hidden;\n  text-overflow: ellipsis;\n}\n\n.ytvc-header-menu-switch {\n  position: relative;\n  display: inline-flex;\n  align-items: center;\n  width: 38px;\n  height: 22px;\n  border-radius: 999px;\n  background: var(--ytvc-menu-switch-bg);\n  flex: 0 0 38px;\n  margin-inline-start: 10px;\n  transition: background-color 0.15s ease;\n}\n\n.ytvc-header-menu-switch-thumb {\n  position: absolute;\n  top: 2px;\n  left: 2px;\n  width: 18px;\n  height: 18px;\n  border-radius: 50%;\n  background: var(--ytvc-menu-switch-thumb);\n  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.32);\n  transition: transform 0.15s ease;\n}\n\n.ytvc-header-menu-item[aria-checked='true'] .ytvc-header-menu-switch {\n  background: var(--ytvc-menu-switch-on);\n}\n\n.ytvc-header-menu-item[aria-checked='true'] .ytvc-header-menu-switch-thumb {\n  transform: translateX(16px);\n}\n\n@media (prefers-reduced-motion: reduce) {\n  .ytvc-header-menu-item,\n  .ytvc-header-menu-switch,\n  .ytvc-header-menu-switch-thumb {\n    transition: none;\n  }\n}\n";
	// src/chat/chat-header-menu.js
	var CHAT_HEADER_MENU_STYLE_ID = "ytvc-header-menu-styles";
	var CHAT_HEADER_MENU_ITEM_ID = "ytvc-header-menu-virtual-toggle";
	var CHAT_HEADER_MENU_POPUP_CLASS = "ytvc-header-menu-popup";
	var HEADER_SELECTOR = "yt-live-chat-header-renderer";
	var SORT_MENU_SELECTOR = "yt-sort-filter-sub-menu-renderer";
	var OVERFLOW_TRIGGER_SELECTOR = "#overflow, #live-chat-header-context-menu, #overflow-menu";
	var NATIVE_MENU_ITEM_SELECTOR = [
		"ytd-menu-service-item-renderer",
		"ytd-menu-navigation-item-renderer",
		"ytd-toggle-menu-service-item-renderer",
		"yt-list-item-view-model",
		"tp-yt-paper-item",
		"[role=\"menuitem\"]",
		"[role=\"menuitemcheckbox\"]",
		"[role=\"menuitemradio\"]",
		"[role=\"option\"]"
	].join(", ");
	var MENU_LIST_SELECTORS = [
		"ytd-menu-popup-renderer tp-yt-paper-listbox#items",
		"ytd-menu-popup-renderer #items",
		"tp-yt-paper-listbox#items",
		"yt-list-view-model[role=\"menu\"]",
		"yt-list-view-model",
		"[role=\"menu\"]",
		"[role=\"listbox\"]"
	];
	var HEADER_TRIGGER_GRACE_MS = 15e3;
	var POPUP_WATCH_IDLE_TIMEOUT_MS = 6e3;
	function getEventTargetElement(e) {
		if (!e) return null;
		if (typeof e.composedPath === "function") {
			const path = e.composedPath();
			if (Array.isArray(path)) for (let i = 0; i < path.length; i++) {
				const node = path[i];
				if (node && node.nodeType === 1) return node;
			}
		}
		const target = e.target;
		if (!target) return null;
		if (target.nodeType === 1 || typeof target.closest === "function") return target;
		return target.parentElement || null;
	}
	function isHeaderOverflowTrigger(target) {
		if (!target || typeof target.closest !== "function") return false;
		const header = target.closest(HEADER_SELECTOR);
		if (!header) return false;
		if (target.closest(`${SORT_MENU_SELECTOR}, #primary-content, #close-button`)) return false;
		if (target.closest(OVERFLOW_TRIGGER_SELECTOR)) return true;
		if (!Boolean(header.querySelector?.(OVERFLOW_TRIGGER_SELECTOR)) && !target.closest("#action-buttons")) return Boolean(target.closest("button, yt-icon-button, yt-button-shape, [role=\"button\"]"));
		return false;
	}
	function isElementVisible$1(el, win = typeof window !== "undefined" ? window : null) {
		if (!el) return false;
		if (el.hidden) return false;
		if (el.getAttribute?.("aria-hidden") === "true") return false;
		if (el.style?.display === "none" || el.style?.visibility === "hidden") return false;
		if (win && typeof win.getComputedStyle === "function") try {
			const cs = win.getComputedStyle(el);
			if (cs && (cs.display === "none" || cs.visibility === "hidden")) return false;
		} catch {}
		return true;
	}
	function getLastElementChild(el) {
		if (!el) return null;
		if ("lastElementChild" in el) return el.lastElementChild;
		const children = el.children;
		return children && children.length > 0 ? children[children.length - 1] : null;
	}
	function findMenuListContainer(popup) {
		if (!popup || typeof popup.querySelector !== "function") return null;
		for (let i = 0; i < MENU_LIST_SELECTORS.length; i++) {
			const found = popup.querySelector(MENU_LIST_SELECTORS[i]);
			if (found && !found.closest?.(SORT_MENU_SELECTOR)) return found;
		}
		return null;
	}
	function hasNativeMenuItems(listEl) {
		if (!listEl || typeof listEl.querySelectorAll !== "function") return false;
		const candidates = listEl.querySelectorAll(NATIVE_MENU_ITEM_SELECTOR);
		for (let i = 0; i < candidates.length; i++) {
			const node = candidates[i];
			if (node && node.id !== "ytvc-header-menu-virtual-toggle" && !node.classList?.contains("ytvc-header-menu-item")) return true;
		}
		return false;
	}
	function isPopupOwnedByHeaderOverflow(popup, lastTriggerKind, lastTriggerAt, now) {
		if (!popup) return false;
		if (popup.closest?.(SORT_MENU_SELECTOR)) return false;
		if (popup.closest?.(HEADER_SELECTOR)) return true;
		const posTarget = popup.positionTarget;
		if (posTarget && typeof posTarget.closest === "function") return isHeaderOverflowTrigger(posTarget);
		return lastTriggerKind === "header-overflow" && now - lastTriggerAt <= HEADER_TRIGGER_GRACE_MS;
	}
	function createMenuIconElement(doc) {
		const wrap = doc.createElement("span");
		wrap.className = "ytvc-header-menu-icon";
		wrap.setAttribute?.("aria-hidden", "true");
		if (typeof doc.createElementNS === "function") {
			const svg = doc.createElementNS(SVG_NS, "svg");
			svg.setAttribute("viewBox", "0 0 24 24");
			svg.setAttribute("width", "20");
			svg.setAttribute("height", "20");
			svg.setAttribute("fill", "currentColor");
			svg.setAttribute("aria-hidden", "true");
			const paths = [
				"M4 5.5C4 4.67 4.67 4 5.5 4h13c.83 0 1.5.67 1.5 1.5v10c0 .83-.67 1.5-1.5 1.5H10l-3.8 3.1c-.46.37-1.2.05-1.2-.55V17H5.5C4.67 17 4 16.33 4 15.5v-10zm1.8.3v9.4h1v1.85l2.55-2.05h8.85V5.8H5.8z",
				"M7.2 8.2h7.6v1.5H7.2z",
				"M9.6 11.4h7.2v1.5H9.6z"
			];
			for (let i = 0; i < paths.length; i++) {
				const p = doc.createElementNS(SVG_NS, "path");
				p.setAttribute("d", paths[i]);
				svg.appendChild(p);
			}
			wrap.appendChild(svg);
		}
		return wrap;
	}
	function createChatHeaderMenuController({ doc = typeof document !== "undefined" ? document : null, win = typeof window !== "undefined" ? window : null, getEnabled = () => false, onToggle = () => {} } = {}) {
		let started = false;
		let menuItemEl = null;
		let activePopupEl = null;
		let popupObserver = null;
		let popupIdleTimerId = null;
		let retryTimers = [];
		let rafId = 0;
		let positionRafId = 0;
		let seenOpenHeaderMenu = false;
		let lastTriggerKind = "none";
		let lastTriggerAt = 0;
		function ensureStyleInjected() {
			if (!doc || !doc.documentElement) return;
			if (doc.getElementById?.("ytvc-header-menu-styles")) return;
			const styleEl = doc.createElement("style");
			styleEl.id = CHAT_HEADER_MENU_STYLE_ID;
			styleEl.textContent = chat_header_menu_default;
			(doc.head || doc.documentElement).appendChild(styleEl);
		}
		function clearRetryTimers() {
			for (let i = 0; i < retryTimers.length; i++) clearTimeout(retryTimers[i]);
			retryTimers = [];
			if (rafId && typeof cancelAnimationFrame === "function") {
				cancelAnimationFrame(rafId);
				rafId = 0;
			}
			if (positionRafId && typeof cancelAnimationFrame === "function") {
				cancelAnimationFrame(positionRafId);
				positionRafId = 0;
			}
		}
		function stopPopupWatch() {
			clearRetryTimers();
			if (popupIdleTimerId !== null) {
				clearTimeout(popupIdleTimerId);
				popupIdleTimerId = null;
			}
			if (popupObserver) {
				popupObserver.disconnect();
				popupObserver = null;
			}
			seenOpenHeaderMenu = false;
		}
		function clearActivePopupStyle() {
			if (activePopupEl) {
				activePopupEl.classList?.remove(CHAT_HEADER_MENU_POPUP_CLASS);
				activePopupEl = null;
			}
		}
		function removeMenuItem() {
			if (menuItemEl && menuItemEl.isConnected) menuItemEl.remove();
			clearActivePopupStyle();
		}
		function adjustHeaderPopupPosition(popup) {
			if (!popup || typeof popup.getBoundingClientRect !== "function" || !popup.style) return;
			const vw = win?.innerWidth || doc?.documentElement?.clientWidth || 0;
			const vh = win?.innerHeight || doc?.documentElement?.clientHeight || 0;
			if (vw <= 0 || vh <= 0) return;
			const rect = popup.getBoundingClientRect();
			if (!rect || rect.width <= 0 || rect.height <= 0) return;
			const margin = 8;
			const cs = typeof win?.getComputedStyle === "function" ? win.getComputedStyle(popup) : null;
			let deltaX = 0;
			if (rect.right > vw - margin) deltaX = vw - margin - rect.right;
			if (rect.left + deltaX < margin) deltaX = margin - rect.left;
			if (Math.abs(deltaX) > .5) {
				const parsedLeft = parseFloat(popup.style.left || cs?.left || "");
				const baseLeft = Number.isFinite(parsedLeft) ? parsedLeft : rect.left;
				const nextLeft = `${Math.round(baseLeft + deltaX)}px`;
				if (popup.style.left !== nextLeft) {
					popup.style.left = nextLeft;
					popup.style.right = "auto";
				}
			}
			let deltaY = 0;
			if (rect.bottom > vh - margin) deltaY = vh - margin - rect.bottom;
			if (rect.top + deltaY < margin) deltaY = margin - rect.top;
			if (Math.abs(deltaY) > .5) {
				const parsedTop = parseFloat(popup.style.top || cs?.top || "");
				const baseTop = Number.isFinite(parsedTop) ? parsedTop : rect.top;
				const nextTop = `${Math.round(baseTop + deltaY)}px`;
				if (popup.style.top !== nextTop) {
					popup.style.top = nextTop;
					popup.style.bottom = "auto";
				}
			}
		}
		function syncMenuState() {
			if (!menuItemEl) return;
			const enabled = Boolean(getEnabled());
			menuItemEl.setAttribute("aria-checked", String(enabled));
		}
		function handleActivate(e) {
			if (e) {
				e.preventDefault?.();
				e.stopPropagation?.();
				e.stopImmediatePropagation?.();
			}
			const nextEnabled = !getEnabled();
			if (menuItemEl) menuItemEl.setAttribute("aria-checked", String(nextEnabled));
			onToggle(nextEnabled);
		}
		function buildMenuItem() {
			if (menuItemEl) return menuItemEl;
			const btn = doc.createElement("button");
			btn.type = "button";
			btn.id = CHAT_HEADER_MENU_ITEM_ID;
			btn.className = "ytvc-header-menu-item";
			btn.setAttribute("role", "menuitemcheckbox");
			btn.setAttribute("aria-checked", String(Boolean(getEnabled())));
			const iconEl = createMenuIconElement(doc);
			const labelEl = doc.createElement("span");
			labelEl.className = "ytvc-header-menu-label";
			labelEl.textContent = "軽量独自チャット";
			const switchTrackEl = doc.createElement("span");
			switchTrackEl.className = "ytvc-header-menu-switch";
			switchTrackEl.setAttribute?.("aria-hidden", "true");
			const switchThumbEl = doc.createElement("span");
			switchThumbEl.className = "ytvc-header-menu-switch-thumb";
			switchTrackEl.appendChild(switchThumbEl);
			btn.appendChild(iconEl);
			btn.appendChild(labelEl);
			btn.appendChild(switchTrackEl);
			const stopBubble = (e) => {
				e.stopPropagation?.();
			};
			btn.addEventListener("pointerdown", stopBubble);
			btn.addEventListener("mousedown", stopBubble);
			btn.addEventListener("click", handleActivate);
			btn.addEventListener("keydown", (e) => {
				if (e.key === "Enter" || e.key === " ") handleActivate(e);
			});
			menuItemEl = btn;
			return btn;
		}
		function collectPopupCandidates() {
			if (!doc || typeof doc.querySelectorAll !== "function") return [];
			const seen = /* @__PURE__ */ new Set();
			const out = [];
			const add = (node) => {
				if (!node || seen.has(node)) return;
				if (node.closest?.(SORT_MENU_SELECTOR)) return;
				seen.add(node);
				out.push(node);
			};
			const dropdowns = doc.querySelectorAll("tp-yt-iron-dropdown");
			for (let i = 0; i < dropdowns.length; i++) add(dropdowns[i]);
			const standalone = doc.querySelectorAll("ytd-menu-popup-renderer, yt-sheet-view-model");
			for (let i = 0; i < standalone.length; i++) {
				const node = standalone[i];
				if (!node.closest?.("tp-yt-iron-dropdown")) add(node);
			}
			return out;
		}
		function syncOpenMenu() {
			if (!doc) return false;
			const now = Date.now();
			const popups = collectPopupCandidates();
			let activeHeaderPopup = null;
			let activeHeaderList = null;
			for (let i = 0; i < popups.length; i++) {
				const popup = popups[i];
				if (!isElementVisible$1(popup, win)) continue;
				if (isPopupOwnedByHeaderOverflow(popup, lastTriggerKind, lastTriggerAt, now)) {
					const listEl = findMenuListContainer(popup);
					if (listEl && hasNativeMenuItems(listEl)) {
						activeHeaderPopup = popup;
						activeHeaderList = listEl;
						break;
					}
				} else if (menuItemEl && popup.contains?.(menuItemEl) || popup.classList?.contains("ytvc-header-menu-popup")) {
					popup.classList?.remove(CHAT_HEADER_MENU_POPUP_CLASS);
					removeMenuItem();
				}
			}
			if (activeHeaderList && activeHeaderPopup) {
				ensureStyleInjected();
				if (activePopupEl && activePopupEl !== activeHeaderPopup) activePopupEl.classList?.remove(CHAT_HEADER_MENU_POPUP_CLASS);
				activePopupEl = activeHeaderPopup;
				activeHeaderPopup.classList?.add(CHAT_HEADER_MENU_POPUP_CLASS);
				const item = buildMenuItem();
				if (item.parentElement !== activeHeaderList || getLastElementChild(activeHeaderList) !== item) activeHeaderList.appendChild(item);
				syncMenuState();
				adjustHeaderPopupPosition(activeHeaderPopup);
				if (typeof requestAnimationFrame === "function" && !positionRafId) positionRafId = requestAnimationFrame(() => {
					positionRafId = 0;
					if (activePopupEl && isElementVisible$1(activePopupEl, win)) adjustHeaderPopupPosition(activePopupEl);
				});
				seenOpenHeaderMenu = true;
				return true;
			}
			if (menuItemEl && menuItemEl.isConnected || activePopupEl) removeMenuItem();
			if (seenOpenHeaderMenu) stopPopupWatch();
			return false;
		}
		function schedulePopupSync() {
			if (typeof requestAnimationFrame === "function") {
				if (rafId) return;
				rafId = requestAnimationFrame(() => {
					rafId = 0;
					syncOpenMenu();
				});
			} else syncOpenMenu();
		}
		function startPopupWatch() {
			if (!doc) return;
			clearRetryTimers();
			if (popupIdleTimerId !== null) {
				clearTimeout(popupIdleTimerId);
				popupIdleTimerId = null;
			}
			syncOpenMenu();
			const delays = [
				40,
				120,
				260
			];
			for (let i = 0; i < delays.length; i++) {
				const id = setTimeout(() => {
					retryTimers = retryTimers.filter((t) => t !== id);
					syncOpenMenu();
				}, delays[i]);
				retryTimers.push(id);
			}
			if (!popupObserver && typeof MutationObserver === "function") {
				const observeRoot = doc.body || doc.documentElement;
				if (observeRoot) {
					popupObserver = new MutationObserver(() => {
						schedulePopupSync();
					});
					popupObserver.observe(observeRoot, {
						childList: true,
						subtree: true,
						attributes: true,
						attributeFilter: [
							"style",
							"hidden",
							"aria-hidden"
						]
					});
				}
			}
			popupIdleTimerId = setTimeout(() => {
				popupIdleTimerId = null;
				if (!seenOpenHeaderMenu) stopPopupWatch();
			}, POPUP_WATCH_IDLE_TIMEOUT_MS);
		}
		function onDocumentTrigger(e) {
			const target = getEventTargetElement(e);
			if (!target) return;
			if (target.id === "ytvc-header-menu-virtual-toggle" || target.closest?.(`#ytvc-header-menu-virtual-toggle, .ytvc-header-menu-item`)) return;
			if (isHeaderOverflowTrigger(target)) {
				lastTriggerKind = "header-overflow";
				lastTriggerAt = Date.now();
				startPopupWatch();
				return;
			}
			lastTriggerKind = "other";
			lastTriggerAt = Date.now();
			removeMenuItem();
			stopPopupWatch();
		}
		function onDocumentKeydown(e) {
			if (!e || e.key !== "Enter" && e.key !== " " && e.key !== "ArrowDown") return;
			const target = getEventTargetElement(e);
			if (!target || !isHeaderOverflowTrigger(target)) return;
			lastTriggerKind = "header-overflow";
			lastTriggerAt = Date.now();
			startPopupWatch();
		}
		function start() {
			if (started || !doc) return;
			started = true;
			ensureStyleInjected();
			doc.addEventListener("click", onDocumentTrigger, true);
			doc.addEventListener("keydown", onDocumentKeydown, true);
		}
		function destroy() {
			if (!started) return;
			started = false;
			stopPopupWatch();
			removeMenuItem();
			doc?.removeEventListener("click", onDocumentTrigger, true);
			doc?.removeEventListener("keydown", onDocumentKeydown, true);
		}
		return {
			start,
			destroy,
			syncMenuState,
			syncOpenMenu
		};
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
	var virtual_chat_default = "/* ---------------------------------------------------------------------------\n * Lightweight Live Chat Styles (/live_chat & /live_chat_replay)\n * --------------------------------------------------------------------------- */\n\n/* Hide YouTube's heavy Polymer item list while keeping header, ticker, polls & input intact */\nhtml.ytvc-active yt-live-chat-item-list-renderer {\n  display: none !important;\n}\n@supports (content-visibility: hidden) {\n  html.ytvc-active yt-live-chat-item-list-renderer {\n    content-visibility: hidden !important;\n  }\n}\n\nhtml.ytvc-active #item-list {\n  position: relative !important;\n  z-index: 0 !important;\n  display: flex !important;\n  flex-direction: column !important;\n  flex: 1 1 auto !important;\n  min-height: 0 !important;\n  overflow: hidden !important;\n}\n\n/* Keep YouTube's Top Chat / Live Chat header dropdown and overflow menu above #ytvc-root */\nhtml.ytvc-active yt-live-chat-header-renderer {\n  position: relative !important;\n  z-index: 10 !important;\n}\n\n/* Virtual Chat Root & Scroll Viewport */\n#ytvc-root {\n  --ytvc-bg: var(--yt-live-chat-background-color, #ffffff);\n  --ytvc-fg: var(--yt-live-chat-primary-text-color, #0f0f0f);\n  --ytvc-muted: var(--yt-live-chat-secondary-text-color, #606060);\n  --ytvc-hover: rgba(0, 0, 0, 0.04);\n  --ytvc-owner-bg: #ffd600;\n  --ytvc-owner-fg: #111111;\n  --ytvc-mod-fg: #5e84f1;\n  --ytvc-member-fg: #107516;\n  --ytvc-deleted-fg: rgba(96, 96, 96, 0.7);\n  --ytvc-btn-bg: rgba(15, 15, 15, 0.88);\n  --ytvc-btn-fg: #ffffff;\n  --ytvc-scrollbar-thumb: rgba(96, 96, 96, 0.48);\n  --ytvc-scrollbar-thumb-hover: rgba(96, 96, 96, 0.78);\n  --ytvc-scrollbar-track: transparent;\n  --ytvc-font-family: 'Roboto', 'YouTube Noto', Arial, 'Yu Gothic UI', sans-serif;\n  --ytvc-avatar-size: 24px;\n  --ytvc-time-size: 11px;\n  --ytvc-author-size: 13px;\n  --ytvc-msg-size: 13px;\n  --ytvc-row-py: 3px;\n  --ytvc-row-px: 10px;\n  --ytvc-avatar-gap: 6px;\n  --ytvc-line-height: 1.25;\n\n  position: relative;\n  z-index: 0;\n  flex: 1 1 auto;\n  width: 100%;\n  height: 100%;\n  min-height: 0;\n  overflow: hidden;\n  background: var(--ytvc-bg);\n  color: var(--ytvc-fg);\n  font-family: var(--ytvc-font-family);\n  font-size: var(--ytvc-msg-size);\n  line-height: var(--ytvc-line-height);\n  contain: strict;\n  box-sizing: border-box;\n}\n\nhtml[dark] #ytvc-root {\n  --ytvc-bg: var(--yt-live-chat-background-color, #0f0f0f);\n  --ytvc-fg: var(--yt-live-chat-primary-text-color, #f1f1f1);\n  --ytvc-muted: var(--yt-live-chat-secondary-text-color, rgba(255, 255, 255, 0.7));\n  --ytvc-hover: rgba(255, 255, 255, 0.05);\n  --ytvc-mod-fg: #5e84f1;\n  --ytvc-member-fg: #2ba640;\n  --ytvc-deleted-fg: rgba(255, 255, 255, 0.45);\n  --ytvc-btn-bg: rgba(62, 166, 255, 0.92);\n  --ytvc-btn-fg: #0f0f0f;\n  --ytvc-scrollbar-thumb: rgba(180, 180, 180, 0.46);\n  --ytvc-scrollbar-thumb-hover: rgba(210, 210, 210, 0.78);\n  --ytvc-scrollbar-track: transparent;\n}\n\n.ytvc-viewport {\n  position: absolute;\n  inset: 0;\n  overflow-y: auto;\n  overflow-x: hidden;\n  overscroll-behavior: contain;\n  overflow-anchor: auto;\n  /* Hide classic layout-consuming scrollbar; rendered as zero-width overlay instead */\n  scrollbar-width: none;\n}\n.ytvc-viewport::-webkit-scrollbar {\n  display: none;\n  width: 0;\n  height: 0;\n}\n\n/* Zero-width overlay scrollbar painted on top of the right edge without shrinking chat text */\n.ytvc-scrollbar {\n  position: absolute;\n  inset-block: 0;\n  inset-inline-end: 0;\n  width: 10px;\n  padding: 2px 2px 2px 3px;\n  box-sizing: border-box;\n  z-index: 4;\n  opacity: 0.45;\n  transition: opacity 0.16s ease;\n  touch-action: none;\n  user-select: none;\n  -webkit-user-select: none;\n}\n.ytvc-scrollbar[hidden] {\n  display: none !important;\n}\n#ytvc-root:hover .ytvc-scrollbar,\n.ytvc-scrollbar:hover,\n.ytvc-scrollbar.ytvc-dragging {\n  opacity: 1;\n}\n.ytvc-scrollbar-thumb {\n  width: 5px;\n  min-height: 24px;\n  margin-inline-start: auto;\n  border-radius: 999px;\n  background: var(--ytvc-scrollbar-thumb);\n  transform: translateY(0);\n  transition:\n    width 0.12s ease,\n    background-color 0.12s ease;\n}\n.ytvc-scrollbar:hover .ytvc-scrollbar-thumb,\n.ytvc-scrollbar.ytvc-dragging .ytvc-scrollbar-thumb {\n  width: 7px;\n  background: var(--ytvc-scrollbar-thumb-hover);\n}\n@media (prefers-reduced-motion: reduce) {\n  .ytvc-scrollbar,\n  .ytvc-scrollbar-thumb {\n    transition: none;\n  }\n}\n\n.ytvc-list-clip {\n  overflow: hidden;\n  overflow: clip;\n}\n\n.ytvc-list {\n  width: 100%;\n}\n\n/* Individual Chat Row (normal flow + strict layout/style/paint isolation, exact height on append) */\n.ytvc-row {\n  padding: var(--ytvc-row-py) var(--ytvc-row-px);\n  box-sizing: border-box;\n  contain: layout style paint;\n  word-wrap: break-word;\n  overflow-wrap: anywhere;\n}\n.ytvc-row:hover {\n  background: var(--ytvc-hover);\n}\n.ytvc-avatar[hidden],\n.ytvc-time[hidden],\n.ytvc-author[hidden],\n.ytvc-badges:empty {\n  display: none !important;\n}\n\n/* Normal text message layout */\n.ytvc-normal {\n  display: flex;\n  align-items: flex-start;\n  gap: var(--ytvc-avatar-gap);\n}\n#ytvc-root.ytvc-two-line .ytvc-normal {\n  align-items: center;\n}\n.ytvc-avatar {\n  width: var(--ytvc-avatar-size);\n  height: var(--ytvc-avatar-size);\n  border-radius: 50%;\n  flex: 0 0 var(--ytvc-avatar-size);\n  object-fit: cover;\n  margin-top: 1px;\n  background: rgba(128, 128, 128, 0.2);\n}\n#ytvc-root.ytvc-two-line .ytvc-avatar {\n  margin-top: 0;\n}\n#ytvc-root.ytvc-hide-avatars .ytvc-avatar {\n  display: none;\n}\n\n.ytvc-content {\n  flex: 1 1 auto;\n  min-width: 0;\n}\n\n.ytvc-meta {\n  display: inline;\n}\n#ytvc-root.ytvc-two-line .ytvc-meta {\n  display: block;\n  line-height: 1.15;\n  margin-bottom: 1px;\n}\n#ytvc-root.ytvc-two-line .ytvc-msg {\n  display: block;\n}\n\n.ytvc-time {\n  font-size: var(--ytvc-time-size);\n  color: var(--ytvc-muted);\n  margin-right: 4px;\n  font-variant-numeric: tabular-nums;\n}\n#ytvc-root.ytvc-hide-time .ytvc-time {\n  display: none;\n}\n\n.ytvc-author {\n  font-size: var(--ytvc-author-size);\n  font-weight: 500;\n  color: var(--ytvc-muted);\n  margin-right: 5px;\n}\n#ytvc-root.ytvc-hide-author .ytvc-author,\n#ytvc-root.ytvc-hide-author .ytvc-badge-icon,\n#ytvc-root.ytvc-hide-author .ytvc-badge-tag,\n#ytvc-root.ytvc-hide-author .ytvc-card-author {\n  display: none;\n}\n#ytvc-root.ytvc-hide-time.ytvc-hide-author .ytvc-meta {\n  display: none;\n}\n.ytvc-author-owner {\n  background: var(--ytvc-owner-bg);\n  color: var(--ytvc-owner-fg);\n  padding: 1px 5px;\n  border-radius: 3px;\n  font-weight: 700;\n}\n.ytvc-author-moderator {\n  color: var(--ytvc-mod-fg);\n  font-weight: 600;\n}\n.ytvc-author-member {\n  color: var(--ytvc-member-fg);\n  font-weight: 600;\n}\n\n.ytvc-badge-icon {\n  display: inline-block;\n  width: calc(var(--ytvc-author-size) * 1.08);\n  height: calc(var(--ytvc-author-size) * 1.08);\n  vertical-align: -2px;\n  margin-right: 4px;\n  object-fit: contain;\n}\n.ytvc-badge-tag {\n  display: inline-block;\n  font-size: calc(var(--ytvc-author-size) * 0.78);\n  font-weight: 700;\n  line-height: 1.2;\n  padding: 1px 4px;\n  border-radius: 3px;\n  margin-right: 4px;\n  vertical-align: 1px;\n  background: rgba(94, 132, 241, 0.18);\n  color: var(--ytvc-mod-fg);\n}\n\n.ytvc-msg {\n  font-size: var(--ytvc-msg-size);\n  color: var(--ytvc-fg);\n}\n.ytvc-deleted {\n  font-size: var(--ytvc-msg-size);\n  color: var(--ytvc-deleted-fg);\n  font-style: italic;\n}\n\n.ytvc-emoji {\n  width: calc(var(--ytvc-msg-size) * 1.48);\n  height: calc(var(--ytvc-msg-size) * 1.48);\n  vertical-align: -0.22em;\n  margin: 0 1px;\n  object-fit: contain;\n  display: inline-block;\n}\n\n/* Super Chat / Super Sticker / Membership Cards (compact & zero-shadow for minimal paint cost) */\n.ytvc-card {\n  border-radius: 4px;\n  overflow: hidden;\n  contain: layout style paint;\n}\n.ytvc-card .ytvc-avatar {\n  width: calc(var(--ytvc-avatar-size) * 0.85);\n  height: calc(var(--ytvc-avatar-size) * 0.85);\n  flex: 0 0 calc(var(--ytvc-avatar-size) * 0.85);\n  margin-top: 0;\n}\n.ytvc-card-header {\n  display: flex;\n  align-items: center;\n  gap: var(--ytvc-avatar-gap);\n  padding: 3px 8px;\n  font-weight: 600;\n  line-height: 1.2;\n}\n.ytvc-card-meta {\n  display: flex;\n  flex-direction: row;\n  align-items: baseline;\n  gap: 6px;\n  min-width: 0;\n  flex: 1 1 auto;\n}\n.ytvc-card-author {\n  font-size: var(--ytvc-author-size);\n  opacity: 0.92;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n  min-width: 0;\n}\n.ytvc-card-amount {\n  font-size: var(--ytvc-msg-size);\n  font-weight: 700;\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n.ytvc-card-body {\n  padding: 3px 8px 4px;\n  font-size: var(--ytvc-msg-size);\n  line-height: var(--ytvc-line-height);\n}\n.ytvc-sticker-img {\n  width: 30px;\n  height: 30px;\n  object-fit: contain;\n  flex-shrink: 0;\n}\n\n/* Floating Jump-to-Bottom Pill Button */\n.ytvc-scroll-btn {\n  position: absolute;\n  left: 50%;\n  bottom: 12px;\n  transform: translateX(-50%);\n  z-index: 10;\n  border: none;\n  border-radius: 999px;\n  padding: 6px 14px;\n  background: var(--ytvc-btn-bg);\n  color: var(--ytvc-btn-fg);\n  font-family: inherit;\n  font-size: 12px;\n  font-weight: 600;\n  cursor: pointer;\n  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.35);\n  display: inline-flex;\n  align-items: center;\n  gap: 5px;\n}\n.ytvc-scroll-btn[hidden] {\n  display: none !important;\n}\n.ytvc-scroll-btn:hover {\n  filter: brightness(1.08);\n}\n";
	// src/chat/live-presentation.js
	var GROUP_INTERVAL_MS = 250;
	var MAX_TAIL_MS = 2e3;
	var MIN_ROWS = 4;
	var MAX_GROUP_INTERVAL_MS = 500;
	var FIRST_INTERVAL_MS = 2e3;
	function createLivePresentation({ now, setTimer, clearTimer, canPace, onSlice, maxRows }) {
		let lastReceivedAt = null;
		let pending = null;
		let timer = null;
		function clearTimerIfSet() {
			if (timer !== null) {
				clearTimer(timer);
				timer = null;
			}
		}
		function flush(emitFlow = true) {
			clearTimerIfSet();
			if (!pending) return;
			const remaining = pending.items.slice(pending.cursor);
			pending = null;
			if (remaining.length) onSlice(remaining, emitFlow, true);
		}
		function reset({ preserveRows = false } = {}) {
			if (preserveRows) flush(false);
			clearTimerIfSet();
			pending = null;
			lastReceivedAt = null;
		}
		function pump() {
			timer = null;
			if (!pending) return;
			if (!canPace()) {
				flush();
				return;
			}
			const at = now();
			const due = Math.min(pending.groups, 1 + Math.floor((at - pending.at) / pending.step));
			if (due > pending.sent) {
				const end = Math.ceil(due * pending.items.length / pending.groups);
				const slice = pending.items.slice(pending.cursor, end);
				pending.cursor = end;
				pending.sent = due;
				onSlice(slice, true, true);
			}
			if (!pending || pending.sent >= pending.groups) {
				pending = null;
				return;
			}
			timer = setTimer(pump, Math.max(1, pending.at + pending.sent * pending.step - now()));
		}
		function enqueue(items) {
			const at = now();
			const elapsed = lastReceivedAt === null ? FIRST_INTERVAL_MS : at - lastReceivedAt;
			lastReceivedAt = at;
			flush();
			let cut = 0;
			for (let i = 0; i < items.length; i++) if (items[i].kind !== "normal" && !items[i].deleted) cut = i + 1;
			const remaining = items.length - cut;
			const span = Math.min(MAX_TAIL_MS, Math.max(0, elapsed - GROUP_INTERVAL_MS));
			const groups = Math.min(remaining, 1 + Math.floor(span / GROUP_INTERVAL_MS));
			if (remaining < MIN_ROWS || items.length > maxRows || groups < 2 || !canPace()) {
				onSlice(items, true);
				return;
			}
			if (cut) onSlice(items.slice(0, cut), true, true);
			const step = Math.min(MAX_GROUP_INTERVAL_MS, Math.floor(span / (groups - 1)));
			pending = {
				items: items.slice(cut),
				cursor: 0,
				sent: 0,
				groups,
				step,
				at
			};
			pump();
		}
		function updatePending(transform) {
			if (!pending) return;
			for (let i = pending.cursor; i < pending.items.length; i++) pending.items[i] = transform(pending.items[i]);
		}
		return {
			enqueue,
			flush,
			reset,
			updatePending
		};
	}
	// src/chat/virtual-chat.js
	var VIRTUAL_CHAT_STYLE_ID = "ytvc-styles";
	var BOTTOM_CLAMP_TOLERANCE_PX = 3;
	var REENGAGE_BOTTOM_THRESHOLD_PX = 10;
	var RESIZE_SCROLL_GRACE_MS = 300;
	var RENDER_MIN_INTERVAL_MS = 64;
	var LIVE_SCROLL_MOTION_MS = 130;
	var MAX_REPLAY_QUEUE = 6e3;
	function createChatHistoryModel({ maxHistory = 250, trimBatch = 150, pausedMaxHistory = 500 } = {}) {
		let nextUid = 1;
		const items = [];
		const idToEntry = /* @__PURE__ */ new Map();
		const uidToEntry = /* @__PURE__ */ new Map();
		function evictCount(count) {
			if (count <= 0 || items.length === 0) return [];
			const actual = Math.min(count, items.length);
			const evicted = items.splice(0, actual);
			for (let i = 0; i < evicted.length; i++) {
				const entry = evicted[i];
				uidToEntry.delete(entry.uid);
				if (entry.id && idToEntry.get(entry.id) === entry) idToEntry.delete(entry.id);
			}
			return evicted;
		}
		function appendItems(newItems) {
			if (!Array.isArray(newItems) || newItems.length === 0) return [];
			const added = [];
			for (let i = 0; i < newItems.length; i++) {
				const raw = newItems[i];
				if (!raw) continue;
				if (raw.id && idToEntry.has(raw.id)) continue;
				const uid = nextUid++;
				const entry = Object.assign({}, raw, {
					uid,
					deleted: Boolean(raw.deleted)
				});
				items.push(entry);
				uidToEntry.set(uid, entry);
				if (entry.id) idToEntry.set(entry.id, entry);
				added.push(entry);
			}
			return added;
		}
		/**
		* Trims oldest items in batches using hysteresis so most live frames stay
		* append-only. While the user is scrolled up reading (`paused: true`), trimming
		* is deferred up to `pausedMaxHistory` so scroll position never jumps.
		*/
		function evictOverflow({ paused = false } = {}) {
			if (paused) {
				const hardCap = Math.max(maxHistory, pausedMaxHistory);
				if (items.length <= hardCap) return [];
				return evictCount(items.length - hardCap);
			}
			const triggerAt = maxHistory + Math.max(0, trimBatch);
			if (items.length < triggerAt) return [];
			return evictCount(items.length - maxHistory);
		}
		function trimToMax() {
			if (items.length <= maxHistory) return [];
			return evictCount(items.length - maxHistory);
		}
		function getByUid(uid) {
			return uidToEntry.get(uid) || null;
		}
		function markDeletedById(targetId) {
			if (!targetId) return null;
			const entry = idToEntry.get(targetId);
			if (!entry || entry.deleted) return null;
			entry.deleted = true;
			return entry;
		}
		function markDeletedByAuthor(channelId) {
			if (!channelId) return [];
			const changed = [];
			for (let i = 0; i < items.length; i++) {
				const entry = items[i];
				if (entry.authorExternalChannelId === channelId && !entry.deleted) {
					entry.deleted = true;
					changed.push(entry);
				}
			}
			return changed;
		}
		function replaceById(targetId, replacement) {
			if (!targetId || !replacement) return null;
			const existing = idToEntry.get(targetId);
			if (!existing) return null;
			const idx = items.indexOf(existing);
			if (idx === -1) return null;
			const updated = Object.assign({}, replacement, {
				uid: existing.uid,
				deleted: false
			});
			items[idx] = updated;
			uidToEntry.set(updated.uid, updated);
			if (existing.id && idToEntry.get(existing.id) === existing) idToEntry.delete(existing.id);
			if (updated.id) idToEntry.set(updated.id, updated);
			return updated;
		}
		function clear() {
			items.length = 0;
			idToEntry.clear();
			uidToEntry.clear();
		}
		return {
			items,
			appendItems,
			evictOverflow,
			trimToMax,
			getByUid,
			markDeletedById,
			markDeletedByAuthor,
			replaceById,
			clear
		};
	}
	function setTextNodeValue(textNode, value) {
		if ("data" in textNode) textNode.data = value;
		else textNode.textContent = value;
	}
	function createChatDomPools(doc) {
		const normalRowPool = [];
		const emojiImgPool = [];
		const badgeImgPool = [];
		const modTagPool = [];
		function acquireEmojiImg(src, alt) {
			let img = emojiImgPool.pop();
			if (!img) {
				img = doc.createElement("img");
				img.className = "ytvc-emoji";
				img.decoding = "async";
				img.loading = "lazy";
				img.referrerPolicy = "no-referrer";
			}
			if (img.src !== src) img.src = src;
			img.alt = alt || "";
			return img;
		}
		function acquireBadgeImg(src, label) {
			let img = badgeImgPool.pop();
			if (!img) {
				img = doc.createElement("img");
				img.className = "ytvc-badge-icon";
				img.decoding = "async";
				img.loading = "lazy";
				img.referrerPolicy = "no-referrer";
			}
			if (img.src !== src) img.src = src;
			img.alt = label || "";
			img.title = label || "";
			return img;
		}
		function acquireModTag(label) {
			let tag = modTagPool.pop();
			if (!tag) {
				tag = doc.createElement("span");
				tag.className = "ytvc-badge-tag";
				tag.textContent = "MOD";
			}
			tag.title = label || "Moderator";
			return tag;
		}
		function recycleInlineChildren(container) {
			const children = container.children;
			if (children && children.length > 0) for (let i = children.length - 1; i >= 0; i--) {
				const child = children[i];
				const cls = child.className;
				if (cls === "ytvc-emoji" && emojiImgPool.length < 400) emojiImgPool.push(child);
				else if (cls === "ytvc-badge-icon" && badgeImgPool.length < 400) badgeImgPool.push(child);
				else if (cls === "ytvc-badge-tag" && modTagPool.length < 64) modTagPool.push(child);
			}
			container.textContent = "";
		}
		function createNormalSlot() {
			const rowEl = doc.createElement("div");
			rowEl.className = "ytvc-row";
			const wrapEl = doc.createElement("div");
			wrapEl.className = "ytvc-normal";
			const avatarEl = doc.createElement("img");
			avatarEl.className = "ytvc-avatar";
			avatarEl.alt = "";
			avatarEl.decoding = "async";
			avatarEl.loading = "lazy";
			avatarEl.referrerPolicy = "no-referrer";
			avatarEl.hidden = true;
			wrapEl.appendChild(avatarEl);
			const contentEl = doc.createElement("div");
			contentEl.className = "ytvc-content";
			const metaEl = doc.createElement("span");
			metaEl.className = "ytvc-meta";
			const timeEl = doc.createElement("span");
			timeEl.className = "ytvc-time";
			timeEl.hidden = true;
			const timeTextNode = doc.createTextNode("");
			timeEl.appendChild(timeTextNode);
			metaEl.appendChild(timeEl);
			const badgeWrapEl = doc.createElement("span");
			badgeWrapEl.className = "ytvc-badges";
			metaEl.appendChild(badgeWrapEl);
			const authorEl = doc.createElement("span");
			authorEl.className = "ytvc-author";
			authorEl.hidden = true;
			const authorTextNode = doc.createTextNode("");
			authorEl.appendChild(authorTextNode);
			metaEl.appendChild(authorEl);
			contentEl.appendChild(metaEl);
			const msgEl = doc.createElement("span");
			msgEl.className = "ytvc-msg";
			const msgTextNode = doc.createTextNode("");
			msgEl.appendChild(msgTextNode);
			contentEl.appendChild(msgEl);
			wrapEl.appendChild(contentEl);
			rowEl.appendChild(wrapEl);
			return {
				type: "normal",
				rowEl,
				avatarEl,
				avatarSrc: "",
				timeEl,
				timeTextNode,
				badgeWrapEl,
				hasBadges: false,
				authorEl,
				authorTextNode,
				authorType: "",
				msgEl,
				msgTextNode,
				isSimpleMsg: true
			};
		}
		function appendRunsToContainer(container, runs) {
			for (let i = 0; i < runs.length; i++) {
				const r = runs[i];
				if (r.t === "text") container.appendChild(doc.createTextNode(r.v));
				else if (r.t === "emoji" && r.src) container.appendChild(acquireEmojiImg(r.src, r.alt));
			}
		}
		function appendBadgesToContainer(container, badges) {
			if (!Array.isArray(badges) || badges.length === 0) return false;
			let added = false;
			for (let i = 0; i < badges.length; i++) {
				const b = badges[i];
				if (b.type === "img" && b.src) {
					container.appendChild(acquireBadgeImg(b.src, b.label));
					added = true;
				} else if (b.type === "icon" && b.iconType === "MODERATOR") {
					container.appendChild(acquireModTag(b.label));
					added = true;
				}
			}
			return added;
		}
		function populateNormalSlot(slot, item, design) {
			if (item.authorPhoto && !design.hideAvatars) {
				if (slot.avatarSrc !== item.authorPhoto) {
					slot.avatarEl.src = item.authorPhoto;
					slot.avatarSrc = item.authorPhoto;
				}
				slot.avatarEl.hidden = false;
			} else slot.avatarEl.hidden = true;
			if (item.timestampText && design.showTime) {
				setTextNodeValue(slot.timeTextNode, item.timestampText);
				slot.timeEl.hidden = false;
			} else slot.timeEl.hidden = true;
			if (slot.hasBadges) {
				recycleInlineChildren(slot.badgeWrapEl);
				slot.hasBadges = false;
			}
			if (design.showAuthor && item.badges && item.badges.length > 0) slot.hasBadges = appendBadgesToContainer(slot.badgeWrapEl, item.badges);
			if (item.authorName && design.showAuthor) {
				const nextType = item.authorType || "";
				if (slot.authorType !== nextType) {
					slot.authorEl.className = nextType ? `ytvc-author ytvc-author-${nextType}` : "ytvc-author";
					slot.authorType = nextType;
				}
				setTextNodeValue(slot.authorTextNode, item.authorName);
				slot.authorEl.hidden = false;
			} else slot.authorEl.hidden = true;
			const runs = item.runs || [];
			if (runs.length === 1 && runs[0].t === "text") {
				if (!slot.isSimpleMsg) {
					recycleInlineChildren(slot.msgEl);
					slot.msgEl.appendChild(slot.msgTextNode);
					slot.isSimpleMsg = true;
				}
				setTextNodeValue(slot.msgTextNode, runs[0].v);
			} else {
				if (slot.isSimpleMsg) {
					slot.msgEl.textContent = "";
					slot.isSimpleMsg = false;
				} else recycleInlineChildren(slot.msgEl);
				appendRunsToContainer(slot.msgEl, runs);
			}
		}
		function populateSpecialRow(rowEl, item, design) {
			rowEl.textContent = "";
			rowEl.className = "ytvc-row";
			if (item.deleted) {
				const wrap = doc.createElement("div");
				wrap.className = "ytvc-normal ytvc-deleted";
				wrap.textContent = "[削除されたメッセージ]";
				rowEl.appendChild(wrap);
				return;
			}
			const card = doc.createElement("div");
			card.className = "ytvc-card";
			const header = doc.createElement("div");
			header.className = "ytvc-card-header";
			header.style.backgroundColor = item.headerColor || "#1e88e5";
			header.style.color = item.headerTextColor || "#ffffff";
			if (item.authorPhoto && !design.hideAvatars) {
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
			if (item.authorName && design.showAuthor) {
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
				sticker.loading = "lazy";
				sticker.referrerPolicy = "no-referrer";
				header.appendChild(sticker);
			}
			card.appendChild(header);
			if (item.runs && item.runs.length > 0) {
				const body = doc.createElement("div");
				body.className = "ytvc-card-body";
				body.style.backgroundColor = item.bodyColor || item.headerColor || "#1e88e5";
				body.style.color = item.bodyTextColor || "#ffffff";
				appendRunsToContainer(body, item.runs);
				card.appendChild(body);
			}
			rowEl.appendChild(card);
		}
		function isNormalItem(item) {
			return !item.deleted && item.kind !== "superchat" && item.kind !== "supersticker" && item.kind !== "membership";
		}
		function acquireRowRecord(item, design) {
			if (isNormalItem(item)) {
				const slot = normalRowPool.pop() || createNormalSlot();
				populateNormalSlot(slot, item, design);
				return slot;
			}
			const rowEl = doc.createElement("div");
			populateSpecialRow(rowEl, item, design);
			return {
				type: "special",
				rowEl
			};
		}
		function updateRowRecord(rec, item, design) {
			if (rec.type === "normal" && isNormalItem(item)) {
				populateNormalSlot(rec, item, design);
				return;
			}
			if (rec.type === "normal") {
				if (rec.hasBadges) {
					recycleInlineChildren(rec.badgeWrapEl);
					rec.hasBadges = false;
				}
				if (!rec.isSimpleMsg) {
					recycleInlineChildren(rec.msgEl);
					rec.isSimpleMsg = true;
				}
				rec.type = "special";
			}
			populateSpecialRow(rec.rowEl, item, design);
		}
		function releaseRowRecord(rec) {
			if (!rec || rec.type !== "normal") return;
			if (normalRowPool.length >= 400) return;
			if (rec.hasBadges) {
				recycleInlineChildren(rec.badgeWrapEl);
				rec.hasBadges = false;
			}
			if (!rec.isSimpleMsg) {
				recycleInlineChildren(rec.msgEl);
				rec.msgEl.appendChild(rec.msgTextNode);
				rec.isSimpleMsg = true;
			}
			setTextNodeValue(rec.msgTextNode, "");
			normalRowPool.push(rec);
		}
		function clearPools() {
			normalRowPool.length = 0;
			emojiImgPool.length = 0;
			badgeImgPool.length = 0;
			modTagPool.length = 0;
		}
		return {
			acquireRowRecord,
			updateRowRecord,
			releaseRowRecord,
			clearPools,
			getPoolSize: () => normalRowPool.length
		};
	}
	function createVirtualChatController({ doc = document, designSettings = null, onFlowMessages = null, shouldSendFlow = () => true, maxHistory = 250, trimBatch = 150, pausedMaxHistory = 500 } = {}) {
		const model = createChatHistoryModel({
			maxHistory,
			trimBatch,
			pausedMaxHistory
		});
		let rootEl = null;
		let viewportEl = null;
		let listEl = null;
		let scrollbarEl = null;
		let scrollbarThumbEl = null;
		let scrollBtnEl = null;
		let resizeObserver = null;
		let mountObserver = null;
		let mountObserverMode = "none";
		let mountedHostEl = null;
		let lastThumbH = -1;
		let lastThumbY = -1;
		let scrollbarDrag = null;
		let viewportHeight = 480;
		let viewportWidth = 0;
		let lastScrollClientHeight = 0;
		let lastViewportResizeAt = 0;
		let wasHiddenBySize = false;
		let autoScroll = true;
		let needsBottomSnap = true;
		let needsTrimToMax = false;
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
		const motionPreference = doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)");
		let scrollMotion = null;
		let scrollMotionDistance = 0;
		function cancelScrollMotion(resume = false) {
			if (!scrollMotion) return 0;
			const animation = scrollMotion;
			scrollMotion = null;
			const progress = resume ? animation.effect?.getComputedTiming?.().progress : null;
			const remaining = resume ? scrollMotionDistance * (1 - (progress ?? (animation.playState === "finished" ? 1 : 0))) : 0;
			animation.cancel();
			return remaining;
		}
		function stopScrollMotion() {
			pendingLiveSlide = false;
			cancelScrollMotion();
		}
		function onMotionPreferenceChange() {
			if (motionPreference.matches) stopScrollMotion();
		}
		function playScrollMotion(delta) {
			const offset = delta + cancelScrollMotion(true);
			if (offset < 1 || offset > viewportHeight) return;
			scrollMotionDistance = offset;
			const animation = listEl.animate([{ transform: `translateY(${offset}px)` }, { transform: "translateY(0px)" }], {
				duration: LIVE_SCROLL_MOTION_MS,
				easing: "cubic-bezier(0.2, 0.7, 0.4, 1)"
			});
			scrollMotion = animation;
			animation.onfinish = () => {
				if (scrollMotion === animation) scrollMotion = null;
			};
		}
		let flowSettings = designSettings ?? DEFAULT_SETTINGS;
		let design = normalizeDesign(designSettings);
		const domPools = createChatDomPools(doc);
		const rowByUid = /* @__PURE__ */ new Map();
		const dirtyUids = /* @__PURE__ */ new Set();
		let pendingAdds = [];
		let pendingLiveSlide = false;
		motionPreference?.addEventListener?.("change", onMotionPreferenceChange);
		let pendingRender = false;
		let renderRafId = 0;
		let batchTimerId = null;
		let lastRenderAt = 0;
		let replayQueue = [];
		let replayCursor = 0;
		const replaySeenIds = createGenerationalSet(1e4);
		const flowSeenIds = createGenerationalSet(1e4);
		let replayTickTimerId = null;
		let replayFallbackClockTimerId = null;
		let hasPlaybackSync = false;
		let clockBaseVideoMs = 0;
		let clockBasePerfMs = 0;
		let clockRate = 1;
		let clockPaused = false;
		let clockProgressOnly = false;
		let lastFlowSentAt = 0;
		function ensureStyleInjected() {
			if (!doc.documentElement || doc.getElementById(VIRTUAL_CHAT_STYLE_ID)) return;
			const styleEl = doc.createElement("style");
			styleEl.id = VIRTUAL_CHAT_STYLE_ID;
			styleEl.textContent = virtual_chat_default;
			(doc.head || doc.documentElement).appendChild(styleEl);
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
		function getBottomScrollTop() {
			if (!viewportEl) return 0;
			const vh = viewportEl.clientHeight || viewportHeight || 0;
			return Math.max(0, (viewportEl.scrollHeight || 0) - vh);
		}
		function syncOverlayScrollbar() {
			if (!viewportEl || !scrollbarEl || !scrollbarThumbEl) return;
			const clientH = viewportEl.clientHeight || 0;
			const scrollH = viewportEl.scrollHeight || 0;
			const maxScroll = scrollH - clientH;
			if (clientH <= 0 || maxScroll <= 1) {
				if (!scrollbarEl.hidden) scrollbarEl.hidden = true;
				return;
			}
			if (scrollbarEl.hidden) scrollbarEl.hidden = false;
			const trackH = Math.max(1, clientH - 4);
			const thumbH = Math.max(24, Math.min(trackH, Math.round(clientH / scrollH * trackH)));
			const maxThumbY = Math.max(0, trackH - thumbH);
			const curScroll = Math.max(0, Math.min(maxScroll, viewportEl.scrollTop || 0));
			const thumbY = maxThumbY > 0 ? Math.round(curScroll / maxScroll * maxThumbY) : 0;
			if (thumbH !== lastThumbH) {
				lastThumbH = thumbH;
				scrollbarThumbEl.style.height = `${thumbH}px`;
			}
			if (thumbY !== lastThumbY) {
				lastThumbY = thumbY;
				scrollbarThumbEl.style.transform = `translateY(${thumbY}px)`;
			}
		}
		function applyScrollbarScrollTop(targetScrollTop) {
			if (!viewportEl) return;
			const maxScroll = getBottomScrollTop();
			viewportEl.scrollTop = Math.max(0, Math.min(maxScroll, targetScrollTop));
			lastScrollTop = viewportEl.scrollTop;
			if (maxScroll - lastScrollTop > REENGAGE_BOTTOM_THRESHOLD_PX) {
				if (autoScroll) {
					autoScroll = false;
					needsBottomSnap = false;
					if (scrollBtnEl) scrollBtnEl.hidden = false;
				}
			} else if (!autoScroll) {
				autoScroll = true;
				if (scrollBtnEl) scrollBtnEl.hidden = true;
				if (model.items.length > maxHistory) {
					needsTrimToMax = true;
					needsBottomSnap = true;
					scheduleRender(true);
				}
			}
			syncOverlayScrollbar();
		}
		function snapToBottom() {
			if (!viewportEl) return;
			viewportEl.scrollTop = viewportEl.scrollHeight;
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
			listEl = doc.createElement("div");
			listEl.className = "ytvc-list";
			const listClipEl = doc.createElement("div");
			listClipEl.className = "ytvc-list-clip";
			listClipEl.appendChild(listEl);
			viewportEl.appendChild(listClipEl);
			scrollbarEl = doc.createElement("div");
			scrollbarEl.className = "ytvc-scrollbar";
			scrollbarEl.setAttribute?.("aria-hidden", "true");
			scrollbarEl.hidden = true;
			scrollbarThumbEl = doc.createElement("div");
			scrollbarThumbEl.className = "ytvc-scrollbar-thumb";
			scrollbarEl.appendChild(scrollbarThumbEl);
			scrollbarThumbEl.addEventListener("pointerdown", (e) => {
				if (!viewportEl) return;
				if (typeof e.button === "number" && e.button !== 0) return;
				clearResizeGraceOnUserInput();
				stopScrollMotion();
				e.preventDefault?.();
				e.stopPropagation?.();
				const clientH = viewportEl.clientHeight || 0;
				const scrollH = viewportEl.scrollHeight || 0;
				const maxScroll = Math.max(0, scrollH - clientH);
				const trackH = Math.max(1, clientH - 4);
				const thumbH = Math.max(24, Math.min(trackH, Math.round(clientH / scrollH * trackH)));
				const maxThumbY = Math.max(0, trackH - thumbH);
				if (maxScroll <= 0 || maxThumbY <= 0) return;
				scrollbarDrag = {
					pointerId: e.pointerId,
					startY: e.clientY,
					startScrollTop: viewportEl.scrollTop || 0,
					maxScroll,
					maxThumbY
				};
				scrollbarEl.classList.add("ytvc-dragging");
				scrollbarThumbEl.setPointerCapture?.(e.pointerId);
			});
			scrollbarThumbEl.addEventListener("pointermove", (e) => {
				if (!scrollbarDrag) return;
				if (scrollbarDrag.pointerId !== void 0 && e.pointerId !== void 0 && e.pointerId !== scrollbarDrag.pointerId) return;
				const deltaY = e.clientY - scrollbarDrag.startY;
				applyScrollbarScrollTop(scrollbarDrag.startScrollTop + deltaY / scrollbarDrag.maxThumbY * scrollbarDrag.maxScroll);
			});
			const endScrollbarDrag = (e) => {
				if (!scrollbarDrag) return;
				if (scrollbarDrag.pointerId !== void 0 && e?.pointerId !== void 0 && e.pointerId !== scrollbarDrag.pointerId) return;
				if (scrollbarDrag.pointerId !== void 0) try {
					scrollbarThumbEl.releasePointerCapture?.(scrollbarDrag.pointerId);
				} catch {}
				scrollbarDrag = null;
				scrollbarEl.classList.remove("ytvc-dragging");
			};
			scrollbarThumbEl.addEventListener("pointerup", endScrollbarDrag);
			scrollbarThumbEl.addEventListener("pointercancel", endScrollbarDrag);
			scrollbarEl.addEventListener("pointerdown", (e) => {
				if (!viewportEl || e.target !== scrollbarEl) return;
				if (typeof e.button === "number" && e.button !== 0) return;
				clearResizeGraceOnUserInput();
				stopScrollMotion();
				e.preventDefault?.();
				const clientH = viewportEl.clientHeight || 0;
				const scrollH = viewportEl.scrollHeight || 0;
				const maxScroll = Math.max(0, scrollH - clientH);
				if (maxScroll <= 0) return;
				const rect = scrollbarEl.getBoundingClientRect?.();
				const trackTop = rect ? rect.top + 2 : 2;
				const trackH = Math.max(1, (rect ? rect.height : clientH) - 4);
				const thumbH = Math.max(24, Math.min(trackH, Math.round(clientH / scrollH * trackH)));
				const maxThumbY = Math.max(1, trackH - thumbH);
				const clickOffset = e.clientY - trackTop - thumbH / 2;
				applyScrollbarScrollTop(Math.max(0, Math.min(1, clickOffset / maxThumbY)) * maxScroll);
			});
			scrollBtnEl = doc.createElement("button");
			scrollBtnEl.type = "button";
			scrollBtnEl.className = "ytvc-scroll-btn";
			scrollBtnEl.textContent = "↓ 新着メッセージ";
			scrollBtnEl.hidden = true;
			scrollBtnEl.addEventListener("click", () => {
				stopScrollMotion();
				autoScroll = true;
				needsBottomSnap = true;
				if (model.items.length > maxHistory) needsTrimToMax = true;
				scrollBtnEl.hidden = true;
				snapToBottom();
				scheduleRender(true);
			});
			viewportEl.addEventListener("pointerdown", clearResizeGraceOnUserInput, { passive: true });
			viewportEl.addEventListener("mousedown", clearResizeGraceOnUserInput, { passive: true });
			viewportEl.addEventListener("touchstart", clearResizeGraceOnUserInput, { passive: true });
			viewportEl.addEventListener("touchmove", stopScrollMotion, { passive: true });
			viewportEl.addEventListener("keydown", (e) => {
				clearResizeGraceOnUserInput();
				if (/^(ArrowUp|ArrowDown|PageUp|PageDown|Home|End| )$/.test(e.key)) stopScrollMotion();
			}, { passive: true });
			viewportEl.addEventListener("wheel", (e) => {
				clearResizeGraceOnUserInput();
				stopScrollMotion();
				if (!viewportEl || e.deltaY >= 0 || !autoScroll) return;
				const vh = viewportEl.clientHeight || viewportHeight;
				if (!((viewportEl.scrollHeight || 0) > vh + 2)) return;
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
				if (Math.abs(curScrollTop - prevScrollTop) > 1) stopScrollMotion();
				const curClientH = viewportEl.clientHeight;
				const heightChanged = curClientH !== (lastScrollClientHeight || viewportHeight);
				if (heightChanged) {
					markViewportResized(curClientH);
					viewportHeight = curClientH;
				}
				const distFromBottom = getBottomScrollTop() - curScrollTop;
				const withinResizeGrace = heightChanged || lastViewportResizeAt > 0 && now - lastViewportResizeAt < RESIZE_SCROLL_GRACE_MS;
				if (autoScroll && withinResizeGrace) {
					needsBottomSnap = true;
					scheduleRender(true);
					syncOverlayScrollbar();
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
						if (model.items.length > maxHistory) {
							needsTrimToMax = true;
							needsBottomSnap = true;
							scheduleRender(true);
						}
					}
				}
				syncOverlayScrollbar();
			}, { passive: true });
			rootEl.appendChild(viewportEl);
			rootEl.appendChild(scrollbarEl);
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
				stopScrollMotion();
				lastScrollTop = viewportEl.scrollTop;
				if (autoScroll) needsBottomSnap = true;
			}
			if (!resizeObserver && typeof ResizeObserver === "function") {
				resizeObserver = new ResizeObserver((entries) => {
					const rect = entries[0]?.contentRect;
					if (!rect || rect.height <= 0) {
						stopScrollMotion();
						wasHiddenBySize = true;
						return;
					}
					const nextH = Math.round(rect.height);
					const nextW = Math.round(rect.width || 0);
					const restoredFromHidden = wasHiddenBySize;
					wasHiddenBySize = false;
					const heightChanged = nextH !== viewportHeight;
					if (heightChanged || nextW > 0 && nextW !== viewportWidth || restoredFromHidden) {
						stopScrollMotion();
						if (heightChanged || restoredFromHidden) markViewportResized(nextH);
						viewportHeight = nextH;
						if (nextW > 0) viewportWidth = nextW;
						if (autoScroll || restoredFromHidden) {
							autoScroll = true;
							needsBottomSnap = true;
							if (scrollBtnEl) scrollBtnEl.hidden = true;
							scheduleRender(true);
						} else syncOverlayScrollbar();
					}
				});
				resizeObserver.observe(viewportEl);
			}
			scheduleRender(true);
			return true;
		}
		function startMountWatcher() {
			if (!mountIntoHost()) startBootstrapMountObserver();
		}
		function enqueuePendingAdds(items, liveSlide = false) {
			if (!items || items.length === 0) return;
			pendingLiveSlide = liveSlide && (pendingAdds.length === 0 || pendingLiveSlide);
			pendingAdds.push(...items);
			const pendingCap = autoScroll ? maxHistory + Math.max(0, trimBatch) : pausedMaxHistory;
			if (pendingAdds.length > pendingCap) pendingAdds = pendingAdds.slice(pendingAdds.length - maxHistory);
		}
		function renderFrame() {
			renderRafId = 0;
			pendingRender = false;
			lastRenderAt = getNowMs();
			if (rootEl && !rootEl.isConnected) mountIntoHost();
			if (!isMounted || !viewportEl || !listEl || doc.hidden) return;
			const liveViewportH = viewportEl.clientHeight;
			if (liveViewportH <= 0) {
				stopScrollMotion();
				wasHiddenBySize = true;
				return;
			}
			if (liveViewportH !== viewportHeight) {
				stopScrollMotion();
				markViewportResized(liveViewportH);
				viewportHeight = liveViewportH;
				if (autoScroll) needsBottomSnap = true;
			} else if (lastScrollClientHeight === 0) lastScrollClientHeight = liveViewportH;
			const canSlide = pendingLiveSlide && autoScroll && !needsBottomSnap && !needsTrimToMax && !scrollbarDrag && !wasHiddenBySize && rowByUid.size > 0 && dirtyUids.size === 0 && !motionPreference?.matches && typeof listEl.animate === "function" && viewportEl.clientWidth === viewportWidth;
			const previousBottom = lastScrollTop;
			const hadLayoutChanges = dirtyUids.size > 0;
			pendingLiveSlide = false;
			const added = model.appendItems(pendingAdds);
			pendingAdds.length = 0;
			const evicted = needsTrimToMax ? model.trimToMax() : model.evictOverflow({ paused: !autoScroll });
			needsTrimToMax = false;
			if (evicted.length > 0) {
				for (let i = 0; i < evicted.length; i++) {
					const uid = evicted[i].uid;
					const rec = rowByUid.get(uid);
					if (rec) {
						rec.rowEl.remove();
						rowByUid.delete(uid);
						domPools.releaseRowRecord(rec);
					}
				}
				if (autoScroll) needsBottomSnap = true;
			}
			if (added.length > 0) {
				const frag = doc.createDocumentFragment();
				for (const item of added) {
					if (evicted.length && !model.getByUid(item.uid)) continue;
					const rec = domPools.acquireRowRecord(item, design);
					rowByUid.set(item.uid, rec);
					frag.appendChild(rec.rowEl);
				}
				listEl.appendChild(frag);
				if (autoScroll) needsBottomSnap = true;
			}
			if (dirtyUids.size > 0) {
				for (const uid of dirtyUids) {
					const rec = rowByUid.get(uid);
					const item = model.getByUid(uid);
					if (rec && item) domPools.updateRowRecord(rec, item, design);
				}
				dirtyUids.clear();
			}
			if (autoScroll && needsBottomSnap) {
				needsBottomSnap = false;
				snapToBottom();
				const delta = lastScrollTop - previousBottom;
				if (canSlide && added.length > 0 && evicted.length === 0 && delta > 0) playScrollMotion(delta);
				else if (added.length || evicted.length || hadLayoutChanges) cancelScrollMotion();
			} else {
				if (hadLayoutChanges || evicted.length) cancelScrollMotion();
				if (autoScroll) lastScrollTop = viewportEl.scrollTop;
			}
			if (scrollBtnEl && scrollBtnEl.hidden !== autoScroll) scrollBtnEl.hidden = autoScroll;
			syncOverlayScrollbar();
		}
		function scheduleRender(immediate = false) {
			if (doc.hidden) return;
			if (immediate) {
				if (batchTimerId !== null) {
					nativeClearTimeout(batchTimerId);
					batchTimerId = null;
				}
				pendingRender = true;
				if (!renderRafId) renderRafId = nativeRAF(renderFrame);
				return;
			}
			if (pendingRender) return;
			pendingRender = true;
			const now = getNowMs();
			const elapsed = lastRenderAt > 0 ? now - lastRenderAt : RENDER_MIN_INTERVAL_MS;
			const minDelay = Math.max(0, RENDER_MIN_INTERVAL_MS - elapsed);
			if (minDelay > 0 && batchTimerId === null) {
				batchTimerId = nativeSetTimeout(() => {
					batchTimerId = null;
					if (!renderRafId) renderRafId = nativeRAF(renderFrame);
				}, minDelay);
				return;
			}
			if (!renderRafId) renderRafId = nativeRAF(renderFrame);
		}
		function rememberFlowId(id) {
			return flowSeenIds.remember(id);
		}
		function getFlowDedupeId(item) {
			if (!item) return "";
			if (item.id) return item.id;
			if (item.timestampUsec && item.authorName) return `ts:${item.timestampUsec}:${item.authorName}:${item.kind || ""}`;
			return "";
		}
		function emitToFlowChat(items, spreadMs = 160) {
			if (typeof onFlowMessages !== "function" || !items?.length) return;
			if (!shouldSendFlow()) {
				for (const item of items) if (item?.flowMsg) rememberFlowId(getFlowDedupeId(item));
				return;
			}
			const now = performance.now();
			const batch = [];
			for (let i = 0; i < items.length; i++) {
				const item = items[i];
				const flowMsg = item?.flowMsg;
				if (!flowMsg) continue;
				const dedupeId = getFlowDedupeId(item);
				if (dedupeId && !rememberFlowId(dedupeId)) continue;
				if (item.deleted || !shouldShowFlowMessage(flowMsg.kind, flowSettings)) continue;
				batch.push(Object.assign({}, flowMsg, {
					id: dedupeId || void 0,
					delayMs: items.length > 1 ? Math.round(i / items.length * spreadMs) : 0
				}));
			}
			if (batch.length > 0) {
				lastFlowSentAt = now;
				onFlowMessages(batch);
			}
		}
		const livePresentation = createLivePresentation({
			now: getNowMs,
			setTimer: nativeSetTimeout,
			clearTimer: nativeClearTimeout,
			maxRows: maxHistory + Math.max(0, trimBatch),
			canPace: () => isMounted && autoScroll && !doc.hidden && !wasHiddenBySize,
			onSlice(items, emitFlow, paced = false) {
				enqueuePendingAdds(items, emitFlow && !doc.hidden);
				scheduleRender();
				if (emitFlow && !doc.hidden) emitToFlowChat(items, paced ? 64 : 160);
				else for (const item of items) if (item.flowMsg) rememberFlowId(getFlowDedupeId(item));
			}
		});
		const REPLAY_FLOW_WINDOW_MS = 2500;
		const MAX_REPLAY_FLOW_BURST = 32;
		function getCurrentReplayTimeMs() {
			if (clockPaused || clockProgressOnly || clockBasePerfMs === 0) return clockBaseVideoMs;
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
				if (id && !replaySeenIds.remember(id)) continue;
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
				const msg = entry.item.flowMsg;
				if (entry.offsetMs >= curMs - REPLAY_FLOW_WINDOW_MS && msg && shouldShowFlowMessage(msg.kind, flowSettings)) flowCandidates.push(entry.item);
				replayCursor++;
			}
			if (panelItems.length > 0) {
				enqueuePendingAdds(panelItems);
				scheduleRender();
			}
			if (flowCandidates.length > 0) {
				if (flowCandidates.length > MAX_REPLAY_FLOW_BURST) {
					let drop = flowCandidates.length - MAX_REPLAY_FLOW_BURST;
					emitToFlowChat(flowCandidates.filter((item) => {
						if (drop === 0 || item.flowMsg.kind === "normal") return true;
						drop--;
						return false;
					}).slice(drop));
				} else emitToFlowChat(flowCandidates);
			}
			if (replayCursor > 256) {
				replayQueue = replayQueue.slice(replayCursor);
				replayCursor = 0;
			}
			if (replayCursor < replayQueue.length && !clockPaused && !clockProgressOnly) {
				const nextOffsetMs = replayQueue[replayCursor].offsetMs;
				replayTickTimerId = nativeSetTimeout(drainReplayQueue, Math.max(40, Math.min(500, Math.round((nextOffsetMs - curMs) / clockRate))));
			}
		}
		function syncPlaybackClock({ currentTimeMs, playbackRate = 1, paused = false, progressOnly = false }) {
			if (!Number.isFinite(currentTimeMs)) return;
			clearFallbackClockTimer();
			const prevMs = hasPlaybackSync ? getCurrentReplayTimeMs() : currentTimeMs;
			if (progressOnly && currentTimeMs < prevMs - 2500) handleSeek("seeking", currentTimeMs);
			clockProgressOnly = progressOnly;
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
		function handleSeek(phase = "seeking", targetTimeMs = null) {
			if (phase === "seeked") {
				if (Number.isFinite(targetTimeMs)) {
					clockBaseVideoMs = targetTimeMs;
					clockBasePerfMs = performance.now();
					hasPlaybackSync = true;
				}
				if (!clockPaused && replayCursor < replayQueue.length) drainReplayQueue();
				return;
			}
			stopScrollMotion();
			if (Number.isFinite(targetTimeMs) && hasPlaybackSync) {
				const curMs = getCurrentReplayTimeMs();
				if (Math.abs(targetTimeMs - curMs) <= 2500) return;
				const lastQueuedOffsetMs = replayQueue.length > replayCursor ? replayQueue[replayQueue.length - 1].offsetMs : -1e400;
				if (targetTimeMs > curMs && targetTimeMs <= lastQueuedOffsetMs) {
					stopReplayTimer();
					clockBaseVideoMs = targetTimeMs;
					clockBasePerfMs = performance.now();
					const skippedItems = [];
					while (replayCursor < replayQueue.length && replayQueue[replayCursor].offsetMs <= targetTimeMs + 180) {
						skippedItems.push(replayQueue[replayCursor].item);
						replayCursor++;
					}
					if (skippedItems.length > 0) {
						enqueuePendingAdds(skippedItems);
						scheduleRender();
					}
					if (!clockPaused && replayCursor < replayQueue.length) drainReplayQueue();
					return;
				}
			}
			stopReplayTimer();
			replayQueue = [];
			replayCursor = 0;
			replaySeenIds.clear();
			flowSeenIds.clear();
			pendingAdds = [];
			livePresentation.reset();
			dirtyUids.clear();
			model.clear();
			for (const rec of rowByUid.values()) domPools.releaseRowRecord(rec);
			rowByUid.clear();
			if (listEl) listEl.textContent = "";
			autoScroll = true;
			needsBottomSnap = true;
			needsTrimToMax = false;
			scheduleRender(true);
		}
		function handleInterceptedPayload(payload) {
			if (!payload) return;
			const live = !payload.isInitial && payload.source === "get_live_chat" && !payload.replayAdds?.length && !doc.location?.pathname?.startsWith("/live_chat_replay");
			let transformItem = null;
			if (payload.deletesById?.length || payload.deletesByAuthor?.length || payload.replacements?.length) {
				const ids = new Set(payload.deletesById);
				const authors = new Set(payload.deletesByAuthor);
				const replacements = new Map(payload.replacements?.map((rep) => [rep.targetItemId, rep.item]));
				transformItem = (item) => {
					if (replacements.has(item.id)) return replacements.get(item.id);
					if (ids.has(item.id) || authors.has(item.authorExternalChannelId)) return {
						...item,
						deleted: true
					};
					return item;
				};
				livePresentation.updatePending(transformItem);
				if (live) for (let i = 0; i < pendingAdds.length; i++) pendingAdds[i] = transformItem(pendingAdds[i]);
			}
			if (payload.isInitial || payload.replayAdds?.length || payload.source === "get_live_chat_replay") livePresentation.reset({ preserveRows: true });
			if (payload.adds?.length > 0) {
				const adds = live && transformItem ? payload.adds.map(transformItem) : payload.adds;
				if (live && !doc.hidden) livePresentation.enqueue(adds);
				else {
					livePresentation.flush(!doc.hidden);
					enqueuePendingAdds(adds);
					scheduleRender(payload.source === "send_message");
					if (payload.isInitial) for (const item of adds) {
						const id = getFlowDedupeId(item);
						if (id) rememberFlowId(id);
					}
					else emitToFlowChat(adds);
				}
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
						enqueuePendingAdds(pastItems);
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
			if (!live && transformItem) for (let i = 0; i < pendingAdds.length; i++) pendingAdds[i] = transformItem(pendingAdds[i]);
			let mutatedExisting = false;
			if (payload.deletesById) for (let i = 0; i < payload.deletesById.length; i++) {
				const updated = model.markDeletedById(payload.deletesById[i]);
				if (updated) {
					dirtyUids.add(updated.uid);
					mutatedExisting = true;
				}
			}
			if (payload.deletesByAuthor) for (let i = 0; i < payload.deletesByAuthor.length; i++) {
				const updatedList = model.markDeletedByAuthor(payload.deletesByAuthor[i]);
				for (let j = 0; j < updatedList.length; j++) {
					dirtyUids.add(updatedList[j].uid);
					mutatedExisting = true;
				}
			}
			if (payload.replacements) for (let i = 0; i < payload.replacements.length; i++) {
				const rep = payload.replacements[i];
				const updated = model.replaceById(rep.targetItemId, rep.item);
				if (updated) {
					dirtyUids.add(updated.uid);
					mutatedExisting = true;
				}
			}
			if (mutatedExisting) scheduleRender();
		}
		const onVisibilityChange = () => {
			stopScrollMotion();
			livePresentation.reset({ preserveRows: true });
			if (!doc.hidden) {
				if (autoScroll) needsBottomSnap = true;
				scheduleRender(true);
			}
		};
		doc.addEventListener("visibilitychange", onVisibilityChange, { passive: true });
		function applyDesignSettings(nextSettings) {
			if (!nextSettings || typeof nextSettings !== "object") return;
			flowSettings = nextSettings;
			const next = normalizeDesign(nextSettings);
			const visibilityFieldsChanged = next.hideAvatars !== design.hideAvatars || next.showTime !== design.showTime || next.showAuthor !== design.showAuthor;
			if (!(visibilityFieldsChanged || next.fontFamily !== design.fontFamily || next.avatarSize !== design.avatarSize || next.twoLine !== design.twoLine || next.timeFontSize !== design.timeFontSize || next.authorFontSize !== design.authorFontSize || next.messageFontSize !== design.messageFontSize || next.rowPaddingY !== design.rowPaddingY || next.rowPaddingX !== design.rowPaddingX || next.avatarGap !== design.avatarGap || next.lineHeight !== design.lineHeight)) return;
			stopScrollMotion();
			design = next;
			syncDesignToRoot();
			if (visibilityFieldsChanged && rowByUid.size > 0) for (const uid of rowByUid.keys()) dirtyUids.add(uid);
			if (autoScroll || visibilityFieldsChanged) {
				if (autoScroll) needsBottomSnap = true;
				scheduleRender(true);
			}
		}
		function refreshViewport() {
			stopScrollMotion();
			if (!rootEl || !rootEl.isConnected) mountIntoHost();
			if (!viewportEl) return;
			const liveH = viewportEl.clientHeight;
			if (liveH > 0) {
				viewportHeight = liveH;
				wasHiddenBySize = false;
			}
			if (autoScroll) {
				needsBottomSnap = true;
				scheduleRender(true);
			}
		}
		function start() {
			if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", startMountWatcher, { once: true });
			else startMountWatcher();
		}
		function destroy() {
			motionPreference?.removeEventListener?.("change", onMotionPreferenceChange);
			stopScrollMotion();
			livePresentation.reset();
			stopReplayTimer();
			clearFallbackClockTimer();
			if (renderRafId) {
				nativeCancelRAF(renderRafId);
				renderRafId = 0;
			}
			if (batchTimerId !== null) {
				nativeClearTimeout(batchTimerId);
				batchTimerId = null;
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
			rowByUid.clear();
			dirtyUids.clear();
			domPools.clearPools();
			isMounted = false;
			scrollbarDrag = null;
			lastThumbH = -1;
			lastThumbY = -1;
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
				renderedDomRows: rowByUid.size,
				pooledRows: domPools.getPoolSize(),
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
	function handleHolodexProgress(event, parentWindow, virtualChat) {
		if (event.source !== parentWindow || !isHolodexOriginUrl(event.origin)) return;
		const seconds = event.data?.["yt-player-video-progress"];
		if (!Number.isFinite(seconds) || seconds < 0) return;
		virtualChat.syncPlaybackClock({
			currentTimeMs: Math.round(seconds * 1e3),
			progressOnly: true
		});
	}
	function initChatFrame({ chatInterceptor = null, initialSettings = null } = {}) {
		const canBridgeToParent = isEmbeddedInSameOriginYouTube();
		const startSettings = initialSettings || loadSettings();
		const bootedWithVirtualChat = Boolean(chatInterceptor && chatInterceptor.isActive());
		let reloadingForMode = false;
		let activeVirtualChat = null;
		let currentOptVirtualChat = bootedWithVirtualChat;
		let headerMenu = null;
		function reloadIfVirtualModeChanged(nextOptVirtualChat) {
			const nextBool = Boolean(nextOptVirtualChat);
			currentOptVirtualChat = nextBool;
			headerMenu?.syncMenuState();
			if (reloadingForMode) return;
			if (nextBool === bootedWithVirtualChat) return;
			reloadingForMode = true;
			writeVirtualChatModeHint(nextBool);
			if (!nextBool) {
				chatInterceptor?.setEnabled(false);
				activeVirtualChat?.destroy();
				activeVirtualChat = null;
			}
			setTimeout(() => {
				try {
					window.location.reload();
				} catch {
					reloadingForMode = false;
				}
			}, 60);
		}
		function toggleVirtualChatFromHeader(nextOptVirtualChat) {
			const nextBool = Boolean(nextOptVirtualChat);
			const latest = loadSettings();
			const nextSettings = sanitizeSettings(Object.assign({}, latest, { optVirtualChat: nextBool }));
			writeVirtualChatModeHint(nextBool);
			saveSettings(nextSettings);
			if (canBridgeToParent) try {
				window.parent.postMessage({
					[MSG_FLAG]: true,
					type: "CHAT_VIRTUAL_MODE_CHANGED",
					optVirtualChat: nextBool
				}, window.location.origin);
			} catch {}
			reloadIfVirtualModeChanged(nextBool);
		}
		headerMenu = createChatHeaderMenuController({
			doc: document,
			win: window,
			getEnabled: () => currentOptVirtualChat,
			onToggle: toggleVirtualChatFromHeader
		});
		headerMenu.start();
		if (bootedWithVirtualChat) {
			let settingsEnabled = startSettings.enabled;
			let parentActive = true;
			let frameHidden = document.hidden;
			const shouldSendFlow = () => canBridgeToParent && settingsEnabled && parentActive && !frameHidden;
			function sendVirtualBatchToParent(batch) {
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
				onFlowMessages: sendVirtualBatchToParent,
				shouldSendFlow
			});
			activeVirtualChat = virtualChat;
			const embeddedReplay = window.self !== window.top && window.location.pathname.startsWith("/live_chat_replay");
			if (embeddedReplay && isEmbeddedInHolodex()) virtualChat.syncPlaybackClock({
				currentTimeMs: 0,
				progressOnly: true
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
							virtualChat.handleSeek(data.phase, data.currentTimeMs);
							return;
						}
						if (data.type === "CHAT_PLAYBACK_SYNC") {
							hasAuthoritativeSync = true;
							virtualChat.syncPlaybackClock(data);
							return;
						}
						if (data.type === "CHAT_DESIGN_SYNC" && data.settings) {
							const next = sanitizeSettings(data.settings);
							settingsEnabled = next.enabled;
							virtualChat.applyDesignSettings(next);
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
						type: "CHAT_FRAME_READY",
						isReplay: window.location.pathname.startsWith("/live_chat_replay")
					}, window.location.origin);
				} catch {}
			}
			if (embeddedReplay) window.addEventListener("message", (event) => {
				handleHolodexProgress(event, window.parent, virtualChat);
			});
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
		let flowSettings = startSettings;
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
			return flowSettings.enabled && parentActive && !frameHidden;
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
					type: "CHAT_FRAME_READY",
					isReplay: window.location.pathname.startsWith("/live_chat_replay")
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
				if (parsed && shouldShowFlowMessage(parsed.kind, flowSettings)) {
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
			if (data.type === "CHAT_DESIGN_SYNC" && data.settings) {
				flowSettings = sanitizeSettings(data.settings);
				syncActiveState();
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
			flowSettings = next;
			reloadIfVirtualModeChanged(next.optVirtualChat);
			syncActiveState();
		});
		syncActiveState();
		notifyParentReady();
	}
	// src/shared/live-cadence.js
	var FAST_POLL_MS = 2e3;
	var MAX_NORMAL_POLL_MS = 6e3;
	var BUSY_HOLD_MS = 8e3;
	var MIN_ROWS_PER_SECOND = 2.2;
	function timedContinuation(continuations) {
		if (!Array.isArray(continuations) || continuations.length !== 1) return null;
		const entry = continuations[0];
		if (entry?.invalidationContinuationData || entry?.liveChatReplayContinuationData || entry?.playerSeekContinuationData || entry?.reloadContinuationData) return null;
		const timed = entry?.timedContinuationData;
		const delay = Number(timed?.timeoutMs);
		return typeof timed?.continuation === "string" && timed.continuation && delay > 0 && delay <= MAX_NORMAL_POLL_MS ? delay : null;
	}
	function createLivePollCadence({ now = () => performance.now() } = {}) {
		let lastAt = null;
		let busyUntil = 0;
		function reset() {
			lastAt = null;
			busyUntil = 0;
		}
		function getPollMs(continuations, count) {
			const delay = timedContinuation(continuations);
			if (!count || delay === null) {
				reset();
				return null;
			}
			const at = now();
			if (lastAt !== null && (at < lastAt || at - lastAt >= BUSY_HOLD_MS)) reset();
			const first = lastAt === null;
			const elapsed = first ? delay : at - lastAt;
			const interval = Math.max(FAST_POLL_MS, elapsed);
			lastAt = at;
			const sustained = count >= (first ? 12 : 5) && (first || elapsed >= 1800) && count * 1e3 >= MIN_ROWS_PER_SECOND * interval;
			if (count >= 18 || sustained) busyUntil = at + BUSY_HOLD_MS;
			return delay > FAST_POLL_MS && at < busyUntil ? FAST_POLL_MS : null;
		}
		return {
			getPollMs,
			reset
		};
	}
	// src/embed/innertube-parser.js
	var NEWLINE_RE = /\r?\n+/g;
	var CUSTOM_EMOJI_HOST_RE = /yt3\.(ggpht|googleusercontent)\.com/i;
	var argbColorCache = createGenerationalMap(512);
	var emojiRunCache = createGenerationalMap(4e3);
	function argbIntToCssColor(val) {
		if (typeof val !== "number" || !Number.isFinite(val)) return "";
		const n = val >>> 0;
		const cached = argbColorCache.get(n);
		if (cached !== void 0) return cached;
		const css = `rgb(${n >>> 16 & 255}, ${n >>> 8 & 255}, ${n & 255})`;
		argbColorCache.set(n, css);
		return css;
	}
	function extractPlainTextFromInnerTube(obj) {
		if (!obj || typeof obj !== "object") return "";
		if (typeof obj.simpleText === "string") return obj.simpleText.trim();
		if (Array.isArray(obj.runs)) {
			const len = obj.runs.length;
			if (len === 1 && typeof obj.runs[0]?.text === "string") return obj.runs[0].text.trim();
			let out = "";
			for (let i = 0; i < len; i++) {
				const r = obj.runs[i];
				if (typeof r?.text === "string") out += r.text;
				else if (r?.emoji) out += r.emoji.shortcuts?.[0] || r.emoji.emojiId || "";
			}
			return out.trim();
		}
		return "";
	}
	function parseEmojiRun(emoji) {
		const thumbs = emoji.image?.thumbnails;
		const rawUrl = Array.isArray(thumbs) && thumbs.length > 0 ? thumbs[thumbs.length - 1]?.url || "" : "";
		if (rawUrl) {
			const cached = emojiRunCache.get(rawUrl);
			if (cached !== void 0) return cached;
			const src = normalizeHttpsUrl(rawUrl);
			if (src) {
				const alt = emoji.shortcuts?.[0] || emoji.image?.accessibility?.accessibilityData?.label || emoji.emojiId || "";
				const isCustom = Boolean(emoji.isCustomEmoji) || CUSTOM_EMOJI_HOST_RE.test(src);
				const run = Object.freeze({
					t: "emoji",
					src,
					alt,
					isCustom
				});
				emojiRunCache.set(rawUrl, run);
				return run;
			}
		}
		if (emoji.emojiId) return {
			t: "text",
			v: emoji.emojiId
		};
		return null;
	}
	function extractRunsFromInnerTube(obj) {
		if (!obj || typeof obj !== "object") return [];
		if (typeof obj.simpleText === "string") {
			const trimmed = obj.simpleText.trim();
			return trimmed ? [{
				t: "text",
				v: trimmed
			}] : [];
		}
		const srcRuns = obj.runs;
		if (!Array.isArray(srcRuns) || srcRuns.length === 0) return [];
		if (srcRuns.length === 1) {
			const single = srcRuns[0];
			if (single && typeof single.text === "string") {
				const raw = single.text;
				const trimmed = (raw.indexOf("\n") !== -1 || raw.indexOf("\r") !== -1 ? raw.replace(NEWLINE_RE, " ") : raw).trim();
				return trimmed ? [{
					t: "text",
					v: trimmed
				}] : [];
			}
		}
		const rawRuns = [];
		for (let i = 0; i < srcRuns.length; i++) {
			const r = srcRuns[i];
			if (!r || typeof r !== "object") continue;
			if (typeof r.text === "string") {
				const raw = r.text;
				const cleaned = raw.indexOf("\n") !== -1 || raw.indexOf("\r") !== -1 ? raw.replace(NEWLINE_RE, " ") : raw;
				if (cleaned) rawRuns.push({
					t: "text",
					v: cleaned
				});
			} else if (r.emoji) {
				const parsedEmoji = parseEmojiRun(r.emoji);
				if (parsedEmoji) rawRuns.push(parsedEmoji);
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
	var AVATAR_SIZE_RE = /=s\d+-c-k-c0x00ffffff-no-rj/i;
	var EMPTY_BADGES = Object.freeze([]);
	var EMPTY_BADGE_RESULT = Object.freeze({
		badges: EMPTY_BADGES,
		authorType: ""
	});
	var avatarUrlCache = createGenerationalMap(2e4);
	var badgeImgCache = createGenerationalMap(4e3);
	var minuteTextCache = createGenerationalMap(256);
	/**
	* Downscales YouTube avatar URLs to 32px so Virtual Chat downloads minimal bytes.
	* Memoized in a large generational cache to avoid repeated regex work per repeat chatter.
	*/
	function optimizeAvatarUrl(url) {
		if (!url || typeof url !== "string") return "";
		const cached = avatarUrlCache.get(url);
		if (cached !== void 0) return cached;
		const normalized = normalizeHttpsUrl(url);
		const optimized = normalized ? normalized.replace(AVATAR_SIZE_RE, "=s32-c-k-c0x00ffffff-no-rj") : "";
		avatarUrlCache.set(url, optimized);
		return optimized;
	}
	function extractAvatarUrl(authorPhoto) {
		const thumbs = authorPhoto?.thumbnails;
		if (!Array.isArray(thumbs) || thumbs.length === 0) return "";
		return optimizeAvatarUrl(thumbs[0]?.url || "");
	}
	function extractAuthorBadges(authorBadges) {
		if (!Array.isArray(authorBadges) || authorBadges.length === 0) return EMPTY_BADGE_RESULT;
		const badges = [];
		let authorType = "";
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
				const rawSrc = customThumbs[0]?.url || "";
				if (rawSrc) {
					let badgeObj = badgeImgCache.get(rawSrc);
					if (badgeObj === void 0) {
						const src = normalizeHttpsUrl(rawSrc);
						badgeObj = src ? Object.freeze({
							type: "img",
							src,
							label
						}) : null;
						badgeImgCache.set(rawSrc, badgeObj);
					}
					if (badgeObj) badges.push(badgeObj);
				}
			}
		}
		return badges.length === 0 && !authorType ? EMPTY_BADGE_RESULT : {
			badges,
			authorType
		};
	}
	function formatTimestampText(renderer) {
		const direct = extractPlainTextFromInnerTube(renderer?.timestampText);
		if (direct) return direct;
		const usec = Number(renderer?.timestampUsec);
		if (Number.isFinite(usec) && usec > 0) {
			const minuteBucket = Math.floor(usec / 6e7);
			const cached = minuteTextCache.get(minuteBucket);
			if (cached !== void 0) return cached;
			try {
				const d = /* @__PURE__ */ new Date(minuteBucket * 6e4);
				const formatted = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
				minuteTextCache.set(minuteBucket, formatted);
				return formatted;
			} catch {
				return "";
			}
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
			if (action.addLiveChatTickerItemAction) return Boolean(stripTicker);
			if (!stripForPolymer) return false;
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
					if (!processSingleAction(sub, offsetMs)) keptSubActions.push(sub);
				}
				if (keptSubActions.length === action.replayChatItemAction.actions.length) {
					lastKeptReplayOffsetMs = Math.max(lastKeptReplayOffsetMs, offsetMs);
					remainingActions.push(action);
				} else if (keptSubActions.length > 0) {
					if (offsetMs > lastKeptReplayOffsetMs) lastKeptReplayOffsetMs = offsetMs;
					remainingActions.push({ replayChatItemAction: Object.assign({}, action.replayChatItemAction, { actions: keptSubActions }) });
				} else if (rawOffsetStr !== void 0 && rawOffsetStr !== null) lastStrippedReplayOffsetRaw = String(rawOffsetStr);
				continue;
			}
			if (!processSingleAction(action, null)) remainingActions.push(action);
		}
		if (lastStrippedReplayOffsetRaw !== null && Number(lastStrippedReplayOffsetRaw) > lastKeptReplayOffsetMs) remainingActions.push({ replayChatItemAction: {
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
		const liveCadence = createLivePollCadence({ now: () => targetWin.performance?.now() ?? performance.now() });
		let liveHref = targetWin.location?.href;
		targetWin.document?.addEventListener?.("visibilitychange", liveCadence.reset);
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
		function processLiveChatContainer(container, source, isInitial, trackLive = false) {
			if (!container || !Array.isArray(container.actions) || !isEnabled && !shouldStripTicker) return false;
			const extracted = extractAndStripChatActions(container.actions, {
				stripForPolymer: isEnabled,
				stripTicker: shouldStripTicker
			});
			const kept = extracted.remainingActions;
			let changedWait = false;
			if (trackLive) {
				if (extracted.replayAdds.length) liveCadence.reset();
				else {
					const wait = liveCadence.getPollMs(container.continuations, extracted.adds.length);
					if (wait !== null) {
						container.continuations[0].timedContinuationData.timeoutMs = wait;
						changedWait = true;
					}
				}
			}
			if (kept.length === container.actions.length && kept.every((action, i) => action === container.actions[i])) return changedWait;
			container.actions.splice(0, container.actions.length, ...kept);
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
			const cont = data?.continuationContents?.liveChatContinuation;
			const href = targetWin.location?.href;
			if (href !== liveHref) {
				liveCadence.reset();
				liveHref = href;
			}
			const trackLive = source === "get_live_chat" && isEnabled && !isInitial && !targetWin.document?.hidden && !targetWin.location?.pathname?.startsWith("/live_chat_replay") && !data?.error && Array.isArray(cont?.actions);
			if (isInitial || source === "get_live_chat_replay" || source === "get_live_chat" && !trackLive) liveCadence.reset();
			if (!data || typeof data !== "object") return false;
			let mutated = false;
			const initialRenderer = data.contents?.liveChatRenderer;
			if (initialRenderer && Array.isArray(initialRenderer.actions)) {
				if (processLiveChatContainer(initialRenderer, source, isInitial)) mutated = true;
			}
			if (cont && Array.isArray(cont.actions)) {
				if (processLiveChatContainer(cont, source, isInitial, trackLive)) mutated = true;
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
				let response;
				try {
					response = await origFetch(input, init);
				} catch (error) {
					if (apiKind === "get_live_chat") liveCadence.reset();
					throw error;
				}
				if (!response || !response.ok) {
					if (apiKind === "get_live_chat") liveCadence.reset();
					return response;
				}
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
					if (apiKind === "get_live_chat") liveCadence.reset();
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
						if (xhr.status < 200 || xhr.status >= 300) {
							if (apiKind === "get_live_chat") liveCadence.reset();
							return;
						}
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
							if (interceptDataObject(json, apiKind, false)) {
								xhr.__ytfcPatchedJson = json;
								xhr.__ytfcPatchedText = JSON.stringify(json);
							}
						} catch {
							if (apiKind === "get_live_chat") liveCadence.reset();
						}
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
					xhr.addEventListener?.("loadend", ensureIntercepted, { once: true });
				}
				return origXhrSend.apply(this, args);
			};
		}
		const controller = {
			setEnabled(next) {
				const nextEnabled = Boolean(next);
				if (isEnabled !== nextEnabled) liveCadence.reset();
				isEnabled = nextEnabled;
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
				targetWin.document?.removeEventListener?.("visibilitychange", liveCadence.reset);
				liveCadence.reset();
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
	var BG_MIN_INTERVAL_MS = 2e3;
	var BG_SPIN_THROTTLE_MS = 250;
	var BG_HIDE_GRACE_MS = 3e3;
	var BG_SHORT_TIMEOUT_MS = 100;
	var BG_SPIN_WINDOW_MS = 1e3;
	var BG_SPIN_THRESHOLD = 8;
	var VISIBLE_MIN_INTERVAL_MS = 50;
	var RAF_SAFETY_FALLBACK_MS = 120;
	var COALESCE_WINDOW_MS = 16;
	var PAGEHIDE_FLUSH_HORIZON_MS = 1500;
	function heapPush(heap, entry) {
		let idx = heap.length;
		heap.push(entry);
		while (idx > 0) {
			const parent = idx - 1 >> 1;
			if (heap[parent].dueAt <= entry.dueAt) break;
			heap[idx] = heap[parent];
			idx = parent;
		}
		heap[idx] = entry;
	}
	function heapPop(heap) {
		const len = heap.length;
		if (len === 0) return null;
		const top = heap[0];
		const last = heap.pop();
		if (len > 1) {
			let idx = 0;
			const half = len - 1 >> 1;
			while (idx < half) {
				let child = (idx << 1) + 1;
				const right = child + 1;
				if (right < len - 1 && heap[right].dueAt < heap[child].dueAt) child = right;
				if (last.dueAt <= heap[child].dueAt) break;
				heap[idx] = heap[child];
				idx = child;
			}
			heap[idx] = last;
		}
		return top;
	}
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
		const isTopFrame = Boolean(targetWin.self && targetWin.top && targetWin.self === targetWin.top);
		let isEnabled = Boolean(enabled);
		let nextSyntheticId = 1e6;
		const tasks = /* @__PURE__ */ new Map();
		const deadlineHeap = [];
		const dueList = [];
		let wakeTimerId = null;
		let wakeTargetAt = 1e400;
		let rafPendingId = 0;
		let rafFallbackId = null;
		let flushCount = 0;
		let hiddenSinceMs = isHidden() ? nowMs() : 0;
		let bgShortWindowStart = 0;
		let bgShortCount = 0;
		function peekEarliestDueAt() {
			while (deadlineHeap.length > 0) {
				const top = deadlineHeap[0];
				const live = tasks.get(top.id);
				if (live && live.version === top.version) return top.dueAt;
				heapPop(deadlineHeap);
			}
			return 1e400;
		}
		function pushTaskDeadline(task) {
			heapPush(deadlineHeap, {
				id: task.id,
				dueAt: task.dueAt,
				version: task.version
			});
			if (deadlineHeap.length > 256 && deadlineHeap.length > tasks.size * 4) {
				deadlineHeap.length = 0;
				for (const live of tasks.values()) heapPush(deadlineHeap, {
					id: live.id,
					dueAt: live.dueAt,
					version: live.version
				});
			}
		}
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
				deadlineHeap.length = 0;
				clearWakeSchedule();
				clearRafSchedule();
				return;
			}
			const earliest = peekEarliestDueAt();
			if (!Number.isFinite(earliest)) {
				clearWakeSchedule();
				clearRafSchedule();
				return;
			}
			const now = nowMs();
			const waitMs = Math.max(0, earliest - now);
			if (waitMs <= COALESCE_WINDOW_MS) {
				clearWakeSchedule();
				scheduleFrameFlush();
				return;
			}
			if (wakeTimerId === null || earliest + 4 < wakeTargetAt) {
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
			if (!isTopFrame && rafFallbackId === null) rafFallbackId = origSetTimeout(() => {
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
			const cutoff = now + COALESCE_WINDOW_MS;
			const hidden = isHidden();
			dueList.length = 0;
			while (deadlineHeap.length > 0 && deadlineHeap[0].dueAt <= cutoff) {
				const entry = heapPop(deadlineHeap);
				const task = tasks.get(entry.id);
				if (task && task.version === entry.version) dueList.push(task);
			}
			const count = dueList.length;
			for (let i = 0; i < count; i++) {
				const task = dueList[i];
				dueList[i] = null;
				if (!tasks.has(task.id)) continue;
				if (task.isInterval) {
					task.dueAt = now + (hidden ? Math.max(task.interval, BG_MIN_INTERVAL_MS) : Math.max(task.interval, VISIBLE_MIN_INTERVAL_MS));
					task.version++;
					pushTaskDeadline(task);
				} else tasks.delete(task.id);
				try {
					invokeTimerCallback(targetWin, task.fn, task.args);
				} catch (err) {
					origSetTimeout(() => {
						throw err;
					}, 0);
				}
			}
			dueList.length = 0;
			schedulePump();
		}
		function normalizeDelay(delay) {
			const n = Number(delay);
			return Number.isFinite(n) && n > 0 ? n : 0;
		}
		function patchedSetTimeout(fn, delay = 0, ...args) {
			if (!isEnabled) return origSetTimeout(fn, delay, ...args);
			const rawDelay = normalizeDelay(delay);
			if (rawDelay === 0) return origSetTimeout(fn, 0, ...args);
			const now = nowMs();
			const hidden = isHidden();
			let effectiveDelay = rawDelay;
			if (hidden && rawDelay < BG_SHORT_TIMEOUT_MS) {
				if (hiddenSinceMs === 0) hiddenSinceMs = now;
				if (now - hiddenSinceMs >= BG_HIDE_GRACE_MS) {
					if (now - bgShortWindowStart > BG_SPIN_WINDOW_MS) {
						bgShortWindowStart = now;
						bgShortCount = 1;
					} else {
						bgShortCount++;
						if (bgShortCount >= BG_SPIN_THRESHOLD) effectiveDelay = BG_SPIN_THROTTLE_MS;
					}
				}
			}
			const id = ++nextSyntheticId;
			const task = {
				id,
				fn,
				args,
				interval: 0,
				dueAt: now + effectiveDelay,
				isInterval: false,
				version: 1
			};
			tasks.set(id, task);
			pushTaskDeadline(task);
			schedulePump();
			return id;
		}
		function patchedSetInterval(fn, delay = 0, ...args) {
			if (!isEnabled) return origSetInterval(fn, delay, ...args);
			const rawDelay = normalizeDelay(delay);
			const effectiveDelay = isHidden() ? Math.max(rawDelay, BG_MIN_INTERVAL_MS) : Math.max(rawDelay, VISIBLE_MIN_INTERVAL_MS);
			const id = ++nextSyntheticId;
			const task = {
				id,
				fn,
				args,
				interval: rawDelay,
				dueAt: nowMs() + effectiveDelay,
				isInterval: true,
				version: 1
			};
			tasks.set(id, task);
			pushTaskDeadline(task);
			schedulePump();
			return id;
		}
		function patchedClearTimer(id) {
			if (tasks.delete(id)) {
				if (tasks.size === 0) {
					deadlineHeap.length = 0;
					clearWakeSchedule();
					clearRafSchedule();
				}
				return;
			}
			origClearTimeout(id);
			origClearInterval(id);
		}
		const onVisibilityChange = () => {
			if (!isHidden()) {
				hiddenSinceMs = 0;
				bgShortCount = 0;
				if (tasks.size === 0) return;
				clearRafSchedule();
				clearWakeSchedule();
				const now = nowMs();
				for (const task of tasks.values()) if (task.isInterval) {
					const visibleMin = Math.max(task.interval, VISIBLE_MIN_INTERVAL_MS);
					if (task.dueAt > now + visibleMin) {
						task.dueAt = now + visibleMin;
						task.version++;
						pushTaskDeadline(task);
					}
				}
				schedulePump();
			} else {
				hiddenSinceMs = nowMs();
				bgShortCount = 0;
				if (tasks.size === 0) return;
				clearRafSchedule();
				schedulePump();
			}
		};
		const onPageLeave = () => {
			if (tasks.size === 0) return;
			const horizon = nowMs() + PAGEHIDE_FLUSH_HORIZON_MS;
			const toFlush = [];
			for (const task of tasks.values()) if (!task.isInterval && task.dueAt <= horizon) toFlush.push(task);
			for (let i = 0; i < toFlush.length; i++) {
				const task = toFlush[i];
				if (!tasks.has(task.id)) continue;
				tasks.delete(task.id);
				try {
					invokeTimerCallback(targetWin, task.fn, task.args);
				} catch {}
			}
		};
		if (targetWin.document && typeof targetWin.document.addEventListener === "function") targetWin.document.addEventListener("visibilitychange", onVisibilityChange, { passive: true });
		if (typeof targetWin.addEventListener === "function") {
			targetWin.addEventListener("pagehide", onPageLeave, { passive: true });
			targetWin.addEventListener("beforeunload", onPageLeave, { passive: true });
		}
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
				deadlineHeap.length = 0;
				dueList.length = 0;
				if (targetWin.document && typeof targetWin.document.removeEventListener === "function") targetWin.document.removeEventListener("visibilitychange", onVisibilityChange);
				if (typeof targetWin.removeEventListener === "function") {
					targetWin.removeEventListener("pagehide", onPageLeave);
					targetWin.removeEventListener("beforeunload", onPageLeave);
				}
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
	var render_lite_default = "/* ---------------------------------------------------------------------------\n * Render & Memory Lightweighting Styles (scoped to html.ytfc-render-lite)\n * Follows Modern Web Guidance: content-visibility + contain-intrinsic-size\n * with @supports fallbacks, never applied to above-the-fold player elements.\n * --------------------------------------------------------------------------- */\n\n/* 1. Disable Ambient Mode / Cinematics GPU canvas completely */\nhtml.ytfc-render-lite #cinematics,\nhtml.ytfc-render-lite #cinematics-container,\nhtml.ytfc-render-lite canvas.ytp-cinematics-canvas {\n  display: none !important;\n  visibility: hidden !important;\n  pointer-events: none !important;\n}\n@supports (content-visibility: hidden) {\n  html.ytfc-render-lite #cinematics,\n  html.ytfc-render-lite #cinematics-container {\n    content-visibility: hidden !important;\n  }\n}\n\n/* 2. Stop live viewer/like rolling-number animation churn */\nhtml.ytfc-render-lite yt-animated-rolling-number,\nhtml.ytfc-render-lite yt-animated-rolling-number *,\nhtml.ytfc-render-lite yt-animated-rolling-character,\nhtml.ytfc-render-lite yt-animated-rolling-character * {\n  animation: none !important;\n  transition: none !important;\n  will-change: auto !important;\n}\n\n/* 3. Defer rendering & isolate layout for below-the-fold heavy sections */\nhtml.ytfc-render-lite #comments ytd-comment-thread-renderer,\nhtml.ytfc-render-lite #related ytd-compact-video-renderer,\nhtml.ytfc-render-lite #related yt-lockup-view-model,\nhtml.ytfc-render-lite ytd-rich-grid-renderer ytd-rich-item-renderer {\n  content-visibility: auto;\n  contain-intrinsic-size: auto none auto 110px;\n}\n\nhtml.ytfc-render-lite ytd-comments#comments {\n  content-visibility: auto;\n  contain-intrinsic-size: auto none auto 600px;\n}\n\nhtml.ytfc-render-lite ytd-merch-shelf-renderer,\nhtml.ytfc-render-lite ytd-reel-shelf-renderer {\n  content-visibility: auto;\n  contain-intrinsic-size: auto none auto 280px;\n}\n\n@supports not (content-visibility: auto) {\n  html.ytfc-render-lite #comments ytd-comment-thread-renderer,\n  html.ytfc-render-lite #related ytd-compact-video-renderer,\n  html.ytfc-render-lite #related yt-lockup-view-model,\n  html.ytfc-render-lite ytd-rich-grid-renderer ytd-rich-item-renderer,\n  html.ytfc-render-lite ytd-comments#comments,\n  html.ytfc-render-lite ytd-merch-shelf-renderer,\n  html.ytfc-render-lite ytd-reel-shelf-renderer {\n    contain: layout style paint;\n  }\n}\n\n/* 4. Reduce GPU layer / repaint waste in Live Chat chrome & fallback native list */\nhtml.ytfc-hide-ticker yt-live-chat-ticker-renderer {\n  display: none !important;\n}\n@supports (content-visibility: hidden) {\n  html.ytfc-hide-ticker yt-live-chat-ticker-renderer {\n    content-visibility: hidden !important;\n  }\n}\n\nhtml.ytfc-render-lite yt-live-chat-ticker-renderer yt-live-chat-ticker-paid-message-item-renderer,\nhtml.ytfc-render-lite yt-live-chat-ticker-renderer yt-live-chat-ticker-sponsor-item-renderer {\n  contain: layout style paint;\n  will-change: auto !important;\n}\n\nhtml.ytfc-render-lite yt-live-chat-item-list-renderer #items > * {\n  contain: layout style;\n  will-change: auto !important;\n}\n\n/* 5. Remove expensive animated thumbnail hover preview overlays, floating reaction bursts & backdrop blur */\nhtml.ytfc-render-lite ytd-moving-thumbnail-renderer,\nhtml.ytfc-render-lite .ytp-ce-element-shadow,\nhtml.ytfc-render-lite yt-reaction-control-panel-overlay-view-model,\nhtml.ytfc-render-lite #reaction-control-panel-overlay {\n  display: none !important;\n}\n\nhtml.ytfc-render-lite .yt-spec-touch-feedback-shape__fill,\nhtml.ytfc-render-lite tp-yt-paper-ripple,\nhtml.ytfc-render-lite ytd-thumbnail-overlay-loading-preview-renderer {\n  transition: none !important;\n  animation: none !important;\n}\n\nhtml.ytfc-render-lite ytd-masthead #background,\nhtml.ytfc-render-lite .ytp-popup,\nhtml.ytfc-render-lite .ytp-bezel {\n  backdrop-filter: none !important;\n  -webkit-backdrop-filter: none !important;\n}\n\n/* 6. Background Tab Super-Saver: freeze all non-essential CSS animations while hidden */\nhtml.ytfc-render-lite.ytfc-tab-hidden *,\nhtml.ytfc-render-lite.ytfc-tab-hidden *::before,\nhtml.ytfc-render-lite.ytfc-tab-hidden *::after {\n  animation-play-state: paused !important;\n  transition: none !important;\n}\n";
	// src/optimizer/engine-tamer.js
	var RENDER_LITE_STYLE_ID = "ytfc-render-lite-styles";
	var RENDER_LITE_CLASS = "ytfc-render-lite";
	var HIDE_TICKER_CLASS = "ytfc-hide-ticker";
	var TAB_HIDDEN_CLASS = "ytfc-tab-hidden";
	var MEMORY_SWEEP_INTERVAL_MS = 6e4;
	var MAX_TICKER_ITEMS = 12;
	var PREVIEW_VIDEO_SELECTOR = "ytd-video-preview video, #inline-preview-player video";
	var cinematicsCanvasCache = typeof WeakMap === "function" ? /* @__PURE__ */ new WeakMap() : null;
	function isCinematicsCanvas(canvas) {
		if (!canvas || typeof canvas !== "object") return false;
		if (cinematicsCanvasCache) {
			const cached = cinematicsCanvasCache.get(canvas);
			if (cached !== void 0) return cached;
		}
		let matched = false;
		try {
			if (canvas.classList && canvas.classList.contains("ytp-cinematics-canvas")) matched = true;
			else if (typeof canvas.closest === "function" && canvas.closest("#cinematics, #cinematics-container")) matched = true;
		} catch {}
		if (cinematicsCanvasCache && (matched || canvas.isConnected !== false)) cinematicsCanvasCache.set(canvas, matched);
		return matched;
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
		const isLiveChatFrame = Boolean(targetWin.location && typeof targetWin.location.pathname === "string" && targetWin.location.pathname.startsWith("/live_chat"));
		const processedImgs = typeof WeakSet === "function" ? /* @__PURE__ */ new WeakSet() : null;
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
			if (!isLiveChatFrame || !isTickerDisabled || !doc.body) return;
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
		function optimizeImagesInContainer(container) {
			if (!container || typeof container.getElementsByTagName !== "function") return;
			const imgs = container.getElementsByTagName("img");
			for (let i = 0; i < imgs.length; i++) {
				const img = imgs[i];
				if (processedImgs && processedImgs.has(img)) continue;
				img.decoding = "async";
				if (!img.getAttribute("loading")) img.setAttribute("loading", "lazy");
				if (processedImgs) processedImgs.add(img);
			}
		}
		function runMemorySweep() {
			if (!isEnabled || !doc.body) return;
			try {
				if (!isLiveChatFrame && typeof doc.getElementById === "function") {
					optimizeImagesInContainer(doc.getElementById("related"));
					optimizeImagesInContainer(doc.getElementById("comments"));
				}
				if (isLiveChatFrame) {
					const tickerItems = doc.querySelector("yt-live-chat-ticker-renderer #items");
					if (tickerItems) {
						if (isTickerDisabled) {
							if (tickerItems.children.length > 0) tickerItems.textContent = "";
						} else if (tickerItems.children.length > MAX_TICKER_ITEMS) while (tickerItems.children.length > MAX_TICKER_ITEMS) tickerItems.lastElementChild?.remove();
					}
				}
			} catch {}
		}
		function onPreviewPlay(event) {
			const video = event.target;
			if (!isEnabled || !isWatchPagePath(targetWin.location?.pathname || "") || video?.tagName !== "VIDEO" || video.paused || !video.matches(PREVIEW_VIDEO_SELECTOR) || video.closest("#movie_player") || video === doc.pictureInPictureElement) return;
			video.pause();
		}
		function releasePreviewVideos() {
			if (!isEnabled || !doc.body || isLiveChatFrame) return;
			try {
				const previews = doc.querySelectorAll(PREVIEW_VIDEO_SELECTOR);
				for (let i = 0; i < previews.length; i++) {
					const v = previews[i];
					if (v.closest("#movie_player") || v === doc.pictureInPictureElement) continue;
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
		if (!isLiveChatFrame) doc.addEventListener("play", onPreviewPlay, true);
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
				if (isEnabled === Boolean(next)) return;
				isEnabled = Boolean(next);
				ensureStyleInjected();
				syncRootClasses();
				syncSweepTimer();
				if (isEnabled) runMemorySweep();
			},
			setDisableTicker(next) {
				if (isTickerDisabled === Boolean(next)) return;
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
				doc.removeEventListener("play", onPreviewPlay, true);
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
		const onPageHide = () => {
			clearHideTimer();
			releaseIdleDatabases(false);
		};
		const onFreeze = () => {
			clearHideTimer();
			releaseIdleDatabases(true);
		};
		if (targetWin.document && typeof targetWin.document.addEventListener === "function") {
			targetWin.document.addEventListener("visibilitychange", onVisibilityChange, { passive: true });
			targetWin.document.addEventListener("freeze", onFreeze, { passive: true });
		}
		if (typeof targetWin.addEventListener === "function") targetWin.addEventListener("pagehide", onPageHide, { passive: true });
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
					targetWin.document.removeEventListener("freeze", onFreeze);
				}
				if (typeof targetWin.removeEventListener === "function") targetWin.removeEventListener("pagehide", onPageHide);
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
		const cpuTamer = isLiveChatFrame ? installCpuTamer(pageWin, { enabled: initialSettings.optCpuTamer }) : null;
		const resourceLocks = isLiveChatFrame ? installResourceLocksUnholder(pageWin, { enabled: initialSettings.optResourceLocks }) : null;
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
			cpuTamer?.setEnabled(s.optCpuTamer);
			resourceLocks?.setEnabled(s.optResourceLocks);
			renderLite.setEnabled(s.optRenderLite);
			renderLite.setDisableTicker(s.optDisableTicker);
			if (chatInterceptor) {
				chatInterceptor.setEnabled(s.optVirtualChat);
				chatInterceptor.setStripTicker(s.optDisableTicker);
			}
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
	var cachedRawCookie = "";
	var cachedCookieMap = null;
	function readCookie(name) {
		try {
			const raw = typeof document !== "undefined" ? document.cookie : "";
			if (!raw) return "";
			if (raw !== cachedRawCookie || !cachedCookieMap) {
				cachedRawCookie = raw;
				cachedCookieMap = /* @__PURE__ */ new Map();
				const parts = raw.split(";");
				for (let i = 0; i < parts.length; i++) {
					const part = parts[i].trim();
					const eq = part.indexOf("=");
					if (eq > 0) cachedCookieMap.set(part.slice(0, eq), part.slice(eq + 1));
				}
			}
			return cachedCookieMap.get(name) || "";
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
		const seenIds = createGenerationalSet(1e4);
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
		let cachedWebContext = null;
		let initialContinuation = "";
		let nextContinuation = "";
		let seekContinuation = "";
		let isFirstLivePoll = true;
		const liveCadence = createLivePollCadence();
		let pausedAtPerf = 0;
		let consecutiveErrors = 0;
		let replayQueue = [];
		let replayCursor = 0;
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
			return seenIds.remember(id);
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
			if (cachedWebContext && cachedWebContext.client.clientVersion === clientVersion) return cachedWebContext;
			const client = {
				clientName: "WEB",
				clientVersion,
				hl: hl || document.documentElement?.lang || navigator.language || "ja",
				gl: gl || "JP"
			};
			if (visitorData) client.visitorData = visitorData;
			cachedWebContext = { client };
			return cachedWebContext;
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
			liveCadence.reset();
			pausedAtPerf = 0;
			consecutiveErrors = 0;
			seenIds.clear();
			replayQueue = [];
			replayCursor = 0;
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
					liveCadence.reset();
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
				const normalDelayMs = contInfo.isInvalidation ? clamp(contInfo.timeoutMs, 1e3, 3500) : clamp(contInfo.timeoutMs, 1e3, 6e3);
				let pollDelayMs = normalDelayMs;
				if (isFirstLivePoll || document.hidden || !isIngestionActive()) liveCadence.reset();
				else pollDelayMs = liveCadence.getPollMs(contRoot.continuations, freshItems.length) ?? normalDelayMs;
				if (isFirstLivePoll) isFirstLivePoll = false;
				else if (freshItems.length > 0 && isIngestionActive()) dispatchLiveItemsSmoothly(freshItems, pollDelayMs, gen);
				if (contInfo.next) {
					nextContinuation = contInfo.next;
					scheduleLivePoll(pollDelayMs, gen);
				} else scheduleRebootstrap(15e3, gen);
			} catch (err) {
				if (err?.name === "AbortError" || !running || gen !== generation) return;
				activeAbortController = null;
				liveCadence.reset();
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
				liveCadence.reset();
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
					replayCursor = 0;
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
				if (replayQueue.length - replayCursor > 1) {
					if (replayCursor > 0) {
						replayQueue = replayQueue.slice(replayCursor);
						replayCursor = 0;
					}
					replayQueue.sort((a, b) => a.offsetMs - b.offsetMs);
				}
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
			while (replayCursor < replayQueue.length) {
				const entry = replayQueue[replayCursor];
				if (entry.offsetMs < nowMs - 2500) {
					replayCursor++;
					continue;
				}
				if (entry.offsetMs <= nowMs + 320) {
					const msg = Object.assign({}, entry.msg, { delayMs: clamp(Math.round(entry.offsetMs - nowMs), 0, 600) });
					due.push(msg);
					replayCursor++;
				} else break;
			}
			if (replayCursor >= replayQueue.length) {
				replayQueue = [];
				replayCursor = 0;
			} else if (replayCursor > 256) {
				replayQueue = replayQueue.slice(replayCursor);
				replayCursor = 0;
			}
			if (due.length > 0) enqueueOnNextFrame(due, gen);
			const remainingCount = replayQueue.length - replayCursor;
			if (!replayEnded && !replayFetching && !pollTimerId && nextContinuation && remainingCount < 30 && replayFetchedUntilMs < nowMs + 18e3) {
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
				replayCursor = 0;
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
			replayCursor = 0;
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
					liveCadence.reset();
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
					liveCadence.reset();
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
				liveCadence.reset();
				bootstrapChat(currentVideoId, gen);
			} else pollLiveChat(gen);
		}
		function handleSeek(phase) {
			if (phase === "seeking") {
				clearSliceTimers();
				if (mode === "replay") {
					replayQueue = [];
					replayCursor = 0;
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
	// src/styles/inject.js
	var COMBINED_CSS = `.ytfc-no-hover-dimming #movie_player .ytp-gradient-top,
.ytfc-no-hover-dimming #movie_player .ytp-gradient-bottom {
  display: none !important;
}

/* The embed's top gradient can contain the title itself. */
.ytfc-no-hover-dimming .player-controls-background,
.ytfc-no-hover-dimming .ytPfpControlsGradientTop,
.ytfc-no-hover-dimming .ytmCuedOverlayGradient {
  background-image: none !important;
}

.ytfc-controls-idle #player-controls,
.ytfc-controls-idle
  #movie_player
  :is(.ytp-chrome-top, .ytp-chrome-bottom, .ytp-gradient-top, .ytp-gradient-bottom) {
  opacity: 0 !important;
  pointer-events: none !important;
}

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
  display: flex;
  gap: 4px;
  padding: 6px 10px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(255, 255, 255, 0.03);
  flex-shrink: 0;
}
.ytfc-tab-btn {
  flex: 1 1 auto;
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
.ytfc-tab-btn[hidden] {
  display: none !important;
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
.ytfc-number-field {
  display: flex;
  align-items: center;
  gap: 6px;
}
.ytfc-number-input {
  width: 96px;
  font-variant-numeric: tabular-nums;
}
.ytfc-number-unit {
  font-size: 12px;
  color: #ddd;
  flex-shrink: 0;
}
.ytfc-number-hint {
  margin-inline-start: auto;
  font-size: 10.5px;
  color: rgba(255, 255, 255, 0.55);
  font-variant-numeric: tabular-nums;
}

/* Segmented Control (Auto Scaling vs Fixed px / Width Presets) */
.ytfc-segmented {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  background: rgba(255, 255, 255, 0.08);
  padding: 3px;
  border-radius: 5px;
}
.ytfc-segmented.ytfc-segmented-3 {
  grid-template-columns: repeat(3, 1fr);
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
\n/* ---------------------------------------------------------------------------
 * Theater Mode Auto-Hide Masthead & Expanded Player / Chat Layout
 * Scoped strictly to html.ytfc-theater-active (only active on YouTube watch
 * pages in theater mode while not fullscreen and setting is enabled).
 * --------------------------------------------------------------------------- */

/* 1. Zero out YouTube's hidden-masthead offset token on ytd-app so fixed side chat
      and engagement panels move flush to top: 0 while keeping #masthead-container 56px tall */
html.ytfc-theater-active ytd-app {
  --ytd-masthead-height-accounting-for-hidden: 0px !important;
}

/* 2. Remove top masthead margin from page-manager so player starts flush at viewport top */
html.ytfc-theater-active ytd-page-manager#page-manager,
html.ytfc-theater-active #page-manager.ytd-app {
  margin-top: 0 !important;
  padding-top: 0 !important;
}

/* 3. Slide masthead off-screen without visibility:hidden so '/' search shortcut still focuses */
html.ytfc-theater-active #masthead-container.ytd-app {
  top: 0 !important;
  transform: translateY(-100%) !important;
  opacity: 0 !important;
  pointer-events: none !important;
  transition:
    transform 0.18s cubic-bezier(0.2, 0, 0, 1),
    opacity 0.14s ease !important;
}

/* Reveal masthead as an overlay (zero layout shift) on top-edge hover or focus-within */
html.ytfc-theater-active.ytfc-theater-header-open #masthead-container.ytd-app,
html.ytfc-theater-active #masthead-container.ytd-app:focus-within {
  transform: translateY(0) !important;
  opacity: 1 !important;
  pointer-events: auto !important;
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.38);
}

/* Keep revealed masthead in light theme when YouTube itself is in light mode */
html.ytfc-theater-active:not([dark]) ytd-masthead:not([page-dark-theme]) #background.ytd-masthead {
  background: var(--yt-spec-base-background, #ffffff) !important;
}

/* 4. Thin invisible hover sensor along the top viewport edge (works even above chat iframe) */
#ytfc-theater-header-trigger {
  position: fixed;
  inset-block-start: 0;
  inset-inline: 0;
  height: 8px;
  z-index: 2021;
  background: transparent;
  pointer-events: none;
  display: none;
}

html.ytfc-theater-active #ytfc-theater-header-trigger {
  display: block;
  pointer-events: auto;
}

html.ytfc-theater-active.ytfc-theater-header-open #ytfc-theater-header-trigger {
  pointer-events: none;
}

/* 5. Zero out masthead height tokens inside watch layout only (never touching #masthead-container) */
html.ytfc-theater-active :is(ytd-watch-flexy, ytd-watch-grid)[theater]:not([fullscreen]) {
  --ytd-masthead-height: 0px !important;
  --ytd-masthead-height-absolute: 0px !important;
  --ytd-masthead-height-accounting-for-hidden: 0px !important;
  --ytd-toolbar-height: 0px !important;
  --ytd-watch-flexy-masthead-height: 0px !important;
}

/* 6. Expand theater player max-height up to full viewport height */
html.ytfc-theater-active
  :is(ytd-watch-flexy, ytd-watch-grid):is([theater], [full-bleed-player]):not([fullscreen])
  :is(
    #full-bleed-container,
    #player-full-bleed-container,
    #player-wide-container,
    #player-theater-container
  ) {
  max-height: 100vh !important;
  max-height: 100dvh !important;
}

/* 7. When side chat / panels are fixed beside the theater player ([fixed-panels]),
      size #full-bleed-container to the exact 16:9 height of the remaining player width
      (clamped to 100dvh) so the video starts flush at y=0 with no top letterbox gap */
html.ytfc-theater-active
  :is(ytd-watch-flexy, ytd-watch-grid)[theater][fixed-panels]:not([fullscreen])
  #full-bleed-container {
  height: calc(
    (
        100vw - var(--ytd-watch-flexy-scrollbar-width, 0px) -
          var(--ytd-watch-flexy-sidebar-width, 402px)
      ) *
      9 / 16
  ) !important;
  min-height: 0 !important;
  max-height: 100vh !important;
  max-height: 100dvh !important;
}

/* 8. Move fixed side live chat (#columns > #chat-container > #chat) flush to top: 0
      and stretch it to full viewport height (100dvh) */
html.ytfc-theater-active
  :is(ytd-watch-flexy, ytd-watch-grid)[theater][fixed-panels]:not([fullscreen])
  :is(#chat.ytd-watch-flexy, ytd-live-chat-frame#chat):not([collapsed]):not([hidden]) {
  top: 0 !important;
  bottom: 0 !important;
  height: 100vh !important;
  height: 100dvh !important;
  max-height: 100vh !important;
  max-height: 100dvh !important;
}

@media (prefers-reduced-motion: reduce) {
  html.ytfc-theater-active #masthead-container.ytd-app,
  html.ytfc-theater-active
    :is(ytd-watch-flexy, ytd-watch-grid)[theater][fixed-panels]:not([fullscreen])
    :is(#chat.ytd-watch-flexy, ytd-live-chat-frame#chat) {
    transition: none !important;
  }
}

/* 9. Custom live chat panel width (independent of theater header auto-hide; works in both
      theater fixed-panels and 2-column watch mode while chat is expanded) */
html.ytfc-chat-width-custom
  :is(ytd-watch-flexy, ytd-watch-grid):not([fullscreen]):is(
    [fixed-panels],
    [is-two-columns_]
  )[live-chat-present-and-expanded] {
  --ytd-watch-flexy-sidebar-width: clamp(220px, var(--ytfc-chat-width, 402px), 60vw) !important;
  --ytd-watch-flexy-sidebar-min-width: min(
    320px,
    clamp(220px, var(--ytfc-chat-width, 402px), 60vw)
  ) !important;
}

html.ytfc-chat-width-custom
  :is(ytd-watch-flexy, ytd-watch-grid):not([fullscreen]):is([fixed-panels], [is-two-columns_]):has(
    ytd-live-chat-frame#chat:not([collapsed]):not([hidden])
  ) {
  --ytd-watch-flexy-sidebar-width: clamp(220px, var(--ytfc-chat-width, 402px), 60vw) !important;
  --ytd-watch-flexy-sidebar-min-width: min(
    320px,
    clamp(220px, var(--ytfc-chat-width, 402px), 60vw)
  ) !important;
}

html.ytfc-chat-width-custom
  :is(ytd-watch-flexy, ytd-watch-grid):not([fullscreen])
  ytd-live-chat-frame#chat:not([collapsed]):not([hidden]) {
  min-width: 0 !important;
}

/* 10. Hide page scrollbar on watch pages without disabling wheel/keyboard scrolling,
       and zero out YouTube's scrollbar-width token so player/chat reclaim the full width */
html.ytfc-hide-scrollbar,
html.ytfc-hide-scrollbar body {
  scrollbar-width: none !important;
}

html.ytfc-hide-scrollbar::-webkit-scrollbar,
html.ytfc-hide-scrollbar body::-webkit-scrollbar {
  display: none !important;
  width: 0 !important;
  height: 0 !important;
}

html.ytfc-hide-scrollbar :is(ytd-watch-flexy, ytd-watch-grid) {
  --ytd-watch-flexy-scrollbar-width: 0px !important;
}
`;
	function injectStyles() {
		if (document.getElementById("ytfc-styles")) return;
		const styleEl = document.createElement("style");
		styleEl.id = "ytfc-styles";
		styleEl.textContent = COMBINED_CSS;
		(document.head || document.documentElement).appendChild(styleEl);
	}
	// src/player/auto-like.js
	var DEFAULT_AUTO_LIKE_DELAY_MS = 2e3;
	var DEFAULT_AUTO_LIKE_MAX_WAIT_MS = 2e4;
	var WATCH_HOST_SELECTOR$1 = "ytd-watch-flexy, ytd-watch-grid";
	var WATCH_METADATA_SELECTOR = "ytd-watch-metadata, #above-the-fold, #info-contents, #meta-contents";
	var NOTIFICATION_TOGGLE_SELECTOR = [
		"ytd-subscription-notification-toggle-button-renderer-next",
		"yt-subscription-notification-toggle-button-view-model",
		"ytd-subscription-notification-toggle-button-renderer",
		"#notification-preference-button"
	].join(", ");
	var SUBSCRIBE_CONTAINER_SELECTOR = [
		"#owner ytd-subscribe-button-renderer",
		"#owner yt-subscribe-button-view-model",
		"#owner #subscribe-button",
		"ytd-video-owner-renderer ytd-subscribe-button-renderer",
		"ytd-video-owner-renderer yt-subscribe-button-view-model",
		"ytd-video-owner-renderer #subscribe-button",
		"#top-row ytd-subscribe-button-renderer",
		"#top-row yt-subscribe-button-view-model",
		"#top-row #subscribe-button",
		"ytd-subscribe-button-renderer",
		"yt-subscribe-button-view-model",
		"#subscribe-button"
	].join(", ");
	var SUBSCRIBED_TEXT_RE = /^(?:登録済み|subscribed|abonné|abonniert|suscrito|inscrito|구독중|已订阅|已訂閱|подписка оформлена)$/i;
	var SUBSCRIBED_ARIA_RE = /(?:登録を解除|登録解除|登録済み|通知設定|通知です|すべての通知|通知なし|unsubscribe|notification setting|notifications)/i;
	var UNSUBSCRIBED_TEXT_RE = /^(?:チャンネル登録|subscribe|s'abonner|abonnieren|suscribirse|inscrever-se|구독|订阅|訂閱|подписаться)$/i;
	var UNSUBSCRIBED_ARIA_RE = /(?:チャンネル登録|subscribe to\b)/i;
	function isSingleElementHidden(node, win) {
		if (!node) return true;
		if (node.hidden === true || node.hasAttribute?.("hidden")) return true;
		if (node.getAttribute?.("aria-hidden") === "true") return true;
		if (node.style && (node.style.display === "none" || node.style.visibility === "hidden")) return true;
		if (win && typeof win.getComputedStyle === "function") try {
			const cs = win.getComputedStyle(node);
			if (cs && (cs.display === "none" || cs.visibility === "hidden")) return true;
		} catch {}
		return false;
	}
	function isHiddenWithin(node, stopAt, win) {
		let cursor = node;
		while (cursor) {
			if (isSingleElementHidden(cursor, win)) return true;
			if (cursor === stopAt) break;
			cursor = cursor.parentElement || null;
		}
		return false;
	}
	function getNormalizedText(node) {
		if (!node || typeof node.textContent !== "string") return "";
		return node.textContent.replace(/\s+/g, " ").trim();
	}
	function readSubscribedFlagFromNodeData(node) {
		if (!node) return null;
		const targets = node.wrappedJSObject ? [node.wrappedJSObject, node] : [node];
		for (let i = 0; i < targets.length; i++) {
			const target = targets[i];
			if (!target || typeof target !== "object") continue;
			try {
				const candidates = [
					target.data?.subscribed,
					target.__data?.data?.subscribed,
					target.data?.isSubscribed,
					target.__data?.data?.isSubscribed,
					target.data?.subscribeButtonViewModel?.isSubscribed
				];
				for (let j = 0; j < candidates.length; j++) if (typeof candidates[j] === "boolean") return candidates[j];
			} catch {}
		}
		return null;
	}
	/**
	* Finds the active visible watch host (`ytd-watch-flexy` or `ytd-watch-grid`).
	* If `expectedVideoId` is provided and the host exposes a `video-id` attribute,
	* returns `null` when it does not match (stale SPA DOM).
	*/
	function findActiveWatchRoot(doc = document, expectedVideoId = "", win = null) {
		if (!doc || typeof doc.querySelectorAll !== "function") return null;
		const hosts = Array.from(doc.querySelectorAll(WATCH_HOST_SELECTOR$1));
		if (hosts.length === 0) return null;
		const visibleHosts = hosts.filter((h) => !isSingleElementHidden(h, win));
		if (visibleHosts.length === 0) return null;
		if (expectedVideoId) {
			const matched = visibleHosts.find((h) => h.getAttribute?.("video-id") === expectedVideoId);
			if (matched) return matched;
			if (visibleHosts.some((h) => Boolean(h.getAttribute?.("video-id")))) return null;
		}
		return visibleHosts[0];
	}
	/**
	* Finds the visible metadata container for the active video, verifying its
	* `video-id` attribute matches `expectedVideoId` when present.
	*/
	function findWatchMetadataRoot(doc = document, expectedVideoId = "", win = null) {
		if (!doc) return null;
		const watchRoot = findActiveWatchRoot(doc, expectedVideoId, win);
		const searchScope = watchRoot || (typeof doc.querySelectorAll === "function" ? doc : null);
		if (!searchScope || typeof searchScope.querySelectorAll !== "function") return null;
		const metaEls = Array.from(searchScope.querySelectorAll("ytd-watch-metadata")).filter((m) => !isHiddenWithin(m, watchRoot, win));
		if (metaEls.length > 0) {
			if (expectedVideoId) {
				const exact = metaEls.find((m) => m.getAttribute?.("video-id") === expectedVideoId);
				if (exact) return exact;
				if (metaEls.some((m) => m.hasAttribute?.("video-id"))) return null;
			}
			return metaEls[0];
		}
		const fallbacks = Array.from(searchScope.querySelectorAll(WATCH_METADATA_SELECTOR)).filter((m) => !isHiddenWithin(m, watchRoot, win));
		if (fallbacks.length > 0) return fallbacks[0];
		return watchRoot || null;
	}
	function findSubscribeContainer(metadataRoot, win) {
		if (!metadataRoot || typeof metadataRoot.querySelectorAll !== "function") return null;
		const candidates = Array.from(metadataRoot.querySelectorAll(SUBSCRIBE_CONTAINER_SELECTOR));
		for (let i = 0; i < candidates.length; i++) {
			const el = candidates[i];
			if (!isHiddenWithin(el, metadataRoot, win)) return el;
		}
		return null;
	}
	/**
	* Determines whether the channel owning the active video is subscribed.
	* Returns `'subscribed' | 'unsubscribed' | 'unknown'`.
	*/
	function getChannelSubscriptionState(metadataRoot, win = null) {
		if (!metadataRoot) return "unknown";
		const subContainer = findSubscribeContainer(metadataRoot, win);
		if (!subContainer) return "unknown";
		if (typeof subContainer.querySelectorAll === "function") {
			const notifHosts = Array.from(subContainer.querySelectorAll(NOTIFICATION_TOGGLE_SELECTOR));
			for (let i = 0; i < notifHosts.length; i++) {
				const host = notifHosts[i];
				if (isHiddenWithin(host, subContainer, win)) continue;
				const btn = host.tagName === "BUTTON" ? host : host.querySelector?.("button");
				if (btn && !isHiddenWithin(btn, subContainer, win)) return "subscribed";
			}
		}
		const visibleButtons = (typeof subContainer.querySelectorAll === "function" ? Array.from(subContainer.querySelectorAll("button")) : []).filter((b) => !isHiddenWithin(b, subContainer, win));
		let seesExplicitUnsubscribedButton = false;
		let seesExplicitSubscribedButton = false;
		for (let i = 0; i < visibleButtons.length; i++) {
			const btn = visibleButtons[i];
			const text = getNormalizedText(btn);
			const aria = (btn.getAttribute?.("aria-label") || "").trim();
			if (text && SUBSCRIBED_TEXT_RE.test(text) || aria && SUBSCRIBED_ARIA_RE.test(aria)) {
				seesExplicitSubscribedButton = true;
				break;
			}
			if (text && UNSUBSCRIBED_TEXT_RE.test(text) || aria && UNSUBSCRIBED_ARIA_RE.test(aria) && !SUBSCRIBED_ARIA_RE.test(aria)) seesExplicitUnsubscribedButton = true;
		}
		if (seesExplicitSubscribedButton) return "subscribed";
		const renderer = subContainer.tagName === "YTD-SUBSCRIBE-BUTTON-RENDERER" ? subContainer : subContainer.querySelector?.("ytd-subscribe-button-renderer") || null;
		if (Boolean(renderer?.hasAttribute?.("subscribed") || subContainer.hasAttribute?.("subscribed") || subContainer.querySelector?.("tp-yt-paper-button[subscribed], paper-button[subscribed]")) && !seesExplicitUnsubscribedButton) return "subscribed";
		if (seesExplicitUnsubscribedButton) return "unsubscribed";
		const viewModel = subContainer.tagName === "YT-SUBSCRIBE-BUTTON-VIEW-MODEL" ? subContainer : subContainer.querySelector?.("yt-subscribe-button-view-model") || null;
		const dataFlag = readSubscribedFlagFromNodeData(renderer) ?? readSubscribedFlagFromNodeData(viewModel) ?? readSubscribedFlagFromNodeData(subContainer);
		if (dataFlag === true) return "subscribed";
		if (dataFlag === false) return "unsubscribed";
		return "unknown";
	}
	function findFirstVisibleButton(scope, selector, root, win) {
		if (!scope || typeof scope.querySelectorAll !== "function") return null;
		const nodes = Array.from(scope.querySelectorAll(selector));
		for (let i = 0; i < nodes.length; i++) {
			const btn = nodes[i];
			if (!isHiddenWithin(btn, root, win)) return btn;
		}
		return null;
	}
	/**
	* Finds the Like and Dislike `<button>` elements scoped strictly to the active
	* video's metadata/actions bar (never matching comment like buttons).
	*/
	function findLikeDislikeButtons(metadataRoot, win = null) {
		if (!metadataRoot || typeof metadataRoot.querySelectorAll !== "function") return {
			likeBtn: null,
			dislikeBtn: null
		};
		const vmLike = findFirstVisibleButton(metadataRoot, "segmented-like-dislike-button-view-model like-button-view-model button[aria-pressed], like-button-view-model button[aria-pressed], like-button-view-model button", metadataRoot, win);
		const vmDislike = findFirstVisibleButton(metadataRoot, "segmented-like-dislike-button-view-model dislike-button-view-model button[aria-pressed], dislike-button-view-model button[aria-pressed], dislike-button-view-model button", metadataRoot, win);
		if (vmLike) return {
			likeBtn: vmLike,
			dislikeBtn: vmDislike
		};
		const segLike = findFirstVisibleButton(metadataRoot, "#segmented-like-button button[aria-pressed], #segmented-like-button button", metadataRoot, win);
		const segDislike = findFirstVisibleButton(metadataRoot, "#segmented-dislike-button button[aria-pressed], #segmented-dislike-button button", metadataRoot, win);
		if (segLike) return {
			likeBtn: segLike,
			dislikeBtn: segDislike
		};
		const actionsBar = metadataRoot.querySelector?.("#top-level-buttons-computed") || metadataRoot.querySelector?.("ytd-menu-renderer") || null;
		if (actionsBar && typeof actionsBar.querySelectorAll === "function") {
			const toggleButtons = Array.from(actionsBar.querySelectorAll("ytd-toggle-button-renderer button[aria-pressed]")).filter((b) => !isHiddenWithin(b, metadataRoot, win));
			if (toggleButtons.length >= 1) return {
				likeBtn: toggleButtons[0] || null,
				dislikeBtn: toggleButtons[1] || null
			};
		}
		return {
			likeBtn: null,
			dislikeBtn: null
		};
	}
	/**
	* Reads the pressed state of a YouTube Like / Dislike button.
	* Returns `true`, `false`, or `null` if not yet initialized.
	*/
	function getButtonPressedState(button) {
		if (!button) return null;
		const ariaPressed = button.getAttribute?.("aria-pressed");
		if (ariaPressed === "true") return true;
		if (ariaPressed === "false") return false;
		return null;
	}
	function isButtonInteractive(button) {
		if (!button) return false;
		if (button.disabled === true || button.hasAttribute?.("disabled")) return false;
		if (button.getAttribute?.("aria-disabled") === "true") return false;
		return typeof button.click === "function";
	}
	function createAutoLikeController({ doc = document, win = window, isWatchPage = () => true, isEnabled = () => true, getVideoId = () => "", delayMs = DEFAULT_AUTO_LIKE_DELAY_MS, maxWaitMs = DEFAULT_AUTO_LIKE_MAX_WAIT_MS, retryIntervalMs = 500 } = {}) {
		const handledVideoIds = createGenerationalSet(500);
		let activeVideoId = "";
		let waitStartedAt = 0;
		let delayTimerId = null;
		let retryTimerId = null;
		let domObserver = null;
		let observedTarget = null;
		let evalScheduled = false;
		let isDestroyed = false;
		function cancelDelayTimer() {
			if (delayTimerId !== null) {
				clearTimeout(delayTimerId);
				delayTimerId = null;
			}
		}
		function cancelRetryTimer() {
			if (retryTimerId !== null) {
				clearTimeout(retryTimerId);
				retryTimerId = null;
			}
		}
		function disconnectObserver() {
			if (domObserver) {
				domObserver.disconnect();
				domObserver = null;
			}
			observedTarget = null;
			evalScheduled = false;
		}
		function stopWatching() {
			cancelDelayTimer();
			cancelRetryTimer();
			disconnectObserver();
			waitStartedAt = 0;
		}
		function resolveEffectiveVideoId() {
			const idFromGetter = String(getVideoId() || "").trim();
			if (idFromGetter) return idFromGetter;
			const watchRoot = findActiveWatchRoot(doc, "", win);
			const fromHost = watchRoot?.getAttribute?.("video-id") || "";
			if (fromHost) return fromHost.trim();
			return ((watchRoot?.querySelector?.("ytd-watch-metadata"))?.getAttribute?.("video-id") || "").trim();
		}
		function observeTarget(target) {
			if (!target || typeof MutationObserver !== "function") return;
			if (observedTarget === target && domObserver) return;
			disconnectObserver();
			observedTarget = target;
			domObserver = new MutationObserver(() => {
				if (isDestroyed || evalScheduled) return;
				evalScheduled = true;
				const run = () => {
					evalScheduled = false;
					if (!isDestroyed) evaluate();
				};
				if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
				else setTimeout(run, 0);
			});
			domObserver.observe(target, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: [
					"subscribed",
					"hidden",
					"aria-pressed",
					"video-id",
					"style"
				]
			});
		}
		function scheduleRetry() {
			if (retryTimerId !== null) return;
			if (!waitStartedAt) waitStartedAt = Date.now();
			if (Date.now() - waitStartedAt >= maxWaitMs) return;
			retryTimerId = setTimeout(() => {
				retryTimerId = null;
				if (!isDestroyed) evaluate();
			}, retryIntervalMs);
		}
		function attemptLikeNow(expectedVideoId) {
			if (isDestroyed) return false;
			if (!isEnabled() || !isWatchPage() || doc.hidden) return false;
			const currentVideoId = resolveEffectiveVideoId();
			if (!currentVideoId || currentVideoId !== expectedVideoId) return false;
			if (handledVideoIds.has(currentVideoId)) {
				stopWatching();
				return false;
			}
			const metadataRoot = findWatchMetadataRoot(doc, currentVideoId, win);
			if (!metadataRoot) return false;
			if (getChannelSubscriptionState(metadataRoot, win) !== "subscribed") return false;
			const { likeBtn, dislikeBtn } = findLikeDislikeButtons(metadataRoot, win);
			const likeState = getButtonPressedState(likeBtn);
			const dislikeState = getButtonPressedState(dislikeBtn);
			if (likeState === true || dislikeState === true) {
				handledVideoIds.add(currentVideoId);
				stopWatching();
				return false;
			}
			if (likeState !== false || !isButtonInteractive(likeBtn)) return false;
			likeBtn.click();
			handledVideoIds.add(currentVideoId);
			stopWatching();
			return true;
		}
		function evaluate() {
			if (isDestroyed) return;
			if (!isEnabled() || !isWatchPage()) {
				stopWatching();
				activeVideoId = "";
				return;
			}
			if (doc.hidden) {
				cancelDelayTimer();
				cancelRetryTimer();
				return;
			}
			const currentVideoId = resolveEffectiveVideoId();
			if (!currentVideoId) {
				cancelDelayTimer();
				scheduleRetry();
				return;
			}
			if (activeVideoId !== currentVideoId) {
				cancelDelayTimer();
				cancelRetryTimer();
				disconnectObserver();
				activeVideoId = currentVideoId;
				waitStartedAt = Date.now();
			}
			if (handledVideoIds.has(currentVideoId)) {
				stopWatching();
				return;
			}
			const metadataRoot = findWatchMetadataRoot(doc, currentVideoId, win);
			if (!metadataRoot) {
				cancelDelayTimer();
				const watchRoot = findActiveWatchRoot(doc, "", win);
				if (watchRoot) observeTarget(watchRoot);
				scheduleRetry();
				return;
			}
			const subState = getChannelSubscriptionState(metadataRoot, win);
			if (subState === "unsubscribed") {
				cancelDelayTimer();
				cancelRetryTimer();
				const subContainer = findSubscribeContainer(metadataRoot, win);
				if (subContainer) observeTarget(subContainer);
				else disconnectObserver();
				return;
			}
			if (subState === "unknown") {
				cancelDelayTimer();
				observeTarget(metadataRoot);
				scheduleRetry();
				return;
			}
			const { likeBtn, dislikeBtn } = findLikeDislikeButtons(metadataRoot, win);
			const likeState = getButtonPressedState(likeBtn);
			const dislikeState = getButtonPressedState(dislikeBtn);
			if (likeState === true || dislikeState === true) {
				handledVideoIds.add(currentVideoId);
				stopWatching();
				return;
			}
			if (likeState !== false || !isButtonInteractive(likeBtn)) {
				cancelDelayTimer();
				observeTarget(metadataRoot);
				scheduleRetry();
				return;
			}
			cancelRetryTimer();
			observeTarget(metadataRoot);
			if (delayTimerId === null) {
				const targetVideoId = currentVideoId;
				if (delayMs <= 0) attemptLikeNow(targetVideoId);
				else delayTimerId = setTimeout(() => {
					delayTimerId = null;
					if (!attemptLikeNow(targetVideoId) && !isDestroyed && !handledVideoIds.has(targetVideoId)) evaluate();
				}, delayMs);
			}
		}
		function sync() {
			if (isDestroyed) return;
			evaluate();
		}
		function stopForNavigation() {
			if (isDestroyed) return;
			stopWatching();
			activeVideoId = "";
		}
		function resetForNavigation() {
			if (isDestroyed) return;
			stopWatching();
			activeVideoId = "";
			evaluate();
		}
		function destroy() {
			isDestroyed = true;
			stopWatching();
			activeVideoId = "";
		}
		return {
			sync,
			stopForNavigation,
			resetForNavigation,
			destroy,
			hasHandledVideo: (videoId) => handledVideoIds.has(videoId),
			getActiveVideoId: () => activeVideoId
		};
	}
	// src/player/comment-builder.js
	var UNICODE_EMOJI_FAST_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]|\u20E3/u;
	var EMOJI_PRESENTATION_RE = /\p{Emoji_Presentation}/u;
	var EXTENDED_PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;
	var REGIONAL_FLAG_RE = /^[\u{1F1E6}-\u{1F1FF}]{2}$/u;
	var KEYCAP_RE = /^[#*0-9]\uFE0F?\u20E3$/u;
	var graphemeSegmenter = typeof Intl !== "undefined" && typeof Intl.Segmenter === "function" ? new Intl.Segmenter(void 0, { granularity: "grapheme" }) : null;
	var unicodeSplitCache = createGenerationalMap(1e4);
	function isUnicodeEmojiSegment(seg) {
		return EMOJI_PRESENTATION_RE.test(seg) || EXTENDED_PICTOGRAPHIC_RE.test(seg) && seg.includes("️") || REGIONAL_FLAG_RE.test(seg) || KEYCAP_RE.test(seg);
	}
	function getUnicodeSplitChunks(text) {
		const cached = unicodeSplitCache.get(text);
		if (cached !== void 0) return cached;
		const chunks = [];
		let buf = "";
		let bufIsEmoji = null;
		const pushChunk = () => {
			if (!buf) return;
			chunks.push({
				text: buf,
				isEmoji: bufIsEmoji
			});
			buf = "";
		};
		if (graphemeSegmenter) for (const part of graphemeSegmenter.segment(text)) {
			const seg = part.segment;
			const isEmoji = isUnicodeEmojiSegment(seg);
			if (bufIsEmoji !== null && isEmoji !== bufIsEmoji) pushChunk();
			bufIsEmoji = isEmoji;
			buf += seg;
		}
		else for (const seg of text) {
			const isEmoji = isUnicodeEmojiSegment(seg);
			if (bufIsEmoji !== null && isEmoji !== bufIsEmoji) pushChunk();
			bufIsEmoji = isEmoji;
			buf += seg;
		}
		pushChunk();
		unicodeSplitCache.set(text, chunks);
		return chunks;
	}
	function createSpan(className, text, metricsCache) {
		if (metricsCache && typeof metricsCache.acquireSpanNode === "function") return metricsCache.acquireSpanNode(className, text);
		const span = document.createElement("span");
		span.className = className;
		span.textContent = text;
		return span;
	}
	function createEmojiImg(className, src, alt, width, height, metricsCache) {
		if (metricsCache && typeof metricsCache.acquireEmojiImgNode === "function") return metricsCache.acquireEmojiImgNode(className, src, alt, width, height);
		const img = document.createElement("img");
		img.className = className;
		img.src = src;
		img.alt = alt || "";
		img.decoding = "async";
		img.height = height;
		img.width = width;
		return img;
	}
	function appendTextWithUnicodeEmojiSplit(parent, text, settings, metricsCache = null) {
		if (settings.standardEmojiOpacity === settings.opacity || !UNICODE_EMOJI_FAST_RE.test(text)) {
			parent.appendChild(createSpan("ytfc-text", text, metricsCache));
			return;
		}
		const chunks = getUnicodeSplitChunks(text);
		for (let i = 0; i < chunks.length; i++) {
			const chunk = chunks[i];
			parent.appendChild(createSpan(chunk.isEmoji ? "ytfc-std-emoji" : "ytfc-text", chunk.text, metricsCache));
		}
	}
	function buildCommentElement(msg, fontPx, settings, metricsCache) {
		if (msg.kind === "normal" && Array.isArray(msg.runs) && msg.runs.length === 1 && msg.runs[0].t === "text" && msg.runs[0].v && (settings.standardEmojiOpacity === settings.opacity || !UNICODE_EMOJI_FAST_RE.test(msg.runs[0].v))) return {
			el: metricsCache.acquirePlainTextNode(msg.runs[0].v),
			poolable: true,
			poolMode: "plain"
		};
		let className = "ytfc-comment";
		if (msg.kind === "superchat") className = "ytfc-comment ytfc-superchat";
		else if (msg.kind === "supersticker") className = "ytfc-comment ytfc-supersticker";
		else if (msg.kind === "membership") className = "ytfc-comment ytfc-membership";
		const canPoolRich = Boolean(metricsCache && typeof metricsCache.acquireRichNode === "function");
		const node = canPoolRich ? metricsCache.acquireRichNode(className) : Object.assign(document.createElement("div"), { className });
		if (msg.accentColor) node.style.setProperty("--ytfc-accent", msg.accentColor);
		if (msg.kind === "superchat" || msg.kind === "supersticker") {
			if (msg.amount) node.appendChild(createSpan("ytfc-badge-pill", msg.amount, metricsCache));
		} else if (msg.kind === "membership") {
			const badgeText = msg.badgeText ? `★ ${msg.badgeText}` : "★ メンバーシップ";
			node.appendChild(createSpan("ytfc-badge-pill", badgeText, metricsCache));
		}
		if (msg.kind === "supersticker" && msg.stickerUrl) {
			const entry = metricsCache.getEmojiEntry(msg.stickerUrl);
			const stH = Math.round(fontPx * 1.35);
			const stW = Math.round(stH * (entry && entry.status === "ready" ? entry.aspectRatio : 1));
			node.appendChild(createEmojiImg("ytfc-sticker", msg.stickerUrl, msg.amount || "Super Sticker", stW, stH, metricsCache));
		}
		if (Array.isArray(msg.runs)) {
			const emojiH = Math.round(fontPx * 1.18);
			for (let i = 0; i < msg.runs.length; i++) {
				const run = msg.runs[i];
				if (run.t === "text" && run.v) appendTextWithUnicodeEmojiSplit(node, run.v, settings, metricsCache);
				else if (run.t === "emoji" && run.src) {
					const entry = metricsCache.getEmojiEntry(run.src);
					const emojiW = Math.round(emojiH * (entry && entry.status === "ready" ? entry.aspectRatio : 1));
					node.appendChild(createEmojiImg(run.isCustom ? "ytfc-emoji ytfc-custom-emoji" : "ytfc-emoji", run.src, run.alt || "", emojiW, emojiH, metricsCache));
				}
			}
		}
		return {
			el: node,
			poolable: false,
			poolMode: canPoolRich ? "rich" : "none"
		};
	}
	// src/player/danmaku-engine.js
	var PREVIEW_CUSTOM_EMOJI_URI = "data:image/svg+xml;charset=utf-8," + encodeURIComponent("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 28 28\"><circle cx=\"14\" cy=\"14\" r=\"13\" fill=\"#ffca28\" stroke=\"#222\" stroke-width=\"1.5\"/><circle cx=\"9.5\" cy=\"11.5\" r=\"2\" fill=\"#222\"/><circle cx=\"18.5\" cy=\"11.5\" r=\"2\" fill=\"#222\"/><path d=\"M8.5 16.5c1.5 3 9.5 3 11 0\" fill=\"none\" stroke=\"#222\" stroke-width=\"2\" stroke-linecap=\"round\"/></svg>");
	function getVideoBounds(width, height, video) {
		if (!video?.videoWidth || !video.videoHeight) return {
			width,
			height
		};
		const scale = Math.min(width / video.videoWidth, height / video.videoHeight);
		return {
			width: Math.round(video.videoWidth * scale),
			height: Math.round(video.videoHeight * scale)
		};
	}
	function createDanmakuEngine({ getSettings, getPlayerEl, getVideoEl, getOverlayEl, ensurePlayerDimensions, getComputedFontSizePx, metricsCache }) {
		let timelineTimeMs = 0;
		let timelineAnchorPerf = 0;
		let timelineRate = 1;
		let timelinePaused = false;
		let suppressUntil = 0;
		const activeComments = /* @__PURE__ */ new Set();
		const activeSpecials = /* @__PURE__ */ new Set();
		let laneLastItem = [];
		let overflowLaneCursor = 0;
		let previewThrottleTimer = null;
		let cachedFontPreset = "";
		let cachedCustomFont = "";
		let cachedFontFamily = "";
		function getMemoizedFontFamily(settings) {
			if (settings.fontPreset !== cachedFontPreset || settings.customFont !== cachedCustomFont || !cachedFontFamily) {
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
			if (record.kind !== "normal") activeSpecials.delete(record);
			if (laneLastItem[record.lane] === record) laneLastItem[record.lane] = null;
			record.el.remove();
			if (record.poolMode === "plain") metricsCache.releasePlainTextNode(record.el);
			else if (record.poolMode === "rich" && typeof metricsCache.releaseRichCommentNode === "function") metricsCache.releaseRichCommentNode(record.el);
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
		function commentLimit(settings) {
			return settings.optLowCpu ? 36 : 120;
		}
		function enforceCommentLimit() {
			const limit = commentLimit(getSettings());
			while (activeComments.size > limit) disposeRecord(activeSpecials.values().next().value ?? activeComments.values().next().value);
		}
		function enqueueComments(messages, isPreview = false) {
			const overlayEl = getOverlayEl();
			const playerEl = getPlayerEl();
			if (!overlayEl || !playerEl || !Array.isArray(messages) || messages.length === 0) return;
			const settings = getSettings();
			const videoEl = getVideoEl();
			const perfNow = performance.now();
			if (!isPreview) {
				if (!settings.enabled || document.hidden) return;
				if (videoEl && videoEl.paused) return;
				if (perfNow < suppressUntil) return;
			}
			const limit = commentLimit(settings);
			let specialSlots = limit - activeComments.size;
			if (!isPreview && specialSlots <= 0 && !activeSpecials.size) return;
			if (messages.length > specialSlots) for (const msg of messages) {
				if (specialSlots <= 0) break;
				if (msg?.kind === "normal") specialSlots--;
			}
			const dims = ensurePlayerDimensions();
			if (!dims) return;
			const { width: playerWidth, height: playerHeight } = dims;
			const tNow = advanceTimeline(perfNow);
			const fontPx = getComputedFontSizePx();
			const fontFamily = getMemoizedFontFamily(settings);
			const laneHeight = Math.round(fontPx * 1.32);
			const edgePadding = Math.max(6, Math.round(fontPx * .25));
			const usableHeight = Math.max(laneHeight, playerHeight * (settings.displayArea / 100) - edgePadding);
			const laneCount = Math.max(1, Math.floor(usableHeight / laneHeight));
			const gapPx = Math.max(18, Math.round(fontPx * .65));
			const durationMs = settings.duration * 1e3;
			const rate = videoEl ? clamp(videoEl.playbackRate || 1, .25, 4) : 1;
			const isPaused = Boolean(videoEl && videoEl.paused);
			const frag = document.createDocumentFragment();
			const staged = [];
			for (let i = 0; i < messages.length; i++) {
				const msg = messages[i];
				if (!msg) continue;
				if (!shouldShowFlowMessage(msg.kind, settings)) continue;
				if (msg.kind !== "normal") {
					if (specialSlots <= 0) continue;
					specialSlots--;
				} else if (activeComments.size + staged.length >= limit) {
					const oldestSpecial = activeSpecials.values().next().value;
					if (!oldestSpecial) break;
					disposeRecord(oldestSpecial);
				}
				const itemWidth = metricsCache.estimateCommentWidth(msg, fontPx, fontFamily);
				const delayMs = !isPreview && Number.isFinite(msg.delayMs) ? clamp(msg.delayMs, 0, 600) : 0;
				const lane = pickLane(itemWidth, durationMs, delayMs, laneCount, gapPx, playerWidth, tNow, perfNow);
				const offset = edgePadding + lane * laneHeight;
				const topY = settings.flowAlign === "bottom" ? playerHeight - offset - laneHeight : offset;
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
					poolMode: built.poolMode || (built.poolable ? "plain" : "none"),
					finished: false
				};
				laneLastItem[lane] = record;
				frag.appendChild(built.el);
				staged.push({
					record,
					topY,
					isPreview
				});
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
				if (record.kind !== "normal") activeSpecials.add(record);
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
			enforceCommentLimit,
			syncPlaybackState,
			enqueueComments,
			spawnComment,
			triggerPreviewComment,
			triggerFullDemoComments
		};
	}
	// src/player/embed-auto-hide.js
	function bindEmbedAutoHide(video) {
		const root = document.documentElement;
		const controller = new AbortController();
		const options = {
			capture: true,
			signal: controller.signal
		};
		let timer;
		function show() {
			clearTimeout(timer);
			root.classList.remove("ytfc-controls-idle");
		}
		function hide() {
			clearTimeout(timer);
			if (video.paused || video.ended || video.seeking) return;
			if (document.querySelector("#movie_player.ytp-settings-shown, #ytfc-embed-modal:not([hidden])")) return;
			if (document.querySelector("#bottom-sheet-wrapper [role=\"menu\"]")?.getClientRects().length) return;
			root.classList.add("ytfc-controls-idle");
		}
		function move(event) {
			show();
			if (!event.buttons && !video.paused) timer = setTimeout(() => {
				if (!document.querySelector("#player-controls :is(button, a, [role=\"slider\"]):hover, .ytp-chrome-bottom:hover")) hide();
			}, 3e3);
		}
		root.addEventListener("mouseenter", move, { signal: controller.signal });
		root.addEventListener("mouseleave", (event) => {
			if (!event.buttons) hide();
		}, { signal: controller.signal });
		for (const type of ["mousemove", "mouseup"]) document.addEventListener(type, move, options);
		for (const type of [
			"mousedown",
			"keydown",
			"touchstart",
			"focusin"
		]) document.addEventListener(type, show, options);
		video.addEventListener("pause", show, options);
		return () => {
			controller.abort();
			show();
		};
	}
	// src/player/metrics-cache.js
	var MAX_FONT_BUCKETS = 8;
	var MAX_TEXT_FRAGMENT_CACHE = 15e3;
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
		const fontBuckets = /* @__PURE__ */ new Map();
		const emojiCache = createGenerationalMap(MAX_EMOJI_CACHE);
		const textNodePool = [];
		const richNodePool = [];
		const spanNodePool = [];
		const emojiImgPool = [];
		let activeFontKey = "";
		let activeBucket = null;
		const measureCtx = (typeof OffscreenCanvas === "function" ? new OffscreenCanvas(1, 1) : Object.assign(document.createElement("canvas"), {
			width: 1,
			height: 1
		})).getContext("2d");
		let lastMeasureFont = "";
		function getFontBucket(fontKey) {
			if (fontKey === activeFontKey && activeBucket) return activeBucket;
			let bucket = fontBuckets.get(fontKey);
			if (!bucket) {
				if (fontBuckets.size >= MAX_FONT_BUCKETS) {
					const oldestKey = fontBuckets.keys().next().value;
					fontBuckets.delete(oldestKey);
				}
				bucket = {
					widthCache: createGenerationalMap(MAX_WIDTH_CACHE),
					textCache: createGenerationalMap(MAX_TEXT_FRAGMENT_CACHE),
					badgeCache: createGenerationalMap(256)
				};
				fontBuckets.set(fontKey, bucket);
			}
			activeFontKey = fontKey;
			activeBucket = bucket;
			return bucket;
		}
		function setMeasureFont(fontStr) {
			if (lastMeasureFont !== fontStr) {
				measureCtx.font = fontStr;
				lastMeasureFont = fontStr;
			}
		}
		function syncWidthCacheFont(fontPx, fontFamily) {
			getFontBucket(`${fontPx}|${fontFamily}`);
		}
		function getEmojiEntry(url) {
			if (!url) return null;
			const existing = emojiCache.get(url);
			if (existing !== void 0) return existing;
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
			emojiCache.set(url, entry);
			img.src = url;
			return entry;
		}
		function measureTextCached(bucket, fontStr, text) {
			const cached = bucket.textCache.get(text);
			if (cached !== void 0) return cached;
			setMeasureFont(fontStr);
			const w = measureCtx.measureText(text).width;
			bucket.textCache.set(text, w);
			return w;
		}
		function estimateCommentWidth(msg, fontPx, fontFamily) {
			const bucket = getFontBucket(`${fontPx}|${fontFamily}`);
			const key = makeWidthCacheKey(msg);
			const cached = bucket.widthCache.get(key);
			if (cached !== void 0) return cached;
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
				let badgeWidth = bucket.badgeCache.get(badgeLabel);
				if (badgeWidth === void 0) {
					setMeasureFont(`800 ${badgePx}px ${fontFamily}`);
					badgeWidth = measureCtx.measureText(badgeLabel).width + badgePx * .84;
					bucket.badgeCache.set(badgeLabel, badgeWidth);
				}
				totalW += badgeWidth;
				itemCount++;
			}
			if (msg.kind === "supersticker" && msg.stickerUrl) {
				const entry = getEmojiEntry(msg.stickerUrl);
				if (entry && entry.status === "loading") allImagesReady = false;
				const ratio = entry && entry.status === "ready" ? entry.aspectRatio : 1;
				totalW += stickerH * ratio;
				itemCount++;
			}
			if (Array.isArray(msg.runs) && msg.runs.length > 0) for (let i = 0; i < msg.runs.length; i++) {
				const run = msg.runs[i];
				if (run.t === "text" && run.v) {
					totalW += measureTextCached(bucket, fontStr, run.v);
					itemCount++;
				} else if (run.t === "emoji" && run.src) {
					const entry = getEmojiEntry(run.src);
					if (entry && entry.status === "loading") allImagesReady = false;
					const ratio = entry && entry.status === "ready" ? entry.aspectRatio : 1;
					totalW += emojiH * ratio;
					itemCount++;
				}
			}
			if (itemCount > 1) totalW += (itemCount - 1) * itemGap;
			const extra = isPill ? fontPx * .96 + 16 : 8;
			const estimated = Math.max(Math.ceil(totalW + extra), fontPx);
			if (allImagesReady) bucket.widthCache.set(key, estimated);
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
			if (textNodePool.length >= 300) return;
			if (node.firstChild && node.firstChild.nodeType === Node.TEXT_NODE) {
				node.firstChild.data = "";
				textNodePool.push(node);
			}
		}
		function acquireRichNode(className) {
			const node = richNodePool.pop() || document.createElement("div");
			if (node.className !== className) node.className = className;
			return node;
		}
		function acquireSpanNode(className, text) {
			let span = spanNodePool.pop();
			if (!span) {
				span = document.createElement("span");
				span.appendChild(document.createTextNode(text));
			} else if (span.firstChild && span.firstChild.nodeType === Node.TEXT_NODE) span.firstChild.data = text;
			else span.textContent = text;
			if (span.className !== className) span.className = className;
			return span;
		}
		function acquireEmojiImgNode(className, src, alt, width, height) {
			let img = emojiImgPool.pop();
			if (!img) {
				img = document.createElement("img");
				img.decoding = "async";
			}
			if (img.className !== className) img.className = className;
			if (img.src !== src) img.src = src;
			img.alt = alt || "";
			img.width = width;
			img.height = height;
			return img;
		}
		function releaseRichCommentNode(node) {
			if (!node) return;
			let child = node.lastChild;
			while (child) {
				const prev = child.previousSibling;
				node.removeChild(child);
				if (child.tagName === "SPAN" && spanNodePool.length < 400) {
					if (child.firstChild && child.firstChild.nodeType === Node.TEXT_NODE) child.firstChild.data = "";
					else child.textContent = "";
					spanNodePool.push(child);
				} else if (child.tagName === "IMG" && emojiImgPool.length < 400) emojiImgPool.push(child);
				child = prev;
			}
			if (node.style && node.style.length > 0) node.style.removeProperty("--ytfc-accent");
			if (richNodePool.length < 200) richNodePool.push(node);
		}
		return {
			syncWidthCacheFont,
			getEmojiEntry,
			estimateCommentWidth,
			acquirePlainTextNode,
			releasePlainTextNode,
			acquireRichNode,
			acquireSpanNode,
			acquireEmojiImgNode,
			releaseRichCommentNode
		};
	}
	// src/player/player-ui.js
	function isNativeSubPanel(panel) {
		if (!panel || panel.classList?.contains("ytfc-settings-panel")) return false;
		if (panel.classList?.contains("ytp-quality-menu")) return true;
		if (panel.querySelector?.(".ytp-panel-header, .ytp-panel-back-button, .ytp-panel-title")) return true;
		if (panel.querySelector?.("[role=\"menuitemradio\"]")) return true;
		return false;
	}
	function isNativeMainSettingsPanel(panel) {
		if (!panel || panel.classList?.contains("ytfc-settings-panel")) return false;
		if (!panel.querySelector?.(".ytp-panel-menu")) return false;
		if (isNativeSubPanel(panel)) return false;
		return true;
	}
	function isElementHidden(node, win = typeof window !== "undefined" ? window : null) {
		if (!node) return true;
		if (node.hidden || node.style?.display === "none" || node.style?.visibility === "hidden") return true;
		if (win && typeof win.getComputedStyle === "function") try {
			const cs = win.getComputedStyle(node);
			if (cs && (cs.display === "none" || cs.visibility === "hidden")) return true;
		} catch {}
		return false;
	}
	function getNativePanels(menu) {
		if (!menu || typeof menu.querySelectorAll !== "function") return [];
		return Array.from(menu.querySelectorAll(".ytp-panel")).filter((p) => !p.classList?.contains("ytfc-settings-panel"));
	}
	function findMainSettingsPanel(menu, win = typeof window !== "undefined" ? window : null) {
		const mainPanels = getNativePanels(menu).filter((p) => isNativeMainSettingsPanel(p));
		if (mainPanels.length === 0) return null;
		return mainPanels.find((p) => !isElementHidden(p, win)) || mainPanels[0];
	}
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
		let lastAdjustedHeight = 0;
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
		function isSubPanelActiveOrTransitioning(menu, mainPanel) {
			if (!menu) return false;
			if (menu.classList?.contains("ytp-panel-animate-forward") || menu.classList?.contains("ytp-panel-animate-back")) return true;
			if (mainPanel && (mainPanel.classList?.contains("ytp-panel-animate-forward") || mainPanel.classList?.contains("ytp-panel-animate-back"))) return true;
			const nativePanels = getNativePanels(menu);
			for (let i = 0; i < nativePanels.length; i++) {
				const panel = nativePanels[i];
				if (panel === mainPanel) continue;
				if (!isElementHidden(panel, window)) return true;
			}
			return false;
		}
		function cleanupSubPanelInjections(menu) {
			const nativePanels = getNativePanels(menu);
			for (let i = 0; i < nativePanels.length; i++) {
				const panel = nativePanels[i];
				if (!isNativeSubPanel(panel)) continue;
				const strayItems = panel.querySelectorAll?.(".ytfc-menu-item");
				if (!strayItems) continue;
				for (let j = 0; j < strayItems.length; j++) {
					const stray = strayItems[j];
					if (stray === gearMenuItem) {
						gearMenuItem = null;
						gearMenuValueEl = null;
					}
					stray.remove();
				}
			}
		}
		function detachClosedCustomPanels(menu) {
			if (isCustomPanelOpen || !menu || typeof menu.querySelectorAll !== "function") return;
			const panels = menu.querySelectorAll(".ytfc-settings-panel");
			for (let i = 0; i < panels.length; i++) {
				panels[i].setAttribute("hidden", "");
				panels[i].remove();
			}
		}
		function openCustomSettingsPanel() {
			if (!settingsMenuEl) return;
			if (isCustomPanelOpen) return;
			if (isElementHidden(settingsMenuEl, window)) return;
			const panelHost = findMainSettingsPanel(settingsMenuEl, window)?.parentElement || settingsMenuEl.querySelector(".ytp-popup-content") || settingsMenuEl;
			if (!customPanelEl) customPanelEl = settingsPanel.buildCustomSettingsPanel();
			const nativePanels = Array.from(panelHost.children).filter((c) => c !== customPanelEl && c.classList?.contains("ytp-panel"));
			savedMenuStyles = {
				width: settingsMenuEl.style.width,
				height: settingsMenuEl.style.height,
				hiddenPanels: nativePanels.map((p) => ({
					el: p,
					display: p.style.display
				}))
			};
			for (const p of nativePanels) p.style.display = "none";
			if (customPanelEl.parentElement !== panelHost) panelHost.appendChild(customPanelEl);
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
			if (isElementHidden(menu, window)) {
				lastAdjustedHeight = 0;
				return;
			}
			if (!panelMenu.querySelector(".ytfc-menu-item")) return;
			if (!isNativeMainSettingsPanel(mainPanel)) return;
			if (isElementHidden(mainPanel, window)) return;
			if (isSubPanelActiveOrTransitioning(menu, mainPanel)) {
				lastAdjustedHeight = 0;
				return;
			}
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
			const playerHeight = getPlayerHeight();
			const availAllowedH = Math.max(120, (playerHeight || 500) - (isEmbed ? 56 : 88));
			const maxAllowedH = isEmbed ? availAllowedH : Math.max(200, availAllowedH);
			const targetH = Math.min(neededH, maxAllowedH);
			const menuH = menu.clientHeight || parseFloat(menu.style.height) || 0;
			const positiveHeights = [
				menuH,
				mainPanel.clientHeight || parseFloat(mainPanel.style.height) || 0,
				popupContent && popupContent.style.height ? parseFloat(popupContent.style.height) || 0 : 0
			].filter((h) => h > 0);
			const minVisibleH = positiveHeights.length > 0 ? Math.min(...positiveHeights) : 0;
			const needsExpand = targetH > minVisibleH + 2 && minVisibleH < maxAllowedH;
			const needsShrink = lastAdjustedHeight > 0 && Math.abs((parseFloat(menu.style.height) || menuH) - lastAdjustedHeight) <= 2 && targetH < lastAdjustedHeight - 2;
			if (needsExpand || needsShrink) {
				menu.style.height = `${targetH}px`;
				mainPanel.style.height = `${targetH}px`;
				if (popupContent && popupContent.style.height) popupContent.style.height = `${targetH}px`;
				lastAdjustedHeight = targetH;
			}
		}
		function closeCustomSettingsPanel(menuWasClosed) {
			if (!isCustomPanelOpen || !settingsMenuEl) return;
			isCustomPanelOpen = false;
			lastAdjustedHeight = 0;
			if (customPanelEl) {
				customPanelEl.setAttribute("hidden", "");
				customPanelEl.remove();
			}
			settingsMenuEl.classList.remove("ytfc-custom-open");
			settingsMenuEl.style.removeProperty("--ytfc-menu-h");
			if (savedMenuStyles) {
				for (const item of savedMenuStyles.hiddenPanels) if (item.el && item.el.style) item.el.style.display = item.display;
				settingsMenuEl.style.width = savedMenuStyles.width;
				settingsMenuEl.style.height = savedMenuStyles.height;
				savedMenuStyles = null;
			}
			if (!menuWasClosed) {
				const mainPanel = findMainSettingsPanel(settingsMenuEl, window);
				const panelMenu = mainPanel?.querySelector(".ytp-panel-menu");
				if (mainPanel && panelMenu) adjustNativeMainMenuHeight(settingsMenuEl, mainPanel, panelMenu);
			}
		}
		function ensureGearMenuItemInPanel(panelMenu) {
			const existingItems = panelMenu.querySelectorAll(".ytfc-menu-item");
			const existingItem = existingItems[0] || null;
			for (let i = 1; i < existingItems.length; i++) existingItems[i].remove();
			if (!existingItem) {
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
				if (panelMenu.lastElementChild !== existingItem) panelMenu.appendChild(existingItem);
				gearMenuItem = existingItem;
				gearMenuValueEl = existingItem.querySelector(".ytp-menuitem-content");
			}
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
				if (isCustomPanelOpen) closeCustomSettingsPanel(true);
				savedMenuStyles = null;
				lastAdjustedHeight = 0;
			}
			settingsMenuEl = menu;
			if (!menuStateObserver) {
				let menuCheckScheduled = false;
				menuStateObserver = new MutationObserver((records) => {
					if (!settingsMenuEl || menuCheckScheduled) return;
					if (settingsMenuEl.style.display === "none") {
						lastAdjustedHeight = 0;
						if (isCustomPanelOpen) closeCustomSettingsPanel(true);
						return;
					}
					if (isCustomPanelOpen) {
						if (!(Array.isArray(records) && records.some((r) => r.target === settingsMenuEl))) return;
					}
					menuCheckScheduled = true;
					requestAnimationFrame(() => {
						menuCheckScheduled = false;
						if (!settingsMenuEl) return;
						if (isElementHidden(settingsMenuEl, window)) {
							lastAdjustedHeight = 0;
							if (isCustomPanelOpen) closeCustomSettingsPanel(true);
							return;
						}
						if (isCustomPanelOpen) return;
						cleanupSubPanelInjections(settingsMenuEl);
						detachClosedCustomPanels(settingsMenuEl);
						const activeMainPanel = findMainSettingsPanel(settingsMenuEl, window);
						if (!activeMainPanel) {
							lastAdjustedHeight = 0;
							return;
						}
						if (isSubPanelActiveOrTransitioning(settingsMenuEl, activeMainPanel)) {
							lastAdjustedHeight = 0;
							return;
						}
						const activePanelMenu = activeMainPanel.querySelector(".ytp-panel-menu");
						if (!activePanelMenu) return;
						ensureGearMenuItemInPanel(activePanelMenu);
						updateControlIndicators();
						adjustNativeMainMenuHeight(settingsMenuEl, activeMainPanel, activePanelMenu);
					});
				});
				menuStateObserver.observe(menu, {
					attributes: true,
					attributeFilter: ["style", "class"],
					childList: true,
					subtree: true
				});
			}
			if (isCustomPanelOpen) return;
			cleanupSubPanelInjections(menu);
			detachClosedCustomPanels(menu);
			const mainPanel = findMainSettingsPanel(menu, window);
			if (!mainPanel) {
				lastAdjustedHeight = 0;
				return;
			}
			const panelMenu = mainPanel.querySelector(".ytp-panel-menu");
			if (!panelMenu) return;
			ensureGearMenuItemInPanel(panelMenu);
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
			if (isCustomPanelOpen) closeCustomSettingsPanel(true);
			else if (customPanelEl && customPanelEl.isConnected) customPanelEl.remove();
			settingsMenuEl = null;
			isCustomPanelOpen = false;
			savedMenuStyles = null;
			lastAdjustedHeight = 0;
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
			if (customPanelEl) {
				customPanelEl.remove();
				customPanelEl = null;
			}
			barToggleBtn = null;
			gearMenuItem = null;
			gearMenuValueEl = null;
			embedMenuValueEl = null;
			settingsMenuEl = null;
			isCustomPanelOpen = false;
			savedMenuStyles = null;
			lastAdjustedHeight = 0;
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
			panelRefs.alignSelect.value = settings.flowAlign;
			panelRefs.optVirtualChatSwitch.setAttribute("aria-checked", String(settings.optVirtualChat));
			panelRefs.optVirtualChatVal.textContent = settings.optVirtualChat ? "ON" : "OFF";
			panelRefs.optLowCpuSwitch.setAttribute("aria-checked", String(settings.optLowCpu));
			panelRefs.optLowCpuVal.textContent = settings.optLowCpu ? "ON" : "OFF";
			panelRefs.optCpuTamerSwitch.setAttribute("aria-checked", String(settings.optCpuTamer));
			panelRefs.optCpuTamerVal.textContent = settings.optCpuTamer ? "ON" : "OFF";
			panelRefs.optResourceLocksSwitch.setAttribute("aria-checked", String(settings.optResourceLocks));
			panelRefs.optResourceLocksVal.textContent = settings.optResourceLocks ? "ON" : "OFF";
			panelRefs.optRenderLiteSwitch.setAttribute("aria-checked", String(settings.optRenderLite));
			panelRefs.optRenderLiteVal.textContent = settings.optRenderLite ? "ON" : "OFF";
			panelRefs.optDisableTickerSwitch.setAttribute("aria-checked", String(settings.optDisableTicker));
			panelRefs.optDisableTickerVal.textContent = settings.optDisableTicker ? "ON" : "OFF";
			panelRefs.theaterHideHeaderSwitch.setAttribute("aria-checked", String(settings.theaterHideHeader));
			panelRefs.theaterHideHeaderVal.textContent = settings.theaterHideHeader ? "ON" : "OFF";
			panelRefs.hideScrollbarSwitch.setAttribute("aria-checked", String(settings.hideScrollbar));
			panelRefs.hideScrollbarVal.textContent = settings.hideScrollbar ? "ON" : "OFF";
			panelRefs.disableHoverDimmingSwitch.setAttribute("aria-checked", String(settings.disableHoverDimming));
			panelRefs.disableHoverDimmingVal.textContent = settings.disableHoverDimming ? "ON" : "OFF";
			panelRefs.holodexAutoHideSwitch.setAttribute("aria-checked", String(settings.holodexAutoHide));
			panelRefs.holodexAutoHideVal.textContent = settings.holodexAutoHide ? "ON" : "OFF";
			panelRefs.autoLikeSubscribedSwitch.setAttribute("aria-checked", String(settings.autoLikeSubscribed));
			panelRefs.autoLikeSubscribedVal.textContent = settings.autoLikeSubscribed ? "ON" : "OFF";
			if (document.activeElement !== panelRefs.chatPanelWidthInput) panelRefs.chatPanelWidthInput.value = String(settings.chatPanelWidth);
			panelRefs.chatPanelWidthVal.textContent = settings.chatPanelWidth === 402 ? `${settings.chatPanelWidth}px（標準）` : `${settings.chatPanelWidth}px`;
			for (const btn of panelRefs.chatWidthPresetBtns) btn.setAttribute("aria-pressed", String(Number(btn.dataset.width) === settings.chatPanelWidth));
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
			const alignSelect = el("select", {
				className: "ytfc-select",
				"aria-label": "表示位置",
				onChange: (e) => {
					updateSettings({ flowAlign: e.target.value }, {
						preview: true,
						refreshPanel: true
					});
				}
			}, [el("option", {
				value: "top",
				textContent: "上詰め"
			}), el("option", {
				value: "bottom",
				textContent: "下詰め"
			})]);
			const alignRow = el("div", { className: "ytfc-row" }, [el("div", {
				className: "ytfc-label",
				textContent: "表示位置"
			}), alignSelect]);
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
			const optVirtualChat = buildOptimizerSwitchRow("optVirtualChat", "軽量独自チャット", "Polymer チャット描画を停止し、軽量な独自 DOM リストへ置換＋弾幕へ直接連携します（切替時にチャット欄のみ自動で切り替わります）。");
			const optLowCpu = buildOptimizerSwitchRow("optLowCpu", "低 CPU モード", "動画上に同時に流すコメントを最大36件に抑えます。通常コメントを優先し、スパチャやメンバーシップは表示を有効にした場合も空き枠だけに流します。");
			const optCpuTamer = buildOptimizerSwitchRow("optCpuTamer", "CPU タイマー最適化", "チャット画面のタイマーをまとめ、背景タブでの実行頻度を抑えます。");
			const optResourceLocks = buildOptimizerSwitchRow("optResourceLocks", "リソースロック解除", "チャット画面で Web Locks の保持を避け、非表示時に未使用の IndexedDB 接続を閉じます。");
			const optRenderLite = buildOptimizerSwitchRow("optRenderLite", "描画・メモリ軽量化", "視聴中の関連動画プレビューを一時停止し、背景発光や視聴者数のアニメーションを抑えます。画面外のコメントや関連動画は描画を遅らせます。");
			const optDisableTicker = buildOptimizerSwitchRow("optDisableTicker", "スパチャティッカー停止", "チャット上部に固定されるスパチャ・メンシの進行バー再描画ループを停止し、スパチャ発生時の CPU 上昇を抑えます（本文はチャット欄へ表示）。");
			const theaterHideHeader = buildOptimizerSwitchRow("theaterHideHeader", "シアター時ヘッダー自動非表示", "シアターモード時に上部ヘッダーを非表示にしてプレイヤーとチャットの表示領域を広げます。画面上端へマウスを合わせるとヘッダーを表示します。");
			const hideScrollbar = buildOptimizerSwitchRow("hideScrollbar", "スクロールバーを非表示", "視聴ページ右端のスクロールバーを非表示にして画面の削れを防ぎます（ホイールやキーボードで通常どおりスクロールできます）。");
			const disableHoverDimming = buildOptimizerSwitchRow("disableHoverDimming", "ホバー時の暗転を無効化", "動画にマウスを重ねたとき、操作ボタンは表示したまま、映像にかかる影を消します。");
			const holodexAutoHide = buildOptimizerSwitchRow("holodexAutoHide", "操作バーの非表示をYouTubeに合わせる", "再生中、マウスを止めると約3秒後に、プレイヤーから離すとすぐにタイトルと操作バーを隠します。");
			const autoLikeSubscribed = buildOptimizerSwitchRow("autoLikeSubscribed", "登録チャンネルを自動高評価", "登録しているチャンネルの動画やライブを視聴しているときに自動で高評価します（すでに高評価・低評価済みの場合は変更しません）。");
			const chatPanelWidthVal = el("span", { className: "ytfc-val" });
			const chatWidthPresetBtns = CHAT_WIDTH_PRESETS.map((preset) => {
				const btn = el("button", {
					type: "button",
					className: "ytfc-seg-btn",
					textContent: preset.label,
					onClick: (e) => {
						e.stopPropagation();
						updateSettings({ chatPanelWidth: preset.value }, { refreshPanel: true });
						chatPanelWidthInput.value = String(preset.value);
					}
				});
				btn.dataset.width = String(preset.value);
				return btn;
			});
			function commitChatPanelWidthInput() {
				const raw = chatPanelWidthInput.value.trim();
				if (!raw) {
					chatPanelWidthInput.value = String(getSettings().chatPanelWidth);
					return;
				}
				const parsed = Number(raw);
				if (!Number.isFinite(parsed)) {
					chatPanelWidthInput.value = String(getSettings().chatPanelWidth);
					return;
				}
				updateSettings({ chatPanelWidth: parsed }, { refreshPanel: true });
				chatPanelWidthInput.value = String(getSettings().chatPanelWidth);
			}
			const chatPanelWidthInput = el("input", {
				type: "number",
				inputmode: "numeric",
				className: "ytfc-text-input ytfc-number-input",
				min: String(240),
				max: String(600),
				step: "1",
				placeholder: String(402),
				"aria-label": "チャット欄の横幅（px）",
				onKeydown: (e) => {
					stopHotkeyPropagation(e);
					if (e.key === "Enter") commitChatPanelWidthInput();
				},
				onKeyup: stopHotkeyPropagation,
				onKeypress: stopHotkeyPropagation,
				onInput: (e) => {
					const raw = e.target.value.trim();
					if (!raw) return;
					const parsed = Number(raw);
					if (Number.isFinite(parsed) && parsed >= 240 && parsed <= 600) updateSettings({ chatPanelWidth: Math.round(parsed) }, { refreshPanel: true });
				},
				onChange: commitChatPanelWidthInput,
				onBlur: commitChatPanelWidthInput
			});
			const chatPanelWidthField = el("div", { className: "ytfc-number-field" }, [
				chatPanelWidthInput,
				el("span", {
					className: "ytfc-number-unit",
					textContent: "px"
				}),
				el("span", {
					className: "ytfc-number-hint",
					textContent: `240〜600`
				})
			]);
			const chatPanelWidthRow = el("div", { className: "ytfc-opt-item" }, [el("div", { className: "ytfc-row" }, [
				el("div", { className: "ytfc-label" }, ["チャット欄の横幅", chatPanelWidthVal]),
				chatPanelWidthField,
				el("div", { className: "ytfc-segmented ytfc-segmented-3" }, chatWidthPresetBtns)
			]), el("div", {
				className: "ytfc-opt-desc",
				textContent: "チャット表示中の横幅を数値（px）で指定します。細くするとシアター時のプレイヤーがさらに大きく表示されます。"
			})]);
			const displayResetBtn = el("button", {
				type: "button",
				className: "ytfc-btn",
				textContent: "表示設定を初期化",
				onClick: (e) => {
					e.stopPropagation();
					updateSettings({
						theaterHideHeader: DEFAULT_SETTINGS.theaterHideHeader,
						hideScrollbar: DEFAULT_SETTINGS.hideScrollbar,
						disableHoverDimming: DEFAULT_SETTINGS.disableHoverDimming,
						autoLikeSubscribed: DEFAULT_SETTINGS.autoLikeSubscribed,
						chatPanelWidth: DEFAULT_SETTINGS.chatPanelWidth
					}, { refreshPanel: true });
					chatPanelWidthInput.value = String(DEFAULT_SETTINGS.chatPanelWidth);
				}
			});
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
						optLowCpu: true,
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
						optLowCpu: false,
						optCpuTamer: false,
						optResourceLocks: false,
						optRenderLite: false,
						optDisableTicker: false
					}, { refreshPanel: true });
				}
			});
			const optNote = el("div", {
				className: "ytfc-opt-note",
				textContent: "視聴履歴の送信は YouTube に任せます。再生ページのタイマーやデータベース接続は変更しません。"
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
				alignRow,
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
			const displayPane = el("div", {
				className: "ytfc-tab-pane",
				role: "tabpanel",
				hidden: ""
			}, [
				!isEmbed && autoLikeSubscribed.row,
				disableHoverDimming.row,
				isEmbed && holodexAutoHide.row,
				!isEmbed && theaterHideHeader.row,
				!isEmbed && hideScrollbar.row,
				!isEmbed && chatPanelWidthRow,
				!isEmbed && el("div", { className: "ytfc-actions" }, [displayResetBtn])
			]);
			const optPane = el("div", {
				className: "ytfc-tab-pane",
				role: "tabpanel",
				hidden: ""
			}, [
				optLowCpu.row,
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
				activeTab = nextTab === "chat" || nextTab === "opt" || nextTab === "display" ? nextTab : "flow";
				flowTabBtn.setAttribute("aria-selected", String(activeTab === "flow"));
				chatTabBtn.setAttribute("aria-selected", String(activeTab === "chat"));
				displayTabBtn.setAttribute("aria-selected", String(activeTab === "display"));
				optTabBtn.setAttribute("aria-selected", String(activeTab === "opt"));
				flowPane.hidden = activeTab !== "flow";
				chatPane.hidden = activeTab !== "chat";
				displayPane.hidden = activeTab !== "display";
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
			const displayTabBtn = el("button", {
				type: "button",
				role: "tab",
				className: "ytfc-tab-btn",
				"aria-selected": "false",
				textContent: "表示",
				onClick: (e) => {
					e.stopPropagation();
					selectTab("display");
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
				displayTabBtn,
				optTabBtn
			]);
			const body = el("div", { className: "ytfc-panel-body" }, [
				flowPane,
				chatPane,
				displayPane,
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
				alignSelect,
				optVirtualChatSwitch: optVirtualChat.switchEl,
				optVirtualChatVal: optVirtualChat.valEl,
				optLowCpuSwitch: optLowCpu.switchEl,
				optLowCpuVal: optLowCpu.valEl,
				optCpuTamerSwitch: optCpuTamer.switchEl,
				optCpuTamerVal: optCpuTamer.valEl,
				optResourceLocksSwitch: optResourceLocks.switchEl,
				optResourceLocksVal: optResourceLocks.valEl,
				optRenderLiteSwitch: optRenderLite.switchEl,
				optRenderLiteVal: optRenderLite.valEl,
				optDisableTickerSwitch: optDisableTicker.switchEl,
				optDisableTickerVal: optDisableTicker.valEl,
				theaterHideHeaderSwitch: theaterHideHeader.switchEl,
				theaterHideHeaderVal: theaterHideHeader.valEl,
				hideScrollbarSwitch: hideScrollbar.switchEl,
				hideScrollbarVal: hideScrollbar.valEl,
				disableHoverDimmingSwitch: disableHoverDimming.switchEl,
				disableHoverDimmingVal: disableHoverDimming.valEl,
				holodexAutoHideSwitch: holodexAutoHide.switchEl,
				holodexAutoHideVal: holodexAutoHide.valEl,
				autoLikeSubscribedSwitch: autoLikeSubscribed.switchEl,
				autoLikeSubscribedVal: autoLikeSubscribed.valEl,
				chatPanelWidthInput,
				chatPanelWidthVal,
				chatWidthPresetBtns,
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
	// src/player/theater-header.js
	var THEATER_ACTIVE_CLASS = "ytfc-theater-active";
	var THEATER_HEADER_OPEN_CLASS = "ytfc-theater-header-open";
	var THEATER_TRIGGER_ID = "ytfc-theater-header-trigger";
	var CHAT_WIDTH_CUSTOM_CLASS = "ytfc-chat-width-custom";
	var CHAT_WIDTH_CSS_VAR = "--ytfc-chat-width";
	var HIDE_SCROLLBAR_CLASS = "ytfc-hide-scrollbar";
	var WATCH_HOST_SELECTOR = "ytd-watch-flexy, ytd-watch-grid";
	var TOP_EDGE_TRIGGER_PX = 8;
	var DEFAULT_MASTHEAD_HEIGHT_PX = 56;
	var CLOSE_DELAY_MS = 240;
	var FAST_CLOSE_DELAY_MS = 140;
	function isElementVisible(node) {
		if (!node) return false;
		if (node.hidden === true || node.getAttribute?.("hidden") !== null) return false;
		if (node.getAttribute?.("aria-hidden") === "true") return false;
		if (node.style && (node.style.display === "none" || node.style.visibility === "hidden")) return false;
		if (typeof node.offsetHeight === "number" && typeof node.offsetWidth === "number") return node.offsetHeight > 0 && node.offsetWidth > 0;
		return true;
	}
	/**
	* Checks whether a header-associated overlay (guide drawer, search suggestions,
	* or topbar popup dropdown such as notifications/account menu) is currently open.
	*/
	function hasOpenHeaderOverlay(doc = document) {
		if (!doc || typeof doc.querySelector !== "function") return false;
		try {
			if (doc.querySelector("tp-yt-app-drawer#guide[opened]")) return true;
			if (typeof doc.querySelectorAll === "function") {
				const suggestionContainers = doc.querySelectorAll(".ytSearchboxComponentSuggestionsContainer, .gstl_50 .sbdd_b, ytd-searchbox [role=\"listbox\"]");
				for (let i = 0; i < suggestionContainers.length; i++) if (isElementVisible(suggestionContainers[i])) return true;
				const popups = doc.querySelectorAll("ytd-popup-container tp-yt-iron-dropdown:not([aria-hidden=\"true\"])");
				for (let i = 0; i < popups.length; i++) if (isElementVisible(popups[i])) return true;
			}
		} catch {}
		return false;
	}
	/**
	* Returns true when the YouTube page itself is using Dark Theme (not merely
	* the temporary dark masthead YouTube applies in light-mode theater view).
	*/
	function isPageDarkTheme(doc = document) {
		if (!doc) return false;
		if (doc.documentElement?.hasAttribute?.("dark")) return true;
		if (typeof doc.querySelector === "function") {
			if (doc.querySelector(WATCH_HOST_SELECTOR)?.hasAttribute?.("is-dark-theme")) return true;
			if (doc.querySelector("ytd-masthead")?.hasAttribute?.("page-dark-theme")) return true;
		}
		return false;
	}
	/**
	* Pure check for whether YouTube is currently displaying a watch page in
	* non-fullscreen theater mode.
	*/
	function isWatchTheaterModeActive({ doc = document, isWatchPage = () => true } = {}) {
		if (!doc || !isWatchPage()) return false;
		if (doc.fullscreenElement) return false;
		if (typeof doc.querySelector !== "function") return false;
		const watchEl = doc.querySelector(WATCH_HOST_SELECTOR);
		if (!watchEl) return false;
		if (watchEl.hidden === true || watchEl.hasAttribute?.("hidden")) return false;
		if (watchEl.hasAttribute?.("fullscreen")) return false;
		return Boolean(watchEl.hasAttribute?.("theater"));
	}
	function createTheaterHeaderController({ doc = document, win = window, isWatchPage = () => true, isEnabled = () => true, isHideScrollbarEnabled = () => true, getChatPanelWidth = () => 402 } = {}) {
		let isActive = false;
		let isHeaderOpen = false;
		let isPointerOverMasthead = false;
		let activeListenersBound = false;
		let appliedChatWidth = null;
		let appliedHideScrollbar = false;
		let closeTimerId = null;
		let resizeTimerId = null;
		let resizeRafId = 0;
		let triggerEl = null;
		let watchHostEl = null;
		let watchHostObserver = null;
		let mastheadEl = null;
		let mastheadTagEl = null;
		let mastheadThemeObserver = null;
		let rootThemeObserver = null;
		let forcedLightOnMasthead = false;
		let isSyncingMastheadTheme = false;
		function cancelCloseTimer() {
			if (closeTimerId !== null) {
				clearTimeout(closeTimerId);
				closeTimerId = null;
			}
		}
		function clearResizeTriggers() {
			if (resizeTimerId !== null) {
				clearTimeout(resizeTimerId);
				resizeTimerId = null;
			}
			if (resizeRafId && typeof cancelAnimationFrame === "function") {
				cancelAnimationFrame(resizeRafId);
				resizeRafId = 0;
			}
		}
		function dispatchViewportResize() {
			if (!win || typeof win.dispatchEvent !== "function" || typeof Event !== "function") return;
			try {
				win.dispatchEvent(new Event("resize"));
			} catch {}
		}
		function schedulePlayerResizeSync() {
			clearResizeTriggers();
			if (typeof requestAnimationFrame === "function") resizeRafId = requestAnimationFrame(() => {
				resizeRafId = 0;
				dispatchViewportResize();
			});
			else dispatchViewportResize();
			resizeTimerId = setTimeout(() => {
				resizeTimerId = null;
				dispatchViewportResize();
			}, 150);
		}
		function getMastheadBottom() {
			if (mastheadEl && typeof mastheadEl.getBoundingClientRect === "function") {
				const rect = mastheadEl.getBoundingClientRect();
				if (rect && rect.height > 0) return Math.max(rect.bottom, rect.height);
			}
			return DEFAULT_MASTHEAD_HEIGHT_PX;
		}
		function isMastheadHoveredOrFocused() {
			if (!mastheadEl) return false;
			try {
				if (mastheadEl.matches?.(":hover") || mastheadEl.matches?.(":focus-within")) return true;
			} catch {}
			if (doc.activeElement && typeof mastheadEl.contains === "function") try {
				if (mastheadEl.contains(doc.activeElement)) return true;
			} catch {}
			return false;
		}
		function shouldKeepHeaderOpen() {
			if (!isActive) return false;
			if (isPointerOverMasthead) return true;
			if (isMastheadHoveredOrFocused()) return true;
			if (hasOpenHeaderOverlay(doc)) return true;
			return false;
		}
		function setHeaderOpen(next) {
			const boolNext = Boolean(next) && isActive;
			if (isHeaderOpen === boolNext) return;
			isHeaderOpen = boolNext;
			doc.documentElement?.classList?.toggle(THEATER_HEADER_OPEN_CLASS, isHeaderOpen);
		}
		function openHeader() {
			if (!isActive) return;
			cancelCloseTimer();
			syncMastheadTheme();
			setHeaderOpen(true);
		}
		function closeHeaderImmediate() {
			cancelCloseTimer();
			isPointerOverMasthead = false;
			setHeaderOpen(false);
		}
		function scheduleClose(delayMs = CLOSE_DELAY_MS, { forceRestart = false } = {}) {
			if (!isHeaderOpen) return;
			if (closeTimerId !== null && !forceRestart) return;
			cancelCloseTimer();
			closeTimerId = setTimeout(() => {
				closeTimerId = null;
				if (!isHeaderOpen) return;
				if (shouldKeepHeaderOpen()) return;
				setHeaderOpen(false);
			}, delayMs);
		}
		function onTriggerPointerEnter(e) {
			if (!isActive) return;
			if (e && typeof e.buttons === "number" && e.buttons !== 0) return;
			openHeader();
		}
		function onMastheadPointerEnter() {
			isPointerOverMasthead = true;
			cancelCloseTimer();
			if (isActive && isHeaderOpen) setHeaderOpen(true);
		}
		function onMastheadPointerLeave() {
			isPointerOverMasthead = false;
			if (isActive && isHeaderOpen) scheduleClose(CLOSE_DELAY_MS);
		}
		function onMastheadFocusIn() {
			if (isActive) openHeader();
		}
		function onMastheadFocusOut() {
			if (isActive && isHeaderOpen) scheduleClose(FAST_CLOSE_DELAY_MS, { forceRestart: true });
		}
		function onDocumentPointerMove(e) {
			if (!isActive || !e) return;
			const y = typeof e.clientY === "number" ? e.clientY : 9999;
			const buttons = typeof e.buttons === "number" ? e.buttons : 0;
			if (!isHeaderOpen) {
				if (y <= TOP_EDGE_TRIGGER_PX && buttons === 0) openHeader();
				return;
			}
			const bottom = getMastheadBottom();
			if (y <= bottom) {
				cancelCloseTimer();
				return;
			}
			if (!isPointerOverMasthead && y > bottom + 8) scheduleClose(CLOSE_DELAY_MS);
		}
		function onRootMouseLeave() {
			if (!isActive || !isHeaderOpen) return;
			isPointerOverMasthead = false;
			scheduleClose(FAST_CLOSE_DELAY_MS, { forceRestart: true });
		}
		function onDocumentClick() {
			if (!isActive || !isHeaderOpen) return;
			if (!isPointerOverMasthead) scheduleClose(FAST_CLOSE_DELAY_MS, { forceRestart: true });
		}
		function onDocumentKeyDown(e) {
			if (!isActive || !isHeaderOpen) return;
			if (e && e.key === "Escape") scheduleClose(FAST_CLOSE_DELAY_MS, { forceRestart: true });
		}
		function onFullscreenChange() {
			sync();
		}
		function ensureTriggerElement() {
			if (triggerEl && triggerEl.isConnected) return triggerEl;
			if (!doc || typeof doc.getElementById !== "function") return null;
			let existing = doc.getElementById(THEATER_TRIGGER_ID);
			if (!existing && typeof doc.createElement === "function") {
				existing = doc.createElement("div");
				existing.id = THEATER_TRIGGER_ID;
				existing.setAttribute?.("aria-hidden", "true");
				(doc.body || doc.documentElement)?.appendChild?.(existing);
			}
			if (existing && existing !== triggerEl) {
				if (triggerEl) triggerEl.removeEventListener?.("pointerenter", onTriggerPointerEnter);
				triggerEl = existing;
				triggerEl.addEventListener?.("pointerenter", onTriggerPointerEnter, { passive: true });
			}
			return triggerEl;
		}
		function getMastheadTagElement() {
			if (mastheadTagEl && mastheadTagEl.isConnected) return mastheadTagEl;
			mastheadTagEl = mastheadEl?.querySelector?.("ytd-masthead") || doc?.querySelector?.("ytd-masthead") || null;
			return mastheadTagEl;
		}
		function setElementDarkProp(el, value) {
			const targets = el?.wrappedJSObject ? [el.wrappedJSObject, el] : [el];
			for (let i = 0; i < targets.length; i++) {
				const target = targets[i];
				if (!target) continue;
				try {
					if ("dark" in target && Boolean(target.dark) !== Boolean(value)) target.dark = Boolean(value);
				} catch {}
			}
		}
		function applyLightModeToMasthead(mastheadTag) {
			if (!mastheadTag) return;
			const darkDescendants = typeof mastheadTag.querySelectorAll === "function" ? mastheadTag.querySelectorAll("[dark]") : [];
			if (!(Boolean(mastheadTag.hasAttribute?.("dark")) || Boolean((mastheadTag.wrappedJSObject || mastheadTag).dark)) && darkDescendants.length === 0) return;
			isSyncingMastheadTheme = true;
			try {
				forcedLightOnMasthead = true;
				setElementDarkProp(mastheadTag, false);
				if (mastheadTag.hasAttribute?.("dark")) mastheadTag.removeAttribute("dark");
				for (let i = 0; i < darkDescendants.length; i++) {
					const child = darkDescendants[i];
					setElementDarkProp(child, false);
					child.removeAttribute?.("dark");
				}
			} finally {
				isSyncingMastheadTheme = false;
			}
		}
		function restoreMastheadThemeIfForced() {
			if (!forcedLightOnMasthead) return;
			forcedLightOnMasthead = false;
			const mastheadTag = getMastheadTagElement();
			if (!mastheadTag) return;
			if (!isPageDarkTheme(doc) && isWatchTheaterModeActive({
				doc,
				isWatchPage
			})) {
				isSyncingMastheadTheme = true;
				try {
					setElementDarkProp(mastheadTag, true);
					mastheadTag.setAttribute?.("dark", "");
				} finally {
					isSyncingMastheadTheme = false;
				}
			}
		}
		function syncMastheadTheme() {
			if (isSyncingMastheadTheme) return;
			const mastheadTag = getMastheadTagElement();
			if (!mastheadTag) return;
			if (isActive && !isPageDarkTheme(doc)) applyLightModeToMasthead(mastheadTag);
			else if (!isActive) restoreMastheadThemeIfForced();
		}
		function setMastheadThemeObservers(shouldObserve) {
			if (!shouldObserve) {
				if (mastheadThemeObserver) {
					mastheadThemeObserver.disconnect();
					mastheadThemeObserver = null;
				}
				if (rootThemeObserver) {
					rootThemeObserver.disconnect();
					rootThemeObserver = null;
				}
				return;
			}
			if (typeof MutationObserver !== "function") return;
			const mastheadTag = getMastheadTagElement();
			if (mastheadTag && !mastheadThemeObserver) {
				mastheadThemeObserver = new MutationObserver(() => {
					if (!isSyncingMastheadTheme) syncMastheadTheme();
				});
				mastheadThemeObserver.observe(mastheadTag, {
					attributes: true,
					attributeFilter: [
						"dark",
						"page-dark-theme",
						"theater"
					]
				});
			}
			if (doc.documentElement && !rootThemeObserver) {
				rootThemeObserver = new MutationObserver(() => {
					if (!isSyncingMastheadTheme) syncMastheadTheme();
				});
				rootThemeObserver.observe(doc.documentElement, {
					attributes: true,
					attributeFilter: ["dark"]
				});
			}
		}
		function bindMasthead() {
			const nextMasthead = doc?.querySelector?.("#masthead-container") || null;
			if (nextMasthead === mastheadEl) return;
			if (mastheadEl) {
				mastheadEl.removeEventListener?.("pointerenter", onMastheadPointerEnter);
				mastheadEl.removeEventListener?.("pointerleave", onMastheadPointerLeave);
				mastheadEl.removeEventListener?.("focusin", onMastheadFocusIn);
				mastheadEl.removeEventListener?.("focusout", onMastheadFocusOut);
			}
			mastheadEl = nextMasthead;
			if (mastheadEl) {
				mastheadEl.addEventListener?.("pointerenter", onMastheadPointerEnter, { passive: true });
				mastheadEl.addEventListener?.("pointerleave", onMastheadPointerLeave, { passive: true });
				mastheadEl.addEventListener?.("focusin", onMastheadFocusIn);
				mastheadEl.addEventListener?.("focusout", onMastheadFocusOut);
			}
		}
		function bindWatchHostObserver() {
			const nextHost = doc?.querySelector?.(WATCH_HOST_SELECTOR) || null;
			if (nextHost === watchHostEl) return;
			if (watchHostObserver) {
				watchHostObserver.disconnect();
				watchHostObserver = null;
			}
			watchHostEl = nextHost;
			if (watchHostEl && typeof MutationObserver === "function") {
				watchHostObserver = new MutationObserver((records) => {
					const prevActive = isActive;
					const nextActive = sync();
					if (Array.isArray(records) && records.some((r) => (prevActive && nextActive || appliedChatWidth !== null) && (r.attributeName === "fixed-panels" || r.attributeName === "full-bleed-player" || r.attributeName === "live-chat-present-and-expanded"))) schedulePlayerResizeSync();
				});
				watchHostObserver.observe(watchHostEl, {
					attributes: true,
					attributeFilter: [
						"theater",
						"fullscreen",
						"hidden",
						"fixed-panels",
						"full-bleed-player",
						"live-chat-present-and-expanded"
					]
				});
			}
		}
		function setActiveInteractionListeners(shouldBind) {
			if (activeListenersBound === shouldBind) return;
			activeListenersBound = shouldBind;
			if (shouldBind) {
				doc.addEventListener?.("pointermove", onDocumentPointerMove, { passive: true });
				doc.addEventListener?.("click", onDocumentClick, { passive: true });
				doc.addEventListener?.("keydown", onDocumentKeyDown, { passive: true });
				doc.documentElement?.addEventListener?.("mouseleave", onRootMouseLeave, { passive: true });
			} else {
				doc.removeEventListener?.("pointermove", onDocumentPointerMove);
				doc.removeEventListener?.("click", onDocumentClick);
				doc.removeEventListener?.("keydown", onDocumentKeyDown);
				doc.documentElement?.removeEventListener?.("mouseleave", onRootMouseLeave);
			}
		}
		function syncChatPanelWidth(onWatchPage) {
			const rawWidth = Number(getChatPanelWidth());
			const clampedWidth = Number.isFinite(rawWidth) ? Math.round(clamp(rawWidth, 240, 600)) : 402;
			const nextWidth = onWatchPage && clampedWidth !== 402 ? clampedWidth : null;
			if (nextWidth === appliedChatWidth) return false;
			appliedChatWidth = nextWidth;
			const root = doc.documentElement;
			if (root) {
				if (nextWidth !== null) {
					root.classList?.add(CHAT_WIDTH_CUSTOM_CLASS);
					root.style?.setProperty?.(CHAT_WIDTH_CSS_VAR, `${nextWidth}px`);
				} else {
					root.classList?.remove(CHAT_WIDTH_CUSTOM_CLASS);
					root.style?.removeProperty?.(CHAT_WIDTH_CSS_VAR);
				}
			}
			return true;
		}
		function syncHideScrollbar(onWatchPage) {
			const nextHidden = Boolean(onWatchPage && isHideScrollbarEnabled());
			if (nextHidden === appliedHideScrollbar) return false;
			appliedHideScrollbar = nextHidden;
			doc.documentElement?.classList?.toggle(HIDE_SCROLLBAR_CLASS, appliedHideScrollbar);
			return true;
		}
		function sync() {
			const enabled = Boolean(isEnabled());
			const onWatchPage = Boolean(isWatchPage());
			const chatWidthChanged = syncChatPanelWidth(onWatchPage);
			const scrollbarChanged = syncHideScrollbar(onWatchPage);
			if (onWatchPage && (enabled || appliedChatWidth !== null)) {
				bindWatchHostObserver();
				if (enabled) bindMasthead();
			} else if (watchHostObserver) {
				watchHostObserver.disconnect();
				watchHostObserver = null;
				watchHostEl = null;
			}
			const nextActive = enabled && isWatchTheaterModeActive({
				doc,
				isWatchPage: () => onWatchPage
			});
			if (nextActive) ensureTriggerElement();
			const activeChanged = nextActive !== isActive;
			if (activeChanged) {
				isActive = nextActive;
				doc.documentElement?.classList?.toggle(THEATER_ACTIVE_CLASS, isActive);
				setActiveInteractionListeners(isActive);
				setMastheadThemeObservers(isActive);
				if (!isActive) closeHeaderImmediate();
			} else if (isActive) setMastheadThemeObservers(true);
			syncMastheadTheme();
			if (activeChanged || chatWidthChanged || scrollbarChanged) schedulePlayerResizeSync();
			return isActive;
		}
		function destroy() {
			cancelCloseTimer();
			clearResizeTriggers();
			setActiveInteractionListeners(false);
			setMastheadThemeObservers(false);
			doc.removeEventListener?.("fullscreenchange", onFullscreenChange);
			if (watchHostObserver) {
				watchHostObserver.disconnect();
				watchHostObserver = null;
			}
			watchHostEl = null;
			restoreMastheadThemeIfForced();
			if (mastheadEl) {
				mastheadEl.removeEventListener?.("pointerenter", onMastheadPointerEnter);
				mastheadEl.removeEventListener?.("pointerleave", onMastheadPointerLeave);
				mastheadEl.removeEventListener?.("focusin", onMastheadFocusIn);
				mastheadEl.removeEventListener?.("focusout", onMastheadFocusOut);
				mastheadEl = null;
			}
			mastheadTagEl = null;
			if (triggerEl) {
				triggerEl.removeEventListener?.("pointerenter", onTriggerPointerEnter);
				triggerEl.remove?.();
				triggerEl = null;
			}
			isActive = false;
			isHeaderOpen = false;
			isPointerOverMasthead = false;
			appliedChatWidth = null;
			appliedHideScrollbar = false;
			doc.documentElement?.classList?.remove(THEATER_ACTIVE_CLASS, THEATER_HEADER_OPEN_CLASS, CHAT_WIDTH_CUSTOM_CLASS, HIDE_SCROLLBAR_CLASS);
			doc.documentElement?.style?.removeProperty?.(CHAT_WIDTH_CSS_VAR);
		}
		doc.addEventListener?.("fullscreenchange", onFullscreenChange, { passive: true });
		return {
			sync,
			openHeader,
			closeHeader: closeHeaderImmediate,
			destroy,
			isActive: () => isActive,
			isHeaderOpen: () => isHeaderOpen,
			getAppliedChatWidth: () => appliedChatWidth,
			isScrollbarHidden: () => appliedHideScrollbar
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
	var MICRO_SEEK_TOLERANCE_SEC = 2.5;
	var MICRO_SEEK_EXTRAPOLATION_MAX_MS = 3e3;
	/**
	* Returns true when a `<video>` `seeking` event targets essentially the same playback
	* position as the ongoing stream (e.g. YouTube MSE resolution/quality switch or buffer
	* flush), so Flow Chat & Virtual Chat do not wipe buffered replay messages.
	*/
	function isInPlaceMicroSeek(targetSec, snapshot, nowMs = performance.now()) {
		if (!Number.isFinite(targetSec) || !snapshot || !Number.isFinite(snapshot.timeSec)) return false;
		if (Math.abs(targetSec - snapshot.timeSec) < MICRO_SEEK_TOLERANCE_SEC) return true;
		if (snapshot.paused) return false;
		const elapsedMs = Math.max(0, nowMs - snapshot.perfMs);
		if (elapsedMs > MICRO_SEEK_EXTRAPOLATION_MAX_MS) return false;
		const rate = Number.isFinite(snapshot.rate) && snapshot.rate > 0 ? snapshot.rate : 1;
		const expectedSec = snapshot.timeSec + elapsedMs / 1e3 * rate;
		return Math.abs(targetSec - expectedSec) < MICRO_SEEK_TOLERANCE_SEC;
	}
	function initPlayerFrame({ isEmbed = false, onOptimizerSettingsChange = null } = {}) {
		let settings = loadSettings();
		let persistedEnabled = settings.enabled;
		if (isEmbed) settings = Object.assign({}, settings, { enabled: false });
		let playerEl = null;
		let videoEl = null;
		let unbindAutoHide = null;
		function syncAutoHide() {
			if (isEmbed && settings.holodexAutoHide && videoEl) unbindAutoHide ??= bindEmbedAutoHide(videoEl);
			else {
				unbindAutoHide?.();
				unbindAutoHide = null;
			}
		}
		let overlayEl = null;
		let resizeObserver = null;
		let bootstrapObserver = null;
		let bootstrapTimeoutId = null;
		let titleLinkObserver = null;
		let videoChangeRecheckTimer = null;
		let playerWidth = 0;
		let playerHeight = 0;
		let videoBounds = null;
		let chatFrameEl = null;
		let chatFrameWindow = null;
		let chatFrameIsReplay = null;
		let lastSentChatActive = null;
		let lastPlaybackSyncPerf = 0;
		let lastPlaybackSnapshot = null;
		let suppressedCurrentSeek = false;
		let overlayStyleCache = null;
		const seenFlowMsgIds = createGenerationalSet(1e4);
		function filterUniqueFlowMessages(batch) {
			if (!Array.isArray(batch) || batch.length === 0) return [];
			const out = [];
			for (let i = 0; i < batch.length; i++) {
				const msg = batch[i];
				if (!msg) continue;
				if (msg.id && !seenFlowMsgIds.remember(msg.id)) continue;
				out.push(msg);
			}
			return out;
		}
		const metricsCache = createMetricsCache();
		function getComputedFontSizePx() {
			if (settings.sizeMode === "fixed") return settings.fontSize;
			const h = videoBounds?.height || 720;
			return Math.max(12, Math.round(h * (settings.fontSize / 720)));
		}
		function applyOverlayStyles(force = false) {
			if (!overlayEl) return;
			document.documentElement.classList.toggle("ytfc-no-hover-dimming", settings.disableHoverDimming);
			const bounds = getVideoBounds(playerWidth, playerHeight, videoEl);
			const inset = `${(playerHeight - bounds.height) / 2}px ${(playerWidth - bounds.width) / 2}px`;
			videoBounds = bounds;
			if (force || !overlayStyleCache || overlayStyleCache.el !== overlayEl) overlayStyleCache = {
				el: overlayEl,
				inset: null,
				flowAlign: settings.flowAlign,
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
			if (c.inset !== inset) {
				c.inset = inset;
				overlayEl.style.inset = inset;
			}
			if (c.flowAlign !== settings.flowAlign) {
				c.flowAlign = settings.flowAlign;
				danmaku.clearAllComments();
			}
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
			return videoBounds;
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
			writeVirtualChatModeHint(nextOptVirtualChat);
			if (postToChatFrame({
				type: "CHAT_RELOAD_FOR_MODE",
				optVirtualChat: nextOptVirtualChat
			})) return;
			setTimeout(() => {
				try {
					const iframe = document.querySelector("iframe#chatframe");
					if (iframe?.contentWindow) iframe.contentWindow.location.reload();
				} catch {}
			}, 60);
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
			syncAutoHide();
			theaterHeader?.sync();
			autoLike?.sync();
			playerUI.updateControlIndicators();
			danmaku.enforceCommentLimit();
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
			return isWatchPagePath(p);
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
			const flexyId = document.querySelector("ytd-watch-flexy, ytd-watch-grid")?.getAttribute("video-id") || "";
			if (flexyId) return flexyId;
			return "";
		}
		let watchChatMonitor = null;
		let theaterHeader = null;
		let autoLike = null;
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
		if (!isEmbed) {
			watchChatMonitor = createWatchChatMonitor({
				getPlayerEl: () => playerEl,
				getVideoEl: () => videoEl,
				getVideoId: getCurrentWatchVideoId,
				isWatchPage: isWatchLikePage,
				onFallbackChange: () => {
					syncChatFrameState(true);
				}
			});
			theaterHeader = createTheaterHeaderController({
				isWatchPage: isWatchLikePage,
				isEnabled: () => settings.theaterHideHeader,
				isHideScrollbarEnabled: () => settings.hideScrollbar,
				getChatPanelWidth: () => settings.chatPanelWidth
			});
			autoLike = createAutoLikeController({
				isWatchPage: isWatchLikePage,
				isEnabled: () => settings.autoLikeSubscribed,
				getVideoId: getCurrentWatchVideoId
			});
		}
		function resolveChatFrameWindow() {
			if (chatFrameEl && chatFrameEl.isConnected && isLiveChatIframeActive(chatFrameEl)) {
				const cw = chatFrameEl.contentWindow;
				if (cw && !cw.closed) {
					if (chatFrameWindow !== cw) {
						chatFrameWindow = cw;
						lastSentChatActive = null;
					}
					return cw;
				}
			}
			let domWin = null;
			let domEl = null;
			try {
				const iframes = document.querySelectorAll("iframe#chatframe");
				for (let i = 0; i < iframes.length; i++) if (isLiveChatIframeActive(iframes[i]) && iframes[i].contentWindow) {
					domEl = iframes[i];
					domWin = iframes[i].contentWindow;
					break;
				}
				if (!domWin) for (let i = 0; i < iframes.length; i++) {
					const cw = iframes[i].contentWindow;
					if (cw && !cw.closed) {
						domEl = iframes[i];
						domWin = cw;
						break;
					}
				}
			} catch {
				domWin = null;
				domEl = null;
			}
			if (domWin) {
				chatFrameEl = domEl;
				if (chatFrameWindow !== domWin) {
					chatFrameWindow = domWin;
					lastSentChatActive = null;
				}
				return domWin;
			}
			chatFrameEl = null;
			try {
				if (chatFrameWindow && !chatFrameWindow.closed) return chatFrameWindow;
			} catch {}
			chatFrameWindow = null;
			chatFrameIsReplay = null;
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
			if (!force && chatFrameIsReplay === false) return;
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
		function notifyChatFrameSeek(phase, currentTimeMs = null) {
			if (isEmbed) {
				directChatClient.handleSeek(phase, currentTimeMs);
				return;
			}
			if (watchChatMonitor?.isFallbackActive()) directChatClient.handleSeek(phase, currentTimeMs);
			postToChatFrame({
				type: "CHAT_SEEK",
				phase,
				currentTimeMs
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
		function recordVideoPlaybackSnapshot() {
			if (!videoEl) {
				lastPlaybackSnapshot = null;
				return;
			}
			const timeSec = Number(videoEl.currentTime);
			if (!Number.isFinite(timeSec)) return;
			lastPlaybackSnapshot = {
				timeSec,
				perfMs: performance.now(),
				rate: Number(videoEl.playbackRate) || 1,
				paused: Boolean(videoEl.paused || videoEl.ended)
			};
		}
		function onVideoPause() {
			recordVideoPlaybackSnapshot();
			danmaku.syncPlaybackState();
			syncChatFrameState();
			postPlaybackSync(true);
		}
		function onVideoPlay() {
			recordVideoPlaybackSnapshot();
			danmaku.syncPlaybackState();
			syncChatFrameState();
			postPlaybackSync(true);
			if (isEmbed && !playerUI.isControlBarButtonConnected()) try {
				playerUI.ensureControlBarButton();
				playerUI.ensureEmbedBottomSheetIntegration();
			} catch {}
		}
		function onVideoRateChange() {
			recordVideoPlaybackSnapshot();
			danmaku.syncPlaybackState();
			postPlaybackSync(true);
		}
		function onVideoTimeUpdate() {
			recordVideoPlaybackSnapshot();
			postPlaybackSync(false);
		}
		function onVideoSeeking() {
			const targetSec = videoEl ? Number(videoEl.currentTime) : NaN;
			if (isInPlaceMicroSeek(targetSec, lastPlaybackSnapshot, performance.now())) {
				suppressedCurrentSeek = true;
				return;
			}
			suppressedCurrentSeek = false;
			seenFlowMsgIds.clear();
			danmaku.clearAllComments();
			danmaku.suppressFor(450);
			notifyChatFrameSeek("seeking", Number.isFinite(targetSec) ? Math.round(targetSec * 1e3) : null);
		}
		function onVideoSeeked() {
			const targetSec = videoEl ? Number(videoEl.currentTime) : NaN;
			const wasSuppressed = suppressedCurrentSeek;
			suppressedCurrentSeek = false;
			recordVideoPlaybackSnapshot();
			danmaku.syncPlaybackState();
			syncChatFrameState();
			if (!wasSuppressed) notifyChatFrameSeek("seeked", Number.isFinite(targetSec) ? Math.round(targetSec * 1e3) : null);
			postPlaybackSync(true);
		}
		function onVideoResize() {
			applyOverlayStyles();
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
				videoEl.removeEventListener("resize", onVideoResize);
				videoEl.removeEventListener("loadedmetadata", onVideoResize);
				if (isEmbed) {
					videoEl.removeEventListener("emptied", onEmbedVideoMetaChange);
					videoEl.removeEventListener("loadedmetadata", onEmbedVideoMetaChange);
					videoEl.removeEventListener("durationchange", onEmbedVideoMetaChange);
				}
			}
			unbindAutoHide?.();
			unbindAutoHide = null;
			videoEl = video;
			syncAutoHide();
			lastPlaybackSnapshot = null;
			suppressedCurrentSeek = false;
			if (!videoEl) return;
			videoEl.addEventListener("pause", onVideoPause);
			videoEl.addEventListener("ended", onVideoPause);
			videoEl.addEventListener("play", onVideoPlay);
			videoEl.addEventListener("playing", onVideoPlay);
			videoEl.addEventListener("ratechange", onVideoRateChange);
			videoEl.addEventListener("timeupdate", onVideoTimeUpdate);
			videoEl.addEventListener("seeking", onVideoSeeking);
			videoEl.addEventListener("seeked", onVideoSeeked);
			videoEl.addEventListener("resize", onVideoResize);
			videoEl.addEventListener("loadedmetadata", onVideoResize);
			if (isEmbed) {
				videoEl.addEventListener("emptied", onEmbedVideoMetaChange);
				videoEl.addEventListener("loadedmetadata", onEmbedVideoMetaChange);
				videoEl.addEventListener("durationchange", onEmbedVideoMetaChange);
			}
			recordVideoPlaybackSnapshot();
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
			theaterHeader?.sync();
			autoLike?.stopForNavigation();
			directChatClient.destroy();
			if (resizeObserver) {
				resizeObserver.disconnect();
				resizeObserver = null;
			}
			playerUI.detach();
			bindVideoEvents(null);
			document.documentElement.classList.remove("ytfc-no-hover-dimming");
			playerEl = null;
			overlayEl = null;
			overlayStyleCache = null;
			playerWidth = 0;
			playerHeight = 0;
			chatFrameEl = null;
			chatFrameWindow = null;
			chatFrameIsReplay = null;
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
			theaterHeader?.sync();
			autoLike?.sync();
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
				if (typeof data.isReplay === "boolean") chatFrameIsReplay = data.isReplay;
				watchChatMonitor?.notifyChatFrameReady();
				ensurePlayerAttached();
				syncChatFrameState(true);
				return;
			}
			if (data.type === "CHAT_VIRTUAL_MODE_CHANGED" && typeof data.optVirtualChat === "boolean") {
				if (settings.optVirtualChat !== data.optVirtualChat) {
					settings = sanitizeSettings(Object.assign({}, settings, { optVirtualChat: data.optVirtualChat }));
					settingsPanel.syncSettingsPanelUI();
				}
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
			autoLike?.sync();
		});
		if (typeof GM_addValueChangeListener === "function") GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal, remote) => {
			if (!remote) return;
			const incoming = sanitizeSettings(newVal);
			persistedEnabled = incoming.enabled;
			if (isEmbed) settings = Object.assign(incoming, { enabled: settings.enabled });
			else settings = incoming;
			applyOverlayStyles();
			syncAutoHide();
			theaterHeader?.sync();
			autoLike?.sync();
			playerUI.updateControlIndicators();
			danmaku.enforceCommentLimit();
			if (!settings.enabled) danmaku.clearAllComments();
			else {
				if (!settings.showSuperChat) danmaku.clearCommentsByKind(["superchat", "supersticker"]);
				if (!settings.showMembership) danmaku.clearCommentsByKind(["membership"]);
			}
			syncChatFrameState();
			settingsPanel.syncSettingsPanelUI();
		});
		if (!isEmbed) {
			window.addEventListener("yt-navigate-start", () => {
				watchChatMonitor?.resetForNavigation();
				theaterHeader?.sync();
				autoLike?.stopForNavigation();
				directChatClient.sync();
			});
			window.addEventListener("yt-page-data-updated", () => {
				autoLike?.sync();
			});
		}
		window.addEventListener("yt-navigate-finish", () => {
			seenFlowMsgIds.clear();
			danmaku.clearAllComments();
			chatFrameWindow = null;
			lastSentChatActive = null;
			lastPlaybackSnapshot = null;
			suppressedCurrentSeek = false;
			danmaku.suppressFor(800);
			if (isWatchLikePage()) {
				injectStyles();
				theaterHeader?.sync();
				watchChatMonitor?.resetForNavigation();
				autoLike?.resetForNavigation();
				directChatClient.handleVideoChange();
				startPlayerBootstrap();
				setTimeout(() => {
					if (isWatchLikePage()) {
						attachToPlayer();
						watchChatMonitor?.evaluateNow();
						autoLike?.sync();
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
		if (isWatchLikePage()) {
			injectStyles();
			theaterHeader?.sync();
			autoLike?.sync();
			startPlayerBootstrap();
		}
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
