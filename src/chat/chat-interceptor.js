// ---------------------------------------------------------------------------
// Live Chat Network & InitialData Interceptor (runs at document-start in /live_chat*)
// ---------------------------------------------------------------------------
// Captures chat messages from `window.ytInitialData` and InnerTube `fetch` responses
// (`get_live_chat`, `get_live_chat_replay`, `send_message`), routes them to our
// Virtual Chat engine, and strips heavy `addChatItemAction` items before Polymer
// ever instantiates a single `yt-live-chat-*-renderer` custom element.

import { createLivePollCadence } from '../shared/live-cadence.js';
import { extractAndStripChatActions } from './chat-data-parser.js';

const LIVE_CHAT_API_RE =
  /\/youtubei\/v1\/live_chat\/(get_live_chat|get_live_chat_replay|send_message)(?:\?|$)/i;

function getRequestUrl(input) {
  if (typeof input === 'string') return input;
  if (input && typeof input.url === 'string') return input.url;
  if (input && typeof input.href === 'string') return input.href;
  return '';
}

/**
 * Installs `ytInitialData` + `fetch` interception on `targetWin` inside `/live_chat*`.
 * Callbacks can be attached later via `setConsumer(fn)` — early events arriving before
 * DOM mount are buffered in order and replayed when the consumer attaches.
 */
export function installLiveChatInterceptor(targetWin, { enabled = true, stripTicker = true } = {}) {
  if (!targetWin) {
    return {
      setEnabled() {},
      setStripTicker() {},
      setConsumer() {},
      isActive: () => false,
      uninstall() {},
    };
  }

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
  const liveCadence = createLivePollCadence({
    now: () => targetWin.performance?.now() ?? performance.now(),
  });
  let liveHref = targetWin.location?.href;
  targetWin.document?.addEventListener?.('visibilitychange', liveCadence.reset);

  function emitPayload(payload) {
    if (
      payload.adds.length === 0 &&
      payload.replayAdds.length === 0 &&
      payload.deletesById.length === 0 &&
      payload.deletesByAuthor.length === 0 &&
      payload.replacements.length === 0
    ) {
      return;
    }

    if (consumer) {
      try {
        consumer(payload);
      } catch {
        // Never break YouTube fetch pipeline on consumer error
      }
    } else {
      bufferedPayloads.push(payload);
      // Cap early buffer just in case
      if (bufferedPayloads.length > 20) {
        bufferedPayloads.shift();
      }
    }
  }

  function processLiveChatContainer(container, source, isInitial, trackLive = false) {
    if (!container || !Array.isArray(container.actions) || (!isEnabled && !shouldStripTicker))
      return false;
    const extracted = extractAndStripChatActions(container.actions, {
      stripForPolymer: isEnabled,
      stripTicker: shouldStripTicker,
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
    // Preserve the original Response (including URL and headers) when there is
    // nothing to strip, e.g. a native chat update without a ticker.
    if (
      kept.length === container.actions.length &&
      kept.every((action, i) => action === container.actions[i])
    ) {
      return changedWait;
    }
    container.actions.splice(0, container.actions.length, ...kept);
    emitPayload({
      source,
      isInitial,
      adds: extracted.adds,
      replayAdds: extracted.replayAdds,
      deletesById: extracted.deletesById,
      deletesByAuthor: extracted.deletesByAuthor,
      replacements: extracted.replacements,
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
    const trackLive =
      source === 'get_live_chat' &&
      isEnabled &&
      !isInitial &&
      !targetWin.document?.hidden &&
      !targetWin.location?.pathname?.startsWith('/live_chat_replay') &&
      !data?.error &&
      Array.isArray(cont?.actions);
    if (
      isInitial ||
      source === 'get_live_chat_replay' ||
      (source === 'get_live_chat' && !trackLive)
    ) {
      liveCadence.reset();
    }
    if (!data || typeof data !== 'object') return false;
    let mutated = false;

    const initialRenderer = data.contents?.liveChatRenderer;
    if (initialRenderer && Array.isArray(initialRenderer.actions)) {
      if (processLiveChatContainer(initialRenderer, source, isInitial)) {
        mutated = true;
      }
    }

    if (cont && Array.isArray(cont.actions)) {
      if (processLiveChatContainer(cont, source, isInitial, trackLive)) {
        mutated = true;
      }
    }

    // `send_message` returns top-level `actions`
    if (Array.isArray(data.actions)) {
      if (processLiveChatContainer(data, source, isInitial)) {
        mutated = true;
      }
    }

    if (Array.isArray(data.onResponseReceivedActions)) {
      const wrapper = { actions: data.onResponseReceivedActions };
      if (processLiveChatContainer(wrapper, source, isInitial)) {
        mutated = true;
      }
    }

    return mutated;
  }

  // ---- 1. Intercept window.ytInitialData (document-start setter trap + existing fallback) ----
  let storedInitialData = targetWin.ytInitialData;
  if (storedInitialData && typeof storedInitialData === 'object') {
    lastInterceptedInitial = storedInitialData;
    interceptDataObject(storedInitialData, 'initial', true);
  } else {
    try {
      Object.defineProperty(targetWin, 'ytInitialData', {
        configurable: true,
        enumerable: true,
        get() {
          return storedInitialData;
        },
        set(val) {
          storedInitialData = val;
          if (val && typeof val === 'object' && val !== lastInterceptedInitial) {
            lastInterceptedInitial = val;
            interceptDataObject(val, 'initial', true);
          }
        },
      });
    } catch {
      // Property non-configurable; will be read if present later
    }
  }

  // ---- 2. Intercept fetch() for live chat polling & send_message ----
  const origFetch = typeof targetWin.fetch === 'function' ? targetWin.fetch.bind(targetWin) : null;

  if (origFetch) {
    const patchedFetch = async function patchedChatFetch(input, init) {
      const url = getRequestUrl(input);
      const match = LIVE_CHAT_API_RE.exec(url);
      if (!match || (!isEnabled && !shouldStripTicker)) {
        return origFetch(input, init);
      }

      const apiKind = match[1];
      let response;
      try {
        response = await origFetch(input, init);
      } catch (error) {
        if (apiKind === 'get_live_chat') liveCadence.reset();
        throw error;
      }
      if (!response || !response.ok) {
        if (apiKind === 'get_live_chat') liveCadence.reset();
        return response;
      }

      try {
        const cloned = response.clone();
        const json = await cloned.json();
        const mutated = interceptDataObject(json, apiKind, false);
        if (!mutated) {
          return response;
        }

        // Return a fresh Response constructed in targetWin's realm with chat items stripped
        const HeadersCtor = targetWin.Headers || Headers;
        const ResponseCtor = targetWin.Response || Response;
        const headers = new HeadersCtor(response.headers);
        headers.delete('content-length');
        headers.delete('content-encoding');
        return new ResponseCtor(JSON.stringify(json), {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      } catch {
        // Fallback transparently to untouched response if parsing fails
        if (apiKind === 'get_live_chat') liveCadence.reset();
        return response;
      }
    };

    try {
      targetWin.fetch = patchedFetch;
    } catch {
      // ignore
    }
  }

  // ---- 3. Intercept XMLHttpRequest (YouTube's Polymer XhrIo uses XHR for live_chat & replay) ----
  const XhrCtor = targetWin.XMLHttpRequest;
  const xhrProto = XhrCtor && XhrCtor.prototype;
  let origXhrOpen = null;
  let origXhrSend = null;

  if (xhrProto && typeof xhrProto.open === 'function' && typeof xhrProto.send === 'function') {
    origXhrOpen = xhrProto.open;
    origXhrSend = xhrProto.send;
    const responseTextDesc = Object.getOwnPropertyDescriptor(xhrProto, 'responseText');
    const responseDesc = Object.getOwnPropertyDescriptor(xhrProto, 'response');
    const origResponseTextGet = responseTextDesc && responseTextDesc.get;
    const origResponseGet = responseDesc && responseDesc.get;

    xhrProto.open = function patchedXhrOpen(method, url, ...rest) {
      try {
        const match = LIVE_CHAT_API_RE.exec(String(url || ''));
        this.__ytfcApiKind = match ? match[1] : '';
        this.__ytfcIntercepted = false;
        this.__ytfcPatchedText = null;
        this.__ytfcPatchedJson = null;
      } catch {
        // ignore
      }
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
            if (apiKind === 'get_live_chat') liveCadence.reset();
            return;
          }

          try {
            const respType = xhr.responseType || '';
            let json = null;
            if (respType === 'json' && origResponseGet) {
              const rawObj = origResponseGet.call(xhr);
              if (rawObj && typeof rawObj === 'object') {
                json = rawObj;
              }
            } else if ((respType === '' || respType === 'text') && origResponseTextGet) {
              const rawText = origResponseTextGet.call(xhr);
              if (typeof rawText === 'string' && rawText.length > 0) {
                // Strip optional XSSI prefix `)]}'\n` if ever present
                const cleaned = rawText.startsWith(")]}'")
                  ? rawText.slice(rawText.indexOf('\n') + 1)
                  : rawText;
                json = JSON.parse(cleaned);
              }
            }

            if (interceptDataObject(json, apiKind, false)) {
              xhr.__ytfcPatchedJson = json;
              xhr.__ytfcPatchedText = JSON.stringify(json);
            }
          } catch {
            // Leave untouched on non-JSON or parse error
            if (apiKind === 'get_live_chat') liveCadence.reset();
          }
        };

        if (origResponseTextGet) {
          try {
            Object.defineProperty(xhr, 'responseText', {
              configurable: true,
              get() {
                ensureIntercepted();
                if (xhr.__ytfcPatchedText !== null) {
                  return xhr.__ytfcPatchedText;
                }
                return origResponseTextGet.call(xhr);
              },
            });
          } catch {
            // ignore
          }
        }

        if (origResponseGet) {
          try {
            Object.defineProperty(xhr, 'response', {
              configurable: true,
              get() {
                ensureIntercepted();
                if (xhr.responseType === 'json' && xhr.__ytfcPatchedJson !== null) {
                  return xhr.__ytfcPatchedJson;
                }
                if (
                  (!xhr.responseType || xhr.responseType === 'text') &&
                  xhr.__ytfcPatchedText !== null
                ) {
                  return xhr.__ytfcPatchedText;
                }
                return origResponseGet.call(xhr);
              },
            });
          } catch {
            // ignore
          }
        }

        // Also observe completion if the caller never reads the response, including errors.
        xhr.addEventListener?.('loadend', ensureIntercepted, { once: true });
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
      consumer = typeof fn === 'function' ? fn : null;
      if (
        consumer &&
        targetWin.ytInitialData &&
        typeof targetWin.ytInitialData === 'object' &&
        targetWin.ytInitialData !== lastInterceptedInitial
      ) {
        lastInterceptedInitial = targetWin.ytInitialData;
        interceptDataObject(targetWin.ytInitialData, 'initial', true);
      }
      if (consumer && bufferedPayloads.length > 0) {
        const queued = bufferedPayloads;
        bufferedPayloads = [];
        for (let i = 0; i < queued.length; i++) {
          try {
            consumer(queued[i]);
          } catch {
            // ignore
          }
        }
      }
    },
    isActive() {
      return isEnabled && Boolean(origFetch || origXhrOpen);
    },
    uninstall() {
      targetWin.document?.removeEventListener?.('visibilitychange', liveCadence.reset);
      liveCadence.reset();
      consumer = null;
      bufferedPayloads = [];
      if (origFetch) {
        try {
          targetWin.fetch = origFetch;
        } catch {
          // ignore
        }
      }
      if (xhrProto && origXhrOpen && origXhrSend) {
        try {
          xhrProto.open = origXhrOpen;
          xhrProto.send = origXhrSend;
        } catch {
          // ignore
        }
      }
      try {
        delete targetWin.__ytfcChatInterceptor;
      } catch {
        // ignore
      }
    },
  };

  try {
    targetWin.__ytfcChatInterceptor = controller;
  } catch {
    // ignore
  }

  return controller;
}
