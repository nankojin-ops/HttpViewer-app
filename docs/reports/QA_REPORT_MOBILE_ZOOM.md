# QA検証レポート（モバイル画面拡大対応）

> **検証対象**:
> - システムアーキテクチャ設計書: [ARCHITECTURE_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/architecture/ARCHITECTURE_MOBILE_ZOOM.md)
> - 実装計画・タスク仕様書: [IMPLEMENTATION_PLAN_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/plans/IMPLEMENTATION_PLAN_MOBILE_ZOOM.md)
> - 実装・検証完了報告書: [IMPLEMENTATION_REPORT_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/reports/IMPLEMENTATION_REPORT_MOBILE_ZOOM.md)
> - 実装ファイル: [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html), [js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js)
> - テストスイート: [tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js), [tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js)

---

## 1. 検証サマリー（再検証後・最終版）

- **テスト実施ステータス**:
  - **実行済み**:
    - ワークスペース全 `.js` ファイル（10 ファイル）に対する `node -c` 構文チェック（終了コード `0`、構文エラー 0 件）
    - 単体・結合テスト `node tests/run_tests.js`（全 **42** 件中 **42** 件合格 / 0 件失敗、終了コード `0`）
    - 敵対的・セキュリティ・回帰テスト `node tests/adversarial_tests.js`（**PASS=25, FAIL/ISSUES=0**、終了コード `0`）
    - `git diff` による変更範囲監査および `rg` による禁止記述・フォーム要素横断検索（`textarea`, `select`, `contenteditable`, `touch-none`, `touch-pan-*`, `touchAction`, `maximum-scale`, `user-scalable`, `gesture*`, `preventDefault`）
  - **検査済み**:
    - `[BUG-001]` 修正内容（[index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html) の `.folder-modal-dialog`, `.folder-modal-browser-panel`, `.folder-modal-manual-panel`, `.folder-modal-list-scroll`, `@media (max-height: 540px)`）と Tailwind Play CDN 後出し生成スタイルとの詳細度・カスケード競合有無、および [js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js) の `hidden` トグル・`scrollTop = 0` リセットとの整合性
    - `[BUG-002]` 修正内容（`#authOverlay` の `overflow-y-auto touch-scroll` 付与、`items-center` 削除、内側カードへの `my-auto` 適用）の Flexbox 仕様整合性
    - `[BUG-003]` 修正内容（[tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js) セクション 1 および [tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js) の `stripHtmlAndStyleComments` / `stripJsComments`・`ADV-MOB-001`〜`ADV-MOB-003`）における抜け穴・偽陽性の有無
    - `<meta name="viewport">`、`.app-viewport-height` / `.modal-max-height` のフォールバック定義順、全 7 `<input>` の `text-base` + `md:` 境界、`iframe#previewFrame` の `sandbox` 属性および `srcdoc` 生 HTML 非改変性
  - **推論済み**:
    - 幅 320px 縦向き・横向きスマホ・Android 仮想キーボード表示時（低画面高）における各モーダル／オーバーレイの高さ収支およびスクロール挙動
    - 768px 以上となる大型スマホ横向き時・ピンチ拡大時におけるブラウザ標準ビューポート挙動
  - **未検証**:
    - 実機 iOS Safari / Android Chrome 上でのピンチイン・ピンチアウト・パン移動操作、`iframe#previewFrame` 内スクロールと親ビジュアルビューポートのタッチ境界、入力フォーカス時の自動ズーム抑止実測、動的アドレスバーおよび仮想キーボード展開時の低画面高実描画（`#manualFolderModal`・`#authOverlay`）
    - 実ブラウザ DevTools（幅 320px / 375px / 767px / 768px / 1280px）での Tailwind Play CDN 適用後の計算済み `font-size`・高さ整合・視覚確認（Node.js CLI 環境に実ブラウザ描画・タッチエンジンが存在しないため）
- **総合評価**: **合格（QA クリア）**
  - 初回 QA 検証で検出した `[BUG-001]`（Medium）、`[BUG-002]`（Low）、`[BUG-003]`（Low）の 3 件はすべてシニアコーダーにより適切に修正され、新たなレイアウト競合や JS 制御不整合がないことを確認し、全自動テスト（`42/42` および `25/25`）に合格した。

---

## 2. 観点別テスト結果

### 2.1 12大検証項目サマリー

| # | 検証観点 | ステータス | 区分 | 結果サマリー |
| :---: | :--- | :---: | :---: | :--- |
| 1 | **機能の正確性** | 合格（実機未検証あり） | 検査済み / 未検証 | `<meta name="viewport">` 制限撤去、`.app-viewport-height` / `.modal-max-height`、全 7 入力欄の `text-base md:text-*` 化を仕様通り確認。実機ピンチ・自動ズーム抑止は未検証。 |
| 2 | **エッジケース** | 合格 | 検査済み / 推論済み | 幅 320px 縦向きでのレイアウト整合に加え、低画面高時（`@media (max-height: 540px)`）の `#manualFolderModal` 外枠スクロール＋一覧 `min-height: 120px` 確保（`[BUG-001]` 解消）および `#authOverlay` 上端クリップ防止（`[BUG-002]` 解消）を確認。 |
| 3 | **境界条件** | 合格（既知トレードオフあり） | 検査済み | `js/app.js`（`innerWidth < 768`）と Tailwind `md:`（`768px`）境界、ならびに `@media (max-height: 540px)` 境界（541px 時も一覧に 180px 超を確保）が破綻なく接続。768px 以上の大型スマホ横向きでの `md:` 縮小は既知トレードオフ。 |
| 4 | **無効な入力** | 合格 | 実行済み | 既存の `sanitizeFolderId` / `sanitizeSearchQuery` / `saveConfigOverrides` バリデーションに影響なし。 |
| 5 | **エラー処理** | 合格 | 実行済み | `401` 再認証・`403`/`404`/`429`/`500`・モーダルエラー表示への回帰なし。 |
| 6 | **セキュリティ** | 合格 | 実行済み / 検査済み | `<iframe id="previewFrame">` の `sandbox="allow-scripts allow-forms allow-same-origin"` 不変、`setPreviewContent` の生 `srcdoc` 非改変、XSS/クエリインジェクション防御・トークン非永続化を維持。 |
| 7 | **並行性** | 合格 | 実行済み | デバウンス検索・フォルダ切替・遅延応答破棄の既存制御に影響なし（`js/*.js` 無変更）。 |
| 8 | **信頼性** | 合格 | 検査済み | `100vh` → `100dvh`、`90vh` → `90dvh`、`50vh` → `50dvh` のフォールバック定義順が正しく、`dvh` 非対応環境でも `vh` へ安全にフォールバック可能。 |
| 9 | **パフォーマンス** | 合格 | 検査済み | 外部ライブラリ・DOM 介入なし。ブラウザ標準コンポジタ処理に委譲する設計通り。 |
| 10 | **データ整合性** | 合格 | 実行済み | ストレージ保存値（`LAST_FOLDER_ID`, `APP_CONFIG`）の読み書き・フォールバックに影響なし。 |
| 11 | **後方互換性** | 合格 | 実行済み / 検査済み | 8 本の `<script>` 読み込み順序、全 DOM ID、`DomUiAdapter` / `AppStateController` API 契約を 100% 維持。`hidden` トグル・`scrollTop = 0` リセットも正常互換。 |
| 12 | **回帰リスク** | 合格 | 実行済み / 検査済み | `tests/run_tests.js`（42/42）および `tests/adversarial_tests.js`（25/25、`ADV-MOB-001`〜`ADV-MOB-003`）が全件合格。`[BUG-003]` 指摘の静的テスト抜け穴も解消済み。 |

### 2.2 モバイル拡大対応・再検証重点項目チェック結果

| 検証項目 | 区分 | 判定 | 詳細・根拠 |
| :--- | :---: | :---: | :--- |
| `[BUG-001]` 低画面高モーダルと Tailwind CDN 競合排除（[index.html#L42-L75](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L42-L75), [L335](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L335), [L365](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L365), [L432](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L432), [L449](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L449)） | 検査済み | 合格 | `.folder-modal-dialog`・`#folderBrowserPanel`・`#folderManualPanel`・`.folder-modal-list-scroll` から競合する `overflow-hidden` / `flex-1` / `min-h-0` を除去し、`<style>` 内で一元制御。`@media (max-height: 540px)` は後置・同詳細度 `(0,1,0)` で通常ルールを確実に上書きする。 |
| `[BUG-001]` `js/app.js` `hidden` トグル・`scrollTop` 制御整合（[js/app.js#L463-L470](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L463-L470), [L569-L571](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L569-L571)） | 検査済み / 実行済み | 合格 | 専用 CSS クラスは `display` を変更しないため `hidden` トグルが正常に機能。また `#folderBrowserList.parentElement` は引き続き `overflow-y-auto` を持つ `.folder-modal-list-scroll` であり、`scrollTop = 0` リセットも正常に動作する。 |
| `[BUG-002]` `#authOverlay` 縦スクロールと中央寄せ両立（[index.html#L270-L271](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L270-L271)） | 検査済み | 合格 | `items-center` を除去し `overflow-y-auto touch-scroll` ＋ カード側 `my-auto` を適用。通常時は中央配置、低画面高超過時は Flexbox `margin: auto` の仕様により上端基準で全領域へスクロール到達可能。 |
| `[BUG-003]` テスト妥当性・偽陽性チェック（[tests/run_tests.js#L281-L480](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js#L281-L480), [tests/adversarial_tests.js#L1127-L1337](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js#L1127-L1337)） | 検査済み / 実行済み | 合格 | HTML/CSS/JS コメント除去、プロパティ単位宣言抽出、Tailwind `touch-none`/`touch-pan-*`・JS `touchAction`・`maximum-scale`・`user-scalable=false`・`<textarea>`/`<select>`・重複文字縮小クラス検知、`<div>` スタック解析、および `ADV-MOB-003` が適切に実装され、偽陽性なし。 |

---

## 3. 不具合・課題の再検証ステータス (Issue票追跡)

### [BUG-001]: `#manualFolderModal` の低画面高時（Android 仮想キーボード展開時／スマホ横向き）におけるフォルダ一覧潰れ・フッター見切れリスク（**解消済み**）
- **初回検出時重大度**: Medium（実装起因）
- **修正内容の確認**:
  - [index.html#L42-L75](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L42-L75): `.folder-modal-dialog`、`.folder-modal-browser-panel`、`.folder-modal-manual-panel`、`.folder-modal-list-scroll` を定義し、`@media (max-height: 540px)` でモーダル外枠を縦スクロール化（`overflow-y: auto; -webkit-overflow-scrolling: touch;`）、パネルを `flex: 0 0 auto; min-height: auto; overflow: visible;`、一覧領域を `flex: 0 0 auto; min-height: 120px; max-height: 50vh; max-height: 50dvh;` へ切り替える構成へ修正。
  - [index.html#L335](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L335), [L365](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L365), [L432](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L432), [L449](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L449): Tailwind CDN とのカスケード競合を防ぐため、競合する `overflow-hidden` / `flex-1` / `min-h-0` を HTML 側から削除。
  - ※細部補足（実害なし）: [index.html#L449](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L449) の `#folderManualPanel` には通常画面高時用の `overflow-y-auto` が残存するため低画面高時も `overflow-y: auto` となるが、`flex: 0 0 auto; min-height: auto;` かつ高さ上限がないためパネルは中身自然高さまで伸長し、二重スクロールや見切れは発生しない。
- **再検証結果（検査済み・テスト実行済み）**:
  - [tests/run_tests.js#L342-L432](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js#L342-L432) および `ADV-MOB-003`（[tests/adversarial_tests.js#L1290-L1330](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js#L1290-L1330)）が全件合格。

---

### [BUG-002]: `#authOverlay` の低画面高時（横向きスマホ等）における案内カード上下クリップリスク（**解消済み**）
- **初回検出時重大度**: Low（実装起因）
- **修正内容の確認**:
  - [index.html#L270-L271](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L270-L271): `#authOverlay` から `items-center` を削除し、`overflow-y-auto touch-scroll` を追加。内側カードに `my-auto` を追加。
- **再検証結果（検査済み・テスト実行済み）**:
  - [tests/run_tests.js#L434-L440](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js#L434-L440) および `ADV-MOB-003`（[tests/adversarial_tests.js#L1332-L1336](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js#L1332-L1336)）が合格。

---

### [BUG-003]: 自動回帰テスト（`ADV-MOB-001`・`run_tests.js`）における静的アサーションの検知抜け穴と脆弱性（**解消済み**）
- **初回検出時重大度**: Low（実装起因）
- **修正内容の確認**:
  - [tests/adversarial_tests.js#L1127-L1252](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js#L1127-L1252): `stripHtmlAndStyleComments` および文字列・正規表現保護付き `stripJsComments` を追加し、`ADV-MOB-001` に `user-scalable=false`、`maximum-scale` 全般、Tailwind `touch-none`/`touch-pan-*`、JS `touchAction` 代入、`gesture*`、`touchstart`/`touchmove` の `preventDefault()`、`<input>`/`<textarea>`/`<select>` 全網羅、および `text-base` 併記文字縮小クラス禁止を実装。
  - [tests/adversarial_tests.js#L1290-L1337](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js#L1290-L1337): `ADV-MOB-003` を追加し、`[BUG-001]`・`[BUG-002]` の回帰を自動検証。
  - [tests/run_tests.js#L281-L480](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js#L281-L480): HTML/CSS コメント除去、CSS プロパティ宣言抽出、`@media (max-height: 540px)` ブロック抽出、および `<div>` ネストスタック解析へ刷新。
- **再検証結果（検査済み・テスト実行済み）**:
  - [tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js)（42/42）および [tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js)（25/25）が全件合格。

---

## 4. 未検証事項・残余リスクおよびエスカレーション事項

1. **実機・実ブラウザ検証の未実施（環境制約による）**:
   - 本検証環境は Node.js CLI のみであり、実機ブラウザ描画・タッチジェスチャーエンジンが存在しないため、実装計画書 Section 4.4 の以下項目は **未検証**（リリース前の実機受け入れ確認対象）：
     - **iOS Safari 実機**: 一覧・プレビュー・両モーダルでのピンチ拡大／縮小・パン操作、全 7 入力欄フォーカス時の自動ズーム抑止、`<iframe>` 内 1 本指スクロールと親ビジュアルビューポート操作の境界挙動、動的アドレスバー・ソフトキーボード表示時の実描画（`#manualFolderModal`・`#authOverlay` 含む）。
     - **Android Chrome 実機**: ピンチズームと `.touch-scroll` 領域の 1 本指スクロール非競合、仮想キーボード展開時の `#manualFolderModal`（`@media (max-height: 540px)` 切替）実表示確認。
     - **ブラウザ DevTools レスポンシブ実測（320px / 375px / 767px / 768px / 1280px）**: Tailwind Play CDN 読み込み後の計算済み `font-size`（16px ↔ 14px/12px）とレイアウト目視確認。
2. **既知の設計トレードオフ（上流決定済み・変更なし）**:
   - **768px 以上の横向き大型スマホ**: ゲート 1（Q-2）および `ADR-11` に基づき `md:` 以上は PC 表示（`14px`/`12px`）を維持するため、横幅 768px 以上となる端末では iOS Safari のフォーカス時自動ズームが発生しうる。
   - **プレビュー拡大時のヘッダー離脱・100% 未満縮小不可**: ゲート 1（Q-1 案A）および `ADR-10` に基づく仕様通り、プレビュー拡大中は `#previewHeader`（「一覧」ボタン等）へ戻るためにピンチアウトまたは上端パンが必要であり、PC 向け幅広 HTML の 1.0x 未満への縮小俯瞰は行わない。
3. **エスカレーション事項**:
   - **なし**。

---

## 5. 再検証で実行したコマンドと実測結果

1. **構文チェック（全 10 個の `.js` ファイル）**:
   - コマンド: `for f in config.js js/*.js tests/*.js; do node -c "$f" || exit 1; done && echo "SYNTAX_OK"`
   - 実測結果: `SYNTAX_OK`（終了コード `0`、構文エラー 0 件）
2. **単体・結合・静的整合性テスト**:
   - コマンド: `node tests/run_tests.js`
   - 実測結果: `テスト結果: 全 42 件中 42 件合格, 0 件失敗`（終了コード `0`）
3. **敵対的・セキュリティ・回帰テスト**:
   - コマンド: `node tests/adversarial_tests.js`
   - 実測結果: `QA Adversarial Suite Finished: PASS=25, FAIL/ISSUES=0`（終了コード `0`）
