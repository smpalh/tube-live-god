// ---------------------------------------------------------------------------
// Entrypoint Routing (Document-Start Optimizers + Ready-State UI/Chat Init)
// ---------------------------------------------------------------------------

import { initChatFrame } from './chat/chat-frame.js';
import { initOptimizers } from './optimizer/bootstrap.js';
import { initPlayerFrame } from './player/player-frame.js';
import { isEmbeddedInHolodex } from './shared/utils.js';

// 1. Run lightweighting hooks immediately at document-start across ALL matched YouTube pages
const optimizerCtx = initOptimizers();

// 2. Mount UI / chat modules once DOM is interactive (no extra work before DOM ready)
function initInteractiveModules() {
  const path = window.location.pathname;
  if (path.startsWith('/live_chat')) {
    initChatFrame({
      chatInterceptor: optimizerCtx.chatInterceptor,
      initialSettings: optimizerCtx.initialSettings,
    });
  } else if (window.self === window.top && window.location.hostname === 'www.youtube.com') {
    initPlayerFrame({
      isEmbed: false,
      onOptimizerSettingsChange: optimizerCtx.applySettings,
    });
  } else if (path.startsWith('/embed/') && isEmbeddedInHolodex()) {
    initPlayerFrame({
      isEmbed: true,
      onOptimizerSettingsChange: optimizerCtx.applySettings,
    });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initInteractiveModules, { once: true });
} else {
  initInteractiveModules();
}
