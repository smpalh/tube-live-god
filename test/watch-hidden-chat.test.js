import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { createEmbedChatClient } from '../src/embed/embed-chat-client.js';
import {
  createWatchChatMonitor,
  inspectWatchChatState,
  isLiveChatIframeActive,
} from '../src/player/watch-chat-state.js';

function createMockElement({
  tagName = 'DIV',
  attrs = {},
  style = {},
  isConnected = true,
  contentWindow = undefined,
  closestMap = {},
  queryMap = {},
  data = undefined,
} = {}) {
  const attrStore = new Map(Object.entries(attrs));
  const el = {
    tagName,
    style,
    isConnected,
    hidden: attrStore.has('hidden'),
    data,
    hasAttribute: (name) => attrStore.has(name),
    getAttribute: (name) => (attrStore.has(name) ? attrStore.get(name) : null),
    setAttribute: (name, value) => {
      attrStore.set(name, String(value));
      if (name === 'hidden') el.hidden = true;
    },
    removeAttribute: (name) => {
      attrStore.delete(name);
      if (name === 'hidden') el.hidden = false;
    },
    closest: (sel) => closestMap[sel] || null,
    querySelector: (sel) => queryMap[sel] || null,
  };
  if (contentWindow !== undefined) {
    el.contentWindow = contentWindow;
  }
  return el;
}

function createMockDoc({
  iframes = [],
  chatHosts = [],
  flexy = null,
  fullscreenElement = null,
} = {}) {
  const listeners = new Map();
  return {
    fullscreenElement,
    querySelectorAll(sel) {
      if (sel === 'iframe#chatframe') return iframes;
      if (sel === 'ytd-live-chat-frame') return chatHosts;
      return [];
    },
    querySelector(sel) {
      if (sel === 'ytd-watch-flexy') return flexy;
      if (sel === 'iframe#chatframe') return iframes[0] || null;
      if (sel === 'ytd-live-chat-frame') return chatHosts[0] || null;
      return null;
    },
    addEventListener(ev, fn) {
      listeners.set(ev, fn);
    },
    removeEventListener(ev) {
      listeners.delete(ev);
    },
    dispatch(ev) {
      const fn = listeners.get(ev);
      if (fn) fn();
    },
  };
}

describe('watch chat visibility inspector', () => {
  it('returns iframe-active when /live_chat iframe is mounted and host is expanded', () => {
    const host = createMockElement({ tagName: 'YTD-LIVE-CHAT-FRAME' });
    const iframe = createMockElement({
      tagName: 'IFRAME',
      attrs: { src: 'https://www.youtube.com/live_chat?v=dQw4w9WgXcQ' },
      contentWindow: { closed: false },
      closestMap: { 'ytd-live-chat-frame': host },
    });
    const doc = createMockDoc({ iframes: [iframe], chatHosts: [host] });

    expect(isLiveChatIframeActive(iframe)).toBe(true);
    expect(inspectWatchChatState({ doc, pathname: '/watch', videoId: 'dQw4w9WgXcQ' }).state).toBe(
      'iframe-active',
    );
  });

  it('returns hidden-with-chat immediately when ytd-live-chat-frame is collapsed', () => {
    const host = createMockElement({
      tagName: 'YTD-LIVE-CHAT-FRAME',
      attrs: { collapsed: '' },
    });
    // Even if an iframe remains in DOM inside a collapsed host, it must not be treated as active
    const staleIframe = createMockElement({
      tagName: 'IFRAME',
      attrs: { src: 'https://www.youtube.com/live_chat?v=dQw4w9WgXcQ' },
      contentWindow: { closed: false },
      closestMap: { 'ytd-live-chat-frame': host },
    });
    const doc = createMockDoc({ iframes: [staleIframe], chatHosts: [host] });

    expect(isLiveChatIframeActive(staleIframe)).toBe(false);
    expect(inspectWatchChatState({ doc, pathname: '/watch', videoId: 'dQw4w9WgXcQ' }).state).toBe(
      'hidden-with-chat',
    );
  });

  it('returns hidden-with-chat in fullscreen when collapsed host is hidden but has show-hide control', () => {
    const showBtn = createMockElement({ tagName: 'BUTTON' });
    const host = createMockElement({
      tagName: 'YTD-LIVE-CHAT-FRAME',
      attrs: { collapsed: '', hidden: '' },
      queryMap: {
        '#show-hide-button button, #show-hide-button yt-button-shape, #show-hide-button a': showBtn,
      },
    });
    const doc = createMockDoc({
      chatHosts: [host],
      fullscreenElement: createMockElement({ tagName: 'DIV' }),
    });

    expect(inspectWatchChatState({ doc, pathname: '/watch', videoId: 'dQw4w9WgXcQ' }).state).toBe(
      'hidden-with-chat',
    );
  });

  it('returns no-chat for regular videos and ignores stale ytInitialData from a previous SPA video', () => {
    const doc = createMockDoc({});
    const stalePageWin = {
      ytInitialData: {
        currentVideoEndpoint: { watchEndpoint: { videoId: 'OLDVIDEO123' } },
        contents: {
          twoColumnWatchNextResults: {
            conversationBar: { liveChatRenderer: { continuations: [] } },
          },
        },
      },
    };

    expect(
      inspectWatchChatState({
        doc,
        pageWin: stalePageWin,
        pathname: '/watch',
        videoId: 'NEWVIDEO456',
      }).state,
    ).toBe('no-chat');
  });

  it('returns pending when chat-capable watch page has not mounted iframe#chatframe yet', () => {
    const doc = createMockDoc({});
    const matchingPageWin = {
      ytInitialData: {
        currentVideoEndpoint: { watchEndpoint: { videoId: 'LIVEVID1234' } },
        contents: {
          twoColumnWatchNextResults: {
            conversationBar: { liveChatRenderer: { continuations: [] } },
          },
        },
      },
    };

    expect(
      inspectWatchChatState({
        doc,
        pageWin: matchingPageWin,
        pathname: '/watch',
        videoId: 'LIVEVID1234',
      }).state,
    ).toBe('pending');
  });
});

describe('watch chat state monitor lifecycle', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('toggles direct fallback seamlessly between expanded, collapsed, and SPA navigation', () => {
    vi.useFakeTimers();

    const host = createMockElement({ tagName: 'YTD-LIVE-CHAT-FRAME' });
    const iframe = createMockElement({
      tagName: 'IFRAME',
      attrs: { src: 'https://www.youtube.com/live_chat?v=dQw4w9WgXcQ' },
      contentWindow: { closed: false },
      closestMap: { 'ytd-live-chat-frame': host },
    });
    const doc = createMockDoc({ iframes: [iframe], chatHosts: [host] });

    const changes = [];
    const monitor = createWatchChatMonitor({
      doc,
      pageWin: {},
      getVideoId: () => 'dQw4w9WgXcQ',
      isWatchPage: () => true,
      pendingDelayMs: 500,
      onFallbackChange: (active) => changes.push(active),
    });

    // 1. Chat visible -> fallback stays OFF
    monitor.start();
    expect(monitor.isFallbackActive()).toBe(false);
    expect(changes).toEqual([]);

    // 2. User clicks "Hide chat" -> host gets collapsed attribute -> fallback turns ON immediately
    host.setAttribute('collapsed', '');
    monitor.evaluateNow();
    expect(monitor.isFallbackActive()).toBe(true);
    expect(changes).toEqual([true]);

    // 3. User clicks "Show chat" -> host expands & iframe active -> fallback turns OFF immediately
    host.removeAttribute('collapsed');
    monitor.notifyChatFrameReady();
    expect(monitor.isFallbackActive()).toBe(false);
    expect(changes).toEqual([true, false]);

    // 4. Collapsed again -> SPA navigation resets fallback OFF cleanly
    host.setAttribute('collapsed', '');
    monitor.evaluateNow();
    expect(monitor.isFallbackActive()).toBe(true);
    monitor.resetForNavigation();
    expect(monitor.isFallbackActive()).toBe(false);

    monitor.stop();
  });

  it('waits during pending state and only enables fallback if iframe does not appear', () => {
    vi.useFakeTimers();

    const host = createMockElement({ tagName: 'YTD-LIVE-CHAT-FRAME' });
    const doc = createMockDoc({ iframes: [], chatHosts: [host] });
    const changes = [];

    const monitor = createWatchChatMonitor({
      doc,
      pageWin: {},
      getVideoId: () => 'LIVEVID1234',
      isWatchPage: () => true,
      pendingDelayMs: 500,
      onFallbackChange: (active) => changes.push(active),
    });

    monitor.start();
    expect(monitor.isFallbackActive()).toBe(false);

    // After grace period with still no iframe, fallback activates
    vi.advanceTimersByTime(550);
    expect(monitor.isFallbackActive()).toBe(true);
    expect(changes).toEqual([true]);

    monitor.stop();
  });
});

describe('direct InnerTube chat client in official watch mode (isEmbed: false)', () => {
  const origWindow = globalThis.window;
  const origDocument = globalThis.document;
  const origFetch = globalThis.fetch;
  const origRAF = globalThis.requestAnimationFrame;
  const origCancelRAF = globalThis.cancelAnimationFrame;

  afterEach(() => {
    vi.useRealTimers();
    globalThis.window = origWindow;
    globalThis.document = origDocument;
    globalThis.fetch = origFetch;
    globalThis.requestAnimationFrame = origRAF;
    globalThis.cancelAnimationFrame = origCancelRAF;
  });

  it('bootstraps from watch URL, delivers deduplicatable message ids, and aborts when disabled', async () => {
    vi.useFakeTimers();

    globalThis.window = {
      location: {
        origin: 'https://www.youtube.com',
        href: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        pathname: '/watch',
      },
      ytcfg: {
        get: (k) =>
          ({
            INNERTUBE_API_KEY: 'TEST_KEY',
            INNERTUBE_CLIENT_VERSION: '2.20261206.01.00',
            HL: 'ja',
            GL: 'JP',
          })[k] || '',
      },
    };
    globalThis.document = {
      cookie: '',
      documentElement: { lang: 'ja' },
      scripts: [],
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
    globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

    let pollCount = 0;
    const requestedUrls = [];
    globalThis.fetch = vi.fn(async (url) => {
      requestedUrls.push(String(url));
      if (String(url).includes('/youtubei/v1/next')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              contents: {
                twoColumnWatchNextResults: {
                  conversationBar: {
                    liveChatRenderer: {
                      continuations: [{ reloadContinuationData: { continuation: 'boot-tok' } }],
                    },
                  },
                },
              },
            }),
        };
      }
      if (String(url).includes('/youtubei/v1/live_chat/get_live_chat')) {
        pollCount++;
        const busy = pollCount === 3;
        const afterBusy = pollCount === 4;
        const msgId = pollCount === 1 ? 'hist-1' : 'live-msg-42';
        const msgText = pollCount === 1 ? 'old backlog' : 'コメント非表示でも流れる！';
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              continuationContents: {
                liveChatContinuation: {
                  continuations: [
                    {
                      timedContinuationData: {
                        continuation: `tok-${pollCount}`,
                        timeoutMs: busy || afterBusy ? 5000 : 1000,
                      },
                    },
                  ],
                  actions: Array.from({ length: busy ? 45 : afterBusy ? 5 : 1 }, (_, i) => ({
                    addChatItemAction: {
                      item: {
                        liveChatTextMessageRenderer: {
                          id: busy ? 'burst-' + i : afterBusy ? 'tail-' + i : msgId,
                          timestampUsec: String(1700000000000000 + pollCount * 1000000),
                          message: { runs: [{ text: msgText }] },
                        },
                      },
                    },
                  })),
                },
              },
            }),
        };
      }
      return { ok: false, status: 404, text: async () => '' };
    });

    let fallbackActive = true;
    const emitted = [];
    const client = createEmbedChatClient({
      isEmbed: false,
      getVideoEl: () => ({ currentTime: 0, duration: Infinity, paused: false }),
      getPlayerEl: () => null,
      isIngestionActive: () => fallbackActive,
      onMessages: (batch) => emitted.push(...batch),
    });

    // Start fallback -> /next + 1st poll (initial backlog suppressed)
    client.sync();
    await vi.advanceTimersByTimeAsync(50);
    expect(pollCount).toBe(1);
    expect(emitted).toHaveLength(0);

    // 2nd poll -> delivers live message WITH id for cross-source deduplication
    await vi.advanceTimersByTimeAsync(1050);
    expect(pollCount).toBe(2);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toMatchObject({
      id: 'live-msg-42',
      kind: 'normal',
      runs: [{ t: 'text', v: 'コメント非表示でも流れる！' }],
    });

    // The third poll is busy and asks for 5s. Keep a single loop, but poll after 2s.
    await vi.advanceTimersByTimeAsync(1000);
    expect(pollCount).toBe(3);
    await vi.advanceTimersByTimeAsync(1750);
    expect(pollCount).toBe(3);
    await vi.advanceTimersByTimeAsync(300);
    expect(pollCount).toBe(4);
    await vi.advanceTimersByTimeAsync(1950);
    expect(pollCount).toBe(5);
    expect(emitted).toHaveLength(51);

    // Chat becomes visible again -> fallbackActive turns false -> stops polling completely
    fallbackActive = false;
    client.sync();
    const callsAfterStop = requestedUrls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(requestedUrls.length).toBe(callsAfterStop);

    client.destroy();
  });

  it('jumps to current VOD offset when initial reload continuation returns 0s chunk, and preserves replay flow across hide/show toggles', async () => {
    vi.useFakeTimers();

    globalThis.window = {
      location: {
        origin: 'https://www.youtube.com',
        href: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        pathname: '/watch',
      },
      ytcfg: {
        get: (k) =>
          ({
            INNERTUBE_API_KEY: 'TEST_KEY',
            INNERTUBE_CLIENT_VERSION: '2.20261206.01.00',
            HL: 'ja',
            GL: 'JP',
          })[k] || '',
      },
    };
    globalThis.document = {
      cookie: '',
      documentElement: { lang: 'ja' },
      scripts: [],
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
    globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

    const replayBodies = [];
    globalThis.fetch = vi.fn(async (url, opts) => {
      if (String(url).includes('/youtubei/v1/next')) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              contents: {
                twoColumnWatchNextResults: {
                  conversationBar: {
                    liveChatRenderer: {
                      isReplay: true,
                      continuations: [{ reloadContinuationData: { continuation: 'reload-0' } }],
                    },
                  },
                },
              },
            }),
        };
      }
      if (String(url).includes('/youtubei/v1/live_chat/get_live_chat_replay')) {
        const body = JSON.parse(opts.body);
        replayBodies.push(body);
        if (body.continuation === 'reload-0') {
          // Simulate YouTube returning 0..20s chunk + first playerSeekContinuationData token
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                continuationContents: {
                  liveChatContinuation: {
                    continuations: [
                      { liveChatReplayContinuationData: { continuation: 'seq-1' } },
                      { playerSeekContinuationData: { continuation: 'seek-tok' } },
                    ],
                    actions: [
                      {
                        replayChatItemAction: {
                          videoOffsetTimeMsec: '15000',
                          actions: [
                            {
                              addChatItemAction: {
                                item: {
                                  liveChatTextMessageRenderer: {
                                    id: 'early-msg',
                                    message: { runs: [{ text: '開始直後' }] },
                                  },
                                },
                              },
                            },
                          ],
                        },
                      },
                    ],
                  },
                },
              }),
          };
        }
        // Seek token returns chunk covering 1800s..1830s
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              continuationContents: {
                liveChatContinuation: {
                  continuations: [
                    { liveChatReplayContinuationData: { continuation: 'seq-1830' } },
                    { playerSeekContinuationData: { continuation: 'seek-tok' } },
                  ],
                  actions: [
                    {
                      replayChatItemAction: {
                        videoOffsetTimeMsec: '1800100',
                        actions: [
                          {
                            addChatItemAction: {
                              item: {
                                liveChatTextMessageRenderer: {
                                  id: 'vod-1800',
                                  message: { runs: [{ text: '30分地点のコメント' }] },
                                },
                              },
                            },
                          },
                        ],
                      },
                    },
                    {
                      replayChatItemAction: {
                        videoOffsetTimeMsec: '1808100',
                        actions: [
                          {
                            addChatItemAction: {
                              item: {
                                liveChatTextMessageRenderer: {
                                  id: 'vod-1808',
                                  message: { runs: [{ text: '再非表示後のコメント' }] },
                                },
                              },
                            },
                          },
                        ],
                      },
                    },
                    {
                      replayChatItemAction: {
                        videoOffsetTimeMsec: '1825000',
                        actions: [
                          {
                            addChatItemAction: {
                              item: {
                                liveChatTextMessageRenderer: {
                                  id: 'vod-1825',
                                  message: { runs: [{ text: '少し先のコメント' }] },
                                },
                              },
                            },
                          },
                        ],
                      },
                    },
                  ],
                },
              },
            }),
        };
      }
      return { ok: false, status: 404, text: async () => '' };
    });

    const video = { currentTime: 1800, duration: 3600, paused: false };
    let fallbackActive = true;
    const emitted = [];
    const client = createEmbedChatClient({
      isEmbed: false,
      getVideoEl: () => video,
      getPlayerEl: () => null,
      isIngestionActive: () => fallbackActive,
      onMessages: (batch) => emitted.push(...batch),
    });

    // 1. Hide chat at 30:00 -> reload-0 returns 15s -> client immediately re-seeks with seek-tok
    client.sync();
    await vi.advanceTimersByTimeAsync(100);
    expect(replayBodies.map((b) => b.continuation)).toEqual(['reload-0', 'seek-tok']);
    expect(emitted.map((m) => m.id)).toEqual(['vod-1800']);

    // 2. Show chat at 30:03 -> fallback stops; then hide chat again at 30:08
    fallbackActive = false;
    client.sync();
    video.currentTime = 1808;
    fallbackActive = true;
    client.sync();
    await vi.advanceTimersByTimeAsync(100);

    // Must still emit 'vod-1808' from the re-fetched same chunk (not dropped by stale seenIds!)
    expect(emitted.map((m) => m.id)).toEqual(['vod-1800', 'vod-1808']);

    client.destroy();
  });
});
