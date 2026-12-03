# ソフトウェア監査・最終レビュー報告書

> **監査対象**: モバイル画面拡大対応（ブラウザ標準ピンチズーム有効化・iOS 自動ズーム抑止・動的ビューポート高さ整合）  
> **対象設計書**: [ARCHITECTURE_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/architecture/ARCHITECTURE_MOBILE_ZOOM.md)  
> **対象実装計画**: [IMPLEMENTATION_PLAN_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/plans/IMPLEMENTATION_PLAN_MOBILE_ZOOM.md)  
> **実装報告書**: [IMPLEMENTATION_REPORT_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/reports/IMPLEMENTATION_REPORT_MOBILE_ZOOM.md)  
> **QA 検証レポート**: [QA_REPORT_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/reports/QA_REPORT_MOBILE_ZOOM.md)  
> **監査対象ソース**: [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html), [js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js), [tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js), [tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js)

---

## 1. 総合リリース推奨判定
- **判定結果**: **条件付き承認**
- **判定理由サマリー**:
  - 上流決定事項（ゲート 1 承認: 案A 採用・モバイル入力欄 16px 化・`md:` ブレークポイント維持、および ADR-10〜ADR-12）と実装計画書（`TASK-001`〜`TASK-003`）に対して、実装コードが逸脱なく完全準拠していることを確認した。
  - QA で検出された 3 件の不具合（`[BUG-001]`、`[BUG-002]`、`[BUG-003]`）はすべてコードおよび自動テスト上で適切に解消されており、QA による再検証（「合格（QA クリア）」）も完了している。
  - 監査担当者による独立検証として、`git diff` による変更範囲確認（`index.html`, `tests/run_tests.js`, `tests/adversarial_tests.js` のみに限定され `js/*.js` の無変更を確認）、全 10 件の `.js` ファイルに対する `node -c` 構文チェック（終了コード `0`）、[tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js)（全 42 件中 42 件合格、0 件失敗、終了コード `0`）、および [tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js)（`PASS=25, FAIL/ISSUES=0`、終了コード `0`）を確認した。
  - ただし、Node.js CLI 環境の制約上、**実機（iOS Safari / Android Chrome）でのピンチイン／ピンチアウト・パン操作、入力フォーカス時の自動ズーム抑止、`<iframe>` 内スクロールと親ビューポートのタッチ境界、仮想キーボード／動的アドレスバー展開時の低画面高実描画、ならびにブラウザ DevTools での Tailwind Play CDN 適用後の計算済みスタイル確認は未検証**であるため、公開・本番展開前に実装計画書 Section 4.4 の実機・実ブラウザ手動確認チェックリストを完了することを条件として承認する。

---

## 2. 準拠性監査
- **要件定義・受け入れ基準への準拠状況**: **準拠（コード・静的/自動検証範囲で完全準拠、実機動作は最終確認条件）**
  - **AC-1（viewport ズーム制限の解除）**: [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L5) の `<meta name="viewport">` が `content="width=device-width, initial-scale=1.0"` に更新され、`maximum-scale=1.0` および `user-scalable=no` が完全に撤去されていることを確認した。また、全 HTML / JS 内に `touch-action: none`、`touch-none`、`gesturestart`、`touchstart`/`touchmove` の `preventDefault()` 等の拡大阻害要因が存在しないことを `ADV-MOB-001` および `rg` 検索で確認した。
  - **AC-2（アプリ全体およびプレビュー画面の拡大閲覧）**: ゲート 1（Q-1）の案A 採用に従い、ファイル一覧・プレビュー（`#previewFrame`）・統合フォルダ選択モーダル（`#manualFolderModal`）・GCP 設定モーダル（`#settingsModal`）のすべてでブラウザ標準のビジュアルビューポート拡大を阻害しない構成となっている。案B スコープの不要な UI 追加は行われていない。
  - **AC-3（iOS 自動ズーム抑止）**: [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L167-L583) に存在する全 7 つの `<input>` 要素（`#searchInput`, `#folderSearchInput`, `#folderIdInput`, `#configClientId`, `#configApiKey`, `#configAppId`, `#configDefaultFolderId`）に `text-base` が適用され、かつブレークポイントが [js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L207), [L1848](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L1848) の 768px 境界と一致する `md:`（`md:text-sm` または `md:text-xs`）へ統一されている。ほかに `<textarea>` / `<select>` / `contenteditable` 要素が存在しないことも確認済み。
  - **AC-4（既存レイアウト・モバイル画面切替・動的高さ整合性）**:
    - [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L33-L40), [L78](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L78), [L157](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L157), [L335](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L335), [L509](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L509) で `.app-viewport-height`（`100vh` → `100dvh`）と `.modal-max-height`（`90vh` → `90dvh`）が適用され、`<body>` の `min-h-0` ラッパーも整備されている。
    - `[BUG-001]`・`[BUG-002]` 対応として、`@media (max-height: 540px)` 時の `#manualFolderModal` 外枠スクロール＋一覧 `min-height: 120px` 確保および `#authOverlay` の縦スクロール＋`my-auto` 中央寄せ両立が実装されている。
    - 幅 768px 境界のリサイズ／画面切替制御（[js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L205-L222), [L1846-L1860](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L1846-L1860)）は無変更で維持されている。
  - **AC-5（セキュリティ・既存機能・自動テスト合格）**: `<iframe id="previewFrame">` の `sandbox="allow-scripts allow-forms allow-same-origin"`（[index.html#L261-L265](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L261-L265)）および `setPreviewContent()` の生 HTML 非改変（[js/app.js#L327-L331](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L327-L331)）が維持され、`tests/run_tests.js`（42/42）および `tests/adversarial_tests.js`（25/25）が全件合格している。

- **システムアーキテクチャへの準拠状況**: **準拠**
  - **ADR-10（案A 採用）**: `viewport` 制限解除＋モバイル操作性補強に限定され、案B・案C の要素を混入していない。
  - **ADR-11（iOS 自動ズーム抑止とビューポート高さ整合）**: モバイル入力欄 16px 以上（`text-base`）と `md:` 以上現行サイズ維持、および `vh`/`dvh` フォールバックが設計通りに実装されている。
  - **ADR-12（`srcdoc` 非改変と `iframe` サンドボックス境界維持）**: `js/drive-api.js` や `setPreviewContent()` に変更はなく、生 HTML 文字列を一切加工しない設計が維持されている。

- **実装計画書への準拠状況**: **準拠**
  - `TASK-001`〜`TASK-003` で指定された変更対象ファイル（[index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html), [tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js), [tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js)）のみが変更されており、`js/*.js` や `config.js` への計画外変更はない。
  - `#folderSearchSubmitBtn` の `self-stretch` 付与、`.touch-scroll` の `#folderManualPanel` および `#settingsModal` ダイアログ枠への追加、`<style>` 内の宣言記述順（`vh` → `dvh`）も計画通りである。

---

## 3. 品質・技術的負債監査
- **コード品質 / 保守性 / シンプルさ**: **良好**
  - **CSS 詳細度および Tailwind Play CDN とのカスケード整合性**: [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L7) の Tailwind Play CDN が `<head>` 末尾に生成する `<style>` に上書きされないよう、`<body>` から `h-screen` を除去して `.app-viewport-height` へ、両モーダル枠から `max-h-[90vh]` を除去して `.modal-max-height` へ、そして `#manualFolderModal` ダイアログ枠・`#folderBrowserPanel`・`#folderManualPanel`・`.folder-modal-list-scroll` から競合する `overflow-hidden` / `flex-1` / `min-h-0` を除去して `<style>` 内の専用クラス群（`.folder-modal-*`）へ一元化した設計は極めて妥当である。
  - `@media (max-height: 540px)` のルール群も通常ルールより後置かつ同一詳細度 `(0,1,0)` で定義されており、低画面高時に確実に上書きされる。
  - 変更対象ファイルに構文エラー、LaTeX パイプ誤記（`\vert`, `\mid`）、`TODO`、省略コメントは一切含まれていない。

- **結合度と凝集度**: **良好**
  - 案A 採用によりプレゼンテーション（HTML/CSS）層の改修のみで完結しており、[js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js) 等 JS ロジックとの不要な結合を生んでいない。
  - [js/app.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L463-L470), [L569-L571](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L569-L571) が依存する `hidden` クラスの着脱（専用 CSS クラスは `display` を上書きしない）および `#folderBrowserList.parentElement.scrollTop = 0`（`.folder-modal-list-scroll` が引き続き直近の `overflow-y-auto` スクロール親）との契約も完全に保たれている。

- **エラーハンドリング・セキュリティ**: **良好**
  - `<iframe id="previewFrame" class="w-full h-full border-0" sandbox="allow-scripts allow-forms allow-same-origin">`（[index.html#L261-L265](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L261-L265)）が維持され、`DomUiAdapter.setPreviewContent()`（[js/app.js#L327-L331](file:///home/antigravity/nankojin-ops/HttpViewer-app/js/app.js#L327-L331)）の生 HTML 代入にも変更がない。
  - 既存の `escapeHtml`、`sanitizeFolderId`、`sanitizeSearchQuery`、`js/auth.js` 内のトークンメモリ隔離保持への回帰は一切ない。

- **テスト網羅性・適切性**: **良好（独立検証済み）**
  - 監査担当者による独立実行結果は以下の通り：
    - **全 `.js` ファイル構文チェック（`node -c`）**: 全 10 ファイルエラー 0 件（終了コード `0`）
    - **単体・結合・静的整合性テスト（`node tests/run_tests.js`）**: 全 **42 件中 42 件合格, 0 件失敗**（終了コード `0`）
    - **敵対的・セキュリティ・回帰テスト（`node tests/adversarial_tests.js`）**: **PASS=25, FAIL/ISSUES=0**（終了コード `0`）
  - `[BUG-003]` 対応として導入された [tests/run_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/run_tests.js#L281-L480) のコメント除去・CSS プロパティ単位解析・`@media (max-height: 540px)` ブロック抽出・`<div>` ネストスタック解析、ならびに [tests/adversarial_tests.js](file:///home/antigravity/nankojin-ops/HttpViewer-app/tests/adversarial_tests.js#L1127-L1337) の `stripHtmlAndStyleComments` / `stripJsComments` および `ADV-MOB-001`〜`ADV-MOB-003` は、抜け穴や偽陽性リスクを抑えた堅牢な静的回帰検証として適切に機能している。

- **長期的運用リスク・技術的負債**: **低（許容範囲・実機/実ブラウザ確認が必要）**
  - 新規外部ライブラリ依存・ビルド工程の追加はなく、GitHub Pages の完全静的 SPA 構成および既存 8 本の `<script>` 読み込み順序を維持している。
  - すべてのカスタムスタイルは `<head>` 内 `<style>` ブロックの 64 行以内に集約されており、将来的なメンテナンス負荷も低い。

---

## 4. 指摘事項一覧 (区分別)

### [欠陥 / Defect]
- **該当なし**（QA で検出された `[BUG-001]`〜`[BUG-003]` はすべて適切に修正・回帰テスト追加・再検証済みであり、監査時点の実装コードおよびテストコードにリリースを阻害する新規の欠陥は確認されなかった）。

### [リスク / Risk]
1. **実機（iOS Safari / Android Chrome）および実ブラウザ DevTools での動作未検証リスク（リリース前確認条件）**
   - **指摘内容**: 本リポジトリの自動テスト環境は Node.js CLI のみであり、実ブラウザのレンダリングエンジン・Tailwind Play CDN の動的 CSS 注入・OS のタッチジェスチャーや自動ズーム挙動を直接実行検証できていない。
   - **証拠**: [IMPLEMENTATION_REPORT_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/reports/IMPLEMENTATION_REPORT_MOBILE_ZOOM.md#L46-L47)、[QA_REPORT_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/reports/QA_REPORT_MOBILE_ZOOM.md#L28-L30), [L101-L105](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/reports/QA_REPORT_MOBILE_ZOOM.md#L101-L105)。
   - **影響**:
     - iOS Safari 上での `<iframe id="previewFrame">` 内の 1 本指スクロールと親ビジュアルビューポートによる 2 本指ピンチ拡大・パン移動の操作感や復帰性（`#previewHeader` への戻りやすさ）は実機確認までは推論に留まる。
     - 仮想キーボード展開時（`max-height: 540px` 発火時）の `#manualFolderModal`・`#settingsModal`・`#authOverlay` の実際のスクロール挙動と、幅 320px〜375px / 767px / 768px 境界での Tailwind Play CDN 適用後の計算済み `font-size`・高さ整合に微細な表示差異が生じる可能性がある。
   - **対応方針**: 本番反映（またはリリース確定）前に、実装計画書 [IMPLEMENTATION_PLAN_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/plans/IMPLEMENTATION_PLAN_MOBILE_ZOOM.md#L156-L171) Section 4.4 の実機・ブラウザ手動確認チェックリスト（iOS Safari 実機、Android Chrome 実機、ブラウザ DevTools 幅 320px / 375px / 767px / 768px / 1280px）を実施し、AC-1〜AC-4 の実挙動を確認すること。

2. **上流決定に基づく既知の UX トレードオフ（仕様上の許容リスク）**
   - **指摘内容**:
     1. 横幅 768px 以上となる大型スマートフォン横向き等では `md:` 境界（PC 2 ペイン表示）と連動して入力欄が `14px` / `12px` へ切り替わるため、iOS Safari でのフォーカス時自動ズームが発生しうる。
     2. 案A 採用により、プレビュー拡大中は `#previewHeader`（「一覧」ボタン等）も画面外へ移動するためピンチアウトまたはパン復帰が必要であり、PC 向け固定幅 HTML を 1.0x 未満へ縮小俯瞰する機能は持たない。
   - **証拠**: [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L171), [L403](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L403), [L457](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L457), [L536-L582](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L536-L582)、[ARCHITECTURE_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/architecture/ARCHITECTURE_MOBILE_ZOOM.md#L228-L235)、[IMPLEMENTATION_PLAN_MOBILE_ZOOM.md](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/plans/IMPLEMENTATION_PLAN_MOBILE_ZOOM.md#L43-L45)。
   - **影響**: ゲート 1（Q-1 案A・Q-2 `md:` 維持）および ADR-10 / ADR-11 の決定範囲内の挙動であり不具合ではないが、ユーザーから「横向き大画面スマホでの入力自動ズーム抑止」や「縮小俯瞰／ヘッダー固定ズーム UI（案B）」の追加要望が上がった場合は次期フェーズで拡張検討が必要になる。

### [改善提案 / Suggestion]
1. **`#folderManualPanel` の `overflow-y` 指定の一元化（CSS 意図の明確化）**
   - **指摘内容**: [index.html](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L449) の `#folderManualPanel` には `overflow-y-auto` クラスが残っているため、Tailwind Play CDN が生成する後出しの `.overflow-y-auto`（詳細度 `(0,1,0)`）により、`<style>` 内の `@media (max-height: 540px)` に記述された `.folder-modal-manual-panel { overflow: visible; }`（[index.html#L63-L68](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L63-L68)）の `overflow-y` が実質上書きされる。
   - **証拠**: [index.html#L63-L68](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L63-L68), [index.html#L449](file:///home/antigravity/nankojin-ops/HttpViewer-app/index.html#L449)、および [QA_REPORT_MOBILE_ZOOM.md#L73](file:///home/antigravity/nankojin-ops/HttpViewer-app/docs/reports/QA_REPORT_MOBILE_ZOOM.md#L73)。
   - **影響**: 低画面高時は `flex: 0 0 auto; min-height: auto;` かつ高さ上限がないため要素はコンテンツ自然高まで伸長し、二重スクロールや見切れ等の実害は一切発生しない。将来的にスタイルの意図をコード上で完全に一致させたい場合は、通常時の `overflow-y: auto` も `.folder-modal-manual-panel` 側へ集約し HTML から `overflow-y-auto` を外すことで CSS と実効スタイルを一致させることができる（リリース阻害要因ではない）。

### [アーキテクチャ上の懸念事項 / Architectural Concern]
- **該当なし**（ADR-10〜ADR-12 およびゲート 1・ゲート 2 承認事項との整合性に破綻は認められない）。

---

## 5. 推奨される差し戻し先 (差し戻し判定の場合)
- 判定が「**条件付き承認**」のため、差し戻しは不要。上記リスク #1（実装計画書 Section 4.4 に基づく実機 iOS Safari / Android Chrome およびブラウザ DevTools レスポンシブ表示での最終動作確認）をリリース前確認チェックリストとして実施した上でリリースすることを推奨する。
