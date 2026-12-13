// ---------------------------------------------------------------------------
// Document-Start Optimizer Bootstrap (runs across all matched YouTube frames)
// ---------------------------------------------------------------------------

import { installLiveChatInterceptor } from '../chat/chat-interceptor.js';
import { STORAGE_KEY } from '../shared/constants.js';
import { loadSettings, sanitizeSettings } from '../shared/settings.js';
import { installCpuTamer } from './cpu-tamer.js';
import { installRenderLiteOptimizer } from './engine-tamer.js';
import { getPageWindow } from './page-env.js';
import { installResourceLocksUnholder } from './resource-locks.js';

export function initOptimizers() {
  const pageWin = getPageWindow();
  const initialSettings = loadSettings();
  const isLiveChatFrame = window.location.pathname.startsWith('/live_chat');

  // Player pages (including SPA navigation and embeds) must keep YouTube's native
  // timers, locks and IndexedDB connections for playback and watch progress.
  const cpuTamer = isLiveChatFrame
    ? installCpuTamer(pageWin, { enabled: initialSettings.optCpuTamer })
    : null;
  const resourceLocks = isLiveChatFrame
    ? installResourceLocksUnholder(pageWin, { enabled: initialSettings.optResourceLocks })
    : null;
  const renderLite = installRenderLiteOptimizer(pageWin, {
    enabled: initialSettings.optRenderLite,
    disableTicker: initialSettings.optDisableTicker,
  });

  const chatInterceptor = isLiveChatFrame
    ? installLiveChatInterceptor(pageWin, {
        enabled: initialSettings.optVirtualChat,
        stripTicker: initialSettings.optDisableTicker,
      })
    : null;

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

  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener(STORAGE_KEY, (_name, _oldVal, newVal) => {
      applySettings(newVal);
    });
  }

  return {
    initialSettings,
    cpuTamer,
    resourceLocks,
    renderLite,
    chatInterceptor,
    applySettings,
  };
}
