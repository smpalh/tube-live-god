# YouTube Live God (Lightweight Engine + Flow Chat)

YouTube Live の徹底的な軽量化（軽量独自チャット・rAF タイマー統合・リソースロック解除・描画/メモリ最適化）と、ニコニコ動画風のコメント流し（Flow Chat）を **1本の UserScript** に統合したプロジェクトです。Holodex 埋め込み（チャット非表示時含む）にも対応しています。

ビルド・テスト・リント・フォーマットは **Vite+ (`vite-plus`)**（Vite / Rolldown / Vitest / Oxlint / Oxfmt）で一元管理しています。

## インストールと更新

Tampermonkey を入れたブラウザで [最新版をインストール](https://raw.githubusercontent.com/smpalh/tube-live-god/main/dist/youtube-flow-chat.user.js) し、開いている YouTube タブを再読み込みします。
ローカルファイルから導入した場合も、初回だけこのリンクから上書きしてください。以後は Tampermonkey の更新設定に従って新版を確認します。

## コメントの表示位置

プレイヤーの歯車 →「コメント流し・軽量化」→「コメント流し」で「表示位置」を上詰め（初期設定）または下詰めに切り替えられます。下詰めで「表示領域」を 50% にすると、映像の下半分を下から順に使います。

プレイヤーと映像の縦横比が違うときは、上下または左右の黒帯を除いてコメントを流します。映像自体に含まれる黒帯は対象外です。

## 古い PC での視聴

1. YouTube のライブ配信を開きます。
2. プレイヤーの歯車 →「コメント流し・軽量化」→「軽量化」で「低 CPU モード」を切り替えられます。初期値は ON です。動画上のコメントを同時に最大 36 件（OFF 時は 120 件）に制限し、混雑時は通常コメントを優先します。スパチャ（ステッカーを含む）とメンバーシップのコメント流しは初期設定で OFF です。保存済みの設定は引き継ぎます。ON にした場合も、空き枠がなくなれば通常コメントに枠を譲ります。チャット欄には引き続き本文を表示します。
3. さらに負荷を下げたい場合は「チャット」タブで「アイコンを表示」を OFF にするか、動画上のコメント流しを OFF にできます。

視聴時間や再生位置の送信には YouTube 標準の処理を使います。視聴ページや埋め込みプレイヤーのタイマー、Web Locks、IndexedDB、通信 API は置き換えません。スクリプトが履歴を別途送信することもありません。履歴を残すには YouTube の再生履歴を有効にし、他の拡張機能などが視聴時間の通信を遮断していないことを確認してください。

## 混雑時のライブチャット

軽量独自チャットで表示中のライブ配信と、埋め込み等の直接取得では、混雑を検知したときに通常の時間指定（2 秒超〜6 秒）の次回取得待ちを 2 秒に短縮します。短縮後は 1 回あたりの件数が減るため、受信間隔と件数から混雑の継続を判定します。空の応答が返った場合や混雑が途切れた場合は通常の待ち時間に戻ります。新しい取得ループは追加しませんが、混雑時のリクエスト数は増える場合があります。初期履歴、リプレイ、無効化通知、長い待機指定は今回の短縮の対象外です。YouTube 側での配信待ちや通信時間があるので、2 秒以内の到着を保証するものではありません。

表示中の軽量独自チャットで通常コメントがまとまって届くと、最初の組をすぐ表示し、残りを受信間隔に合わせて約 250 ミリ秒ごとに最大 2 秒かけて表示します。右のチャット欄と動画上のフローチャットで同じ組を使います。件数が少ない組は間隔を最大 500 ミリ秒に広げ、1〜3 件ならまとめて表示します。自分の投稿やスーパーチャットが来たら、先に届いたコメントと一緒にすぐ表示します。YouTube からの取得頻度は変更しません。

ライブ配信の軽量独自チャット欄では、自動スクロール中の新着に短い上向きスクロールを付けています。手動で過去のコメントを読むときや、端末で動きを減らす設定を使っているときは、アニメーションを行いません。

## 統合された軽量化エンジン（プレイヤー歯車メニューから個別 ON/OFF 可能）

- **軽量独自チャット（`/live_chat`・`/live_chat_replay` 置換）**
  - `ytInitialData` と InnerTube `fetch` / `XHR`（`get_live_chat` / `get_live_chat_replay` / `send_message`）を `document-start` で横取りし、Polymer 側への重いメッセージ DOM 生成を停止（入力欄・投票・ピン留め・ヘッダーは純正のまま維持）。
  - 通常フローの軽量 DOM リスト（`contain: layout style`＋ヒステリシス一括間引き・最大 250 件）により、強制リフローや全行座標更新なしで高速に描画。
  - パース済みデータを弾幕プレイヤーへ直接転送するゼロコピー連携（DOM MutationObserver 不要）。
- **CPU タイマー最適化（`cpu-tamer.js`）**
  - チャット画面内の `setTimeout` / `setInterval` を `requestAnimationFrame` に統合し、アイドル時ループゼロの最短デッドライン起床で CPU 負荷を削減。バックグラウンドタブ時はさらに省電力スロットリング。
- **リソースロック解除（`resource-locks.js`）**
  - チャット画面内で `navigator.locks` の常時保持を回避し、非アクティブ時に待機中の `IndexedDB` ハンドルを自動クローズしてブラウザのタブスリープ／メモリセーバーを有効化。
- **描画・メモリ軽量化（`engine-tamer.js` + `render-lite.css`）**
  - 視聴ページでは関連動画の自動プレビューを再生開始時に一時停止し、本編と同時に動画をデコードする負荷を抑えます。「描画・メモリ軽量化」を OFF にするとプレビューを再生できます。
  - 「スパチャティッカー停止」が ON のとき、公式チャットでも上部の進行バーを生成する指示を取り除きます。本文、投票、ピン留めは残します。
  - アンビエントモード（`#cinematics`）の Canvas 描画を停止、ライブ視聴者数・高評価のローリングアニメーション無効化、画面外コメント・関連動画への `content-visibility: auto` 適用、背景タブ時のアニメーション一時停止、サムネイルの非同期デコード化を実施。
- **ホバー時の暗転を無効化**
  - 設定パネルの「表示」タブで ON にすると、操作ボタンを表示したまま映像にかかる影を消します。Holodex の埋め込みプレイヤーでも使えます。初期値は OFF です。
- **操作バーの非表示をYouTubeに合わせる（Holodex限定）**
  - 「表示」タブで ON にすると、再生中にマウスを止めて約3秒後、またはプレイヤーの外に出した直後にタイトルと操作バーを隠します。初期値は OFF です。
- **登録チャンネル自動高評価（`auto-like.js`）**
  - 登録済みのチャンネルで動画やライブを視聴しているとき、タブ表示中かつ動画メタデータの準備完了後に自動で高評価します（すでに高評価済み・低評価済みの動画や未登録チャンネルは変更しません）。設定パネルの「表示」タブから ON/OFF できます。

## ディレクトリ構成

```text
.
├── vite.config.js                # Vite+ 統合設定（ビルド・Vitest・Oxlint・Oxfmt）
├── dist/
│   └── youtube-flow-chat.user.js # ビルド出力（Tampermonkey 等へ導入する統合ファイル）
├── src/
│   ├── index.js                  # document-start 軽量化起動＋フレーム種別ルーティング
│   ├── userscript-header.txt     # UserScript メタデータヘッダ（@run-at document-start）
│   ├── optimizer/
│   │   ├── page-env.js           # unsafeWindow 解決・ネイティブ API スナップショット
│   │   ├── bootstrap.js          # 全フレーム軽量化モジュール起動・設定ライブ同期
│   │   ├── cpu-tamer.js          # rAF 統合タイマー・背景タブスロットラー
│   │   ├── resource-locks.js     # Web Locks 回避・待機 IndexedDB 自動クローズ
│   │   └── engine-tamer.js       # アンビエント描画停止・メモリ衛生・描画軽量化
│   ├── chat/
│   │   ├── chat-data-parser.js   # InnerTube アクション解析・Polymer 向けストリップ
│   │   ├── chat-interceptor.js   # ytInitialData / fetch インターセプター
│   │   ├── virtual-chat.js       # 軽量独自チャット（通常フロー DOM・一括間引き・リプレイ時計）
│   │   ├── dom-parser.js         # フォールバック用 DOM パーサー
│   │   └── chat-frame.js         # 独自チャット＆弾幕直接連携（OFF 時は標準監視）
│   ├── embed/
│   │   ├── innertube-parser.js   # InnerTube レスポンス / Continuation パーサー
│   │   └── embed-chat-client.js  # Holodex 埋め込み向け InnerTube ライブ/リプレイクライアント
│   ├── player/
│   │   ├── metrics-cache.js      # Canvas 幅キャッシュ・絵文字キャッシュ・DOM プール
│   │   ├── comment-builder.js    # コメント DOM 生成・Unicode 絵文字分割
│   │   ├── danmaku-engine.js     # WAAPI 弾幕エンジン・レーン計算・デモ表示
│   │   ├── settings-panel.js     # 設定パネル UI（「コメント流し」「軽量化エンジン」2タブ）
│   │   ├── player-ui.js          # トグルボタン・歯車メニュー・埋め込みモーダル統合
│   │   └── player-frame.js       # プレイヤー全体のライフサイクル・再生同期管理
│   ├── shared/
│   │   ├── constants.js          # 定数・プリセット・デフォルト設定
│   │   ├── dom.js                # Trusted-Types 対応 DOM ヘルパー・SVG アイコン
│   │   ├── settings.js           # 設定サニタイズ・GM 永続化・フォント/影 CSS 生成
│   │   └── utils.js              # 汎用ユーティリティ（URL/JSON/Runs/Holodex 判定）
│   └── styles/
│       ├── render-lite.css       # 軽量化スタイル（アンビエント無効・content-visibility）
│       ├── virtual-chat.css      # 軽量独自チャット UI CSS
│       ├── overlay.css           # 弾幕オーバーレイ・コメント・スパチャ/メンシ CSS
│       ├── controls.css          # コントロールバー・歯車メニュー・設定パネル CSS
│       └── inject.js             # スタイル注入ヘルパー（?raw インポート）
└── test/
    ├── core.test.js              # 既存コア機能のユニットテスト
    └── optimizer.test.js         # 軽量化エンジン・バーチャルチャットのユニットテスト
```

## 開発・ビルド手順

```bash
npm install
```

### 新版の公開

`npm version patch --no-git-tag-version` でバージョンを上げ、`npm run build` を実行します。
ソースの変更と一緒に `package.json`、`package-lock.json`、`dist/youtube-flow-chat.user.js` をコミットし、`main` に反映すると公開されます。

### コマンド一覧

- `npm run build` / `vp build` — `src/` から `dist/youtube-flow-chat.user.js` をビルドします。
- `npm run watch` / `vp build --watch` — `src/` の変更を監視して自動ビルドします。
- `npm test` / `vp test run` — Vitest でユニットテストを実行します。
- `npm run check` / `vp check` — Oxfmt（フォーマット）と Oxlint（リント）を一括チェックします。
- `npm run fmt` / `vp fmt` — Oxfmt でコードを自動整形します。
- `npm run lint` / `vp lint` — Oxlint で静的解析を実行します。
