# システムアーキテクチャ設計書（モバイル画面拡大対応）

> **文書ステータス**: Phase 1（要件定義・システムアーキテクチャ設計） — ユーザー承認ゲート（ゲート 1）待ち  
> **対象リポジトリ**: `HttpViewer-app`  
> **関連文書**:
> - [ARCHITECTURE_GITHUB_PAGES.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/architecture/ARCHITECTURE_GITHUB_PAGES.md)
> - [ARCHITECTURE_FOLDER_SELECTION_FIX.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/architecture/ARCHITECTURE_FOLDER_SELECTION_FIX.md)

---

## 0. 現状の拡大阻害要因とモバイルブラウザ技術制約の分析（事実と推定の区分）

### 0.1 確認済み事実（現行コード実体）

1. **`<meta name="viewport">` によるズーム禁止指定**
   - [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L5) に `<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">` が記述されている。
   - `maximum-scale=1.0` および `user-scalable=no` の指定により、モバイルブラウザにおけるピンチイン／ピンチアウト等の拡大操作が明示的に禁止されている。
2. **ビューポート固定および `overflow-hidden` によるレイアウト構造**
   - [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L34): `<body>` に `h-screen flex flex-col font-sans overflow-hidden` が指定されている。
   - [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L113): メイン領域ラッパーに `flex-1 flex overflow-hidden relative` が指定されている。
   - [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L163-L197): 右ペイン `#previewPane` およびプレビュー本体ラッパーに `overflow-hidden` が指定されており、その内部に `<iframe id="previewFrame" class="w-full h-full border-0" sandbox="allow-scripts allow-forms allow-same-origin">`（[index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L217-L221)）が配置されている。
   - [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L290-L291) および [L464-L465](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L464-L465): 各モーダル（`#manualFolderModal`, `#settingsModal`）は `fixed inset-0` のオーバーレイ内に `max-h-[90vh]` で配置されている。
3. **CSS / JavaScript 側のタッチ・ジェスチャー制御の有無**
   - `index.html` には `touch-action: none` 等のピンチズームを阻害する CSS ルールは存在しない（`.touch-scroll` の `-webkit-overflow-scrolling: touch;` のみ）。
   - `js/*.js` 内に `touchstart` / `touchmove` / `gesturestart` / `wheel` イベントへ `preventDefault()` を実行し拡大を阻害する処理は存在しない。
   - [js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L1846-L1860) では `window` の `resize` イベントで `window.innerWidth >= 768` か否かに応じて 2 ペイン／モバイル排他表示を切り替えている。
4. **入力欄（`<input>`）のフォントサイズ指定**
   - `#searchInput`（[index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L127)）および `#folderIdInput`（[L413](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L413)）は `text-sm`（14px）。
   - `#folderSearchInput`（[L359](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L359)）は `text-xs sm:text-sm`（モバイル時 12px）。
   - 設定モーダル内の `#configClientId`, `#configApiKey`, `#configAppId`, `#configDefaultFolderId`（[L492](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L492), [L507](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L507), [L523](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L523), [L538](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L538)）は `text-xs`（12px）。
5. **プレビュー HTML の描画方式**
   - [js/drive-api.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/drive-api.js) が取得した生 HTML 文字列は加工されず、[js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L327-L331) の `setPreviewContent()` により `previewFrame.srcdoc` へそのまま代入される。

---

### 0.2 モバイルブラウザ（iOS Safari / Android Chrome）における技術的制約・挙動分析

※以下は現行コード実体およびモバイルブラウザ仕様に基づく技術分析である。

1. **アプリ本体（一覧・検索・モーダル）における制約・副作用**
   - **直接原因の解消による挙動**: `maximum-scale=1.0, user-scalable=no` を削除すると、Android Chrome / iOS Safari のビジュアルビューポート（Visual Viewport）によるピンチズームが有効になる。`overflow-hidden` が付与されたコンテナであっても、ビジュアルビューポート拡大と拡大領域内のパン移動自体はブラウザ標準機能として動作する。
   - **iOS Safari の入力フォーカス時自動ズーム（重要な副作用）**: iOS Safari は `<input>` 要素のフォントサイズが **16px 未満** の場合、フォーカス時に自動的に画面をズームし、フォーカス解除後も倍率が戻らない仕様がある。従来は `maximum-scale=1.0, user-scalable=no` により自動ズームが抑止されていたが、制限を解除すると現状 12px〜14px の検索欄・設定欄をタップするたびに意図しない強制ズームが発生する。
   - **動的ツールバーと `h-screen`（`100vh`）**: モバイルブラウザではアドレスバーの表示・非表示によって実表示高さ（`100dvh`）が変動するため、`100vh` 固定は画面下部が見切れる場合がある。また、拡大中は画面全体のビジュアルビューポートが拡大されるため、`fixed inset-0` のモーダルやトーストの一部が初期視界外にはみ出しやすくなる（パンまたはピンチアウトで閲覧可能）。

2. **プレビュー表示（`<iframe id="previewFrame" srcdoc>`）における技術的制約**
   - **プレビュー HTML の多様性と `viewport` 従属**: `srcdoc` 内のドキュメントは親ドキュメントとは独立した DOM / CSS コンテキストを持つが、一般にモバイルブラウザ上の `<iframe>` 内の `<meta name="viewport">` は親ビューポートに従属する。親ページ側でズーム制限を解除することで、`iframe` 表示領域に対してもブラウザ標準のピンチ拡大が機能するようになる。
   - **iOS Safari における `<iframe>` タッチ・スクロール境界の挙動**: iOS Safari では、内部にスクロール可能なコンテンツを持つ固定サイズ `<iframe>` 上でピンチ操作やパン操作を行う際、ブラウザによって `iframe` 内のスクロールと親ビジュアルビューポートのズーム／パンの判定がシビアになる（特に 1 本指パンで内部スクロールのみが優先され、親画面の移動やヘッダー復帰がしづらい場面がある）。
   - **PC 向け幅広 HTML の「縮小俯瞰」制約**: ブラウザ標準のビジュアルビューポートズームは通常 **1.0x（100%）を最小倍率** とするため、PC 向けに固定幅（例: `width: 1200px`）で作られた HTML が `previewFrame` 内で横スクロール状態になる場合、標準ピンチ操作だけでは「0.5x 等に縮小してページ全体を 1 画面に俯瞰表示する」ことはできない。
   - **拡大時のナビゲーションヘッダー離脱問題**: ブラウザ標準ピンチズームでプレビュー HTML を拡大すると、ページ全体が拡大されるため `#previewHeader`（「一覧」へ戻るボタン・「再読込」ボタン）も画面外へ押し出される。拡大中に一覧へ戻るには一度ピンチアウトまたは上端までパンする必要がある。
   - **`srcdoc` 改変 / 内部 DOM 介入のリスク**: 親側から `previewFrame.contentDocument` のスタイルや HTML 文字列を書き換えてズームを実現する方式は、対象 HTML 内の CSS（`position: fixed`・`@media` クエリ・Chart/Diagram ライブラリ等）のレイアウト破損や JS との競合を引き起こすほか、将来的にセキュリティ強化で `sandbox` から `allow-same-origin` を外す設計変更を行った場合に破綻する。

---

## 1. 要件定義サマリー

### 機能要件 (Functional Requirements)
- **FR-1: モバイル端末での画面拡大操作の有効化（アプリ全体）**
  - スマートフォン等のモバイルブラウザ（iOS Safari / Android Chrome）において、ファイル一覧画面・プレビュー画面・統合フォルダ選択モーダル・GCP 設定モーダルのいずれの表示状態でも、ユーザーが画面を拡大（ピンチズーム等）して閲覧できること。
- **FR-2: プレビュー HTML の安全な拡大閲覧**
  - `<iframe id="previewFrame">` に表示される任意の HTML コンテンツを、レイアウト破損やスクリプト干渉を起こさずに拡大閲覧できること。
  - ※ブラウザ標準ピンチズームのみで充足するか、プレビュー領域専用の拡大・縮小・リセット UI を併設するかは「不明点・ブロッキング事項（Q-1）」の判断結果に従う。
- **FR-3: 入力操作時の意図しない自動ズームの抑止**
  - ズーム制限の解除に伴い、iOS Safari 等で検索欄（`#searchInput`, `#folderSearchInput`）やフォルダ ID・設定入力欄（`#folderIdInput`, `#config*`）へフォーカスした際にブラウザが強制的に自動拡大してしまう現象を抑止すること。
- **FR-4: 既存機能・レイアウトの維持**
  - PC での 2 ペイン表示、モバイル（幅 768px 未満）での一覧／プレビュー排他切り替え、Google 認証・フォルダブラウザ・全文検索・ディープリンク・`401` 再認証リカバリー・ハイブリッド設定等の既存機能をすべて維持すること。

### 非機能要件 (Non-Functional Requirements)
- **NFR-1: アクセシビリティ準拠（WCAG 1.4.4 相当）**
  - `<meta name="viewport">` で `user-scalable=no` や `maximum-scale=1.0` を設定せず、ユーザーおよび支援技術によるテキスト・画面拡大（少なくとも 200% 以上）を妨げないこと。
- **NFR-2: モバイルブラウザ互換性**
  - iOS Safari および Android Chrome の双方で拡大・パン・内部スクロール（ファイル一覧・モーダル・プレビュー）が競合せず操作可能であること。
  - モバイルブラウザの動的アドレスバー表示時にもレイアウトの下端見切れや操作不能が起きにくいビューポート高さを維持すること。
- **NFR-3: セキュリティおよびコンテンツ非改変性**
  - `DriveApiClient` が取得するプレビュー対象 HTML 文字列を改変しないこと。
  - `<iframe id="previewFrame" sandbox="allow-scripts allow-forms allow-same-origin">` のサンドボックス属性を維持し、既存の XSS・Drive クエリインジェクション防御（`escapeHtml`, `sanitizeFolderId`, `sanitizeSearchQuery`）を損なわないこと。
- **NFR-4: 既存テストおよび DOM 契約との互換性**
  - Node.js 自動テストスイート（[tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js) および [tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js)）が検証する `<script>` 読み込み順序、`sandbox` 属性、既存 DOM ID 整合性および `UiAdapter` 契約を破壊しないこと。
- **NFR-5: 保守性（外部依存追加なし）**
  - ピンチズーム用の外部 JS ライブラリや新規ビルドツールを導入せず、標準 Web 技術（HTML / CSS / Vanilla JS）のみで構成すること。

### 前提条件と制約事項
- **前提条件**:
  - 対象環境はモダンモバイルブラウザ（iOS Safari / Android Chrome）およびデスクトップブラウザである。
  - 本アプリは GitHub Pages 上の完全静的 SPA であり、サーバーサイド処理は持たない。
- **制約事項**:
  - プレビュー対象となる Google ドライブ上の HTML ファイルの内容（任意の CSS / JS / `<meta name="viewport">` の有無）を事前に制御・制限することはできない。
  - モバイル画面幅（320px〜430px 程度）ではヘッダー（`#previewHeader` 等）の横幅に余裕が少ないため、UI 要素の追加を行う場合でも既存ボタンやファイル名表示を破綻させてはならない。
  - テスト実行環境は Node.js 標準モジュールのみであり、実機タッチジェスチャーの検証は手動 QA / 実機テスト計画で補完する必要がある。

### 不明点・ブロッキング事項（ユーザー確認事項）

本件の実装スコープ（Phase 2 Tech Lead による計画策定）を確定するため、以下の **Q-1（要決定）** および **Q-2・Q-3（確認推奨）** についてゲート 1 にてご判断ください。

| ID | 種別 | 確認事項・判断ポイント | 選択肢と影響 |
| :---: | :---: | :--- | :--- |
| **Q-1** | **要決定** | **拡大機能の操作方式（標準ピンチズームのみ vs プレビュー専用ズーム UI 併設）** | **案A（推奨・シンプル）**: `<meta name="viewport">` 制限解除による **ブラウザ標準ピンチズーム有効化＋iOS自動ズーム対策** のみを実施する。変更範囲が最小で、任意 HTML との競合リスクがゼロ。<br>**案B（機能拡張）**: 案A に加えて、プレビュー画面ヘッダー等に **プレビュー専用ズームコントロール（`-` / `100%` / `+` ボタン等）** を追加し、ヘッダーを固定したままプレビュー `<iframe>` の拡大・縮小（全体俯瞰）を可能にする。利便性は高いが、狭いスマホヘッダーのスペース圧迫や `<iframe>` スケーリングのブラウザ固有挙動テストが必要になる。 |
| **Q-2** | 確認推奨 | **iOS Safari 自動ズーム抑止のためのモバイル時入力欄フォントサイズ調整（16px 化）の許容可否** | `user-scalable=no` 解除後、モバイル幅（768px 未満）で検索欄や設定入力欄の文字サイズを現行 12px〜14px から 16px 相当へ引き上げることにより、フォーカス時の勝手な画面拡大を防止する（PC 表示時は現行サイズを維持可能）。**推奨**: 許容（実施）。 |
| **Q-3** | 確認推奨 | **PC 向け固定幅 HTML 閲覧時の「100% 未満への縮小表示」ニーズの有無** | 閲覧対象の HTML に「100% 未満へ縮小して全体俯瞰したい PC 向け幅広資料」が多い場合は **案B** の価値が高まり、通常のピンチ拡大のみで十分であれば **案A** で過不足なく要件を満たせる。 |

---

## 2. システム境界とコンポーネント構成

### システム境界図

```
+------------------------------------------------------------------------------------+
| ブラウザ / モバイル OS ビューポート層                                              |
|  - Visual Viewport (ピンチズーム・パン: <meta name="viewport"> により制御)         |
|  - Layout Viewport (動的高さ 100dvh / 100vh、768px レスポンシブ境界)              |
+-----------------------------------------|------------------------------------------+
                                          |
                                          v
+------------------------------------------------------------------------------------+
| アプリケーション UI シェル (index.html + DomUiAdapter)                             |
|                                                                                    |
|  +-------------------------------+    +-----------------------------------------+  |
|  | 操作UI / 入力コントロール群   |    | プレビューコンテナ層 (#previewPane)     |  |
|  | - ヘッダー / 検索欄 / 一覧    |    | - #previewHeader (一覧戻る / 再読込     |  |
|  | - 統合フォルダ選択モーダル    |    |   ※案B選択時のみズームUIをここに配置)   |  |
|  | - GCP 設定モーダル            |    | - プレビュー枠 (.overflow-hidden / 枠)  |  |
|  |   [iOS自動ズーム抑止対象]     |    |   +-----------------------------------+ |  |
|  +---------------+---------------+    |   | <iframe id="previewFrame"           | |  |
|                  |                    |   |  sandbox="allow-scripts allow-forms | |  |
|                  |                    |   |           allow-same-origin">       | |  |
|                  v                    |   |  - srcdoc に生 HTML をそのまま描画  | |  |
|  +-------------------------------+    |   +-----------------------------------+ |  |
|  | AppStateController (js/app.js)|    +-----------------------------------------+  |
|  | - 状態管理 / リサイズ対応     |                                                 |
|  | - プレビュー HTML 保持        |                                                 |
|  +-------------------------------+                                                 |
+------------------------------------------------------------------------------------+
```

### 各コンポーネントの責務

1. **HTML ビューポート・シェル層（[index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html)）**
   - `<meta name="viewport">` によりブラウザ標準のユーザー拡大（ピンチズーム等）を許可する。
   - ルートコンテナおよびペインコンテナの高さ・`overflow` 境界を管理し、モバイル端末の動的ビューポート高さと拡大時の操作破綻を防ぐ。
2. **入力コントロール群（検索欄・モーダル内入力欄）**
   - モバイル表示幅（768px 未満）において iOS Safari の自動拡大トリガー（16px 未満）を回避するタイポグラフィ境界を維持する。
3. **プレビュー表示領域（`#previewPane` / `#previewFrame`）**
   - 現行通り `sandbox="allow-scripts allow-forms allow-same-origin"` を維持したまま `srcdoc` に HTML を描画する。
   - **案A 採用時**: プレビュー領域のズーム制御はブラウザ標準のビジュアルビューポートズームに委譲し、内部 DOM やサイズ制御には介入しない。
   - **案B 採用時（Q-1 で選択された場合）**: `#previewHeader` にプレビュー専用ズームコントロール（拡大・縮小・リセット・倍率表示）を追加し、`#previewFrame` の外枠ラッパー層でスケーリング（CSS `transform` とスクロール領域補正等）を制御する（プレビュー HTML 本体の `srcdoc` は変更しない）。
4. **`AppStateController` & `DomUiAdapter`（[js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js)）**
   - 画面幅 768px 境界での `switchMobileView` 制御および既存の認証・検索・ファイル選択状態を維持する。
   - **案B 採用時のみ**: プレビュー倍率状態（例: 初期値 `1.0`、ファイル切替／プレビューリセット時の状態整合）を管理し、`DomUiAdapter` 経由でプレビュー枠へ反映する。

### 外部依存関係
- 新規の外部ライブラリ・CDN・NPM パッケージの追加は**不要**。

---

## 3. データフローとインターフェース

### 3.1 モバイル拡大・閲覧フロー（案A 基本フロー および 案B 拡張分岐）

```mermaid
sequenceDiagram
    autonumber
    actor User as ユーザー (スマホ)
    participant OS as モバイルブラウザ<br/>(Visual Viewport)
    participant Shell as アプリ UI シェル<br/>(index.html / DomUiAdapter)
    participant Frame as iframe#previewFrame<br/>(srcdoc 生HTML)

    Note over OS,Shell: 起動時: viewport 制限解除済み (user-scalable 許可)

    alt 入力操作時 (検索 / フォルダ入力 / 設定)
        User->>Shell: input 要素をタップ・フォーカス
        Shell-->>OS: モバイル時フォントサイズ >= 16px を維持
        OS-->>User: 意図しない自動ズームなしで入力開始
    end

    alt 拡大操作 1: ブラウザ標準ピンチズーム (案A / 案B 共通)
        User->>OS: 一覧 / モーダル / プレビュー上でピンチイン
        OS->>OS: Visual Viewport 倍率を拡大 (>= 1.0x)
        User->>OS: パン / ピンチアウトで移動・復元
    end

    opt 拡大操作 2: プレビュー専用ズーム UI (Q-1 で案Bを選択した場合のみ)
        User->>Shell: プレビューヘッダーの拡大(+) / 縮小(-) / リセット押下
        Shell->>Shell: プレビュー枠ラッパーの倍率・スクロール領域を更新
        Shell-->>Frame: iframe 外枠サイズ / transform 適用 (srcdoc 非改変)
        Note over User,Shell: ヘッダー(一覧へ戻る等)は等倍のまま上部固定維持
    end
```

### 3.2 主要インターフェース定義（概念仕様）

- **案A（推奨案）を採用する場合**:
  - `AppStateController` および `DomUiAdapter` に対する新規 JavaScript API の追加は**不要**。既存のインターフェース契約を 100% そのまま維持する。
- **案B（プレビュー専用ズーム UI 併設）を Q-1 で選択する場合の拡張インターフェース（概念定義）**:
  - 既存のテストダブル（モック UI）との後方互換性を壊さないよう、新規メソッドはすべてオプショナル契約（存在確認付き呼び出し）とする。

```typescript
/** 案B 選択時のみ導入するプレビューズーム状態（概念仕様） */
interface PreviewZoomConfig {
  minScale: number;     // 例: 0.5 (縮小俯瞰用)
  maxScale: number;     // 例: 3.0
  step: number;         // 例: 0.25
  defaultScale: number; // 1.0
}

/** DomUiAdapter 拡張インターフェース（案B 選択時のみ・オプショナル） */
interface PreviewZoomUiExtension {
  setPreviewZoom?(scale: number): void;
  getPreviewZoom?(): number;
  resetPreviewZoom?(): void;
}
```

---

## 4. アーキテクチャ上の決定事項 (ADR)

### ADR-10: モバイル画面拡大の実現方式（案A / 案B / 案C の比較検討）

- **決定**:
  - **推奨案として案A（`<meta name="viewport">` 制限解除によるブラウザ標準ピンチズーム有効化 ＋ モバイル操作性補強）** を採用する。
  - ただし、プレビュー専用ズーム UI（案B）の要否はプロダクトの操作性嗜好（片手操作・縮小俯瞰・ヘッダー常時固定の優先度）に依存するため、**ゲート 1（Q-1）にてユーザー確認のうえ、要望があれば案A を基盤として案B へ拡張する**。
  - プレビュー HTML 本文や `contentDocument` を直接書き換える案C は採用しない。
- **理由**:
  - 現状スマホで拡大できない直接かつ最大の技術的原因は [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L5) の `maximum-scale=1.0, user-scalable=no` 指定である。これを解除すれば、一覧・検索・モーダル・プレビューのアプリ全体で OS ネイティブの滑らかなピンチズームが即座に機能する。
  - プレビュー対象は Google ドライブ上の任意の HTML であり、スタイルやスクリプトのバリエーションが無限に存在する。ブラウザ標準ズーム（案A）であれば、プレビュー HTML の DOM・CSS・レイアウト計算に一切干渉しないため、描画崩れや互換性不具合のリスクが最小となる。
- **検討した代替案**:
  - **案A: ブラウザ標準ピンチズーム有効化（viewport 制限解除 ＋ iOS 自動ズーム対策等）**
    - *評価*: 最も自然で低リスク、アクセシビリティ標準にも完全適合。ただし、拡大中はプレビューヘッダー（「一覧」ボタン等）も一緒に拡大されて画面外に出る点、1.0x 未満への縮小ができない点が弱み。
  - **案B: 標準ピンチズーム有効化 ＋ プレビュー専用ズームコントロール UI（`+` / `-` / リセット）追加**
    - *評価*: ヘッダーを等倍固定したままプレビューのみを拡大・縮小（例: `0.5x`〜`3.0x`）でき、片手タップ操作や PC 向け幅広 HTML の縮小俯瞰に強い。一方で、幅 320px〜390px の `#previewHeader` にボタン群を配置するスペース制約や、`<iframe>` 外枠スケーリング時の iOS Safari / Android Chrome のスクロール境界・内部固定要素・描画ぼやけ等の複雑なエッジケースへの対処コストが増大する。
  - **案C: `srcdoc` HTML 内 `<meta name="viewport">` の書き換え・`contentDocument` への動的 CSS 注入**
    - *却下理由*: 生 HTML 文字列のパース・改変による破損リスク、任意 HTML の CSS（`position: fixed` や既存 `transform`）との競合、さらに将来 `sandbox` から `allow-same-origin` を外すセキュリティ強化と両立できないため不採用。
- **トレードオフ**:
  - **案A 優先のメリット**: 変更点とテストコストの最小化、任意 HTML との 100% 互換性、WCAG アクセシビリティ準拠、既存 UI のシンプルさ維持。
  - **案A 優先のデメリット**: プレビュー拡大中に「一覧」ボタンへアクセスする際、ピンチアウトまたはパン操作が必要になる。また PC 向け固定幅 HTML を 100% 未満へ縮小表示する機能は持たない（案B を選択することで解消可能）。
- **結果・影響**:
  - Q-1 で案A が承認された場合は、`index.html` の最小限かつ的確な改修（viewport・モバイル入力文字サイズ・動的ビューポート高さ配慮）で完結する。
  - Q-1 で案B が選択された場合は、案A の土台に加えて `#previewHeader` と `#previewFrame` ラッパーの拡張を Phase 2（Tech Lead）のタスクとして設計展開する。

---

### ADR-11: `viewport` 制限解除に伴う iOS Safari 自動ズーム抑止とビューポート高さ整合性

- **決定**:
  - `<meta name="viewport">` から `maximum-scale=1.0, user-scalable=no` を撤去し、`width=device-width, initial-scale=1.0` を基本とする。
  - 制限解除によって顕在化する **iOS Safari の入力フォーカス時自動ズーム** を防ぐため、モバイル表示（768px 未満）におけるテキスト入力要素（`#searchInput`, `#folderSearchInput`, `#folderIdInput`, `#config*`）のフォントサイズを **16px 以上** とする設計要件を課す。
  - モバイルブラウザの動的ツールバー（アドレスバー）出入りによる縦幅見切れを防ぐため、ルートコンテナの `h-screen`（`100vh`）とモーダル高さ（`max-h-[90vh]`）について動的ビューポート単位（`100dvh` 等のフォールバック付き適用）を考慮する。
- **理由**:
  - ユーザーによる手動ピンチズームを許可しつつ、テキスト入力タップ時の勝手な画面拡大を防ぐには、OS の自動ズーム閾値（16px）以上のフォントサイズを確保するのが最も標準的かつ副作用のない方法である。
  - `maximum-scale=1.0` を残したまま Android だけ拡大させようとする変則構成は、iOS/Android 間の挙動不一致やアクセシビリティ違反を招くため採用しない。
- **検討した代替案**:
  - *代替案1: 入力欄にフォントサイズ調整を行わず `viewport` のみ変更* — iOS Safari で検索欄・設定欄をタップするたびに画面が勝手に拡大され操作不能に近い体験になるため却下。
  - *代替案2: `<input>` フォーカス中のみ JS で一時的に `maximum-scale=1.0` を書き換えるハック* — タイミング競合（フォーカス遷移やソフトキーボード閉鎖時の復元漏れ）によりズームがロックされたまま戻らない不具合を起こしやすいため却下。
- **トレードオフ**:
  - モバイル表示時に検索欄・モーダル内入力欄の文字が従来（12px〜14px）よりやや大きくなるが、そもそもモバイル端末での視認性・タップ操作性も向上する利点の方が大きい（PC 画面幅 `md:` 以上では従来の文字サイズを維持可能）。
- **結果・影響**:
  - `index.html` の入力要素およびレイアウト高さ指定が更新対象となるが、JavaScript のロジックや DOM ID 契約には影響を与えない。

---

### ADR-12: プレビュー HTML（`srcdoc`）非改変と `iframe` サンドボックス境界の維持

- **決定**:
  - プレビュー用 `<iframe id="previewFrame">` の属性 `sandbox="allow-scripts allow-forms allow-same-origin"` および `previewFrame.srcdoc = htmlContent || ''` の生 HTML 流し込み方式を維持し、拡大対応のために取得 HTML 文字列や `contentDocument` 内部を書き換えない。
- **理由**:
  - [tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js#L221) の静的検査および既存の設計制約（[ARCHITECTURE_GITHUB_PAGES.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/architecture/ARCHITECTURE_GITHUB_PAGES.md#L458-L460)）において、`sandbox` 属性の維持と既存動作パリティが要件化されている。
  - 仮に案B（プレビュー専用ズームボタン）を追加する場合でも、操作対象は `iframe` を包む外枠コンテナ（ラッパー）側に限定することで、プレビューコンテンツ自体への副作用・XSS リスクを完全に遮断できる。
- **検討した代替案**:
  - *代替案: `srcdoc` 代入前に正規表現等で `<meta name="viewport">` を書き換える* — HTML 文字列内の `<script>` や `<pre>` 内の記述を誤置換するリスクがあるため却下。
- **トレードオフ**:
  - プレビュー対象 HTML 側が極端に特殊なタッチイベント抑止（`touch-action: none` 等）をボディ全体に独自実装している場合、ピンチ操作が HTML 内部に奪われる可能性は残るが、そのような HTML でもアプリ側の余白／ヘッダーからのピンチ（案A）や専用ズームボタン（案B）で救済可能である。
- **結果・影響**:
  - `js/drive-api.js` のデータ取得ロジックには一切変更を加えない。

---

## 5. 品質特性に関する考慮事項

### セキュリティ (Security)
- **サンドボックス境界とトークン保護の維持**: `iframe#previewFrame` の `sandbox="allow-scripts allow-forms allow-same-origin"` は維持しつつ、`srcdoc` の改変や外部スクリプト追加は行わない。アクセストークンは引き続き `js/auth.js` のクロージャメモリ内にのみ隔離保持する。
- **XSS / インジェクション防御の維持**: 入力欄のフォントサイズ変更や `viewport` 変更は既存のエスケープ（`escapeHtml`）・サニタイズ（`sanitizeFolderId`, `sanitizeSearchQuery`）に一切影響しない。

### スケーラビリティ & パフォーマンス (Scalability & Performance)
- **描画パフォーマンス**: ブラウザ標準のビジュアルビューポートズーム（案A）は GPU コンポジタ層で処理されるため、HTML の再レイアウトや Drive API の再リクエストを発生させず 60fps で滑らかに動作する。
- 案B を選択する場合も、`iframe` 内容の再読み込み（`srcdoc` 再代入）を行わずに外枠スケーリングすることで通信・再パースの負荷を発生させない設計とする。

### 信頼性 & モバイル UX (Reliability & Mobile UX)
- **iOS Safari 入力ズーム抑止とリサイズ互換性**: 入力欄フォーカス時の意図しない自動ズームを抑止しつつ、ピンチズーム操作や画面回転（縦↔横）時の `window` `resize` リスナー（`768px` 境界の `switchMobileView` 制御）と競合しないこと。
- **モーダルおよび一覧の独立スクロール維持**: ピンチズームを有効にしても、通常の 1 本指スクロール（`#fileListContainer` や `#folderBrowserList` の `.touch-scroll`）およびモーダル内スクロールが破綻せず、ヘッダーや閉じるボタンが常に到達可能であること。

### 保守性 (Maintainability)
- **既存モジュール構成・テスト互換性の維持**: `config.js` 〜 `js/app.js` の 8 本のスクリプト読み込み順序および既存の DOM ID 契約を維持する。案B を選択した場合でも、`DomUiAdapter` 拡張メソッドはオプショナルとし、既存テスト（[tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js), [tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js)）のモック UI を破壊しない。

---

## 6. 受け入れ基準 (Acceptance Criteria)

### 共通基準（案A / 案B 共通）
- [ ] **AC-1（viewport ズーム制限の解除）**: [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html) の `<meta name="viewport">` に `user-scalable=no` および `maximum-scale=1.0` が含まれず、モバイルブラウザ（iOS Safari / Android Chrome）上でピンチイン／ピンチアウトによる画面拡大・縮小が可能であること。
- [ ] **AC-2（アプリ全体およびプレビュー画面の拡大閲覧）**: モバイル端末でファイル一覧画面、プレビュー画面（`#previewFrame`）、統合フォルダ選択モーダル、GCP 設定モーダルのいずれを表示している状態でも画面の拡大および拡大領域のパン移動ができ、かつ通常倍率へ戻せること。
- [ ] **AC-3（iOS 自動ズーム抑止）**: モバイル表示幅（768px 未満）において、検索入力欄（`#searchInput`, `#folderSearchInput`）・フォルダ ID 入力欄（`#folderIdInput`）・GCP 設定入力欄（`#configClientId` 等）にフォーカスした際、フォントサイズが 16px 未満であることに起因する意図しない自動拡大が発生しないこと（入力要素のフォントサイズがモバイル時 16px 以上であること）。
- [ ] **AC-4（既存レイアウト・モバイル画面切替・動的高さ整合性）**: モバイル表示時のアドレスバー表示状態でも主要ボタン（設定・認証・フォルダ切替・モーダル確定／閉じる・一覧戻る）が見切れず操作可能であり、幅 768px 境界の PC 2 ペイン／モバイル排他切り替えが正常に動作すること。
- [ ] **AC-5（セキュリティ・既存機能・自動テスト合格）**: `previewFrame` の `sandbox="allow-scripts allow-forms allow-same-origin"` および `srcdoc` 非改変が維持され、`node tests/run_tests.js` および `node tests/adversarial_tests.js` が全件合格すること。

### 追加基準（Q-1 で案B：プレビュー専用ズーム UI 併設が選択された場合のみ適用）
- [ ] **AC-6（プレビュー専用ズーム操作）**: プレビュー画面の操作ヘッダー等に拡大・縮小・リセット操作が提供され、ヘッダーの「一覧」ボタン等を等倍固定したままプレビュー `<iframe>` の倍率変更（100% 未満の縮小〜拡大）およびリセットができること。
- [ ] **AC-7（ファイル切替時・モバイル狭い幅での破綻防止）**: 幅 320px〜390px のスマホ画面でズーム UI がファイル名や戻るボタンと重ならず、別ファイル選択時にズーム状態が安全に維持または仕様通りリセットされること。
