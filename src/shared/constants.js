// ---------------------------------------------------------------------------
// Constants & Default Settings
// ---------------------------------------------------------------------------

export const STORAGE_KEY = 'ytfc_settings_v1';
export const MSG_FLAG = '__ytFlowChat';
export const MAX_CONCURRENT_COMMENTS = 120;
export const LOW_CPU_COMMENT_LIMIT = 36;
export const BATCH_FLUSH_INTERVAL_MS = 180;
export const EMBED_SLICE_INTERVAL_MS = 480;
export const MAX_WAAPI_DELAY_MS = 600;
export const MAX_WIDTH_CACHE = 30000;
export const MAX_EMOJI_CACHE = 1000;
export const MAX_TEXT_NODE_POOL = 300;
export const MAX_RICH_NODE_POOL = 200;
export const MAX_SPAN_NODE_POOL = 400;
export const MAX_EMOJI_IMG_POOL = 400;
export const MAX_CHAT_ROW_POOL = 400;
export const VIRTUAL_CHAT_MAX_HISTORY = 250;
export const VIRTUAL_CHAT_TRIM_BATCH = 150;
export const VIRTUAL_CHAT_PAUSED_MAX_HISTORY = 500;
export const DEFAULT_ACCENT_SUPERCHAT = '#1e88e5';
export const DEFAULT_ACCENT_MEMBERSHIP = '#0f9d58';
export const DEFAULT_CHAT_PANEL_WIDTH = 402;
export const MIN_CHAT_PANEL_WIDTH = 240;
export const MAX_CHAT_PANEL_WIDTH = 600;
export const CHAT_WIDTH_PRESETS = [
  { label: '細め (300px)', value: 300 },
  { label: '標準 (402px)', value: DEFAULT_CHAT_PANEL_WIDTH },
  { label: '広め (480px)', value: 480 },
];

export const FONT_PRESETS = [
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

export const COLOR_PRESETS = [
  { label: '白', value: '#ffffff' },
  { label: '黄', value: '#fff176' },
  { label: '水色', value: '#80deea' },
  { label: '薄緑', value: '#a5d6a7' },
  { label: 'ピンク', value: '#f48fb1' },
  { label: '橙', value: '#ffcc80' },
  { label: '赤', value: '#ff8a80' },
  { label: '金', value: '#ffd54f' },
];

export const AREA_PRESETS = [
  { label: '100%（全画面）', value: 100 },
  { label: '75%', value: 75 },
  { label: '50%', value: 50 },
  { label: '35%', value: 35 },
];

export const DEFAULT_SETTINGS = Object.freeze({
  enabled: true,
  showSuperChat: false,
  showMembership: false,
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
  flowAlign: 'top',
  // Lightweighting Optimizer Settings
  optVirtualChat: true, // Replace Polymer /live_chat list with lightweight DOM list + direct Flow Chat bridge
  optLowCpu: true, // Limit simultaneous overlay animations on busy streams
  optCpuTamer: true, // Coalesce timers via requestAnimationFrame & throttle background tabs
  optResourceLocks: true, // Release Web Locks & auto-close idle IndexedDB handles in background tabs
  optRenderLite: true, // Disable Ambient Mode canvas, rolling counters, offscreen layout/paint & bg animations
  optDisableTicker: true, // Strip & hide heavy Polymer Super Chat ticker (eliminates continuous repaint CPU spikes)
  optHideChatAvatars: false, // Optionally hide author avatars in virtual chat for extra lightweighting
  theaterHideHeader: true, // Auto-hide YouTube masthead in theater mode & reveal on top-edge hover
  hideScrollbar: true, // Hide scrollbars on watch pages & live chat so full width is usable
  disableHoverDimming: false,
  holodexAutoHide: false,
  autoLikeSubscribed: true, // Auto-like videos and live streams from subscribed channels
  chatPanelWidth: DEFAULT_CHAT_PANEL_WIDTH, // 240..600 px (402 = YouTube default width)
  // Virtual Chat Appearance Settings
  chatFontPreset: 'gothic', // Reuses FONT_PRESETS ids
  chatCustomFont: '', // Optional arbitrary font name for chat panel
  chatAvatarSize: 24, // 14..40 px
  chatTwoLine: false, // false: inline 1-line, true: 2-line (line 1: time+author, line 2: message)
  chatShowTime: false, // default hidden
  chatShowAuthor: true, // show/hide author name & badges
  chatTimeFontSize: 11, // 9..20 px
  chatAuthorFontSize: 13, // 10..24 px
  chatMessageFontSize: 13, // 10..28 px
  chatRowPaddingY: 3, // 0..10 px (vertical padding per chat row)
  chatRowPaddingX: 10, // 4..20 px (horizontal padding per chat row)
  chatAvatarGap: 6, // 2..14 px (gap between avatar and text)
  chatLineHeight: 1.25, // 1.05..1.6 (text line-height)
});
