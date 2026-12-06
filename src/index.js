// ---------------------------------------------------------------------------
// Entrypoint Routing
// ---------------------------------------------------------------------------

import { initChatFrame } from './chat/chat-frame.js';
import { initPlayerFrame } from './player/player-frame.js';
import { isEmbeddedInHolodex } from './shared/utils.js';

const path = window.location.pathname;
if (path.startsWith('/live_chat')) {
  initChatFrame();
} else if (window.self === window.top && window.location.hostname === 'www.youtube.com') {
  initPlayerFrame({ isEmbed: false });
} else if (path.startsWith('/embed/') && isEmbeddedInHolodex()) {
  initPlayerFrame({ isEmbed: true });
}
