# YouTube Flow Chat (Niconico Style)

YouTube ライブおよびアーカイブのチャットをニコニコ動画風にプレイヤー上へ流す UserScript です。YouTube Boost Chat・標準チャット・Holodex 埋め込み（チャット非表示時含む）に対応しています。

ビルド・テスト・リント・フォーマットは **Vite+ (`vite-plus`)**（Vite / Rolldown / Vitest / Oxlint / Oxfmt）で一元管理しています。

## ディレクトリ構成

```text
.
├── vite.config.js                # Vite+ 統合設定（ビルド・Vitest・Oxlint・Oxfmt）
├── dist/
│   └── youtube-flow-chat.user.js # ビルド出力（Tampermonkey 等へ導入するファイル）
├── src/
│   ├── index.js                  # エントリポイント（フレーム種別ルーティング）
│   ├── userscript-header.txt     # UserScript メタデータヘッダ
│   ├── shared/
│   │   ├── constants.js          # 定数・プリセット・デフォルト設定
│   │   ├── dom.js                # Trusted-Types 対応 DOM ヘルパー・SVG アイコン
│   │   ├── settings.js           # 設定サニタイズ・GM 永続化・フォント/影 CSS 生成
│   │   └── utils.js              # 汎用ユーティリティ（URL/JSON/Runs/Holodex 判定）
│   ├── styles/
│   │   ├── overlay.css           # 弾幕オーバーレイ・コメント・スパチャ/メンシ CSS
│   │   ├── controls.css          # コントロールバー・歯車メニュー・設定パネル CSS
│   │   └── inject.js             # スタイル注入ヘルパー（?raw インポート）
│   ├── chat/
│   │   ├── dom-parser.js         # Boost Chat / 標準チャットの DOM パーサー
│   │   └── chat-frame.js         # /live_chat iframe 監視とバッチ送信
│   ├── embed/
│   │   ├── innertube-parser.js   # InnerTube レスポンス / Continuation パーサー
│   │   └── embed-chat-client.js  # Holodex 埋め込み向け InnerTube ライブ/リプレイクライアント
│   └── player/
│       ├── metrics-cache.js      # Canvas 幅キャッシュ・絵文字キャッシュ・DOM プール
│       ├── comment-builder.js    # コメント DOM 生成・Unicode 絵文字分割
│       ├── danmaku-engine.js     # WAAPI 弾幕エンジン・レーン計算・デモ表示
│       ├── settings-panel.js     # 設定パネル UI 構築・同期
│       ├── player-ui.js          # トグルボタン・歯車メニュー・埋め込みモーダル統合
│       └── player-frame.js       # プレイヤー全体のライフサイクル・イベント管理
└── test/
    └── core.test.js              # Vitest ユニットテスト（vite-plus/test）
```

## 開発・ビルド手順

初回のみ依存パッケージをインストールします。

```bash
npm install
# または Vite+ CLI が入っている場合:
vp install
```

### コマンド一覧

- `npm run build` / `vp build` — `src/` から `dist/youtube-flow-chat.user.js` をビルドします。
- `npm run watch` / `vp build --watch` — `src/` の変更を監視して自動ビルドします。
- `npm test` / `vp test run` — Vitest でユニットテストを実行します。
- `npm run test:watch` / `vp test` — Vitest をウォッチモードで実行します。
- `npm run check` / `vp check` — Oxfmt（フォーマット）と Oxlint（リント）を一括チェックします。
- `npm run fmt` / `vp fmt` — Oxfmt でコードを自動整形します。
- `npm run lint` / `vp lint` — Oxlint で静的解析を実行します。

> バージョン番号は `package.json` の `version` から自動的に `dist/youtube-flow-chat.user.js` の `@version` へ反映されます。
