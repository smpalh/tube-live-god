// ---------------------------------------------------------------------------
// Player UI Integration (Control Bar Button, Gear Menu & Embed Bottom Sheet)
// ---------------------------------------------------------------------------

import { createFlowIconSvg, el } from '../shared/dom.js';
import { injectStyles } from '../styles/inject.js';

export function isNativeSubPanel(panel) {
  if (!panel || panel.classList?.contains('ytfc-settings-panel')) return false;
  if (panel.classList?.contains('ytp-quality-menu')) return true;
  if (panel.querySelector?.('.ytp-panel-header, .ytp-panel-back-button, .ytp-panel-title')) {
    return true;
  }
  if (panel.querySelector?.('[role="menuitemradio"]')) return true;
  return false;
}

export function isNativeMainSettingsPanel(panel) {
  if (!panel || panel.classList?.contains('ytfc-settings-panel')) return false;
  if (!panel.querySelector?.('.ytp-panel-menu')) return false;
  if (isNativeSubPanel(panel)) return false;
  return true;
}

function isElementHidden(node, win = typeof window !== 'undefined' ? window : null) {
  if (!node) return true;
  if (node.hidden || node.style?.display === 'none' || node.style?.visibility === 'hidden') {
    return true;
  }
  if (win && typeof win.getComputedStyle === 'function') {
    try {
      const cs = win.getComputedStyle(node);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return true;
    } catch {
      // ignore
    }
  }
  return false;
}

function getNativePanels(menu) {
  if (!menu || typeof menu.querySelectorAll !== 'function') return [];
  return Array.from(menu.querySelectorAll('.ytp-panel')).filter(
    (p) => !p.classList?.contains('ytfc-settings-panel'),
  );
}

export function findMainSettingsPanel(menu, win = typeof window !== 'undefined' ? window : null) {
  const mainPanels = getNativePanels(menu).filter((p) => isNativeMainSettingsPanel(p));
  if (mainPanels.length === 0) return null;
  return mainPanels.find((p) => !isElementHidden(p, win)) || mainPanels[0];
}

export function createPlayerUIController({
  isEmbed,
  getSettings,
  getPlayerEl,
  getPlayerHeight,
  updateSettings,
  settingsPanel,
}) {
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

  // ---- Player Control Bar Quick Toggle Button ----

  function observeControlBarParent(parent) {
    if (controlsObserver) {
      controlsObserver.disconnect();
      controlsObserver = null;
    }
    if (!parent) return;

    // Shallow childList observation only on the immediate control bar container
    // (never observes #ytfc-overlay or video playback DOM churn)
    controlsObserver = new MutationObserver(() => {
      const playerEl = getPlayerEl();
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
    const playerEl = getPlayerEl();
    if (!playerEl) return false;
    const settings = getSettings();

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
            updateSettings({ enabled: !getSettings().enabled }, { refreshPanel: true });
          },
        },
        [createFlowIconSvg(24)],
      );

      // In YouTube's modern player (ytp-delhi-modern), .ytp-settings-button may be nested
      // inside a child wrapper (e.g. .ytp-right-controls-left), not a direct child of .ytp-right-controls.
      const settingsBtn = rightControls.querySelector('.ytp-settings-button');
      const host =
        settingsBtn && settingsBtn.parentElement ? settingsBtn.parentElement : rightControls;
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
      embedControls.querySelector('.player-controls-top-right') ||
      embedSettingsBtn?.parentElement ||
      null;
    if (!embedTopRight) {
      // Watch #player-controls until .player-controls-top-right renders (e.g. after Play click)
      if (!embedControlsHostObserver) {
        embedControlsHostObserver = new MutationObserver(() => {
          const currentPlayer = getPlayerEl();
          if (!currentPlayer || !currentPlayer.isConnected) return;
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
          updateSettings({ enabled: !getSettings().enabled }, { refreshPanel: true });
        },
      },
      [createFlowIconSvg(24)],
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

  // ---- Classic YouTube Player Settings Gear Menu Integration ----

  function findSettingsMenu() {
    const playerEl = getPlayerEl();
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
        (m) => m.style.display !== 'none' && window.getComputedStyle(m).display !== 'none',
      );
      return visible || candidates[0];
    }

    // 3. Fallback to document-level settings menu
    return (
      document.querySelector('.ytp-popup.ytp-settings-menu') ||
      document.querySelector('.ytp-settings-menu')
    );
  }

  function isSubPanelActiveOrTransitioning(menu, mainPanel) {
    if (!menu) return false;
    if (
      menu.classList?.contains('ytp-panel-animate-forward') ||
      menu.classList?.contains('ytp-panel-animate-back')
    ) {
      return true;
    }
    if (
      mainPanel &&
      (mainPanel.classList?.contains('ytp-panel-animate-forward') ||
        mainPanel.classList?.contains('ytp-panel-animate-back'))
    ) {
      return true;
    }
    const nativePanels = getNativePanels(menu);
    for (let i = 0; i < nativePanels.length; i++) {
      const panel = nativePanels[i];
      if (panel === mainPanel) continue;
      if (!isElementHidden(panel, window)) {
        return true;
      }
    }
    return false;
  }

  function cleanupSubPanelInjections(menu) {
    const nativePanels = getNativePanels(menu);
    for (let i = 0; i < nativePanels.length; i++) {
      const panel = nativePanels[i];
      if (!isNativeSubPanel(panel)) continue;
      const strayItems = panel.querySelectorAll?.('.ytfc-menu-item');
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
    if (isCustomPanelOpen || !menu || typeof menu.querySelectorAll !== 'function') return;
    const panels = menu.querySelectorAll('.ytfc-settings-panel');
    for (let i = 0; i < panels.length; i++) {
      panels[i].setAttribute('hidden', '');
      panels[i].remove();
    }
  }

  function openCustomSettingsPanel() {
    if (!settingsMenuEl) return;
    if (isCustomPanelOpen) return;
    if (isElementHidden(settingsMenuEl, window)) return;

    const mainPanel = findMainSettingsPanel(settingsMenuEl, window);
    const panelHost =
      mainPanel?.parentElement ||
      settingsMenuEl.querySelector('.ytp-popup-content') ||
      settingsMenuEl;

    if (!customPanelEl) {
      customPanelEl = settingsPanel.buildCustomSettingsPanel();
    }

    const nativePanels = Array.from(panelHost.children).filter(
      (c) => c !== customPanelEl && c.classList?.contains('ytp-panel'),
    );

    savedMenuStyles = {
      width: settingsMenuEl.style.width,
      height: settingsMenuEl.style.height,
      hiddenPanels: nativePanels.map((p) => ({ el: p, display: p.style.display })),
    };

    for (const p of nativePanels) {
      p.style.display = 'none';
    }

    if (customPanelEl.parentElement !== panelHost) {
      panelHost.appendChild(customPanelEl);
    }

    const playerHeight = getPlayerHeight();
    const availH = Math.max(140, (playerHeight || 500) - (isEmbed ? 56 : 96));
    const maxH = Math.min(460, isEmbed ? availH : Math.max(220, availH));
    settingsMenuEl.style.setProperty('--ytfc-menu-h', `${maxH}px`);
    settingsMenuEl.classList.add('ytfc-custom-open');
    settingsMenuEl.style.width = '316px';
    settingsMenuEl.style.height = `${maxH}px`;

    customPanelEl.removeAttribute('hidden');
    settingsPanel.syncSettingsPanelUI();
    isCustomPanelOpen = true;
  }

  function adjustNativeMainMenuHeight(menu, mainPanel, panelMenu) {
    if (!menu || !mainPanel || !panelMenu || isCustomPanelOpen) return;
    if (isElementHidden(menu, window)) {
      lastAdjustedHeight = 0;
      return;
    }

    // Only adjust height when the main menu containing our injected item is the sole active panel
    if (!panelMenu.querySelector('.ytfc-menu-item')) return;
    if (!isNativeMainSettingsPanel(mainPanel)) return;
    if (isElementHidden(mainPanel, window)) return;
    if (isSubPanelActiveOrTransitioning(menu, mainPanel)) {
      lastAdjustedHeight = 0;
      return;
    }

    const popupContent = menu.querySelector('.ytp-popup-content');
    // Sum actual visible menuitem heights instead of `panelMenu.scrollHeight + 16`:
    // when `panelMenu` stretches to fill `mainPanel`, `scrollHeight + 16` grows by +16px on every rAF!
    let itemsTotalH = 0;
    const children = panelMenu.children;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.hidden || child.style.display === 'none') continue;
      itemsTotalH += child.offsetHeight;
    }
    if (itemsTotalH <= 0) return;

    const panelMenuStyle = window.getComputedStyle(panelMenu);
    const padV =
      (parseFloat(panelMenuStyle.paddingTop) || 0) +
      (parseFloat(panelMenuStyle.paddingBottom) || 0);
    const neededH = Math.ceil(itemsTotalH + padV);
    const playerHeight = getPlayerHeight();
    const availAllowedH = Math.max(120, (playerHeight || 500) - (isEmbed ? 56 : 88));
    const maxAllowedH = isEmbed ? availAllowedH : Math.max(200, availAllowedH);
    const targetH = Math.min(neededH, maxAllowedH);

    const menuH = menu.clientHeight || parseFloat(menu.style.height) || 0;
    const panelH = mainPanel.clientHeight || parseFloat(mainPanel.style.height) || 0;
    const popupInlineH =
      popupContent && popupContent.style.height ? parseFloat(popupContent.style.height) || 0 : 0;
    const positiveHeights = [menuH, panelH, popupInlineH].filter((h) => h > 0);
    const minVisibleH = positiveHeights.length > 0 ? Math.min(...positiveHeights) : 0;

    const needsExpand = targetH > minVisibleH + 2 && minVisibleH < maxAllowedH;
    const wasPreviouslyExpanded =
      lastAdjustedHeight > 0 &&
      Math.abs((parseFloat(menu.style.height) || menuH) - lastAdjustedHeight) <= 2;
    const needsShrink = wasPreviouslyExpanded && targetH < lastAdjustedHeight - 2;

    if (needsExpand || needsShrink) {
      menu.style.height = `${targetH}px`;
      mainPanel.style.height = `${targetH}px`;
      if (popupContent && popupContent.style.height) {
        popupContent.style.height = `${targetH}px`;
      }
      lastAdjustedHeight = targetH;
    }
  }

  function closeCustomSettingsPanel(menuWasClosed) {
    if (!isCustomPanelOpen || !settingsMenuEl) return;

    isCustomPanelOpen = false;
    lastAdjustedHeight = 0;

    if (customPanelEl) {
      customPanelEl.setAttribute('hidden', '');
      customPanelEl.remove();
    }
    settingsMenuEl.classList.remove('ytfc-custom-open');
    settingsMenuEl.style.removeProperty('--ytfc-menu-h');

    if (savedMenuStyles) {
      for (const item of savedMenuStyles.hiddenPanels) {
        if (item.el && item.el.style) {
          item.el.style.display = item.display;
        }
      }
      settingsMenuEl.style.width = savedMenuStyles.width;
      settingsMenuEl.style.height = savedMenuStyles.height;
      savedMenuStyles = null;
    }

    if (!menuWasClosed) {
      const mainPanel = findMainSettingsPanel(settingsMenuEl, window);
      const panelMenu = mainPanel?.querySelector('.ytp-panel-menu');
      if (mainPanel && panelMenu) {
        adjustNativeMainMenuHeight(settingsMenuEl, mainPanel, panelMenu);
      }
    }
  }

  function ensureGearMenuItemInPanel(panelMenu) {
    const existingItems = panelMenu.querySelectorAll('.ytfc-menu-item');
    const existingItem = existingItems[0] || null;
    for (let i = 1; i < existingItems.length; i++) {
      existingItems[i].remove();
    }
    if (!existingItem) {
      const valueEl = el('div', {
        className: 'ytp-menuitem-content',
        textContent: getSettings().enabled ? 'ON' : 'OFF',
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
          el('div', { className: 'ytp-menuitem-label', textContent: 'コメント流し・軽量化' }),
          valueEl,
        ],
      );

      panelMenu.appendChild(item);
      gearMenuItem = item;
      gearMenuValueEl = valueEl;
    } else {
      if (panelMenu.lastElementChild !== existingItem) {
        panelMenu.appendChild(existingItem);
      }
      gearMenuItem = existingItem;
      gearMenuValueEl = existingItem.querySelector('.ytp-menuitem-content');
    }
  }

  function ensureGearMenuIntegration() {
    if (!getPlayerEl()) return;
    const menu = findSettingsMenu();
    if (!menu) return;

    // If settingsMenuEl changed (e.g. SPA switch or lazy creation), reset observer
    if (settingsMenuEl && settingsMenuEl !== menu) {
      if (menuStateObserver) {
        menuStateObserver.disconnect();
        menuStateObserver = null;
      }
      if (isCustomPanelOpen) {
        closeCustomSettingsPanel(true);
      }
      savedMenuStyles = null;
      lastAdjustedHeight = 0;
    }
    settingsMenuEl = menu;

    // Watch for settings menu open/close so we restore native state and keep height unclipped
    if (!menuStateObserver) {
      let menuCheckScheduled = false;
      menuStateObserver = new MutationObserver((records) => {
        if (!settingsMenuEl || menuCheckScheduled) return;
        // Fast-path exit when settings menu is closed (avoids rAF & getComputedStyle)
        if (settingsMenuEl.style.display === 'none') {
          lastAdjustedHeight = 0;
          if (isCustomPanelOpen) {
            closeCustomSettingsPanel(true);
          }
          return;
        }
        if (isCustomPanelOpen) {
          const touchedMenuRoot =
            Array.isArray(records) && records.some((r) => r.target === settingsMenuEl);
          if (!touchedMenuRoot) return;
        }
        menuCheckScheduled = true;
        requestAnimationFrame(() => {
          menuCheckScheduled = false;
          if (!settingsMenuEl) return;
          const hidden = isElementHidden(settingsMenuEl, window);
          if (hidden) {
            lastAdjustedHeight = 0;
            if (isCustomPanelOpen) {
              closeCustomSettingsPanel(true);
            }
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
          const activePanelMenu = activeMainPanel.querySelector('.ytp-panel-menu');
          if (!activePanelMenu) return;

          ensureGearMenuItemInPanel(activePanelMenu);
          updateControlIndicators();
          adjustNativeMainMenuHeight(settingsMenuEl, activeMainPanel, activePanelMenu);
        });
      });
      menuStateObserver.observe(menu, {
        attributes: true,
        attributeFilter: ['style', 'class'],
        childList: true,
        subtree: true,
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

    const panelMenu = mainPanel.querySelector('.ytp-panel-menu');
    if (!panelMenu) return;

    ensureGearMenuItemInPanel(panelMenu);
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
      const panel = settingsPanel.buildCustomSettingsPanel({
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
          'aria-label': 'コメント流し・軽量化設定',
          onPointerdown: (e) => e.stopPropagation(),
          onMousedown: (e) => e.stopPropagation(),
          onClick: (e) => {
            e.stopPropagation();
            if (e.target === modal) {
              closeEmbedSettingsModal();
            }
          },
        },
        [card],
      );
      (document.body || document.documentElement).appendChild(modal);
      embedModalEl = modal;
      customPanelEl = panel;
    }
    embedModalEl.removeAttribute('hidden');
    settingsPanel.syncSettingsPanelUI();
    isCustomPanelOpen = true;
  }

  function dismissEmbedBottomSheet(wrapper) {
    if (!wrapper) return;
    const closeBtn = wrapper.querySelector(
      'button.close-button, button.ytWebScrimHiddenButton, [aria-label="閉じる"], [aria-label="Close"]',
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
      textContent: `${getSettings().enabled ? 'ON' : 'OFF'} ›`,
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
        el('span', {
          className: 'ytfc-embed-menu-item-label',
          textContent: 'コメント流し・軽量化',
        }),
        valueEl,
      ],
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

  function handlePlayerChanged() {
    if (controlsObserver) {
      controlsObserver.disconnect();
      controlsObserver = null;
    }
    if (menuStateObserver) {
      menuStateObserver.disconnect();
      menuStateObserver = null;
    }
    if (isCustomPanelOpen) {
      closeCustomSettingsPanel(true);
    } else if (customPanelEl && customPanelEl.isConnected) {
      customPanelEl.remove();
    }
    settingsMenuEl = null;
    isCustomPanelOpen = false;
    savedMenuStyles = null;
    lastAdjustedHeight = 0;
  }

  function handleResize() {
    if (isCustomPanelOpen) {
      settingsPanel.syncSettingsPanelUI();
    }
  }

  function handleEscapeKey(e) {
    if (
      e.key === 'Escape' &&
      isCustomPanelOpen &&
      embedModalEl &&
      !embedModalEl.hasAttribute('hidden')
    ) {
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
    detach,
  };
}
