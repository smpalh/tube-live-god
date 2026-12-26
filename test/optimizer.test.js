import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vite-plus/test';

import {
  extractAndStripChatActions,
  optimizeAvatarUrl,
  parseVirtualChatItem,
} from '../src/chat/chat-data-parser.js';
import { installLiveChatInterceptor } from '../src/chat/chat-interceptor.js';
import { handleHolodexProgress } from '../src/chat/chat-frame.js';
import { createChatHistoryModel, createVirtualChatController } from '../src/chat/virtual-chat.js';
import { initOptimizers } from '../src/optimizer/bootstrap.js';
import { installCpuTamer } from '../src/optimizer/cpu-tamer.js';
import { installRenderLiteOptimizer } from '../src/optimizer/engine-tamer.js';
import { installResourceLocksUnholder } from '../src/optimizer/resource-locks.js';
import { createDanmakuEngine } from '../src/player/danmaku-engine.js';
import { createMetricsCache } from '../src/player/metrics-cache.js';
import { isInPlaceMicroSeek } from '../src/player/player-frame.js';
import {
  loadSettings,
  sanitizeSettings,
  writeVirtualChatModeHint,
} from '../src/shared/settings.js';
import { createGenerationalMap, createGenerationalSet } from '../src/shared/utils.js';

describe('optimizer settings', () => {
  it('defaults all lightweighting modules to enabled and time hidden in chat design', () => {
    const s = sanitizeSettings(null);
    expect(s.optVirtualChat).toBe(true);
    expect(s.optLowCpu).toBe(true);
    expect(s.optCpuTamer).toBe(true);
    expect(s.optResourceLocks).toBe(true);
    expect(s.optRenderLite).toBe(true);
    expect(s.optDisableTicker).toBe(true);
    expect(s.optHideChatAvatars).toBe(false);
    expect(s.theaterHideHeader).toBe(true);
    expect(s.hideScrollbar).toBe(true);
    expect(s.chatPanelWidth).toBe(402);
    expect(s.chatFontPreset).toBe('gothic');
    expect(s.chatCustomFont).toBe('');
    expect(s.chatAvatarSize).toBe(24);
    expect(s.chatTwoLine).toBe(false);
    expect(s.chatShowTime).toBe(false);
    expect(s.chatShowAuthor).toBe(true);
    expect(s.chatTimeFontSize).toBe(11);
    expect(s.chatAuthorFontSize).toBe(13);
    expect(s.chatMessageFontSize).toBe(13);
    expect(s.chatRowPaddingY).toBe(3);
    expect(s.chatRowPaddingX).toBe(10);
    expect(s.chatAvatarGap).toBe(6);
    expect(s.chatLineHeight).toBe(1.25);
  });

  it('persists and clamps chat design & lightweighting settings', () => {
    const s = sanitizeSettings({
      optVirtualChat: false,
      optCpuTamer: true,
      optResourceLocks: false,
      optRenderLite: false,
      optHideChatAvatars: true,
      theaterHideHeader: false,
      hideScrollbar: false,
      chatPanelWidth: 120,
      chatAvatarSize: 100,
      chatTwoLine: true,
      chatShowTime: true,
      chatShowAuthor: false,
      chatTimeFontSize: 4,
      chatAuthorFontSize: 50,
      chatMessageFontSize: 18,
      chatRowPaddingY: 0,
      chatRowPaddingX: 2,
      chatAvatarGap: 99,
      chatLineHeight: 0.5,
    });
    expect(s.optVirtualChat).toBe(false);
    expect(s.optCpuTamer).toBe(true);
    expect(s.optResourceLocks).toBe(false);
    expect(s.optRenderLite).toBe(false);
    expect(s.optHideChatAvatars).toBe(true);
    expect(s.theaterHideHeader).toBe(false);
    expect(s.hideScrollbar).toBe(false);
    expect(s.chatPanelWidth).toBe(240);
    expect(s.chatAvatarSize).toBe(40);
    expect(s.chatTwoLine).toBe(true);
    expect(s.chatShowTime).toBe(true);
    expect(s.chatShowAuthor).toBe(false);
    expect(s.chatTimeFontSize).toBe(9);
    expect(s.chatAuthorFontSize).toBe(24);
    expect(s.chatMessageFontSize).toBe(18);
    expect(s.chatRowPaddingY).toBe(0);
    expect(s.chatRowPaddingX).toBe(4);
    expect(s.chatAvatarGap).toBe(14);
    expect(s.chatLineHeight).toBe(1.05);
  });

  it('prefers fresh same-origin virtual chat mode hint over stale GM_getValue during iframe reload', () => {
    const store = new Map();
    const prevSession = globalThis.sessionStorage;
    const prevGmGet = globalThis.GM_getValue;
    try {
      globalThis.sessionStorage = {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      };
      // Simulate GM_getValue still returning stale optVirtualChat: true right after toggle
      globalThis.GM_getValue = () => ({ optVirtualChat: true });

      writeVirtualChatModeHint(false);
      expect(loadSettings().optVirtualChat).toBe(false);

      writeVirtualChatModeHint(true);
      expect(loadSettings().optVirtualChat).toBe(true);
    } finally {
      globalThis.sessionStorage = prevSession;
      globalThis.GM_getValue = prevGmGet;
    }
  });

  it('keeps live chat header dropdown above custom virtual chat panel in CSS', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const renderLiteCss = readFileSync(resolve(dir, '../src/styles/render-lite.css'), 'utf8');
    const virtualChatCss = readFileSync(resolve(dir, '../src/styles/virtual-chat.css'), 'utf8');

    expect(renderLiteCss).not.toContain('yt-live-chat-header-renderer');
    expect(virtualChatCss).toContain('html.ytvc-active yt-live-chat-header-renderer');
    expect(virtualChatCss).toContain('z-index: 10 !important;');
    expect(virtualChatCss).toContain('z-index: 0;');
  });
});

describe('virtual chat data parser & action stripper', () => {
  it('downscales avatar URLs and parses text messages with author badges', () => {
    expect(optimizeAvatarUrl('//yt3.ggpht.com/abc=s64-c-k-c0x00ffffff-no-rj')).toBe(
      'https://yt3.ggpht.com/abc=s32-c-k-c0x00ffffff-no-rj',
    );

    const parsed = parseVirtualChatItem({
      liveChatTextMessageRenderer: {
        id: 'm1',
        authorExternalChannelId: 'ch1',
        authorName: { simpleText: 'ModUser' },
        authorPhoto: {
          thumbnails: [{ url: '//yt3.ggpht.com/u=s64-c-k-c0x00ffffff-no-rj' }],
        },
        authorBadges: [
          {
            liveChatAuthorBadgeRenderer: { icon: { iconType: 'MODERATOR' }, tooltip: 'Moderator' },
          },
        ],
        timestampText: { simpleText: '12:34' },
        message: { runs: [{ text: 'こんにちは！' }] },
      },
    });

    expect(parsed).toMatchObject({
      id: 'm1',
      authorExternalChannelId: 'ch1',
      kind: 'normal',
      authorName: 'ModUser',
      authorPhoto: 'https://yt3.ggpht.com/u=s32-c-k-c0x00ffffff-no-rj',
      authorType: 'moderator',
      timestampText: '12:34',
      flowMsg: { kind: 'normal', runs: [{ t: 'text', v: 'こんにちは！' }] },
    });
  });

  it('strips addChatItemAction while preserving banners and polls for Polymer', () => {
    const actions = [
      {
        addChatItemAction: {
          item: {
            liveChatTextMessageRenderer: {
              id: 'live-1',
              authorName: { simpleText: 'Alice' },
              message: { runs: [{ text: 'わこつ' }] },
            },
          },
        },
      },
      {
        addLiveChatTickerItemAction: {
          item: { liveChatTickerPaidMessageItemRenderer: { id: 'tick-1' } },
        },
      },
      {
        addBannerToLiveChatCommand: { bannerRenderer: { id: 'pin-1' } },
      },
      {
        showLiveChatActionPanelAction: { panelToShow: { id: 'poll-1' } },
      },
      {
        markChatItemAsDeletedAction: { targetItemId: 'live-0' },
      },
      {
        replayChatItemAction: {
          videoOffsetTimeMsec: '45000',
          actions: [
            {
              addChatItemAction: {
                item: {
                  liveChatPaidMessageRenderer: {
                    id: 'rep-sc-1',
                    authorName: { simpleText: 'Bob' },
                    purchaseAmountText: { simpleText: '¥1,000' },
                    headerBackgroundColor: 0xff1565c0,
                    bodyBackgroundColor: 0xff1e88e5,
                    message: { runs: [{ text: '応援してます' }] },
                  },
                },
              },
            },
            {
              updateLiveChatPollAction: { pollToUpdate: { id: 'poll-1' } },
            },
          ],
        },
      },
    ];

    const res = extractAndStripChatActions(actions, { stripForPolymer: true });
    expect(res.adds).toHaveLength(1);
    expect(res.adds[0].id).toBe('live-1');
    expect(res.deletesById).toEqual(['live-0']);
    expect(res.replayAdds).toHaveLength(1);
    expect(res.replayAdds[0].offsetMs).toBe(45000);
    expect(res.replayAdds[0].item.kind).toBe('superchat');

    // Polymer keeps banner, poll panel, and replay poll update — zero addChatItemAction!
    expect(res.remainingActions).toHaveLength(3);
    expect(res.remainingActions[0]).toHaveProperty('addBannerToLiveChatCommand');
    expect(res.remainingActions[1]).toHaveProperty('showLiveChatActionPanelAction');
    expect(res.remainingActions[2].replayChatItemAction.actions).toHaveLength(1);
    expect(res.remainingActions[2].replayChatItemAction.actions[0]).toHaveProperty(
      'updateLiveChatPollAction',
    );
  });

  it('preserves a no-op sentinel replayChatItemAction at chunk end when all replay items are stripped', () => {
    const actions = [
      {
        replayChatItemAction: {
          videoOffsetTimeMsec: '12000',
          actions: [
            {
              addChatItemAction: {
                item: {
                  liveChatTextMessageRenderer: {
                    id: 'r1',
                    message: { runs: [{ text: 'first' }] },
                  },
                },
              },
            },
          ],
        },
      },
      {
        replayChatItemAction: {
          videoOffsetTimeMsec: '45000',
          actions: [
            {
              addChatItemAction: {
                item: {
                  liveChatTextMessageRenderer: {
                    id: 'r2',
                    message: { runs: [{ text: 'last' }] },
                  },
                },
              },
            },
          ],
        },
      },
    ];

    const res = extractAndStripChatActions(actions, { stripForPolymer: true });
    expect(res.replayAdds).toHaveLength(2);
    expect(res.remainingActions).toEqual([
      {
        replayChatItemAction: {
          videoOffsetTimeMsec: '45000',
          actions: [],
        },
      },
    ]);
  });
});

describe('lightweight chat history model', () => {
  it('deduplicates ids, batch-trims with hysteresis, and defers trimming while paused', () => {
    const model = createChatHistoryModel({ maxHistory: 5, trimBatch: 3, pausedMaxHistory: 10 });
    const added1 = model.appendItems([
      { id: '1', kind: 'normal' },
      { id: '2', kind: 'normal' },
      { id: '2', kind: 'normal' }, // duplicate ignored
      { id: '3', kind: 'normal' },
      { id: '4', kind: 'normal' },
      { id: '5', kind: 'normal' },
      { id: '6', kind: 'normal' },
      { id: '7', kind: 'normal' },
    ]);
    expect(added1).toHaveLength(7);
    expect(model.items).toHaveLength(7);

    // Below maxHistory + trimBatch (8) -> no trim yet (keeps frames append-only)
    expect(model.evictOverflow({ paused: false })).toEqual([]);

    // Adding 1 more hits 8 -> batch trims oldest 3 back down to maxHistory (5)
    model.appendItems([{ id: '8', kind: 'normal' }]);
    const evicted = model.evictOverflow({ paused: false });
    expect(evicted.map((x) => x.id)).toEqual(['1', '2', '3']);
    expect(model.items.map((x) => x.id)).toEqual(['4', '5', '6', '7', '8']);

    // While paused (scrolled up), trimming is deferred up to pausedMaxHistory (10)
    model.appendItems([
      { id: '9', kind: 'normal' },
      { id: '10', kind: 'normal' },
      { id: '11', kind: 'normal' },
      { id: '12', kind: 'normal' },
    ]);
    // 9 items (<= 10) -> still no trim while paused
    expect(model.evictOverflow({ paused: true })).toEqual([]);
    expect(model.items).toHaveLength(9);

    // Crossing pausedMaxHistory (10) -> caps cleanly at 10
    model.appendItems([
      { id: '13', kind: 'normal' },
      { id: '14', kind: 'normal' },
    ]);
    const pausedEvicted = model.evictOverflow({ paused: true });
    expect(pausedEvicted.map((x) => x.id)).toEqual(['4']);
    expect(model.items).toHaveLength(10);

    // Returning to bottom calls trimToMax() -> trims back down to 5
    const resumedEvicted = model.trimToMax();
    expect(resumedEvicted).toHaveLength(5);
    expect(model.items.map((x) => x.id)).toEqual(['10', '11', '12', '13', '14']);
  });

  it('supports O(1) deletion and replacement by id and bulk deletion by author', () => {
    const model = createChatHistoryModel({ maxHistory: 20, trimBatch: 5 });
    model.appendItems([
      { id: 'a1', authorExternalChannelId: 'ch-a', kind: 'normal', runs: [{ t: 'text', v: 'hi' }] },
      { id: 'b1', authorExternalChannelId: 'ch-b', kind: 'normal', runs: [{ t: 'text', v: 'yo' }] },
      { id: 'a2', authorExternalChannelId: 'ch-a', kind: 'normal', runs: [{ t: 'text', v: 'ok' }] },
    ]);

    const delOne = model.markDeletedById('b1');
    expect(delOne?.deleted).toBe(true);
    expect(model.getByUid(delOne.uid)?.deleted).toBe(true);
    expect(model.markDeletedById('b1')).toBeNull();

    const delAuthor = model.markDeletedByAuthor('ch-a');
    expect(delAuthor.map((x) => x.id)).toEqual(['a1', 'a2']);

    const replaced = model.replaceById('b1', {
      id: 'b1',
      kind: 'normal',
      runs: [{ t: 'text', v: 'edited' }],
    });
    expect(replaced?.uid).toBe(delOne.uid);
    expect(replaced?.deleted).toBe(false);
    expect(replaced?.runs[0].v).toBe('edited');
  });
});

describe('live chat interceptor', () => {
  it.each([
    ['busy', {}, 2000],
    ['quiet', { count: 8 }, 5000],
    ['sustained', { count: 12, delay: 4895 }, 2000],
    ['hidden', { hidden: true }, 5000],
    ['native chat', { enabled: false }, 5000],
    ['replay', { source: 'get_live_chat_replay' }, 5000],
    ['own post', { source: 'send_message' }, 5000],
    ['rate limited', { status: 429 }, 5000],
    ['backoff', { delay: 12000 }, 12000],
    ['faster', { delay: 1500 }, 1500],
    ['ended', { token: '' }, 5000],
    ['invalidation', { type: 'invalidationContinuationData' }, 5000],
  ])('preserves safe polling boundaries for fetch and XHR: %s', async (_, opts, expected) => {
    const type = opts.type ?? 'timedContinuationData';
    const entry = { [type]: { continuation: opts.token ?? 'next', timeoutMs: opts.delay ?? 5000 } };
    const actions = Array.from({ length: opts.count ?? 45 }, (_, i) => ({
      addChatItemAction: {
        item: {
          liveChatTextMessageRenderer: {
            id: 'id-' + i,
            message: { runs: [{ text: 'test' }] },
          },
        },
      },
    }));
    const body = JSON.stringify({
      continuationContents: { liveChatContinuation: { continuations: [entry], actions } },
    });
    const status = opts.status ?? 200;
    class Xhr {
      readyState = 4;
      status = status;
      open() {}
      send() {}
      get responseText() {
        return body;
      }
    }
    const page = {
      document: { hidden: !!opts.hidden },
      fetch: async () => new Response(body, { status }),
      XMLHttpRequest: Xhr,
    };
    const interceptor = installLiveChatInterceptor(page, { enabled: opts.enabled ?? true });
    const url = '/youtubei/v1/live_chat/' + (opts.source ?? 'get_live_chat');
    const xhr = new page.XMLHttpRequest();
    xhr.open('POST', url);
    xhr.send();
    const response = await page.fetch(url);
    for (const json of [JSON.parse(xhr.responseText), await response.json()]) {
      expect(json.continuationContents.liveChatContinuation.continuations).toEqual([
        { [type]: { ...entry[type], timeoutMs: expected } },
      ]);
    }
    interceptor.uninstall();
  });

  it('keeps 2s polling for the live 18→5→12→16 burst sequence, then backs off when quiet', async () => {
    let at = 1000;
    let wait = 5048;
    let count = 18;
    let status = 200;
    const location = { pathname: '/live_chat', href: 'https://www.youtube.com/live_chat?v=stream' };
    const page = {
      location,
      performance: { now: () => at },
      fetch: async () => {
        const continuations = [
          { timedContinuationData: { continuation: 'token', timeoutMs: wait } },
        ];
        const actions = Array.from({ length: count }, (_, i) => ({
          addChatItemAction: {
            item: {
              liveChatTextMessageRenderer: { id: String(i), message: { runs: [{ text: 'row' }] } },
            },
          },
        }));
        return new Response(
          JSON.stringify({
            continuationContents: { liveChatContinuation: { continuations, actions } },
          }),
          { status },
        );
      },
    };
    const interceptor = installLiveChatInterceptor(page);
    async function poll(adds, delay, gap = 2200, code = 200) {
      at += gap;
      count = adds;
      wait = delay;
      status = code;
      const response = await page.fetch('/youtubei/v1/live_chat/get_live_chat');
      return (await response.json()).continuationContents.liveChatContinuation.continuations[0]
        .timedContinuationData.timeoutMs;
    }

    expect(await poll(18, 5048)).toBe(2000);
    expect(await poll(5, 4760, 2260)).toBe(2000);
    expect(await poll(12, 4895)).toBe(2000);
    expect(await poll(16, 4811)).toBe(2000);

    // Near idle can only hold an already-fast cadence for the bounded activity window.
    for (let i = 0; i < 3; i++) expect(await poll(1, 5000)).toBe(2000);
    expect(await poll(1, 5000)).toBe(5000);
    expect(await poll(12, 4895, 5200)).toBe(2000); // moderate rate can also enter
    expect(await poll(0, 5000)).toBe(5000); // empty resets immediately
    expect(await poll(1, 5000)).toBe(5000);
    expect(await poll(18, 5048)).toBe(2000);
    expect(await poll(18, 5048, 2200, 429)).toBe(5048);
    expect(await poll(1, 5000)).toBe(5000);
    expect(await poll(18, 5048)).toBe(2000);
    location.href += '2';
    expect(await poll(1, 5000)).toBe(5000); // different chat document/URL
    interceptor.uninstall();
  });

  it('removes only ticker actions in native chat, keeping replay boundaries and message bodies', async () => {
    const ticker = { addLiveChatTickerItemAction: { item: {} } };
    const body = { addChatItemAction: { item: { liveChatPaidMessageRenderer: { id: 'paid' } } } };
    const poll = { updateLiveChatPollAction: { id: 'poll' } };
    const replay = (time, actions) => ({
      replayChatItemAction: { videoOffsetTimeMsec: time, actions },
    });
    const actions = [body, ticker, replay('1000', [ticker, poll]), replay('2000', [ticker])];
    const response = new Response(JSON.stringify({ actions: [body, poll] }));
    const page = { fetch: async () => response };
    const interceptor = installLiveChatInterceptor(page, { enabled: false, stripTicker: true });
    const consume = vi.fn();
    interceptor.setConsumer(consume);
    page.ytInitialData = { actions };
    expect(actions).toEqual([body, replay('1000', [poll]), replay('2000', [])]);
    expect(consume).not.toHaveBeenCalled();
    expect(await page.fetch('/youtubei/v1/live_chat/get_live_chat')).toBe(response);
    interceptor.setStripTicker(false);
    page.ytInitialData = { actions: [ticker] };
    expect(page.ytInitialData.actions).toEqual([ticker]);
    interceptor.uninstall();
  });

  it('intercepts ytInitialData and fetch responses, stripping chat items for Polymer', async () => {
    const received = [];
    const mockFetch = vi.fn(async (url) => {
      if (String(url).includes('get_live_chat')) {
        return new Response(
          JSON.stringify({
            continuationContents: {
              liveChatContinuation: {
                continuations: [{ timedContinuationData: { continuation: 'tok-2' } }],
                actions: [
                  {
                    addChatItemAction: {
                      item: {
                        liveChatTextMessageRenderer: {
                          id: 'f1',
                          message: { runs: [{ text: 'fetched msg' }] },
                        },
                      },
                    },
                  },
                ],
              },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('ok', { status: 200 });
    });

    const mockWin = { fetch: mockFetch };
    const interceptor = installLiveChatInterceptor(mockWin, { enabled: true });

    // Simulate YouTube assigning window.ytInitialData before consumer attaches
    mockWin.ytInitialData = {
      contents: {
        liveChatRenderer: {
          actions: [
            {
              addChatItemAction: {
                item: {
                  liveChatTextMessageRenderer: {
                    id: 'init-1',
                    message: { runs: [{ text: 'initial msg' }] },
                  },
                },
              },
            },
          ],
        },
      },
    };

    // Polymer receives stripped initial actions
    expect(mockWin.ytInitialData.contents.liveChatRenderer.actions).toEqual([]);

    // Attaching consumer replays buffered initial payload
    interceptor.setConsumer((payload) => received.push(payload));
    expect(received).toHaveLength(1);
    expect(received[0].isInitial).toBe(true);
    expect(received[0].adds[0].id).toBe('init-1');

    // Fetch live chat update
    const resp = await mockWin.fetch('/youtubei/v1/live_chat/get_live_chat?key=abc');
    const jsonForPolymer = await resp.json();
    expect(jsonForPolymer.continuationContents.liveChatContinuation.actions).toEqual([]);
    expect(jsonForPolymer.continuationContents.liveChatContinuation.continuations).toHaveLength(1);
    expect(received).toHaveLength(2);
    expect(received[1].adds[0].id).toBe('f1');

    interceptor.uninstall();
  });

  it('intercepts XMLHttpRequest get_live_chat_replay responses and strips chat items', () => {
    const received = [];
    class MockXHR {
      constructor() {
        this.readyState = 0;
        this.status = 0;
        this.responseType = '';
        this._rawText = '';
      }
      open(_method, _url) {}
      send() {
        this.readyState = 4;
        this.status = 200;
        this._rawText = JSON.stringify({
          continuationContents: {
            liveChatContinuation: {
              actions: [
                {
                  replayChatItemAction: {
                    videoOffsetTimeMsec: '25000',
                    actions: [
                      {
                        addChatItemAction: {
                          item: {
                            liveChatTextMessageRenderer: {
                              id: 'xhr-r1',
                              message: { runs: [{ text: 'from xhr replay' }] },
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
        });
      }
      get responseText() {
        return this._rawText;
      }
      get response() {
        return this._rawText;
      }
      addEventListener() {}
    }

    const mockWin = { XMLHttpRequest: MockXHR };
    const interceptor = installLiveChatInterceptor(mockWin, { enabled: true });
    interceptor.setConsumer((payload) => received.push(payload));

    const xhr = new mockWin.XMLHttpRequest();
    xhr.open('POST', '/youtubei/v1/live_chat/get_live_chat_replay?key=test');
    xhr.send('{}');

    const strippedForPolymer = JSON.parse(xhr.responseText);
    expect(strippedForPolymer.continuationContents.liveChatContinuation.actions).toEqual([
      { replayChatItemAction: { videoOffsetTimeMsec: '25000', actions: [] } },
    ]);
    expect(received).toHaveLength(1);
    expect(received[0].source).toBe('get_live_chat_replay');
    expect(received[0].replayAdds[0].offsetMs).toBe(25000);
    expect(received[0].replayAdds[0].item.id).toBe('xhr-r1');

    interceptor.uninstall();
  });
});

describe('virtual chat replay scheduler', () => {
  it('keeps ordinary comments in a replay burst even when memberships are enabled', () => {
    const flowed = [];
    const vc = createVirtualChatController({
      doc: { hidden: true, addEventListener() {}, removeEventListener() {} },
      onFlowMessages: (batch) => flowed.push(...batch),
    });
    const message = (kind, id) => ({ id, kind, flowMsg: { kind } });
    vc.handleInterceptedPayload({
      adds: [message('membership', 'hidden'), message('normal', 'live')],
    });
    expect(flowed.map((m) => m.id)).toEqual(['live']);
    vc.applyDesignSettings(sanitizeSettings({ showMembership: true }));
    vc.syncPlaybackClock({ currentTimeMs: 1000 });
    vc.handleInterceptedPayload({
      replayAdds: Array.from({ length: 40 }, (_, i) => ({
        offsetMs: 1000 + i,
        item: message(i === 0 ? 'normal' : 'membership', String(i)),
      })),
    });
    expect(flowed.slice(1)).toHaveLength(32);
    expect(flowed[1].id).toBe('0');
    expect(flowed.at(-1).id).toBe('39');
    vc.destroy();
  });

  it('queues future initial replay items, emits on playback sync, and keeps chunks on seeked', () => {
    const flowed = [];
    const mockDoc = {
      hidden: true,
      readyState: 'complete',
      addEventListener() {},
      removeEventListener() {},
      documentElement: { classList: { add() {}, remove() {} } },
    };

    const vc = createVirtualChatController({
      doc: mockDoc,
      onFlowMessages: (batch) => flowed.push(...batch),
    });

    // Initial replay payload with pre-stream (-5s) + future (+10s, +11s) messages
    vc.handleInterceptedPayload({
      source: 'initial',
      isInitial: true,
      adds: [],
      replayAdds: [
        {
          offsetMs: -5000,
          item: {
            id: 'pre-1',
            kind: 'normal',
            flowMsg: { kind: 'normal', runs: [{ t: 'text', v: 'wait' }] },
          },
        },
        {
          offsetMs: 10000,
          item: {
            id: 'fut-1',
            kind: 'normal',
            flowMsg: { kind: 'normal', runs: [{ t: 'text', v: 'hello10' }] },
          },
        },
        {
          offsetMs: 11000,
          item: {
            id: 'fut-2',
            kind: 'normal',
            flowMsg: { kind: 'normal', runs: [{ t: 'text', v: 'hello11' }] },
          },
        },
      ],
    });

    // Not yet synced -> nothing prematurely flowed
    expect(flowed).toHaveLength(0);

    // Sync video playback to 10.1s -> 'fut-1' flows, 'fut-2' remains queued
    vc.syncPlaybackClock({ currentTimeMs: 10100, playbackRate: 1, paused: false });
    expect(flowed.map((m) => m.runs[0].v)).toEqual(['hello10']);

    // Simulate seeked arriving AFTER a new chunk was already queued during seeking
    vc.handleSeek('seeking');
    vc.handleInterceptedPayload({
      source: 'get_live_chat_replay',
      isInitial: false,
      adds: [],
      replayAdds: [
        {
          offsetMs: 60000,
          item: {
            id: 'seek-1',
            kind: 'normal',
            flowMsg: { kind: 'normal', runs: [{ t: 'text', v: 'afterSeek' }] },
          },
        },
      ],
    });
    // 'seeked' must NOT wipe 'seek-1'
    vc.handleSeek('seeked');
    vc.syncPlaybackClock({ currentTimeMs: 60100, playbackRate: 1, paused: false });
    expect(flowed.map((m) => m.runs[0].v)).toEqual(['hello10', 'afterSeek']);

    // Pausing stops replay chat from draining even when new chunks arrive
    vc.syncPlaybackClock({ currentTimeMs: 60500, playbackRate: 1, paused: true });
    vc.handleInterceptedPayload({
      source: 'get_live_chat_replay',
      isInitial: false,
      adds: [],
      replayAdds: [
        {
          offsetMs: 60550,
          item: {
            id: 'paused-1',
            kind: 'normal',
            flowMsg: { kind: 'normal', runs: [{ t: 'text', v: 'duringPause' }] },
          },
        },
      ],
    });
    expect(flowed.map((m) => m.runs[0].v)).toEqual(['hello10', 'afterSeek']);

    // Resuming delivers the queued message cleanly
    vc.syncPlaybackClock({ currentTimeMs: 60600, playbackRate: 1, paused: false });
    expect(flowed.map((m) => m.runs[0].v)).toEqual(['hello10', 'afterSeek', 'duringPause']);

    // Duplicate live or overlapping poll messages with the same id must NEVER flow twice
    vc.handleInterceptedPayload({
      source: 'get_live_chat',
      isInitial: false,
      adds: [
        {
          id: 'dup-1',
          kind: 'normal',
          flowMsg: { kind: 'normal', runs: [{ t: 'text', v: 'once' }] },
        },
      ],
      replayAdds: [],
    });
    vc.handleInterceptedPayload({
      source: 'get_live_chat',
      isInitial: false,
      adds: [
        {
          id: 'dup-1',
          kind: 'normal',
          flowMsg: { kind: 'normal', runs: [{ t: 'text', v: 'once' }] },
        },
      ],
      replayAdds: [],
    });
    expect(flowed.map((m) => m.runs[0].v)).toEqual(['hello10', 'afterSeek', 'duringPause', 'once']);

    vc.destroy();
  });

  it('detects MSE resolution-switch micro-seeks vs real timeline seeks', () => {
    const snap = { timeSec: 600.2, perfMs: 10000, rate: 1, paused: false };
    // In-place quality switch (0.2s delta) -> micro-seek
    expect(isInPlaceMicroSeek(600.4, snap, 10200)).toBe(true);
    // Quality switch after 5s buffering stall at the same video time -> micro-seek
    expect(isInPlaceMicroSeek(600.2, snap, 15000)).toBe(true);
    // 2x playback speed quality switch after 1.5s -> expected 603.2s -> micro-seek
    expect(
      isInPlaceMicroSeek(603.2, { timeSec: 600.2, perfMs: 10000, rate: 2, paused: false }, 11500),
    ).toBe(true);
    // Genuine -5s / +5s / large seeks -> NOT micro-seek
    expect(isInPlaceMicroSeek(595.0, snap, 10200)).toBe(false);
    expect(isInPlaceMicroSeek(605.5, snap, 10200)).toBe(false);
    expect(isInPlaceMicroSeek(900.0, snap, 10200)).toBe(false);
    expect(isInPlaceMicroSeek(600.2, null, 10200)).toBe(false);
  });

  it('preserves buffered replay chat on resolution-switch micro-seek and in-buffer forward seek', () => {
    const flowed = [];
    const mockDoc = {
      readyState: 'complete',
      hidden: false,
      documentElement: { classList: { add() {}, remove() {} } },
      addEventListener() {},
      removeEventListener() {},
      getElementById: () => null,
    };

    const vc = createVirtualChatController({
      doc: mockDoc,
      onFlowMessages: (batch) => flowed.push(...batch),
    });

    vc.syncPlaybackClock({ currentTimeMs: 10000, playbackRate: 1, paused: false });
    vc.handleInterceptedPayload({
      source: 'get_live_chat_replay',
      isInitial: false,
      adds: [],
      replayAdds: [
        {
          offsetMs: 12000,
          item: {
            id: 'r-12',
            kind: 'normal',
            flowMsg: { kind: 'normal', runs: [{ t: 'text', v: 'msg12' }] },
          },
        },
        {
          offsetMs: 20000,
          item: {
            id: 'r-20',
            kind: 'normal',
            flowMsg: { kind: 'normal', runs: [{ t: 'text', v: 'msg20' }] },
          },
        },
        {
          offsetMs: 30000,
          item: {
            id: 'r-30',
            kind: 'normal',
            flowMsg: { kind: 'normal', runs: [{ t: 'text', v: 'msg30' }] },
          },
        },
      ],
    });

    // 1. In-place micro-seek (e.g. resolution change at 10.2s) MUST NOT wipe buffered replayQueue
    vc.handleSeek('seeking', 10200);
    vc.handleSeek('seeked', 10200);

    // Playback reaches 12.1s -> msg12 still arrives with zero gap!
    vc.syncPlaybackClock({ currentTimeMs: 12100, playbackRate: 1, paused: false });
    expect(flowed.map((m) => m.runs[0].v)).toEqual(['msg12']);

    // 2. Small forward seek (+10s -> 22s) inside buffered range [12s..30s] preserves msg30
    vc.handleSeek('seeking', 22000);
    vc.handleSeek('seeked', 22000);
    vc.syncPlaybackClock({ currentTimeMs: 30100, playbackRate: 1, paused: false });
    expect(flowed.map((m) => m.runs[0].v)).toEqual(['msg12', 'msg30']);

    vc.destroy();
  });
});

describe('virtual chat auto-scroll stability', () => {
  function createMockVirtualChatDom({
    initialViewportHeight = 500,
    initialViewportWidth = 360,
    rowHeightPx = 32,
    rowHeights = [],
    supportsMotion = false,
    reducedMotion = false,
  } = {}) {
    const animations = [];
    let onMotionChange = null;
    const motionPreference = {
      matches: reducedMotion,
      addEventListener: (_type, listener) => {
        onMotionChange = listener;
      },
      removeEventListener: () => {
        onMotionChange = null;
      },
    };
    const createStyleObj = () => {
      const props = new Map();
      return {
        height: '',
        transform: '',
        backgroundColor: '',
        color: '',
        setProperty(k, v) {
          props.set(k, v);
        },
        getPropertyValue(k) {
          return props.get(k) || '';
        },
      };
    };

    let viewportEl = null;
    let listEl = null;
    let scrollbarEl = null;
    let scrollbarThumbEl = null;
    let scrollBtnEl = null;

    function createNode(tagName) {
      const listeners = new Map();
      const classes = new Set();
      let _scrollTop = 0;
      let _textContent = '';
      const node = {
        tagName: String(tagName || 'DIV').toUpperCase(),
        id: '',
        className: '',
        hidden: false,
        isConnected: false,
        parentElement: null,
        childNodes: [],
        children: [],
        offsetHeight: rowHeightPx,
        clientHeight: initialViewportHeight,
        clientWidth: initialViewportWidth,
        get textContent() {
          return _textContent;
        },
        set textContent(val) {
          _textContent = String(val ?? '');
          if (_textContent === '') {
            node.childNodes.length = 0;
            node.children.length = 0;
          }
        },
        classList: {
          add(...cls) {
            cls.forEach((c) => classes.add(c));
          },
          remove(...cls) {
            cls.forEach((c) => classes.delete(c));
          },
          toggle(c, force) {
            if (force) classes.add(c);
            else classes.delete(c);
          },
          contains(c) {
            return classes.has(c);
          },
        },
        style: createStyleObj(),
        get scrollHeight() {
          if (node === viewportEl) {
            const listH = listEl?.children.reduce((sum, row) => sum + row.offsetHeight, 0) ?? 0;
            return Math.max(node.clientHeight, listH);
          }
          return 0;
        },
        get scrollTop() {
          return _scrollTop;
        },
        set scrollTop(val) {
          const maxTop = Math.max(0, node.scrollHeight - node.clientHeight);
          _scrollTop = Math.max(0, Math.min(maxTop, Number(val) || 0));
        },
        appendChild(child) {
          if (child.tagName === '#FRAGMENT') {
            for (const c of child.childNodes) {
              node.appendChild(c);
            }
            child.childNodes.length = 0;
            child.children.length = 0;
            return child;
          }
          if (node === listEl) {
            child.offsetHeight = rowHeights[node.children.length] ?? rowHeightPx;
          }
          child.parentElement = node;
          child.isConnected = node.isConnected;
          node.childNodes.push(child);
          if (child.tagName !== '#TEXT') {
            node.children.push(child);
          }
          if (child.className === 'ytvc-viewport') viewportEl = child;
          if (child.className === 'ytvc-list') listEl = child;
          if (child.className === 'ytvc-scrollbar') scrollbarEl = child;
          if (child.className === 'ytvc-scrollbar-thumb') scrollbarThumbEl = child;
          if (child.className === 'ytvc-scroll-btn') scrollBtnEl = child;
          return child;
        },
        remove() {
          if (node.parentElement) {
            const p = node.parentElement;
            p.childNodes = p.childNodes.filter((c) => c !== node);
            p.children = p.children.filter((c) => c !== node);
            node.parentElement = null;
          }
          node.isConnected = false;
        },
        addEventListener(ev, fn) {
          if (!listeners.has(ev)) listeners.set(ev, []);
          listeners.get(ev).push(fn);
        },
        removeEventListener(ev, fn) {
          const arr = listeners.get(ev);
          if (!arr) return;
          listeners.set(
            ev,
            arr.filter((f) => f !== fn),
          );
        },
        dispatchEvent(ev, payload = {}) {
          const arr = listeners.get(ev) || [];
          for (const fn of arr) fn(payload);
        },
        closest() {
          return null;
        },
      };
      if (supportsMotion) {
        node.animate = (frames, options) => {
          const animation = {
            frames,
            options,
            progress: 0,
            effect: { getComputedTiming: () => ({ progress: animation.progress }) },
            cancel: vi.fn(),
          };
          animations.push(animation);
          return animation;
        };
      }
      return node;
    }

    const head = createNode('HEAD');
    head.isConnected = true;
    const itemList = createNode('DIV');
    itemList.id = 'item-list';
    itemList.isConnected = true;
    const docEl = createNode('HTML');
    docEl.isConnected = true;

    const docListeners = new Map();
    const doc = {
      hidden: false,
      readyState: 'complete',
      documentElement: docEl,
      defaultView: { matchMedia: () => motionPreference },
      head,
      getElementById(id) {
        if (id === 'item-list') return itemList;
        return null;
      },
      querySelectorAll(sel) {
        if (sel === '#item-list') return [itemList];
        return [];
      },
      createElement(tag) {
        return createNode(tag);
      },
      createTextNode(text) {
        return { tagName: '#TEXT', textContent: text, parentElement: null, isConnected: false };
      },
      createDocumentFragment() {
        const frag = createNode('#FRAGMENT');
        return frag;
      },
      addEventListener(ev, fn) {
        docListeners.set(ev, fn);
      },
      removeEventListener(ev) {
        docListeners.delete(ev);
      },
    };

    const waitFrame = (ms = 100) => new Promise((resolve) => setTimeout(resolve, ms));

    return {
      doc,
      itemList,
      animations,
      setReducedMotion: (matches) => {
        motionPreference.matches = matches;
        onMotionChange?.();
      },
      setHidden: (hidden) => {
        doc.hidden = hidden;
        docListeners.get('visibilitychange')?.();
      },
      waitFrame,
      getViewport: () => viewportEl,
      getList: () => listEl,
      getScrollbar: () => scrollbarEl,
      getScrollbarThumb: () => scrollbarThumbEl,
      getScrollBtn: () => scrollBtnEl,
    };
  }

  it('animates the measured live scroll delta, blends overlap, and yields to an upward wheel gesture', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    let vc;
    try {
      const { createVirtualChatController: createController } =
        await import('../src/chat/virtual-chat.js');
      const env = createMockVirtualChatDom({
        supportsMotion: true,
        initialViewportHeight: 140,
        rowHeights: [32, 32, 32, 32, 32, 32, 51, 24],
      });
      vc = createController({ doc: env.doc });
      vc.start();
      vi.advanceTimersByTime(100);
      const add = (id) => ({ id, kind: 'normal', runs: [] });
      vc.handleInterceptedPayload({
        source: 'initial',
        isInitial: true,
        adds: Array.from({ length: 6 }, (_, i) => add('old-' + i)),
      });
      vi.advanceTimersByTime(100);
      const view = env.getViewport();
      expect(view.scrollTop).toBe(52);
      expect(env.animations).toHaveLength(0);
      expect(env.getList().parentElement.className).toBe('ytvc-list-clip');

      const push = (id) =>
        vc.handleInterceptedPayload({ source: 'get_live_chat', adds: [add(id)] });
      push('wrapping');
      vi.advanceTimersByTime(20);
      expect(view.scrollTop).toBe(103);
      expect(env.animations[0].frames).toEqual([
        { transform: 'translateY(51px)' },
        { transform: 'translateY(0px)' },
      ]);
      expect(env.animations[0].options.duration).toBe(130);
      vi.advanceTimersByTime(70);
      env.animations[0].progress = 0.5;
      push('shorter');
      vi.advanceTimersByTime(20);
      expect(view.scrollTop).toBe(127);
      expect(env.animations[0].cancel).toHaveBeenCalledOnce();
      expect(env.animations[1].frames[0].transform).toBe('translateY(49.5px)');

      const fromBottom = view.scrollTop;
      view.dispatchEvent('wheel', { deltaY: -1 });
      expect(env.animations[1].cancel).toHaveBeenCalledOnce();
      expect(env.getScrollBtn().hidden).toBe(false);
      push('read-history');
      vi.advanceTimersByTime(160);
      expect(view.scrollTop).toBe(fromBottom);
      expect(env.animations).toHaveLength(2);
    } finally {
      vc?.destroy();
      vi.useRealTimers();
      vi.resetModules();
    }
  });

  it('snaps for reduced motion, live preference changes, resize, hidden history, and history trim', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    let vc;
    try {
      const { createVirtualChatController: createController } =
        await import('../src/chat/virtual-chat.js');
      const env = createMockVirtualChatDom({
        supportsMotion: true,
        reducedMotion: true,
        initialViewportHeight: 100,
      });
      vc = createController({ doc: env.doc, maxHistory: 12, trimBatch: 1 });
      vc.start();
      vi.advanceTimersByTime(100);
      const add = (id) => ({ id, kind: 'normal', runs: [] });
      vc.handleInterceptedPayload({
        source: 'initial',
        isInitial: true,
        adds: Array.from({ length: 6 }, (_, i) => add('old-' + i)),
      });
      vi.advanceTimersByTime(100);
      const view = env.getViewport();
      const push = (id) => {
        vc.handleInterceptedPayload({ source: 'get_live_chat', adds: [add(id)] });
        vi.advanceTimersByTime(100);
      };
      push('reduced');
      expect(view.scrollTop).toBe(124);
      expect(env.animations).toHaveLength(0);
      env.setReducedMotion(false);
      push('motion');
      expect(env.animations).toHaveLength(1);
      env.setReducedMotion(true);
      expect(env.animations[0].cancel).toHaveBeenCalledOnce();
      push('still-reduced');
      expect(env.animations).toHaveLength(1);
      env.setReducedMotion(false);
      view.clientHeight = 80;
      push('resize-snap');
      expect(view.scrollTop).toBe(240);
      expect(env.animations).toHaveLength(1);
      push('stable');
      expect(env.animations).toHaveLength(2);
      env.setHidden(true);
      expect(env.animations[1].cancel).toHaveBeenCalledOnce();
      push('hidden');
      env.setHidden(false);
      vi.advanceTimersByTime(100);
      expect(view.scrollTop).toBe(304);
      expect(env.animations).toHaveLength(2);
      push('evicts-history');
      expect(vc.getStats().renderedDomRows).toBe(12);
      expect(view.scrollTop).toBe(304);
      expect(env.animations).toHaveLength(2);
    } finally {
      vc?.destroy();
      vi.useRealTimers();
      vi.resetModules();
    }
  });

  it('follows only Holodex parent progress, including pauses and rewinds', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    let vc;
    try {
      const { createVirtualChatController: createController } =
        await import('../src/chat/virtual-chat.js');
      const env = createMockVirtualChatDom();
      vc = createController({ doc: env.doc, shouldSendFlow: () => false });
      vc.start();
      const parent = {};
      const progress = (seconds, origin = 'https://holodex.net', source = parent) =>
        handleHolodexProgress(
          { source, origin, data: { 'yt-player-video-progress': seconds } },
          parent,
          vc,
        );
      const push = () =>
        vc.handleInterceptedPayload({
          source: 'get_live_chat_replay',
          replayAdds: [11000, 10000].map((offsetMs) => ({
            offsetMs,
            item: {
              id: String(offsetMs),
              kind: 'normal',
              runs: [{ t: 'text', v: String(offsetMs) }],
            },
          })),
        });
      const rows = () => vc.getStats().renderedDomRows;
      push();
      progress(10);
      progress(11, 'https://fakeholodex.net');
      progress(11, 'https://holodex.net', {});
      progress('11');
      vi.advanceTimersByTime(5000);
      expect(rows()).toBe(1);
      progress(11);
      vi.advanceTimersByTime(200);
      expect(rows()).toBe(2);
      progress(2);
      push();
      vi.advanceTimersByTime(200);
      expect(rows()).toBe(0);
      progress(10);
      vi.advanceTimersByTime(200);
      expect(rows()).toBe(1);
    } finally {
      vc?.destroy();
      vi.useRealTimers();
      vi.resetModules();
    }
  });

  it('paces both sidebar and overlay at a shared 250ms cadence, then goes idle', async () => {
    // page-env snapshots timers at import, so reload it against the test clock.
    vi.useFakeTimers();
    vi.resetModules();
    let vc;
    try {
      const { createVirtualChatController: createController } =
        await import('../src/chat/virtual-chat.js');
      const env = createMockVirtualChatDom();
      const flowed = [];
      vc = createController({
        doc: env.doc,
        onFlowMessages: (batch) => flowed.push([performance.now(), batch]),
      });
      vc.start();
      vi.advanceTimersByTime(100);
      const burst = (prefix, count = 18) =>
        Array.from({ length: count }, (_, i) => ({
          id: prefix + i,
          kind: 'normal',
          authorExternalChannelId: 'user-' + i,
          runs: [{ t: 'text', v: 'message ' + i }],
          flowMsg: { kind: 'normal' },
        }));
      const rows = () => vc.getStats().renderedDomRows;
      const flattened = () => flowed.flatMap(([, batch]) => batch.map((item) => item.id));
      const push = (prefix) =>
        vc.handleInterceptedPayload({ source: 'get_live_chat', adds: burst(prefix) });
      push('m-');
      vi.advanceTimersByTime(20);
      expect(rows()).toBe(3);
      expect(flattened()).toEqual(['m-0', 'm-1', 'm-2']);
      vi.advanceTimersByTime(220);
      expect(rows()).toBe(3);
      vi.advanceTimersByTime(30);
      expect(rows()).toBe(5);
      expect(flattened()).toHaveLength(5);

      vc.handleInterceptedPayload({ deletesById: ['m-17'], deletesByAuthor: ['user-16'] });
      vi.advanceTimersByTime(1530);
      expect(rows()).toBe(18);
      for (const row of env.getList().children.slice(-2)) {
        expect(row.children[0].className).toContain('ytvc-deleted');
      }
      expect(flattened()).toEqual(burst('m-', 16).map(({ id }) => id));
      expect(flowed.map(([time]) => time)).toEqual([100, 350, 600, 850, 1100, 1350, 1600]);
      expect(vi.getTimerCount()).toBe(0);

      vi.advanceTimersByTime(400);
      push('n-');
      vi.advanceTimersByTime(20);
      expect(rows()).toBeLessThan(36);
      vc.handleInterceptedPayload({ source: 'send_message', adds: burst('mine-', 1) });
      vi.advanceTimersByTime(20);
      expect(rows()).toBe(37);
      expect(flattened().slice(-19)).toEqual(
        [...burst('n-'), ...burst('mine-', 1)].map(({ id }) => id),
      );
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vc?.destroy();
      vi.useRealTimers();
      vi.resetModules();
    }
  });

  it('keeps sparse and special messages responsive and stops pacing on hide and seek', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    let vc;
    try {
      const { createVirtualChatController: createController } =
        await import('../src/chat/virtual-chat.js');
      const env = createMockVirtualChatDom();
      const flowed = [];
      vc = createController({
        doc: env.doc,
        designSettings: sanitizeSettings({ showSuperChat: true }),
        onFlowMessages: (batch) => flowed.push(...batch),
      });
      vc.start();
      vi.advanceTimersByTime(100);
      const burst = (prefix, count) =>
        Array.from({ length: count }, (_, i) => ({
          id: prefix + i,
          kind: 'normal',
          runs: [],
          flowMsg: { kind: 'normal' },
        }));
      const rows = () => vc.getStats().renderedDomRows;
      const push = (adds) => vc.handleInterceptedPayload({ source: 'get_live_chat', adds });
      push(burst('quiet-', 3));
      expect(flowed).toHaveLength(3);
      expect(flowed.map((item) => item.delayMs)).toEqual([0, 53, 107]);
      vi.advanceTimersByTime(2200);
      expect(rows()).toBe(3);
      const mixed = burst('mixed-', 18);
      mixed[6].kind = mixed[6].flowMsg.kind = 'superchat';
      push(mixed);
      expect(flowed.slice(3).map((item) => item.id)).toEqual(
        mixed.slice(0, 9).map((item) => item.id),
      );
      vi.advanceTimersByTime(20);
      expect(rows()).toBe(12);
      env.setHidden(true);
      vi.advanceTimersByTime(2000);
      expect(rows()).toBe(12);
      expect(flowed).toHaveLength(12);
      env.setHidden(false);
      vi.advanceTimersByTime(20);
      expect(rows()).toBe(21);
      expect(flowed).toHaveLength(12);
      expect(vi.getTimerCount()).toBe(0);

      push(burst('old-', 18));
      vi.advanceTimersByTime(90);
      expect(rows()).toBeGreaterThan(21);
      expect(rows()).toBeLessThan(39);
      const atSeek = flowed.length;
      vc.handleSeek('seeking');
      vi.advanceTimersByTime(2500);
      expect(rows()).toBe(0);
      expect(flowed).toHaveLength(atSeek);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vc?.destroy();
      vi.useRealTimers();
      vi.resetModules();
    }
  });

  it('keeps auto-scroll active when viewport grows after posting a comment (input panel shrinks)', async () => {
    const env = createMockVirtualChatDom({ initialViewportHeight: 500 });
    const vc = createVirtualChatController({ doc: env.doc });
    vc.start();
    await env.waitFrame();

    const viewport = env.getViewport();
    const scrollBtn = env.getScrollBtn();
    expect(viewport).toBeTruthy();
    expect(scrollBtn).toBeTruthy();

    // Populate enough messages to exceed the 500px viewport (40 * 32px = 1280px)
    const initialMsgs = Array.from({ length: 40 }, (_, i) => ({
      id: `m-${i}`,
      kind: 'normal',
      authorName: 'User',
      runs: [{ t: 'text', v: `message ${i}` }],
      estHeight: 32,
    }));
    vc.handleInterceptedPayload({
      source: 'initial',
      isInitial: true,
      adds: initialMsgs,
      replayAdds: [],
    });
    await env.waitFrame();

    expect(viewport.scrollTop).toBe(780); // 1280 - 500
    expect(scrollBtn.hidden).toBe(true);

    // 1. User focuses/types in chat input -> #input-panel grows 48px -> viewport shrinks to 452px
    viewport.clientHeight = 452;
    vc.handleInterceptedPayload({
      source: 'get_live_chat',
      isInitial: false,
      adds: [
        {
          id: 'm-40',
          kind: 'normal',
          authorName: 'Other',
          runs: [{ t: 'text', v: 'during typing' }],
          estHeight: 32,
        },
      ],
      replayAdds: [],
    });
    await env.waitFrame();

    // Total height = 41 * 32 = 1312; maxScrollTop = 1312 - 452 = 860
    expect(viewport.scrollTop).toBe(860);
    expect(scrollBtn.hidden).toBe(true);

    // 2. User submits comment -> #input-panel shrinks back 48px -> viewport grows to 500px.
    // Browser immediately clamps scrollTop from 860 down to 812 (1312 - 500) and fires 'scroll'
    // BEFORE ResizeObserver or rAF can run.
    viewport.clientHeight = 500;
    viewport.scrollTop = 812;
    viewport.dispatchEvent('scroll');

    // Must NOT falsely show "↓ 新着メッセージ" or stop auto-scroll!
    expect(scrollBtn.hidden).toBe(true);

    // 3. Sent comment + subsequent live messages arrive -> must continue auto-scrolling to bottom!
    vc.handleInterceptedPayload({
      source: 'send_message',
      isInitial: false,
      adds: [
        {
          id: 'm-41-mine',
          kind: 'normal',
          authorName: 'Me',
          runs: [{ t: 'text', v: '自分のコメント' }],
          estHeight: 32,
        },
      ],
      replayAdds: [],
    });
    await env.waitFrame();

    // Total height = 42 * 32 = 1344; maxScrollTop = 1344 - 500 = 844
    expect(viewport.scrollTop).toBe(844);
    expect(scrollBtn.hidden).toBe(true);

    // 4. Even under fractional DPR / zoom clamping (distFromBottom = 1.5px), stay auto-scrolling
    viewport.clientHeight = 520;
    viewport.scrollTop = 1344 - 520 - 1.5; // 822.5
    viewport.dispatchEvent('scroll');
    expect(scrollBtn.hidden).toBe(true);

    // 5. Even if scroll fires with a larger gap (e.g. 18px) while viewport height changes
    // from 2 lines -> 1 line, stay auto-scrolling and snap back to bottom on next frame
    viewport.clientHeight = 538;
    viewport.scrollTop = 1344 - 538 - 18;
    viewport.dispatchEvent('scroll');
    expect(scrollBtn.hidden).toBe(true);
    await env.waitFrame();
    expect(viewport.scrollTop).toBe(1344 - 538);
    expect(scrollBtn.hidden).toBe(true);

    // 6. A delayed second scroll event within the resize grace window also keeps auto-scroll active
    viewport.scrollTop = 1344 - 538 - 12;
    viewport.dispatchEvent('scroll');
    expect(scrollBtn.hidden).toBe(true);
    await env.waitFrame();
    expect(viewport.scrollTop).toBe(1344 - 538);

    // 7. Explicit user pointer/wheel interaction clears resize grace immediately and pauses auto-scroll
    viewport.dispatchEvent('pointerdown');
    viewport.scrollTop = 1344 - 538 - 24;
    viewport.dispatchEvent('scroll');
    expect(scrollBtn.hidden).toBe(false);

    vc.destroy();
  });

  it('still pauses auto-scroll and shows new-messages button on genuine upward user scroll', async () => {
    const env = createMockVirtualChatDom({ initialViewportHeight: 500 });
    const vc = createVirtualChatController({ doc: env.doc });
    vc.start();
    await env.waitFrame();

    const viewport = env.getViewport();
    const scrollBtn = env.getScrollBtn();

    vc.handleInterceptedPayload({
      source: 'initial',
      isInitial: true,
      adds: Array.from({ length: 40 }, (_, i) => ({
        id: `u-${i}`,
        kind: 'normal',
        authorName: 'User',
        runs: [{ t: 'text', v: `msg ${i}` }],
        estHeight: 32,
      })),
      replayAdds: [],
    });
    await env.waitFrame();
    expect(viewport.scrollTop).toBe(780);
    expect(scrollBtn.hidden).toBe(true);

    // User genuinely drags scrollbar upward by 20px (away from bottom)
    viewport.scrollTop = 760;
    viewport.dispatchEvent('scroll');
    expect(scrollBtn.hidden).toBe(false);

    // Incoming message must NOT snap back to bottom while paused
    vc.handleInterceptedPayload({
      source: 'get_live_chat',
      isInitial: false,
      adds: [
        {
          id: 'u-40',
          kind: 'normal',
          authorName: 'User',
          runs: [{ t: 'text', v: 'new msg' }],
          estHeight: 32,
        },
      ],
      replayAdds: [],
    });
    await env.waitFrame();
    expect(viewport.scrollTop).toBe(760);
    expect(scrollBtn.hidden).toBe(false);

    // User scrolls back down to bottom -> re-engages auto-scroll and hides button
    viewport.scrollTop = 812; // 41 * 32 - 500
    viewport.dispatchEvent('scroll');
    expect(scrollBtn.hidden).toBe(true);

    vc.destroy();
  });

  it('renders an overlay scrollbar that syncs thumb geometry and supports pointer dragging', async () => {
    const env = createMockVirtualChatDom({ initialViewportHeight: 500 });
    const vc = createVirtualChatController({ doc: env.doc });
    vc.start();
    await env.waitFrame();

    const viewport = env.getViewport();
    const scrollbar = env.getScrollbar();
    const thumb = env.getScrollbarThumb();
    const scrollBtn = env.getScrollBtn();

    expect(scrollbar).toBeTruthy();
    expect(thumb).toBeTruthy();
    // Hidden while content fits inside viewport
    expect(scrollbar.hidden).toBe(true);

    // Overflow content (40 * 32 = 1280px > 500px) reveals overlay scrollbar at bottom
    vc.handleInterceptedPayload({
      source: 'initial',
      isInitial: true,
      adds: Array.from({ length: 40 }, (_, i) => ({
        id: `ov-${i}`,
        kind: 'normal',
        authorName: 'User',
        runs: [{ t: 'text', v: `msg ${i}` }],
        estHeight: 32,
      })),
      replayAdds: [],
    });
    await env.waitFrame();

    expect(scrollbar.hidden).toBe(false);
    expect(thumb.style.height).toMatch(/^\d+px$/);
    expect(thumb.style.transform).toMatch(/^translateY\(\d+px\)$/);

    // Drag thumb upward -> scrolls viewport up and pauses auto-scroll
    thumb.dispatchEvent('pointerdown', { button: 0, pointerId: 1, clientY: 300 });
    expect(scrollbar.classList.contains('ytvc-dragging')).toBe(true);
    thumb.dispatchEvent('pointermove', { pointerId: 1, clientY: 180 });
    expect(viewport.scrollTop).toBeLessThan(780);
    expect(scrollBtn.hidden).toBe(false);

    // Drag thumb back to bottom -> re-engages auto-scroll and clears dragging state
    thumb.dispatchEvent('pointermove', { pointerId: 1, clientY: 420 });
    thumb.dispatchEvent('pointerup', { pointerId: 1 });
    expect(scrollbar.classList.contains('ytvc-dragging')).toBe(false);
    expect(viewport.scrollTop).toBe(780);
    expect(scrollBtn.hidden).toBe(true);

    vc.destroy();
  });

  it('batch-trims DOM rows with hysteresis, pauses trimming while scrolled up, and trims on resume', async () => {
    const env = createMockVirtualChatDom({ initialViewportHeight: 200 });
    const vc = createVirtualChatController({
      doc: env.doc,
      maxHistory: 20,
      trimBatch: 5,
      pausedMaxHistory: 35,
    });
    vc.start();
    await env.waitFrame();

    const viewport = env.getViewport();
    const list = env.getList();
    const makeBatch = (start, count) =>
      Array.from({ length: count }, (_, idx) => ({
        id: `t-${start + idx}`,
        kind: 'normal',
        authorName: 'User',
        runs: [{ t: 'text', v: `msg ${start + idx}` }],
      }));

    // 24 messages (< 20 + 5 = 25): stays append-only without trimming yet
    vc.handleInterceptedPayload({
      source: 'initial',
      isInitial: true,
      adds: makeBatch(0, 24),
      replayAdds: [],
    });
    await env.waitFrame();
    expect(list.children).toHaveLength(24);
    expect(vc.getStats().renderedDomRows).toBe(24);

    // Recycle an evicted row immediately, without allocating a 25th row.
    const createRowSpy = vi.spyOn(env.doc, 'createElement');
    vc.handleInterceptedPayload({
      source: 'get_live_chat',
      isInitial: false,
      adds: makeBatch(24, 1),
      replayAdds: [],
    });
    await env.waitFrame();
    expect(list.children).toHaveLength(20);
    expect(vc.getStats().historyCount).toBe(20);
    expect(createRowSpy).not.toHaveBeenCalled();
    createRowSpy.mockRestore();

    // Scroll up to pause auto-scroll -> new messages do NOT trim while below pausedMaxHistory (35)
    viewport.scrollTop = Math.max(0, viewport.scrollTop - 40);
    viewport.dispatchEvent('scroll');
    const pausedScrollTop = viewport.scrollTop;

    vc.handleInterceptedPayload({
      source: 'get_live_chat',
      isInitial: false,
      adds: makeBatch(25, 10),
      replayAdds: [],
    });
    await env.waitFrame();
    expect(list.children).toHaveLength(30);
    expect(viewport.scrollTop).toBe(pausedScrollTop);

    // Clicking "↓ 新着メッセージ" resumes auto-scroll and trims excess back down to 20
    // 10 newly trimmed rows enter the pool.
    env.getScrollBtn().dispatchEvent('click');
    await env.waitFrame();
    expect(list.children).toHaveLength(20);
    expect(viewport.scrollTop).toBe(20 * 32 - 200);
    expect(vc.getStats().pooledRows).toBe(10);

    // Subsequent plain-text normal messages must reuse pooled DOM rows with ZERO createElement calls
    const createElementSpy = vi.spyOn(env.doc, 'createElement');
    vc.handleInterceptedPayload({
      source: 'get_live_chat',
      isInitial: false,
      adds: makeBatch(100, 4),
      replayAdds: [],
    });
    await env.waitFrame();
    expect(list.children).toHaveLength(24);
    expect(createElementSpy).not.toHaveBeenCalled();
    expect(vc.getStats().pooledRows).toBe(6);
    createElementSpy.mockRestore();

    vc.destroy();
  });
});

describe('player optimizations', () => {
  it.each(['/watch', '/live/abc', '/embed/abc', '/'])(
    'preserves native watch progress APIs on %s even after settings changes',
    (pathname) => {
      const page = {
        location: { pathname },
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval,
        indexedDB: { open: vi.fn() },
        navigator: { locks: { request: vi.fn() }, sendBeacon: vi.fn() },
        fetch: vi.fn(),
        XMLHttpRequest: class {
          open() {}
          send() {}
        },
      };
      const apis = () => [
        page.setTimeout,
        page.clearTimeout,
        page.setInterval,
        page.clearInterval,
        page.indexedDB.open,
        page.navigator.locks.request,
        page.navigator.sendBeacon,
        page.fetch,
        page.XMLHttpRequest.prototype.open,
        page.XMLHttpRequest.prototype.send,
      ];
      const native = apis();
      vi.stubGlobal('window', page);
      try {
        const ctx = initOptimizers();
        ctx.applySettings({ optCpuTamer: false, optResourceLocks: false });
        ctx.applySettings({ optCpuTamer: true, optResourceLocks: true });
        expect(apis()).toEqual(native);
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it('reserves slots for ordinary chat and evicts specials first across batches and limit changes', () => {
    const settings = sanitizeSettings({ optLowCpu: false });
    const active = new Set();
    function node() {
      return {
        appendChild() {},
        animate() {
          active.add(this);
          return { cancel() {} };
        },
        remove() {
          active.delete(this);
        },
      };
    }
    const measure = vi.fn(() => 80);
    vi.stubGlobal('document', { createDocumentFragment: node, createElement: node });
    try {
      const engine = createDanmakuEngine({
        getSettings: () => settings,
        getPlayerEl: node,
        getOverlayEl: node,
        getVideoEl: () => null,
        ensurePlayerDimensions: () => ({ width: 960, height: 540 }),
        getComputedFontSizePx: () => 24,
        metricsCache: {
          estimateCommentWidth: measure,
          acquirePlainTextNode: node,
          releasePlainTextNode() {},
        },
      });
      const normal = { kind: 'normal', runs: [{ t: 'text', v: '草' }] };
      const burst = Array(150).fill(normal);
      const specials = [
        { kind: 'membership' },
        { kind: 'superchat', amount: '¥500' },
        { kind: 'supersticker' },
      ];
      engine.enqueueComments(specials);
      expect(measure).not.toHaveBeenCalled();
      settings.showMembership = settings.showSuperChat = true;
      engine.enqueueComments([...specials, ...burst.slice(0, 117)]);
      expect(active.size).toBe(120);
      expect([...active].filter((el) => el.className)).toHaveLength(3);
      settings.optLowCpu = true;
      engine.enforceCommentLimit();
      expect(active.size).toBe(36);
      engine.enqueueComments(burst);
      expect(measure).toHaveBeenCalledTimes(120);
      engine.enqueueComments(specials);
      expect(active.size).toBe(36);
      expect([...active].some((el) => el.className)).toBe(false);

      engine.clearAllComments();
      measure.mockClear();
      engine.enqueueComments([...specials, ...burst.slice(0, 35)]);
      expect(active.size).toBe(36);
      expect(measure).toHaveBeenCalledTimes(36);
      expect([...active].filter((el) => el.className)).toHaveLength(1);
      engine.spawnComment(normal);
      expect(active.size).toBe(36);
      expect([...active].some((el) => el.className)).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('CPU Tamer', () => {
  it('coalesces multiple timers onto requestAnimationFrame and supports cancellation', () => {
    let now = 1000;
    let rafQueue = [];
    const nativeTimeouts = new Map();
    let nextNativeId = 1;

    const mockWin = {
      performance: { now: () => now },
      document: {
        hidden: false,
        addEventListener() {},
        removeEventListener() {},
      },
      setTimeout(fn, delay) {
        const id = nextNativeId++;
        nativeTimeouts.set(id, { fn, dueAt: now + (delay || 0) });
        return id;
      },
      clearTimeout(id) {
        nativeTimeouts.delete(id);
      },
      setInterval: vi.fn(),
      clearInterval: vi.fn(),
      requestAnimationFrame(cb) {
        const id = nextNativeId++;
        rafQueue.push({ id, cb });
        return id;
      },
      cancelAnimationFrame(id) {
        rafQueue = rafQueue.filter((item) => item.id !== id);
      },
    };

    const ctrl = installCpuTamer(mockWin, { enabled: true });
    const calls = [];

    mockWin.setTimeout(() => calls.push('a'), 50);
    const canceledId = mockWin.setTimeout(() => calls.push('canceled'), 50);
    mockWin.setTimeout((tag) => calls.push(tag), 52, 'b');
    mockWin.clearTimeout(canceledId);

    // Advance time to 1050 and run wake timer -> schedules 1 rAF
    now = 1050;
    for (const [id, t] of Array.from(nativeTimeouts.entries())) {
      if (t.dueAt <= now) {
        nativeTimeouts.delete(id);
        t.fn();
      }
    }
    expect(rafQueue).toHaveLength(1);

    // Trigger single rAF frame -> both 'a' and 'b' (within coalesce window) flush in 1 batch!
    const frame = rafQueue.shift();
    frame.cb(now);
    expect(calls).toEqual(['a', 'b']);
    expect(ctrl.getStats().flushes).toBe(1);

    ctrl.uninstall();
  });

  it('never delays background one-shot timers (e.g. watchtime saves) and flushes imminent saves on pagehide', () => {
    let now = 5000;
    const nativeTimeouts = new Map();
    const winListeners = new Map();
    let nextNativeId = 1;

    const mockWin = {
      performance: { now: () => now },
      document: {
        hidden: true,
        addEventListener() {},
        removeEventListener() {},
      },
      addEventListener(ev, fn) {
        winListeners.set(ev, fn);
      },
      removeEventListener(ev) {
        winListeners.delete(ev);
      },
      setTimeout(fn, delay) {
        const id = nextNativeId++;
        nativeTimeouts.set(id, { fn, dueAt: now + (delay || 0), delay: delay || 0 });
        return id;
      },
      clearTimeout(id) {
        nativeTimeouts.delete(id);
      },
      setInterval: vi.fn(),
      clearInterval: vi.fn(),
      requestAnimationFrame: vi.fn(),
      cancelAnimationFrame: vi.fn(),
    };

    const ctrl = installCpuTamer(mockWin, { enabled: true });
    const saved = [];

    // 1. 0ms timer in hidden tab bypasses directly to native setTimeout(0)
    mockWin.setTimeout(() => saved.push('zero'), 0);
    expect(Array.from(nativeTimeouts.values()).some((t) => t.delay === 0)).toBe(true);
    for (const [id, t] of Array.from(nativeTimeouts.entries())) {
      if (t.dueAt <= now) {
        nativeTimeouts.delete(id);
        t.fn();
      }
    }
    expect(saved).toEqual(['zero']);

    // 2. Normal one-shot save timer (e.g. 80ms) is NOT extended to 500ms while hidden
    mockWin.setTimeout(() => saved.push('watchtime-80'), 80);
    const wakeEntries = Array.from(nativeTimeouts.values());
    expect(wakeEntries).toHaveLength(1);
    expect(wakeEntries[0].delay).toBe(80);

    // 3. pagehide immediately flushes imminent one-shot saves instead of dropping them
    winListeners.get('pagehide')?.();
    expect(saved).toEqual(['zero', 'watchtime-80']);

    ctrl.uninstall();
  });
});

describe('Resource Locks Unholder', () => {
  it('bypasses navigator.locks and closes idle tracked IndexedDB handles', async () => {
    const origLockSpy = vi.fn();
    const closeSpy = vi.fn();
    const mockDb = {
      close: closeSpy,
      transaction: vi.fn(),
      addEventListener() {},
    };

    const mockWin = {
      setTimeout,
      clearTimeout,
      addEventListener() {},
      removeEventListener() {},
      document: {
        hidden: true,
        addEventListener() {},
        removeEventListener() {},
      },
      navigator: {
        locks: {
          request: origLockSpy,
          query: async () => ({ held: [{ name: 'yt' }], pending: [] }),
        },
      },
      indexedDB: {
        open() {
          const listeners = {};
          const req = {
            result: mockDb,
            addEventListener(ev, fn) {
              listeners[ev] = fn;
            },
          };
          Promise.resolve().then(() => listeners.success && listeners.success());
          return req;
        },
      },
    };

    const ctrl = installResourceLocksUnholder(mockWin, { enabled: true });

    const lockResult = await mockWin.navigator.locks.request('yt-lock', (lock) => lock.name);
    expect(lockResult).toBe('yt-lock');
    expect(origLockSpy).not.toHaveBeenCalled();

    // Open a tracked IDB connection and force-release it
    mockWin.indexedDB.open('LogsDatabaseV2', 1);
    await Promise.resolve();
    expect(ctrl.getStats().trackedDbs).toBe(1);

    const closed = ctrl.releaseIdleDatabases(true);
    expect(closed).toBe(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);

    ctrl.uninstall();
  });
});

describe('Render Lite Optimizer', () => {
  it('short-circuits drawImage only on cinematics canvases and toggles root class', () => {
    const origDraw = vi.fn();
    class MockCtx2D {}
    MockCtx2D.prototype.drawImage = origDraw;

    const classes = new Set();
    const mockDoc = {
      hidden: false,
      readyState: 'complete',
      documentElement: {
        classList: {
          toggle(cls, force) {
            if (force) classes.add(cls);
            else classes.delete(cls);
          },
          remove(...list) {
            list.forEach((c) => classes.delete(c));
          },
        },
        appendChild() {},
      },
      head: { appendChild() {} },
      body: null,
      getElementById: () => null,
      createElement: () => ({ id: '', textContent: '' }),
      addEventListener() {},
      removeEventListener() {},
    };

    const mockWin = {
      document: mockDoc,
      CanvasRenderingContext2D: MockCtx2D,
      addEventListener() {},
      removeEventListener() {},
    };

    const ctrl = installRenderLiteOptimizer(mockWin, { enabled: true });
    expect(classes.has('ytfc-render-lite')).toBe(true);

    const cinematicsCtx = new MockCtx2D();
    cinematicsCtx.canvas = {
      classList: { contains: (c) => c === 'ytp-cinematics-canvas' },
    };
    cinematicsCtx.drawImage('video', 0, 0);
    expect(origDraw).not.toHaveBeenCalled();
    expect(ctrl.getStats().skippedCanvasDraws).toBe(1);

    const normalClosest = vi.fn(() => null);
    const normalCtx = new MockCtx2D();
    normalCtx.canvas = {
      classList: { contains: () => false },
      closest: normalClosest,
    };
    normalCtx.drawImage('img', 0, 0);
    normalCtx.drawImage('img', 10, 10);
    expect(origDraw).toHaveBeenCalledTimes(2);
    // WeakMap caches canvas lookup so closest() only traverses DOM once per canvas
    expect(normalClosest).toHaveBeenCalledTimes(1);

    ctrl.setEnabled(false);
    expect(classes.has('ytfc-render-lite')).toBe(false);
    cinematicsCtx.drawImage('video', 0, 0);
    expect(origDraw).toHaveBeenCalledTimes(3);

    ctrl.uninstall();
  });
});

describe('memory-for-CPU caches and pools', () => {
  it('rotates generational Map/Set in O(1) while promoting hot keys', () => {
    const gMap = createGenerationalMap(2);
    gMap.set('a', 1);
    gMap.set('b', 2);
    // Triggers rotation: prev={a,b}, curr={c}
    gMap.set('c', 3);
    // Reading 'a' promotes it to curr
    expect(gMap.get('a')).toBe(1);
    // Next rotation drops old prev ('b'), keeps promoted 'a' and 'c'
    gMap.set('d', 4);
    gMap.set('e', 5);
    expect(gMap.get('b')).toBeUndefined();
    expect(gMap.get('d')).toBe(4);
    expect(gMap.get('e')).toBe(5);

    const gSet = createGenerationalSet(2);
    expect(gSet.remember('x')).toBe(true);
    expect(gSet.remember('x')).toBe(false);
    expect(gSet.remember('y')).toBe(true);
    expect(gSet.remember('z')).toBe(true);
    expect(gSet.has('x')).toBe(true);
  });

  it('retains multi-font width caches across player size switches', () => {
    const measureTextSpy = vi.fn((text) => ({ width: text.length * 10 }));
    const origOffscreen = globalThis.OffscreenCanvas;
    globalThis.OffscreenCanvas = class {
      getContext() {
        return { font: '', measureText: measureTextSpy };
      }
    };

    try {
      const cache = createMetricsCache();
      const msg = { kind: 'normal', runs: [{ t: 'text', v: '草www' }] };

      const w34First = cache.estimateCommentWidth(msg, 34, 'sans-serif');
      const w48First = cache.estimateCommentWidth(msg, 48, 'sans-serif');
      const w34Second = cache.estimateCommentWidth(msg, 34, 'sans-serif');
      const w48Second = cache.estimateCommentWidth(msg, 48, 'sans-serif');

      expect(w34Second).toBe(w34First);
      expect(w48Second).toBe(w48First);
      // Only 1 measureText per font bucket (2 total), zero recomputation when switching back
      expect(measureTextSpy).toHaveBeenCalledTimes(2);

      // Different messages can share a badge, but not measurements across font sizes.
      measureTextSpy.mockClear();
      for (const [size, text] of [
        [34, 'a'],
        [34, 'b'],
        [48, 'c'],
      ]) {
        cache.estimateCommentWidth(
          { kind: 'superchat', amount: '¥500', runs: [{ t: 'text', v: text }] },
          size,
          'sans-serif',
        );
      }
      expect(measureTextSpy.mock.calls.filter(([text]) => text === '¥500')).toHaveLength(2);
    } finally {
      globalThis.OffscreenCanvas = origOffscreen;
    }
  });
});
