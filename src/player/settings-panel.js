// ---------------------------------------------------------------------------
// Custom Settings Panel Builder & Live UI State Sync
// ---------------------------------------------------------------------------

import {
  AREA_PRESETS,
  COLOR_PRESETS,
  DEFAULT_SETTINGS,
  FONT_PRESETS,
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

  return {
    buildCustomSettingsPanel,
    syncSettingsPanelUI,
  };
}
