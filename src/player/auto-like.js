// ---------------------------------------------------------------------------
// Auto-Like Controller for Subscribed Channels (Watch & Live Pages)
// ---------------------------------------------------------------------------
// Automatically clicks YouTube's Like button when watching a video or live
// stream from a channel the user is subscribed to.
//
// Safety invariants:
// - Never toggles off an existing Like (`aria-pressed="true"`).
// - Never overrides an existing Dislike (`aria-pressed="true"`).
// - Waits for watch metadata `video-id` to match the active video so stale
//   DOM from a previous SPA video can never trigger a false positive.
// - Waits until the tab is visible (`!document.hidden`) and stable for a
//   short delay before clicking, and runs at most once per video ID.

import { createGenerationalSet } from '../shared/utils.js';

export const DEFAULT_AUTO_LIKE_DELAY_MS = 2000;
export const DEFAULT_AUTO_LIKE_MAX_WAIT_MS = 20000;
export const AUTO_LIKE_RETRY_INTERVAL_MS = 500;

const WATCH_HOST_SELECTOR = 'ytd-watch-flexy, ytd-watch-grid';
const WATCH_METADATA_SELECTOR =
  'ytd-watch-metadata, #above-the-fold, #info-contents, #meta-contents';

const NOTIFICATION_TOGGLE_SELECTOR = [
  'ytd-subscription-notification-toggle-button-renderer-next',
  'yt-subscription-notification-toggle-button-view-model',
  'ytd-subscription-notification-toggle-button-renderer',
  '#notification-preference-button',
].join(', ');

const SUBSCRIBE_CONTAINER_SELECTOR = [
  '#owner ytd-subscribe-button-renderer',
  '#owner yt-subscribe-button-view-model',
  '#owner #subscribe-button',
  'ytd-video-owner-renderer ytd-subscribe-button-renderer',
  'ytd-video-owner-renderer yt-subscribe-button-view-model',
  'ytd-video-owner-renderer #subscribe-button',
  '#top-row ytd-subscribe-button-renderer',
  '#top-row yt-subscribe-button-view-model',
  '#top-row #subscribe-button',
  'ytd-subscribe-button-renderer',
  'yt-subscribe-button-view-model',
  '#subscribe-button',
].join(', ');

const SUBSCRIBED_TEXT_RE =
  /^(?:登録済み|subscribed|abonné|abonniert|suscrito|inscrito|구독중|已订阅|已訂閱|подписка оформлена)$/i;
const SUBSCRIBED_ARIA_RE =
  /(?:登録を解除|登録解除|登録済み|通知設定|通知です|すべての通知|通知なし|unsubscribe|notification setting|notifications)/i;
const UNSUBSCRIBED_TEXT_RE =
  /^(?:チャンネル登録|subscribe|s'abonner|abonnieren|suscribirse|inscrever-se|구독|订阅|訂閱|подписаться)$/i;
const UNSUBSCRIBED_ARIA_RE = /(?:チャンネル登録|subscribe to\b)/i;

function isSingleElementHidden(node, win) {
  if (!node) return true;
  if (node.hidden === true || node.hasAttribute?.('hidden')) return true;
  if (node.getAttribute?.('aria-hidden') === 'true') return true;
  if (node.style && (node.style.display === 'none' || node.style.visibility === 'hidden')) {
    return true;
  }
  if (win && typeof win.getComputedStyle === 'function') {
    try {
      const cs = win.getComputedStyle(node);
      if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) {
        return true;
      }
    } catch {
      // Ignore non-DOM stubs
    }
  }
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
  if (!node || typeof node.textContent !== 'string') return '';
  return node.textContent.replace(/\s+/g, ' ').trim();
}

function readSubscribedFlagFromNodeData(node) {
  if (!node) return null;
  const targets = node.wrappedJSObject ? [node.wrappedJSObject, node] : [node];
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    if (!target || typeof target !== 'object') continue;
    try {
      const candidates = [
        target.data?.subscribed,
        target.__data?.data?.subscribed,
        target.data?.isSubscribed,
        target.__data?.data?.isSubscribed,
        target.data?.subscribeButtonViewModel?.isSubscribed,
      ];
      for (let j = 0; j < candidates.length; j++) {
        if (typeof candidates[j] === 'boolean') {
          return candidates[j];
        }
      }
    } catch {
      // Ignore restricted property wrappers
    }
  }
  return null;
}

/**
 * Finds the active visible watch host (`ytd-watch-flexy` or `ytd-watch-grid`).
 * If `expectedVideoId` is provided and the host exposes a `video-id` attribute,
 * returns `null` when it does not match (stale SPA DOM).
 */
export function findActiveWatchRoot(doc = document, expectedVideoId = '', win = null) {
  if (!doc || typeof doc.querySelectorAll !== 'function') return null;
  const hosts = Array.from(doc.querySelectorAll(WATCH_HOST_SELECTOR));
  if (hosts.length === 0) return null;

  const visibleHosts = hosts.filter((h) => !isSingleElementHidden(h, win));
  if (visibleHosts.length === 0) return null;

  if (expectedVideoId) {
    const matched = visibleHosts.find((h) => h.getAttribute?.('video-id') === expectedVideoId);
    if (matched) return matched;
    const anyWithVideoId = visibleHosts.some((h) => Boolean(h.getAttribute?.('video-id')));
    if (anyWithVideoId) {
      // Stale watch host still bound to the previous video during SPA transition
      return null;
    }
  }

  return visibleHosts[0];
}

/**
 * Finds the visible metadata container for the active video, verifying its
 * `video-id` attribute matches `expectedVideoId` when present.
 */
export function findWatchMetadataRoot(doc = document, expectedVideoId = '', win = null) {
  if (!doc) return null;
  const watchRoot = findActiveWatchRoot(doc, expectedVideoId, win);
  const searchScope = watchRoot || (typeof doc.querySelectorAll === 'function' ? doc : null);
  if (!searchScope || typeof searchScope.querySelectorAll !== 'function') return null;

  // Prefer ytd-watch-metadata first because it carries an explicit `video-id` attribute.
  const metaEls = Array.from(searchScope.querySelectorAll('ytd-watch-metadata')).filter(
    (m) => !isHiddenWithin(m, watchRoot, win),
  );
  if (metaEls.length > 0) {
    if (expectedVideoId) {
      const exact = metaEls.find((m) => m.getAttribute?.('video-id') === expectedVideoId);
      if (exact) return exact;
      const anyHasVideoIdAttr = metaEls.some((m) => m.hasAttribute?.('video-id'));
      if (anyHasVideoIdAttr) {
        // Metadata has not caught up to the new video yet
        return null;
      }
    }
    return metaEls[0];
  }

  // Fallback for older or simplified watch layouts without <ytd-watch-metadata>
  const fallbacks = Array.from(searchScope.querySelectorAll(WATCH_METADATA_SELECTOR)).filter(
    (m) => !isHiddenWithin(m, watchRoot, win),
  );
  if (fallbacks.length > 0) {
    return fallbacks[0];
  }

  return watchRoot || null;
}

function findSubscribeContainer(metadataRoot, win) {
  if (!metadataRoot || typeof metadataRoot.querySelectorAll !== 'function') return null;
  const candidates = Array.from(metadataRoot.querySelectorAll(SUBSCRIBE_CONTAINER_SELECTOR));
  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i];
    if (!isHiddenWithin(el, metadataRoot, win)) {
      return el;
    }
  }
  return null;
}

/**
 * Determines whether the channel owning the active video is subscribed.
 * Returns `'subscribed' | 'unsubscribed' | 'unknown'`.
 */
export function getChannelSubscriptionState(metadataRoot, win = null) {
  if (!metadataRoot) return 'unknown';

  const subContainer = findSubscribeContainer(metadataRoot, win);
  if (!subContainer) {
    return 'unknown';
  }

  // 1. Language-independent strongest signal: visible notification preference toggle
  // YouTube only renders/unhides the bell notification toggle when subscribed.
  if (typeof subContainer.querySelectorAll === 'function') {
    const notifHosts = Array.from(subContainer.querySelectorAll(NOTIFICATION_TOGGLE_SELECTOR));
    for (let i = 0; i < notifHosts.length; i++) {
      const host = notifHosts[i];
      if (isHiddenWithin(host, subContainer, win)) continue;
      const btn = host.tagName === 'BUTTON' ? host : host.querySelector?.('button');
      if (btn && !isHiddenWithin(btn, subContainer, win)) {
        return 'subscribed';
      }
    }
  }

  // Gather visible buttons inside the subscribe container
  const allButtons =
    typeof subContainer.querySelectorAll === 'function'
      ? Array.from(subContainer.querySelectorAll('button'))
      : [];
  const visibleButtons = allButtons.filter((b) => !isHiddenWithin(b, subContainer, win));

  let seesExplicitUnsubscribedButton = false;
  let seesExplicitSubscribedButton = false;

  for (let i = 0; i < visibleButtons.length; i++) {
    const btn = visibleButtons[i];
    const text = getNormalizedText(btn);
    const aria = (btn.getAttribute?.('aria-label') || '').trim();

    if ((text && SUBSCRIBED_TEXT_RE.test(text)) || (aria && SUBSCRIBED_ARIA_RE.test(aria))) {
      seesExplicitSubscribedButton = true;
      break;
    }
    if (
      (text && UNSUBSCRIBED_TEXT_RE.test(text)) ||
      (aria && UNSUBSCRIBED_ARIA_RE.test(aria) && !SUBSCRIBED_ARIA_RE.test(aria))
    ) {
      seesExplicitUnsubscribedButton = true;
    }
  }

  if (seesExplicitSubscribedButton) {
    return 'subscribed';
  }

  // 2. Language-independent Polymer `subscribed` boolean attribute on renderer
  const renderer =
    subContainer.tagName === 'YTD-SUBSCRIBE-BUTTON-RENDERER'
      ? subContainer
      : subContainer.querySelector?.('ytd-subscribe-button-renderer') || null;
  const hasSubscribedAttr = Boolean(
    renderer?.hasAttribute?.('subscribed') ||
    subContainer.hasAttribute?.('subscribed') ||
    subContainer.querySelector?.('tp-yt-paper-button[subscribed], paper-button[subscribed]'),
  );
  if (hasSubscribedAttr && !seesExplicitUnsubscribedButton) {
    return 'subscribed';
  }

  // 3. Explicit unsubscribed button label/aria-label
  if (seesExplicitUnsubscribedButton) {
    return 'unsubscribed';
  }

  // 4. Fallback to Polymer / ViewModel JS data when visible UI uses an unrecognized locale
  const viewModel =
    subContainer.tagName === 'YT-SUBSCRIBE-BUTTON-VIEW-MODEL'
      ? subContainer
      : subContainer.querySelector?.('yt-subscribe-button-view-model') || null;
  const dataFlag =
    readSubscribedFlagFromNodeData(renderer) ??
    readSubscribedFlagFromNodeData(viewModel) ??
    readSubscribedFlagFromNodeData(subContainer);
  if (dataFlag === true) return 'subscribed';
  if (dataFlag === false) return 'unsubscribed';

  return 'unknown';
}

function findFirstVisibleButton(scope, selector, root, win) {
  if (!scope || typeof scope.querySelectorAll !== 'function') return null;
  const nodes = Array.from(scope.querySelectorAll(selector));
  for (let i = 0; i < nodes.length; i++) {
    const btn = nodes[i];
    if (!isHiddenWithin(btn, root, win)) {
      return btn;
    }
  }
  return null;
}

/**
 * Finds the Like and Dislike `<button>` elements scoped strictly to the active
 * video's metadata/actions bar (never matching comment like buttons).
 */
export function findLikeDislikeButtons(metadataRoot, win = null) {
  if (!metadataRoot || typeof metadataRoot.querySelectorAll !== 'function') {
    return { likeBtn: null, dislikeBtn: null };
  }

  // 1. Modern YouTube ViewModel (segmented-like-dislike-button-view-model)
  const vmLike = findFirstVisibleButton(
    metadataRoot,
    'segmented-like-dislike-button-view-model like-button-view-model button[aria-pressed], like-button-view-model button[aria-pressed], like-button-view-model button',
    metadataRoot,
    win,
  );
  const vmDislike = findFirstVisibleButton(
    metadataRoot,
    'segmented-like-dislike-button-view-model dislike-button-view-model button[aria-pressed], dislike-button-view-model button[aria-pressed], dislike-button-view-model button',
    metadataRoot,
    win,
  );
  if (vmLike) {
    return { likeBtn: vmLike, dislikeBtn: vmDislike };
  }

  // 2. Previous Segmented Like/Dislike Renderer
  const segLike = findFirstVisibleButton(
    metadataRoot,
    '#segmented-like-button button[aria-pressed], #segmented-like-button button',
    metadataRoot,
    win,
  );
  const segDislike = findFirstVisibleButton(
    metadataRoot,
    '#segmented-dislike-button button[aria-pressed], #segmented-dislike-button button',
    metadataRoot,
    win,
  );
  if (segLike) {
    return { likeBtn: segLike, dislikeBtn: segDislike };
  }

  // 3. Legacy top-level toggle buttons fallback
  const actionsBar =
    metadataRoot.querySelector?.('#top-level-buttons-computed') ||
    metadataRoot.querySelector?.('ytd-menu-renderer') ||
    null;
  if (actionsBar && typeof actionsBar.querySelectorAll === 'function') {
    const toggleButtons = Array.from(
      actionsBar.querySelectorAll('ytd-toggle-button-renderer button[aria-pressed]'),
    ).filter((b) => !isHiddenWithin(b, metadataRoot, win));
    if (toggleButtons.length >= 1) {
      return {
        likeBtn: toggleButtons[0] || null,
        dislikeBtn: toggleButtons[1] || null,
      };
    }
  }

  return { likeBtn: null, dislikeBtn: null };
}

/**
 * Reads the pressed state of a YouTube Like / Dislike button.
 * Returns `true`, `false`, or `null` if not yet initialized.
 */
export function getButtonPressedState(button) {
  if (!button) return null;
  const ariaPressed = button.getAttribute?.('aria-pressed');
  if (ariaPressed === 'true') return true;
  if (ariaPressed === 'false') return false;
  return null;
}

function isButtonInteractive(button) {
  if (!button) return false;
  if (button.disabled === true || button.hasAttribute?.('disabled')) return false;
  if (button.getAttribute?.('aria-disabled') === 'true') return false;
  return typeof button.click === 'function';
}

export function createAutoLikeController({
  doc = document,
  win = window,
  isWatchPage = () => true,
  isEnabled = () => true,
  getVideoId = () => '',
  delayMs = DEFAULT_AUTO_LIKE_DELAY_MS,
  maxWaitMs = DEFAULT_AUTO_LIKE_MAX_WAIT_MS,
  retryIntervalMs = AUTO_LIKE_RETRY_INTERVAL_MS,
} = {}) {
  const handledVideoIds = createGenerationalSet(500);

  let activeVideoId = '';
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
    const idFromGetter = String(getVideoId() || '').trim();
    if (idFromGetter) return idFromGetter;
    const watchRoot = findActiveWatchRoot(doc, '', win);
    const fromHost = watchRoot?.getAttribute?.('video-id') || '';
    if (fromHost) return fromHost.trim();
    const meta = watchRoot?.querySelector?.('ytd-watch-metadata');
    const fromMeta = meta?.getAttribute?.('video-id') || '';
    return fromMeta.trim();
  }

  function observeTarget(target) {
    if (!target || typeof MutationObserver !== 'function') return;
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
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(run);
      } else {
        setTimeout(run, 0);
      }
    });
    domObserver.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['subscribed', 'hidden', 'aria-pressed', 'video-id', 'style'],
    });
  }

  function scheduleRetry() {
    if (retryTimerId !== null) return;
    if (!waitStartedAt) {
      waitStartedAt = Date.now();
    }
    const elapsed = Date.now() - waitStartedAt;
    if (elapsed >= maxWaitMs) {
      // Stop polling after bounded timeout; future events (navigation / visibility / subscribe click)
      // will still trigger evaluate() via sync() or the narrow subscribe observer.
      return;
    }
    retryTimerId = setTimeout(() => {
      retryTimerId = null;
      if (!isDestroyed) evaluate();
    }, retryIntervalMs);
  }

  function attemptLikeNow(expectedVideoId) {
    if (isDestroyed) return false;
    if (!isEnabled() || !isWatchPage() || doc.hidden) return false;

    const currentVideoId = resolveEffectiveVideoId();
    if (!currentVideoId || currentVideoId !== expectedVideoId) {
      return false;
    }
    if (handledVideoIds.has(currentVideoId)) {
      stopWatching();
      return false;
    }

    const metadataRoot = findWatchMetadataRoot(doc, currentVideoId, win);
    if (!metadataRoot) return false;

    const subState = getChannelSubscriptionState(metadataRoot, win);
    if (subState !== 'subscribed') return false;

    const { likeBtn, dislikeBtn } = findLikeDislikeButtons(metadataRoot, win);
    const likeState = getButtonPressedState(likeBtn);
    const dislikeState = getButtonPressedState(dislikeBtn);

    if (likeState === true || dislikeState === true) {
      handledVideoIds.add(currentVideoId);
      stopWatching();
      return false;
    }
    if (likeState !== false || !isButtonInteractive(likeBtn)) {
      return false;
    }

    likeBtn.click();
    handledVideoIds.add(currentVideoId);
    stopWatching();
    return true;
  }

  function evaluate() {
    if (isDestroyed) return;
    if (!isEnabled() || !isWatchPage()) {
      stopWatching();
      activeVideoId = '';
      return;
    }

    // Wait until the user actually views the tab (do not auto-like background tabs)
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
      const watchRoot = findActiveWatchRoot(doc, '', win);
      if (watchRoot) {
        observeTarget(watchRoot);
      }
      scheduleRetry();
      return;
    }

    const subState = getChannelSubscriptionState(metadataRoot, win);
    if (subState === 'unsubscribed') {
      cancelDelayTimer();
      cancelRetryTimer();
      // Keep only a tiny observer on the subscribe button so if the user subscribes
      // while watching this video, we react immediately with near-zero CPU overhead.
      const subContainer = findSubscribeContainer(metadataRoot, win);
      if (subContainer) {
        observeTarget(subContainer);
      } else {
        disconnectObserver();
      }
      return;
    }

    if (subState === 'unknown') {
      cancelDelayTimer();
      observeTarget(metadataRoot);
      scheduleRetry();
      return;
    }

    // Channel is confirmed subscribed — inspect Like / Dislike buttons
    const { likeBtn, dislikeBtn } = findLikeDislikeButtons(metadataRoot, win);
    const likeState = getButtonPressedState(likeBtn);
    const dislikeState = getButtonPressedState(dislikeBtn);

    if (likeState === true || dislikeState === true) {
      // Already rated by user — record as handled and release all observers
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

    // All conditions met! Schedule a short stability delay before clicking.
    cancelRetryTimer();
    observeTarget(metadataRoot);
    if (delayTimerId === null) {
      const targetVideoId = currentVideoId;
      if (delayMs <= 0) {
        attemptLikeNow(targetVideoId);
      } else {
        delayTimerId = setTimeout(() => {
          delayTimerId = null;
          if (
            !attemptLikeNow(targetVideoId) &&
            !isDestroyed &&
            !handledVideoIds.has(targetVideoId)
          ) {
            evaluate();
          }
        }, delayMs);
      }
    }
  }

  function sync() {
    if (isDestroyed) return;
    evaluate();
  }

  function stopForNavigation() {
    if (isDestroyed) return;
    stopWatching();
    activeVideoId = '';
  }

  function resetForNavigation() {
    if (isDestroyed) return;
    stopWatching();
    activeVideoId = '';
    evaluate();
  }

  function destroy() {
    isDestroyed = true;
    stopWatching();
    activeVideoId = '';
  }

  return {
    sync,
    stopForNavigation,
    resetForNavigation,
    destroy,
    hasHandledVideo: (videoId) => handledVideoIds.has(videoId),
    getActiveVideoId: () => activeVideoId,
  };
}
