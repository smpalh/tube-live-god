// ---------------------------------------------------------------------------
// Custom Settings Panel Builder & Live UI State Sync
// ---------------------------------------------------------------------------

import {
  AREA_PRESETS,
  CHAT_WIDTH_PRESETS,
  COLOR_PRESETS,
  DEFAULT_CHAT_PANEL_WIDTH,
  DEFAULT_SETTINGS,
  FONT_PRESETS,
  MAX_CHAT_PANEL_WIDTH,
  MIN_CHAT_PANEL_WIDTH,
} from '../shared/constants.js';
import { createFlowIconSvg, el } from '../shared/dom.js';

function stopHotkeyPropagation(e) {
  e.stopPropagation();
}

export function createSettingsPanelController({
  isEmbed,
  getSettings,
  getComputedFontSizePx,
  updateSettings,
  onTriggerDemo,
  onRequestCloseClassic,
}) {
  // References inside our custom panel for live UI sync
  const panelRefs = {};

  function syncSettingsPanelUI() {
    if (!panelRefs.root) return;
    const settings = getSettings();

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
      sw.classList.toggle(
        'ytfc-active',
        sw.dataset.color.toLowerCase() === settings.textColor.toLowerCase(),
      );
    }

    panelRefs.shadowRange.value = String(settings.shadowSize);
    panelRefs.shadowVal.textContent =
      settings.shadowSize <= 0 ? 'なし (0px)' : `${settings.shadowSize.toFixed(1)}px`;

    panelRefs.opacityRange.value = String(Math.round(settings.opacity * 100));
    panelRefs.opacityVal.textContent = `${Math.round(settings.opacity * 100)}%`;

    panelRefs.standardEmojiOpacityRange.value = String(
      Math.round(settings.standardEmojiOpacity * 100),
    );
    panelRefs.standardEmojiOpacityVal.textContent = `${Math.round(settings.standardEmojiOpacity * 100)}%`;

    panelRefs.customEmojiOpacityRange.value = String(Math.round(settings.customEmojiOpacity * 100));
    panelRefs.customEmojiOpacityVal.textContent = `${Math.round(settings.customEmojiOpacity * 100)}%`;

    panelRefs.durationRange.value = String(settings.duration);
    panelRefs.durationVal.textContent = `${settings.duration.toFixed(1)}秒`;

    panelRefs.areaSelect.value = String(settings.displayArea);
    panelRefs.alignSelect.value = settings.flowAlign;

    panelRefs.optVirtualChatSwitch.setAttribute('aria-checked', String(settings.optVirtualChat));
    panelRefs.optVirtualChatVal.textContent = settings.optVirtualChat ? 'ON' : 'OFF';

    panelRefs.optLowCpuSwitch.setAttribute('aria-checked', String(settings.optLowCpu));
    panelRefs.optLowCpuVal.textContent = settings.optLowCpu ? 'ON' : 'OFF';

    panelRefs.optCpuTamerSwitch.setAttribute('aria-checked', String(settings.optCpuTamer));
    panelRefs.optCpuTamerVal.textContent = settings.optCpuTamer ? 'ON' : 'OFF';

    panelRefs.optResourceLocksSwitch.setAttribute(
      'aria-checked',
      String(settings.optResourceLocks),
    );
    panelRefs.optResourceLocksVal.textContent = settings.optResourceLocks ? 'ON' : 'OFF';

    panelRefs.optRenderLiteSwitch.setAttribute('aria-checked', String(settings.optRenderLite));
    panelRefs.optRenderLiteVal.textContent = settings.optRenderLite ? 'ON' : 'OFF';

    panelRefs.optDisableTickerSwitch.setAttribute(
      'aria-checked',
      String(settings.optDisableTicker),
    );
    panelRefs.optDisableTickerVal.textContent = settings.optDisableTicker ? 'ON' : 'OFF';

    panelRefs.theaterHideHeaderSwitch.setAttribute(
      'aria-checked',
      String(settings.theaterHideHeader),
    );
    panelRefs.theaterHideHeaderVal.textContent = settings.theaterHideHeader ? 'ON' : 'OFF';

    panelRefs.hideScrollbarSwitch.setAttribute('aria-checked', String(settings.hideScrollbar));
    panelRefs.hideScrollbarVal.textContent = settings.hideScrollbar ? 'ON' : 'OFF';

    panelRefs.disableHoverDimmingSwitch.setAttribute(
      'aria-checked',
      String(settings.disableHoverDimming),
    );
    panelRefs.disableHoverDimmingVal.textContent = settings.disableHoverDimming ? 'ON' : 'OFF';
    panelRefs.holodexAutoHideSwitch.setAttribute('aria-checked', String(settings.holodexAutoHide));
    panelRefs.holodexAutoHideVal.textContent = settings.holodexAutoHide ? 'ON' : 'OFF';

    panelRefs.autoLikeSubscribedSwitch.setAttribute(
      'aria-checked',
      String(settings.autoLikeSubscribed),
    );
    panelRefs.autoLikeSubscribedVal.textContent = settings.autoLikeSubscribed ? 'ON' : 'OFF';

    if (document.activeElement !== panelRefs.chatPanelWidthInput) {
      panelRefs.chatPanelWidthInput.value = String(settings.chatPanelWidth);
    }
    panelRefs.chatPanelWidthVal.textContent =
      settings.chatPanelWidth === DEFAULT_CHAT_PANEL_WIDTH
        ? `${settings.chatPanelWidth}px（標準）`
        : `${settings.chatPanelWidth}px`;
    for (const btn of panelRefs.chatWidthPresetBtns) {
      btn.setAttribute(
        'aria-pressed',
        String(Number(btn.dataset.width) === settings.chatPanelWidth),
      );
    }

    // Chat Design Tab
    panelRefs.chatFontSelect.value = settings.chatFontPreset;
    if (document.activeElement !== panelRefs.chatCustomFontInput) {
      panelRefs.chatCustomFontInput.value = settings.chatCustomFont;
    }

    const showAvatars = !settings.optHideChatAvatars;
    panelRefs.chatShowAvatarsSwitch.setAttribute('aria-checked', String(showAvatars));
    panelRefs.chatShowAvatarsVal.textContent = showAvatars ? 'ON' : 'OFF';

    panelRefs.chatAvatarSizeRange.value = String(settings.chatAvatarSize);
    panelRefs.chatAvatarSizeVal.textContent = `${settings.chatAvatarSize}px`;

    panelRefs.chatTwoLineSwitch.setAttribute('aria-checked', String(settings.chatTwoLine));
    panelRefs.chatTwoLineVal.textContent = settings.chatTwoLine ? '2行' : '1行';

    panelRefs.chatShowTimeSwitch.setAttribute('aria-checked', String(settings.chatShowTime));
    panelRefs.chatShowTimeVal.textContent = settings.chatShowTime ? '表示' : '非表示';

    panelRefs.chatShowAuthorSwitch.setAttribute('aria-checked', String(settings.chatShowAuthor));
    panelRefs.chatShowAuthorVal.textContent = settings.chatShowAuthor ? '表示' : '非表示';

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
    const panel = el('div', {
      className: 'ytp-panel ytfc-settings-panel',
      hidden: isModal ? undefined : '',
    });

    // Header matching native YouTube sub-panels (Quality / Playback speed) or modal dialog
    const headerTitle = el('span', {
      className: 'ytp-panel-title',
      textContent: 'コメント流し・軽量化',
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
          onRequestCloseClassic();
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
        updateSettings({ enabled: !getSettings().enabled }, { refreshPanel: true });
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
        updateSettings({ showSuperChat: !getSettings().showSuperChat }, { refreshPanel: true });
      },
    });
    const superChatRow = el('div', { className: 'ytfc-row-inline' }, [
      el('div', { className: 'ytfc-label', style: { gap: '8px' } }, [
        'スーパーチャットを流す',
        superChatVal,
      ]),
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
        updateSettings({ showMembership: !getSettings().showMembership }, { refreshPanel: true });
      },
    });
    const membershipRow = el('div', { className: 'ytfc-row-inline' }, [
      el('div', { className: 'ytfc-label', style: { gap: '8px' } }, [
        'メンバーシップを流す',
        membershipVal,
      ]),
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
      FONT_PRESETS.map((p) => el('option', { value: p.id, textContent: p.label })),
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
        updateSettings(
          { shadowSize: Number(e.target.value) },
          { preview: true, refreshPanel: true },
        );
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
        updateSettings(
          { opacity: Number(e.target.value) / 100 },
          { preview: true, refreshPanel: true },
        );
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
        updateSettings(
          { standardEmojiOpacity: Number(e.target.value) / 100 },
          { preview: true, refreshPanel: true },
        );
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
        updateSettings(
          { customEmojiOpacity: Number(e.target.value) / 100 },
          { preview: true, refreshPanel: true },
        );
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
          updateSettings(
            { displayArea: Number(e.target.value) },
            { preview: true, refreshPanel: true },
          );
        },
      },
      AREA_PRESETS.map((a) => el('option', { value: String(a.value), textContent: a.label })),
    );
    const areaRow = el('div', { className: 'ytfc-row' }, [
      el('div', { className: 'ytfc-label', textContent: '表示領域' }),
      areaSelect,
    ]);

    const alignSelect = el(
      'select',
      {
        className: 'ytfc-select',
        'aria-label': '表示位置',
        onChange: (e) => {
          updateSettings({ flowAlign: e.target.value }, { preview: true, refreshPanel: true });
        },
      },
      [
        el('option', { value: 'top', textContent: '上詰め' }),
        el('option', { value: 'bottom', textContent: '下詰め' }),
      ],
    );
    const alignRow = el('div', { className: 'ytfc-row' }, [
      el('div', { className: 'ytfc-label', textContent: '表示位置' }),
      alignSelect,
    ]);

    // 9. Footer Actions (Test Comment & Reset)
    const testBtn = el('button', {
      type: 'button',
      className: 'ytfc-btn',
      textContent: 'テストコメント表示',
      onClick: (e) => {
        e.stopPropagation();
        onTriggerDemo();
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
          { preview: true, refreshPanel: true },
        );
      },
    });
    const actionsRow = el('div', { className: 'ytfc-actions' }, [testBtn, resetBtn]);

    // ---- Lightweighting Optimizer Tab ----
    function buildOptimizerSwitchRow(key, label, desc) {
      const valEl = el('span', { className: 'ytfc-val' });
      const switchEl = el('button', {
        type: 'button',
        role: 'switch',
        className: 'ytfc-switch',
        'aria-label': label,
        'aria-checked': String(settings[key]),
        onClick: (e) => {
          e.stopPropagation();
          updateSettings({ [key]: !getSettings()[key] }, { refreshPanel: true });
        },
      });
      const row = el('div', { className: 'ytfc-opt-item' }, [
        el('div', { className: 'ytfc-row-inline' }, [
          el('div', { className: 'ytfc-label', style: { gap: '8px' } }, [label, valEl]),
          switchEl,
        ]),
        el('div', { className: 'ytfc-opt-desc', textContent: desc }),
      ]);
      return { row, switchEl, valEl };
    }

    const optVirtualChat = buildOptimizerSwitchRow(
      'optVirtualChat',
      '軽量独自チャット',
      'Polymer チャット描画を停止し、軽量な独自 DOM リストへ置換＋弾幕へ直接連携します（切替時にチャット欄のみ自動で切り替わります）。',
    );
    const optLowCpu = buildOptimizerSwitchRow(
      'optLowCpu',
      '低 CPU モード',
      '動画上に同時に流すコメントを最大36件に抑えます。通常コメントを優先し、スパチャやメンバーシップは表示を有効にした場合も空き枠だけに流します。',
    );
    const optCpuTamer = buildOptimizerSwitchRow(
      'optCpuTamer',
      'CPU タイマー最適化',
      'チャット画面のタイマーをまとめ、背景タブでの実行頻度を抑えます。',
    );
    const optResourceLocks = buildOptimizerSwitchRow(
      'optResourceLocks',
      'リソースロック解除',
      'チャット画面で Web Locks の保持を避け、非表示時に未使用の IndexedDB 接続を閉じます。',
    );
    const optRenderLite = buildOptimizerSwitchRow(
      'optRenderLite',
      '描画・メモリ軽量化',
      '視聴中の関連動画プレビューを一時停止し、背景発光や視聴者数のアニメーションを抑えます。画面外のコメントや関連動画は描画を遅らせます。',
    );
    const optDisableTicker = buildOptimizerSwitchRow(
      'optDisableTicker',
      'スパチャティッカー停止',
      'チャット上部に固定されるスパチャ・メンシの進行バー再描画ループを停止し、スパチャ発生時の CPU 上昇を抑えます（本文はチャット欄へ表示）。',
    );
    const theaterHideHeader = buildOptimizerSwitchRow(
      'theaterHideHeader',
      'シアター時ヘッダー自動非表示',
      'シアターモード時に上部ヘッダーを非表示にしてプレイヤーとチャットの表示領域を広げます。画面上端へマウスを合わせるとヘッダーを表示します。',
    );
    const hideScrollbar = buildOptimizerSwitchRow(
      'hideScrollbar',
      'スクロールバーを非表示',
      '視聴ページ右端のスクロールバーを非表示にして画面の削れを防ぎます（ホイールやキーボードで通常どおりスクロールできます）。',
    );
    const disableHoverDimming = buildOptimizerSwitchRow(
      'disableHoverDimming',
      'ホバー時の暗転を無効化',
      '動画にマウスを重ねたとき、操作ボタンは表示したまま、映像にかかる影を消します。',
    );
    const holodexAutoHide = buildOptimizerSwitchRow(
      'holodexAutoHide',
      '操作バーの非表示をYouTubeに合わせる',
      '再生中、マウスを止めると約3秒後に、プレイヤーから離すとすぐにタイトルと操作バーを隠します。',
    );
    const autoLikeSubscribed = buildOptimizerSwitchRow(
      'autoLikeSubscribed',
      '登録チャンネルを自動高評価',
      '登録しているチャンネルの動画やライブを視聴しているときに自動で高評価します（すでに高評価・低評価済みの場合は変更しません）。',
    );

    // ---- Display / Layout Tab ----
    const chatPanelWidthVal = el('span', { className: 'ytfc-val' });
    const chatWidthPresetBtns = CHAT_WIDTH_PRESETS.map((preset) => {
      const btn = el('button', {
        type: 'button',
        className: 'ytfc-seg-btn',
        textContent: preset.label,
        onClick: (e) => {
          e.stopPropagation();
          updateSettings({ chatPanelWidth: preset.value }, { refreshPanel: true });
          chatPanelWidthInput.value = String(preset.value);
        },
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
    const chatPanelWidthInput = el('input', {
      type: 'number',
      inputmode: 'numeric',
      className: 'ytfc-text-input ytfc-number-input',
      min: String(MIN_CHAT_PANEL_WIDTH),
      max: String(MAX_CHAT_PANEL_WIDTH),
      step: '1',
      placeholder: String(DEFAULT_CHAT_PANEL_WIDTH),
      'aria-label': 'チャット欄の横幅（px）',
      onKeydown: (e) => {
        stopHotkeyPropagation(e);
        if (e.key === 'Enter') {
          commitChatPanelWidthInput();
        }
      },
      onKeyup: stopHotkeyPropagation,
      onKeypress: stopHotkeyPropagation,
      onInput: (e) => {
        const raw = e.target.value.trim();
        if (!raw) return;
        const parsed = Number(raw);
        if (
          Number.isFinite(parsed) &&
          parsed >= MIN_CHAT_PANEL_WIDTH &&
          parsed <= MAX_CHAT_PANEL_WIDTH
        ) {
          updateSettings({ chatPanelWidth: Math.round(parsed) }, { refreshPanel: true });
        }
      },
      onChange: commitChatPanelWidthInput,
      onBlur: commitChatPanelWidthInput,
    });
    const chatPanelWidthField = el('div', { className: 'ytfc-number-field' }, [
      chatPanelWidthInput,
      el('span', { className: 'ytfc-number-unit', textContent: 'px' }),
      el('span', {
        className: 'ytfc-number-hint',
        textContent: `${MIN_CHAT_PANEL_WIDTH}〜${MAX_CHAT_PANEL_WIDTH}`,
      }),
    ]);
    const chatPanelWidthRow = el('div', { className: 'ytfc-opt-item' }, [
      el('div', { className: 'ytfc-row' }, [
        el('div', { className: 'ytfc-label' }, ['チャット欄の横幅', chatPanelWidthVal]),
        chatPanelWidthField,
        el('div', { className: 'ytfc-segmented ytfc-segmented-3' }, chatWidthPresetBtns),
      ]),
      el('div', {
        className: 'ytfc-opt-desc',
        textContent:
          'チャット表示中の横幅を数値（px）で指定します。細くするとシアター時のプレイヤーがさらに大きく表示されます。',
      }),
    ]);
    const displayResetBtn = el('button', {
      type: 'button',
      className: 'ytfc-btn',
      textContent: '表示設定を初期化',
      onClick: (e) => {
        e.stopPropagation();
        updateSettings(
          {
            theaterHideHeader: DEFAULT_SETTINGS.theaterHideHeader,
            hideScrollbar: DEFAULT_SETTINGS.hideScrollbar,
            disableHoverDimming: DEFAULT_SETTINGS.disableHoverDimming,
            autoLikeSubscribed: DEFAULT_SETTINGS.autoLikeSubscribed,
            chatPanelWidth: DEFAULT_SETTINGS.chatPanelWidth,
          },
          { refreshPanel: true },
        );
        chatPanelWidthInput.value = String(DEFAULT_SETTINGS.chatPanelWidth);
      },
    });

    // ---- Chat Design Tab ----
    const chatFontSelect = el(
      'select',
      {
        className: 'ytfc-select',
        'aria-label': 'チャットのフォントプリセット',
        onChange: (e) => {
          updateSettings({ chatFontPreset: e.target.value }, { refreshPanel: true });
        },
      },
      FONT_PRESETS.map((p) => el('option', { value: p.id, textContent: p.label })),
    );
    const chatCustomFontInput = el('input', {
      type: 'text',
      className: 'ytfc-text-input',
      placeholder: '任意のフォント名（空欄でプリセット適用）',
      'aria-label': 'チャットの任意のフォント名',
      onKeydown: stopHotkeyPropagation,
      onKeyup: stopHotkeyPropagation,
      onKeypress: stopHotkeyPropagation,
      onInput: (e) => {
        updateSettings({ chatCustomFont: e.target.value });
      },
    });
    const chatFontRow = el('div', { className: 'ytfc-row' }, [
      el('div', { className: 'ytfc-label', textContent: 'フォント' }),
      chatFontSelect,
      chatCustomFontInput,
    ]);

    const chatTwoLineVal = el('span', { className: 'ytfc-val' });
    const chatTwoLineSwitch = el('button', {
      type: 'button',
      role: 'switch',
      className: 'ytfc-switch',
      'aria-label': 'チャットを2行表示にする',
      'aria-checked': String(settings.chatTwoLine),
      onClick: (e) => {
        e.stopPropagation();
        updateSettings({ chatTwoLine: !getSettings().chatTwoLine }, { refreshPanel: true });
      },
    });
    const chatTwoLineRow = el('div', { className: 'ytfc-opt-item' }, [
      el('div', { className: 'ytfc-row-inline' }, [
        el('div', { className: 'ytfc-label', style: { gap: '8px' } }, [
          '2行レイアウト',
          chatTwoLineVal,
        ]),
        chatTwoLineSwitch,
      ]),
      el('div', {
        className: 'ytfc-opt-desc',
        textContent: '1行目に時間とユーザー名、2行目にチャット本文を表示します。',
      }),
    ]);

    const chatShowAvatarsVal = el('span', { className: 'ytfc-val' });
    const chatShowAvatarsSwitch = el('button', {
      type: 'button',
      role: 'switch',
      className: 'ytfc-switch',
      'aria-label': 'ユーザーアイコンを表示',
      'aria-checked': String(!settings.optHideChatAvatars),
      onClick: (e) => {
        e.stopPropagation();
        updateSettings(
          { optHideChatAvatars: !getSettings().optHideChatAvatars },
          { refreshPanel: true },
        );
      },
    });
    const chatShowAvatarsRow = el('div', { className: 'ytfc-row-inline' }, [
      el('div', { className: 'ytfc-label', style: { gap: '8px' } }, [
        'アイコンを表示',
        chatShowAvatarsVal,
      ]),
      chatShowAvatarsSwitch,
    ]);

    const chatAvatarSizeVal = el('span', { className: 'ytfc-val' });
    const chatAvatarSizeRange = el('input', {
      type: 'range',
      className: 'ytfc-range',
      min: '14',
      max: '40',
      step: '2',
      'aria-label': 'アイコンサイズ',
      onInput: (e) => {
        updateSettings({ chatAvatarSize: Number(e.target.value) }, { refreshPanel: true });
      },
    });
    const chatAvatarSizeRow = el('div', { className: 'ytfc-row' }, [
      el('div', { className: 'ytfc-label' }, ['アイコンサイズ', chatAvatarSizeVal]),
      chatAvatarSizeRange,
    ]);

    const chatShowTimeVal = el('span', { className: 'ytfc-val' });
    const chatShowTimeSwitch = el('button', {
      type: 'button',
      role: 'switch',
      className: 'ytfc-switch',
      'aria-label': '時間を表示',
      'aria-checked': String(settings.chatShowTime),
      onClick: (e) => {
        e.stopPropagation();
        updateSettings({ chatShowTime: !getSettings().chatShowTime }, { refreshPanel: true });
      },
    });
    const chatShowTimeRow = el('div', { className: 'ytfc-row-inline' }, [
      el('div', { className: 'ytfc-label', style: { gap: '8px' } }, [
        '時間を表示',
        chatShowTimeVal,
      ]),
      chatShowTimeSwitch,
    ]);

    const chatShowAuthorVal = el('span', { className: 'ytfc-val' });
    const chatShowAuthorSwitch = el('button', {
      type: 'button',
      role: 'switch',
      className: 'ytfc-switch',
      'aria-label': 'ユーザー名を表示',
      'aria-checked': String(settings.chatShowAuthor),
      onClick: (e) => {
        e.stopPropagation();
        updateSettings({ chatShowAuthor: !getSettings().chatShowAuthor }, { refreshPanel: true });
      },
    });
    const chatShowAuthorRow = el('div', { className: 'ytfc-row-inline' }, [
      el('div', { className: 'ytfc-label', style: { gap: '8px' } }, [
        'ユーザー名を表示',
        chatShowAuthorVal,
      ]),
      chatShowAuthorSwitch,
    ]);

    const chatTimeFontSizeVal = el('span', { className: 'ytfc-val' });
    const chatTimeFontSizeRange = el('input', {
      type: 'range',
      className: 'ytfc-range',
      min: '9',
      max: '20',
      step: '1',
      'aria-label': '時間の文字サイズ',
      onInput: (e) => {
        updateSettings({ chatTimeFontSize: Number(e.target.value) }, { refreshPanel: true });
      },
    });
    const chatTimeFontSizeRow = el('div', { className: 'ytfc-row' }, [
      el('div', { className: 'ytfc-label' }, ['時間のフォントサイズ', chatTimeFontSizeVal]),
      chatTimeFontSizeRange,
    ]);

    const chatAuthorFontSizeVal = el('span', { className: 'ytfc-val' });
    const chatAuthorFontSizeRange = el('input', {
      type: 'range',
      className: 'ytfc-range',
      min: '10',
      max: '24',
      step: '1',
      'aria-label': 'ユーザー名の文字サイズ',
      onInput: (e) => {
        updateSettings({ chatAuthorFontSize: Number(e.target.value) }, { refreshPanel: true });
      },
    });
    const chatAuthorFontSizeRow = el('div', { className: 'ytfc-row' }, [
      el('div', { className: 'ytfc-label' }, ['ユーザー名のフォントサイズ', chatAuthorFontSizeVal]),
      chatAuthorFontSizeRange,
    ]);

    const chatMessageFontSizeVal = el('span', { className: 'ytfc-val' });
    const chatMessageFontSizeRange = el('input', {
      type: 'range',
      className: 'ytfc-range',
      min: '10',
      max: '28',
      step: '1',
      'aria-label': 'チャット本文の文字サイズ',
      onInput: (e) => {
        updateSettings({ chatMessageFontSize: Number(e.target.value) }, { refreshPanel: true });
      },
    });
    const chatMessageFontSizeRow = el('div', { className: 'ytfc-row' }, [
      el('div', { className: 'ytfc-label' }, [
        'チャット本文のフォントサイズ',
        chatMessageFontSizeVal,
      ]),
      chatMessageFontSizeRange,
    ]);

    const chatRowPaddingYVal = el('span', { className: 'ytfc-val' });
    const chatRowPaddingYRange = el('input', {
      type: 'range',
      className: 'ytfc-range',
      min: '0',
      max: '10',
      step: '1',
      'aria-label': '行の上下余白',
      onInput: (e) => {
        updateSettings({ chatRowPaddingY: Number(e.target.value) }, { refreshPanel: true });
      },
    });
    const chatRowPaddingYRow = el('div', { className: 'ytfc-row' }, [
      el('div', { className: 'ytfc-label' }, ['行の上下余白（詰め具合）', chatRowPaddingYVal]),
      chatRowPaddingYRange,
    ]);

    const chatRowPaddingXVal = el('span', { className: 'ytfc-val' });
    const chatRowPaddingXRange = el('input', {
      type: 'range',
      className: 'ytfc-range',
      min: '4',
      max: '20',
      step: '1',
      'aria-label': '左右の余白',
      onInput: (e) => {
        updateSettings({ chatRowPaddingX: Number(e.target.value) }, { refreshPanel: true });
      },
    });
    const chatRowPaddingXRow = el('div', { className: 'ytfc-row' }, [
      el('div', { className: 'ytfc-label' }, ['左右の余白', chatRowPaddingXVal]),
      chatRowPaddingXRange,
    ]);

    const chatAvatarGapVal = el('span', { className: 'ytfc-val' });
    const chatAvatarGapRange = el('input', {
      type: 'range',
      className: 'ytfc-range',
      min: '2',
      max: '14',
      step: '1',
      'aria-label': 'アイコンとテキストの間隔',
      onInput: (e) => {
        updateSettings({ chatAvatarGap: Number(e.target.value) }, { refreshPanel: true });
      },
    });
    const chatAvatarGapRow = el('div', { className: 'ytfc-row' }, [
      el('div', { className: 'ytfc-label' }, ['アイコンとテキストの間隔', chatAvatarGapVal]),
      chatAvatarGapRange,
    ]);

    const chatLineHeightVal = el('span', { className: 'ytfc-val' });
    const chatLineHeightRange = el('input', {
      type: 'range',
      className: 'ytfc-range',
      min: '1.05',
      max: '1.6',
      step: '0.05',
      'aria-label': '行間',
      onInput: (e) => {
        updateSettings({ chatLineHeight: Number(e.target.value) }, { refreshPanel: true });
      },
    });
    const chatLineHeightRow = el('div', { className: 'ytfc-row' }, [
      el('div', { className: 'ytfc-label' }, ['テキストの行間', chatLineHeightVal]),
      chatLineHeightRange,
    ]);

    const chatDesignResetBtn = el('button', {
      type: 'button',
      className: 'ytfc-btn',
      textContent: 'チャットデザインを初期化',
      onClick: (e) => {
        e.stopPropagation();
        updateSettings(
          {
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
            chatLineHeight: DEFAULT_SETTINGS.chatLineHeight,
          },
          { refreshPanel: true },
        );
      },
    });

    const optAllOnBtn = el('button', {
      type: 'button',
      className: 'ytfc-btn',
      textContent: '軽量化をすべて ON',
      onClick: (e) => {
        e.stopPropagation();
        updateSettings(
          {
            optVirtualChat: true,
            optLowCpu: true,
            optCpuTamer: true,
            optResourceLocks: true,
            optRenderLite: true,
            optDisableTicker: true,
          },
          { refreshPanel: true },
        );
      },
    });
    const optAllOffBtn = el('button', {
      type: 'button',
      className: 'ytfc-btn',
      textContent: '軽量化をすべて OFF',
      onClick: (e) => {
        e.stopPropagation();
        updateSettings(
          {
            optVirtualChat: false,
            optLowCpu: false,
            optCpuTamer: false,
            optResourceLocks: false,
            optRenderLite: false,
            optDisableTicker: false,
          },
          { refreshPanel: true },
        );
      },
    });

    const optNote = el('div', {
      className: 'ytfc-opt-note',
      textContent:
        '視聴履歴の送信は YouTube に任せます。再生ページのタイマーやデータベース接続は変更しません。',
    });

    const flowPane = el('div', { className: 'ytfc-tab-pane', role: 'tabpanel' }, [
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
      actionsRow,
    ]);

    const chatPane = el('div', { className: 'ytfc-tab-pane', role: 'tabpanel', hidden: '' }, [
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
      el('div', { className: 'ytfc-actions' }, [chatDesignResetBtn]),
    ]);

    const displayPane = el('div', { className: 'ytfc-tab-pane', role: 'tabpanel', hidden: '' }, [
      !isEmbed && autoLikeSubscribed.row,
      disableHoverDimming.row,
      isEmbed && holodexAutoHide.row,
      !isEmbed && theaterHideHeader.row,
      !isEmbed && hideScrollbar.row,
      !isEmbed && chatPanelWidthRow,
      !isEmbed && el('div', { className: 'ytfc-actions' }, [displayResetBtn]),
    ]);

    const optPane = el('div', { className: 'ytfc-tab-pane', role: 'tabpanel', hidden: '' }, [
      optLowCpu.row,
      optVirtualChat.row,
      optDisableTicker.row,
      optCpuTamer.row,
      optResourceLocks.row,
      optRenderLite.row,
      optNote,
      el('div', { className: 'ytfc-actions' }, [optAllOnBtn, optAllOffBtn]),
    ]);

    let activeTab = 'flow';
    function selectTab(nextTab) {
      activeTab =
        nextTab === 'chat' || nextTab === 'opt' || nextTab === 'display' ? nextTab : 'flow';
      flowTabBtn.setAttribute('aria-selected', String(activeTab === 'flow'));
      chatTabBtn.setAttribute('aria-selected', String(activeTab === 'chat'));
      displayTabBtn.setAttribute('aria-selected', String(activeTab === 'display'));
      optTabBtn.setAttribute('aria-selected', String(activeTab === 'opt'));
      flowPane.hidden = activeTab !== 'flow';
      chatPane.hidden = activeTab !== 'chat';
      displayPane.hidden = activeTab !== 'display';
      optPane.hidden = activeTab !== 'opt';
      body.scrollTop = 0;
    }

    const flowTabBtn = el('button', {
      type: 'button',
      role: 'tab',
      className: 'ytfc-tab-btn',
      'aria-selected': 'true',
      textContent: 'コメント流し',
      onClick: (e) => {
        e.stopPropagation();
        selectTab('flow');
      },
    });
    const chatTabBtn = el('button', {
      type: 'button',
      role: 'tab',
      className: 'ytfc-tab-btn',
      'aria-selected': 'false',
      textContent: 'チャット',
      onClick: (e) => {
        e.stopPropagation();
        selectTab('chat');
      },
    });
    const displayTabBtn = el('button', {
      type: 'button',
      role: 'tab',
      className: 'ytfc-tab-btn',
      'aria-selected': 'false',
      textContent: '表示',
      onClick: (e) => {
        e.stopPropagation();
        selectTab('display');
      },
    });
    const optTabBtn = el('button', {
      type: 'button',
      role: 'tab',
      className: 'ytfc-tab-btn',
      'aria-selected': 'false',
      textContent: '軽量化',
      onClick: (e) => {
        e.stopPropagation();
        selectTab('opt');
      },
    });
    const tabsBar = el('div', { className: 'ytfc-tabs', role: 'tablist' }, [
      flowTabBtn,
      chatTabBtn,
      displayTabBtn,
      optTabBtn,
    ]);

    const body = el('div', { className: 'ytfc-panel-body' }, [
      flowPane,
      chatPane,
      displayPane,
      optPane,
    ]);

    // Prevent clicks inside our panel from bubbling to YouTube's popup close handlers
    panel.addEventListener('click', (e) => e.stopPropagation());
    panel.addEventListener('mousedown', (e) => e.stopPropagation());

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
      chatLineHeightVal,
    });

    syncSettingsPanelUI();
    return panel;
  }

  return {
    buildCustomSettingsPanel,
    syncSettingsPanelUI,
  };
}
