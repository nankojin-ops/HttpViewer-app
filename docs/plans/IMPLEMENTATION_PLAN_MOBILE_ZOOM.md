# 実装計画・タスク仕様書（モバイル画面拡大対応）

> **文書ステータス**: Phase 2（実装計画・タスク仕様）  
> **対象設計書**: [ARCHITECTURE_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/architecture/ARCHITECTURE_MOBILE_ZOOM.md)  
> **ゲート1 ユーザー承認事項**:
> 1. **方式選定（Q-1）**: **案A（ブラウザ標準ピンチズーム有効化 ＋ iOS 自動ズーム対策 ＋ 動的ビューポート高さ整合）** を採用。案B（プレビュー専用ズームボタン UI の追加）はスコープ外とする。
> 2. **iOS 自動ズーム対策（Q-2）**: モバイル表示幅（768px 未満、`md:` 未満）の入力欄フォントサイズを 16px 相当へ引き上げることを承認（PC 幅 `md:` 以上では現行サイズを維持）。

---

## 1. アーキテクチャレビュー所見

### 1.1 実現可能性評価
承認済みアーキテクチャ設計書（[ARCHITECTURE_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/architecture/ARCHITECTURE_MOBILE_ZOOM.md)）および現行コードベース（[index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html)、[js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js)、[tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js)、[tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js)、[README.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/README.md)）を精査した結果を以下に示す。

- **総合評価**: **承認（Feasible — 実装レベルの技術補完を組み込み済み）**
- **評価理由**:
  - モバイル端末で画面拡大できない直接原因は [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L5) の `<meta name="viewport">` に記述された `maximum-scale=1.0, user-scalable=no` であり、CSS（`touch-action: none` 等）や JavaScript（`touchstart` / `gesturestart` の `preventDefault()`）にズームを阻害する処理は存在しない。
  - 案A の採用により、JavaScript 側の `AppStateController` や `DomUiAdapter` の公開 API、および `DriveApiClient` の生 HTML 取得・`previewFrame.srcdoc` 流し込み処理（[js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L327-L331)）を一切変更せずに要件を達成できる。
  - 一方で、Tailwind Play CDN 環境における `100vh` / `100dvh` のカスケード競合リスク、入力欄のブレークポイント境界（`sm:` ではなく `md:` の必要性）、隣接ボタンとの高さ整合、および既存テストへの回帰防止アサーションについて、実装前に明確化すべき詳細を抽出し本計画書へ反映した。

---

### 1.2 留意事項・技術リスク（批判的検証結果）

#### (1) Tailwind Play CDN 環境における `100vh` / `100dvh` フォールバックのカスケード競合リスク
- **問題点**:
  - [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L7) は `<script src="https://cdn.tailwindcss.com"></script>` を使用している。Tailwind Play CDN は DOM 読み込み後に生成した `<style>` タグを `<head>` 末尾へ動的注入する。
  - もし `<body>` に既存の `h-screen`（`height: 100vh`）を残したまま `<style>` 内のカスタムクラスを併記した場合、詳細度が同一（クラス 1 つ）であるため後出しの Tailwind 生成 `.h-screen` が優先され、`100dvh` が上書き無効化されるリスクがある。
  - また、`h-screen h-dvh` や `max-h-[90vh] max-h-[90dvh]` のように Tailwind クラス同士を併記する手法も、Tailwind 内部のスタイル生成順序や CDN マイナーバージョン（`3.4` 未満では `h-dvh` 非対応）に依存するため信頼性が低い。
- **対策**:
  - `<head>` 内の既存 `<style>` ブロック（[index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L12-L32)）に、同一宣言ブロック内でフォールバックを完結させる専用クラス（`.app-viewport-height` および `.modal-max-height`）を定義する。
  - 競合を防ぐため、`<body>`（[L34](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L34)）から `h-screen` を削除して `.app-viewport-height` へ置換し、`#manualFolderModal`（[L291](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L291)）および `#settingsModal`（[L465](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L465)）のダイアログ枠から `max-h-[90vh]` を削除して `.modal-max-height` へ置換する。
  - これにより、`dvh` 対応ブラウザでは `100dvh` / `90dvh` が確実に適用され、`dvh` 非対応の古いブラウザでも直前の `100vh` / `90vh` フォールバックが機能する。
  - あわせて、メインレイアウトラッパー（[L113](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L113) `div.flex-1.flex.overflow-hidden.relative`）に `min-h-0` を付与し、動的アドレスバー表示でビューポート高さが縮んだ際も Flex 子要素が溢れないようにする。

#### (2) 入力欄のレスポンシブ境界（`sm:` と `md:` の違い）および横向き端末のトレードオフ
- **問題点**:
  - `#folderSearchInput`（[index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L359)）の現行クラスは `text-xs sm:text-sm` であり、`sm:`（640px 以上）で切り替わる。しかし本アプリのモバイル／PC 境界は [js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L207), [L1848](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L1848) において `window.innerWidth < 768`（Tailwind の `md:` 境界）で統一されている。
  - もし `text-base sm:text-sm` としてしまうと、幅 640px〜767px のモバイル表示領域でフォントサイズが 14px に縮小し、iOS Safari の自動ズーム（16px 未満判定）が再発する。
- **対策**:
  - ゲート1 決定事項（Q-2）に従い、全 7 つの `<input>` 要素のブレークポイントを **`md:`（768px）** に統一する（検索・フォルダ ID 系は `text-base md:text-sm`、設定モーダル系は `text-base md:text-xs`）。
- **既知のトレードオフ（設計上の制約）**:
  - スマートフォンを横向きにした際などで `window.innerWidth >= 768` となる端末では PC 2 ペイン表示（`md:` 以上）へ切り替わるため、入力欄も `md:text-sm`（14px）/ `md:text-xs`（12px）となる。これはゲート1 決定事項「PC 幅 `md:` 以上では現行サイズを維持」に基づく仕様上のトレードオフであり、上流決定を優先する。
  - 一方、縦向き等でピンチズームを実行してもブラウザ仕様上レイアウトビューポート幅（`window.innerWidth`）は変化しないため、ピンチ拡大中に意図せず PC 2 ペインへ切り替わる誤動作は発生しない。

#### (3) 入力欄 16px 化に伴うアイコン位置・隣接ボタン高さの視覚的整合性
- **事実確認（現行レイアウト精査）**:
  - `#searchInput`（[L123-L143](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L123-L143)）: `py-2 text-base` 化により高さが約 38px → 42px（+4px）になる。左虫眼鏡アイコンと右 `#clearSearchBtn` はともに `absolute inset-y-0 flex items-center` で垂直中央配置され、左右余白 `pl-9` / `pr-9`（36px）に対しアイコン位置は `pl-3` / `pr-3` + `w-4 h-4`（28px）のため干渉しない。
  - `#folderSearchInput`（[L348-L380](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L348-L380)）: `py-1.5 text-base` 化によりモバイル時の高さが約 30px → 38px（+8px）になる。左虫眼鏡と右 `#clearFolderSearchBtn` は `inset-y-0 flex items-center` かつ `pl-8`/`pr-8`（32px）に対しアイコン占有幅 24px のため問題ない。ただし、横並びの検索ボタン `#folderSearchSubmitBtn`（[L373-L379](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L373-L379)）が `py-1.5 text-xs`（約 30px）のままだと高さに 8px の段差が生じる。
  - `#settingsModal`（[L465](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L465)）: 4 つの入力欄（`#configClientId`, `#configApiKey`, `#configAppId`, `#configDefaultFolderId`）がそれぞれ +8px（計 +32px）高くなるが、ダイアログ枠は `.modal-max-height overflow-y-auto` を持つため内部スクロールで全項目・保存ボタンへ到達可能。
- **対策**:
  - `#folderSearchSubmitBtn` に `self-stretch`（Flex 親要素の高さ、すなわち隣接する `#folderSearchInput` の高さに自動一致）を付与し、モバイル・PC 双方で入力欄とボタンの高さを揃える。
  - `#folderManualPanel`（[L405](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L405)）および `#settingsModal` ダイアログ枠（[L465](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L465)）の `overflow-y-auto` に既存の `.touch-scroll` クラスを追加し、iOS でのモーダル内スクロールおよびキーボード表示時のスクロール到達性を滑らかに保つ。

#### (4) 既存テスト制約・セキュリティ境界との整合性
- [tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js#L211-L279) は、`index.html` の `sandbox="allow-scripts allow-forms allow-same-origin"` 維持、8 本の `<script>` 読み込み順序維持、および `js/app.js` 内の全 `getElementById` と `index.html` 内 `id` の完全一致を検証している。
- 案A の変更は既存の DOM ID や `<script>` 構成を変更しないため既存 39 件 + 敵対的 22 件のテストと 100% 互換である。

---

### 1.3 アーキテクトへのエスカレーション有無
- **エスカレーション**: **なし**
- **判断根拠**: 上流の決定事項（ADR-10〜ADR-12 およびゲート1 承認事項 Q-1 案A・Q-2）との矛盾は一切なく、抽出した技術的留意事項（`<style>` による `dvh`/`vh` フォールバックと Tailwind クラス競合排除、`md:` ブレークポイント統一、検索ボタン高さ整合）はすべてアーキテクチャ境界内の実装仕様として解決可能である。

---

## 2. 影響範囲・変更対象ファイル一覧

### 2.1 変更対象ファイル一覧

| ファイルパス | 操作 | 概要・責務 | 影響度 |
| :--- | :---: | :--- | :---: |
| [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html) | **変更** | `<meta name="viewport">` のズーム制限削除、`<style>` への `dvh`/`vh` フォールバッククラス追加、`<body>`/モーダルへの適用、全 7 入力欄のモバイル `text-base` 化および隣接検索ボタンの高さ整合 | 高 |
| [tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js) | **変更** | セクション 1 に `<meta name="viewport">` 制限不在検証、動的ビューポート高さフォールバック検証、全 7 入力欄の `text-base` + `md:` クラス検証を追加 | 中 |
| [tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js) | **変更** | ズーム／タッチ操作阻害記述の再混入防止テスト、および `previewFrame.srcdoc` 生 HTML 非改変・`sandbox` 不変性回帰テストを追加 | 中 |

### 2.2 変更不要なファイルとその根拠
- **[js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js) およびその他 `js/*.js`・`config.js`**: 案A 採用により JS 側の新規状態管理や UI API 追加は不要。既存の `768px` リサイズ制御・`srcdoc` 代入・認証・検索ロジックをそのまま維持する。
- **[README.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/README.md)**: ファイル構成・GCP セットアップ・操作手順・テスト実行コマンドに変更はなく、テスト件数のハードコード記述も存在しないため更新不要。
- **[ARCHITECTURE_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/architecture/ARCHITECTURE_MOBILE_ZOOM.md)**: 既存設計書（[ARCHITECTURE_FOLDER_SELECTION_FIX.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/architecture/ARCHITECTURE_FOLDER_SELECTION_FIX.md) 等）の慣習に倣い、Phase 1 設計書本体は編集せず、ゲート1 確定事項は本実装計画書冒頭に記録する。

### 2.3 依存関係・後方互換性への考慮事項
- `<script>` 読み込み順序（`config.js` → `js/storage.js` → `js/folder-resolver.js` → `js/config.js` → `js/auth.js` → `js/drive-api.js` → `js/picker.js` → `js/app.js`）は一切変更しない。
- `<iframe id="previewFrame">` の `sandbox="allow-scripts allow-forms allow-same-origin"` 属性および既存全 DOM ID を不変とする。
- `DomUiAdapter` / `AppStateController` のインターフェース契約（モック UI 互換性含む）に影響を与えない。

---

## 3. インターフェース・データ構造仕様

### 3.1 JavaScript API 契約（不変）
- ゲート1 にて案A が採用されたため、`AppStateController`、`DomUiAdapter`、`DriveApiClient` へのメソッド・引数・状態オブジェクトの追加や変更は行わない。

### 3.2 HTML / CSS 構造仕様（[index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html)）

#### (1) `<meta name="viewport">` 仕様（5 行目）
- **変更後 `content` 属性値**: `width=device-width, initial-scale=1.0`
- **禁止属性値**: `user-scalable=no`、`user-scalable=0`、`maximum-scale=1.0`（および縮小・拡大上限を固定する `maximum-scale` 指定）を含めない。

#### (2) 動的ビューポート高さ CSS クラス仕様（`<style>` ブロック内）
Tailwind Play CDN とのカスケード競合を回避し、`dvh` 非対応ブラウザ向けフォールバックを保証するため、`<style>` 内に以下を定義する。

| クラス名 | CSS 宣言（記述順厳守） | 適用対象要素（置換する既存クラス） |
| :--- | :--- | :--- |
| `.app-viewport-height` | `height: 100vh;` の直後に `height: 100dvh;` | `<body>`（[L34](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L34): `h-screen` を削除して適用） |
| `.modal-max-height` | `max-height: 90vh;` の直後に `max-height: 90dvh;` | `#manualFolderModal` ダイアログ枠（[L291](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L291): `max-h-[90vh]` を削除して適用）<br>`#settingsModal` ダイアログ枠（[L465](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L465): `max-h-[90vh]` を削除して適用） |

- 補足: メインレイアウトコンテナ（[L113](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L113)）へ `min-h-0` を追加し、`.touch-scroll` を `#folderManualPanel`（[L405](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L405)）および `#settingsModal` ダイアログ枠（[L465](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L465)）の `overflow-y-auto` へ併用する。

#### (3) 入力欄および隣接 UI のレスポンシブクラス仕様（7 入力欄 + 1 検索ボタン）

| 対象 ID | 行番号 | 変更前テキストサイズ | 変更後クラス指定 | モバイル時 (<768px) | PC 時 (>=768px) |
| :--- | :---: | :--- | :--- | :---: | :---: |
| `#searchInput` | [L127](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L127) | `text-sm` | `text-base md:text-sm` | 16px (`1rem`) | 14px (`0.875rem`) |
| `#folderSearchInput` | [L359](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L359) | `text-xs sm:text-sm` | `text-base md:text-sm` | 16px (`1rem`) | 14px (`0.875rem`) |
| `#folderIdInput` | [L413](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L413) | `text-sm` | `text-base md:text-sm` | 16px (`1rem`) | 14px (`0.875rem`) |
| `#configClientId` | [L492](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L492) | `text-xs` | `text-base md:text-xs` | 16px (`1rem`) | 12px (`0.75rem`) |
| `#configApiKey` | [L507](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L507) | `text-xs` | `text-base md:text-xs` | 16px (`1rem`) | 12px (`0.75rem`) |
| `#configAppId` | [L523](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L523) | `text-xs` | `text-base md:text-xs` | 16px (`1rem`) | 12px (`0.75rem`) |
| `#configDefaultFolderId` | [L538](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L538) | `text-xs` | `text-base md:text-xs` | 16px (`1rem`) | 12px (`0.75rem`) |
| `#folderSearchSubmitBtn` | [L376](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L376) | （高さ未揃い） | `self-stretch` を追加 | 入力欄と等高 (38px) | 入力欄と等高 |

---

## 4. テスト戦略

### 4.1 単体・静的アサーションテスト方針（[tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js)）
既存の 39 件に加え、セクション 1（構文・静的資産・DOM 整合性チェック）へ以下を追加検証する：
1. **`<meta name="viewport">` のズーム許可アサーション**:
   - `<meta name="viewport">` タグが存在し、`content` に `width=device-width` および `initial-scale=1.0` を含むこと。
   - `user-scalable=no` / `user-scalable=0` および `maximum-scale` 制限が含まれないこと。
2. **動的ビューポート高さフォールバックアサーション**:
   - `<style>` 内に `.app-viewport-height`（`100vh` の後に `100dvh`）と `.modal-max-height`（`90vh` の後に `90dvh`）が定義されていること。
   - `<body>` が `app-viewport-height` を持ち、`h-screen` を持たないこと。
   - `#manualFolderModal` および `#settingsModal` のダイアログ枠が `modal-max-height` を持ち、`max-h-[90vh]` を持たないこと。
3. **入力欄モバイル 16px 化（7 要素網羅）アサーション**:
   - `#searchInput`, `#folderSearchInput`, `#folderIdInput` の各 `<input>` 要素が `text-base` と `md:text-sm` を持つこと（`sm:text-sm` 等で 768px 未満が 16px 未満に戻っていないこと）。
   - `#configClientId`, `#configApiKey`, `#configAppId`, `#configDefaultFolderId` の各 `<input>` 要素が `text-base` と `md:text-xs` を持つこと。
4. **既存不変条件の継続合格**:
   - `sandbox="allow-scripts allow-forms allow-same-origin"`、8 本の `<script>` 読み込み順序、および全 `getElementById` と `id` の一致が引き続き合格すること。

### 4.2 結合テスト方針（[tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js) セクション 8）
- `AppStateController` および `DomUiAdapter` の既存結合テストがリグレッションゼロで全件合格すること。
- `switchMobileView` および `resize` 境界（768px）に関する既存動作に影響がないことを確認する。

### 4.3 回帰・セキュリティ・敵対的テスト観点（[tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js)）
既存の 22 件に加え、以下の 2 観点を追加する：
1. **ピンチズーム・アクセシビリティ阻害記述の再混入防止（`ADV-MOB-001`）**:
   - `index.html` および全 `js/*.js` において、`user-scalable=no` / `user-scalable=0` / `maximum-scale=1` / `touch-action:\s*none` / `gesturestart` イベント抑止等のズーム阻害パターンが存在しないことを検証する。
   - あわせて、`index.html` 内のすべての `<input>` タグを列挙抽出し、16px 未満で固定された `<input>`（`text-base` を欠く要素）が存在しないことを網羅チェックする。
2. **プレビュー `srcdoc` 非改変・`sandbox` 不変性回帰検証（`ADV-MOB-002`）**:
   - `<iframe id="previewFrame">` の `sandbox="allow-scripts allow-forms allow-same-origin"` が維持されていること。
   - `DomUiAdapter.setPreviewContent` に `<meta name="viewport" content="width=1200">` や任意スクリプトを含む生 HTML を渡した際、文字列が一切書き換えられずそのまま `previewFrame.srcdoc` に設定されることを検証する。

### 4.4 実機・ブラウザ手動確認チェックリスト（Node.js テスト補完）
Node.js テストではタッチジェスチャーおよびレンダリングエンジンの自動ズーム挙動を直接検証できないため、実装完了後（Phase 4 QA または受け入れ時）に以下を実施する：

1. **iOS Safari（実機検証）**:
   - [ ] ファイル一覧・プレビュー画面（`#previewFrame`）・統合フォルダ選択モーダル・GCP 設定モーダルの全画面でピンチイン／ピンチアウトによる拡大・縮小およびパン移動ができること。
   - [ ] `#searchInput`、`#folderSearchInput`、`#folderIdInput`、`#configClientId`、`#configApiKey`、`#configAppId`、`#configDefaultFolderId` の各入力欄をタップした際、画面の強制自動ズームが発生しないこと。
   - [ ] Safari アドレスバー表示時・非表示時・ソフトキーボード表示時のいずれでも、ヘッダーやモーダル下部の確定・閉じるボタンが見切れず到達可能であること。
   - [ ] プレビュー拡大中にピンチアウトまたは上端パンで「一覧」ボタンへ戻り、一覧画面へ復帰できること。
2. **Android Chrome（実機検証）**:
   - [ ] 全画面・全モーダルでピンチイン／ピンチアウト・パン移動ができること。
   - [ ] `#fileListContainer` や `#folderBrowserList` の通常 1 本指スクロールと 2 本指ピンチズームが競合しないこと。
   - [ ] 動的ツールバー表示時にもレイアウト下端の見切れや操作不能が起きないこと。
3. **ブラウザ開発者ツール レスポンシブ検証（幅 320px / 375px / 767px / 768px / 1280px）**:
   - [ ] 幅 767px 以下で全 7 入力欄の計算済み `font-size` が `16px`、幅 768px 以上で現行サイズ（検索系 `14px`、設定系 `12px`）に切り替わること。
   - [ ] 幅 320px で `#searchInput` のアイコン・クリアボタン、`#folderSearchInput` と「検索」ボタン（`#folderSearchSubmitBtn`）の高さ・余白が崩れないこと。
   - [ ] 768px 境界をまたぐウィンドウリサイズで PC 2 ペイン／モバイル排他表示が正常に切り替わること。

---

## 5. 実装タスク一覧 (順序定義)

### タスク [TASK-001]: `viewport` ズーム制限解除と動的ビューポート高さ（`100dvh`/`90dvh` フォールバック）の適用
- **ID**: TASK-001
- **目的**: ブラウザ標準ピンチズームを有効化し、モバイルブラウザの動的アドレスバー出入りによる上下見切れを防止する。
- **入力**:
  - [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html)（L5, L12-34, L113, L291, L465）
  - Section 1.2(1) および Section 3.2(1)-(2) の仕様
- **期待される結果**:
  - [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L5) の `<meta name="viewport">` が `content="width=device-width, initial-scale=1.0"` に更新され、`maximum-scale=1.0` および `user-scalable=no` が削除されている。
  - `<style>` 内に `.app-viewport-height`（`height: 100vh; height: 100dvh;`）および `.modal-max-height`（`max-height: 90vh; max-height: 90dvh;`）が定義されている。
  - `<body>` の `h-screen` が `app-viewport-height` に置換され、メイン領域ラッパー（L113）に `min-h-0` が追加されている。
  - `#manualFolderModal` ダイアログ枠（L291）および `#settingsModal` ダイアログ枠（L465）の `max-h-[90vh]` が `modal-max-height` に置換されている。
- **対象ファイル**: `index.html`
- **依存関係**: なし
- **受け入れ基準**:
  - `<meta name="viewport">` に `user-scalable=no` / `maximum-scale=1.0` が含まれないこと。
  - `<body>`・モーダル枠で `h-screen` / `max-h-[90vh]` とカスタムクラスが併存し Tailwind CDN によって上書きされる状態になっていないこと。
  - `iframe#previewFrame` の `sandbox` 属性および `<script>` 読み込み順序が維持されていること。
- **検証方法**:
  - `node tests/run_tests.js` 実行（既存セクション 1 の静的整合性チェック合格確認）。
  - ブラウザ DevTools 要素検証で `<body>` の計算済みスタイルと `<meta name="viewport">` を確認。

---

### タスク [TASK-002]: 全テキスト入力欄のモバイル 16px 化と隣接 UI・スクロール整合調整
- **ID**: TASK-002
- **目的**: ズーム制限解除に伴う iOS Safari でのフォーカス時強制自動ズームを抑止しつつ、PC 表示（`md:` 以上）のサイズとモバイル狭い幅での視覚・操作整合性を維持する。
- **入力**:
  - [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html)（L127, L359, L376, L405, L413, L465, L492, L507, L523, L538）
  - Section 1.2(2)-(3) および Section 3.2(3) の仕様
- **期待される結果**:
  - `#searchInput`、`#folderSearchInput`、`#folderIdInput` が `text-base md:text-sm` に更新されている（`#folderSearchInput` の `text-xs sm:text-sm` は除去されている）。
  - `#configClientId`、`#configApiKey`、`#configAppId`、`#configDefaultFolderId` が `text-base md:text-xs` に更新されている。
  - `#folderSearchSubmitBtn` に `self-stretch` が追加され、モバイル・PC 双方で `#folderSearchInput` と高さが揃っている。
  - `#folderManualPanel`（L405）および `#settingsModal` ダイアログ枠（L465）に `.touch-scroll` が付与されている。
- **対象ファイル**: `index.html`
- **依存関係**: TASK-001（同一ファイル編集のため直列実行）
- **受け入れ基準**:
  - [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html) 内の全 `<input>`（7 要素）が `text-base` と `md:text-*` を持つこと。
  - 左右の検索アイコン・クリアボタンが入力文字列と重ならず、幅 320px でもはみ出しや改行崩れを起こさないこと。
- **検証方法**:
  - `node tests/run_tests.js` および `node tests/adversarial_tests.js` 実行。
  - ブラウザ DevTools で幅 320px / 767px / 768px / 1280px における計算済み `font-size` と入力行レイアウトを確認。

---

### タスク [TASK-003]: 自動回帰テスト・敵対的テスト拡充と総合検証
- **ID**: TASK-003
- **目的**: モバイル拡大許可・iOS 自動ズーム対策・`dvh` フォールバック・`srcdoc` 非改変を自動テストへ恒久化し、全テストスイートの合格を確認する。
- **入力**:
  - [tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js)（セクション 1）
  - [tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js)
  - Section 4 のテスト戦略
- **期待される結果**:
  - [tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js) セクション 1 に、`<meta name="viewport">` のズーム制限撤去検証、`.app-viewport-height` / `.modal-max-height` のフォールバック定義と適用検証（`h-screen` / `max-h-[90vh]` 競合不在含む）、および全 7 `<input>` 要素の `text-base` + `md:` クラス検証が追加されている。
  - [tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js) に、`ADV-MOB-001`（ズーム／タッチ阻害パターン再混入不在と全 `<input>` 網羅検証）および `ADV-MOB-002`（`previewFrame` `sandbox` 不変性と `setPreviewContent` 生 HTML 非改変検証）が追加されている。
  - 既存テスト（39 件 + 22 件）および新規追加テストのすべてが終了コード `0` で合格する。
- **対象ファイル**: `tests/run_tests.js`, `tests/adversarial_tests.js`
- **依存関係**: TASK-001, TASK-002
- **受け入れ基準**:
  - `node tests/run_tests.js` 全件合格（0 失敗）。
  - `node tests/adversarial_tests.js` 全件合格（0 失敗）。
  - Section 4.4 の実機／ブラウザ手動確認チェックリストが QA 工程でそのまま実施可能な状態であること。
- **検証方法**:
  - `node tests/run_tests.js`
  - `node tests/adversarial_tests.js`
