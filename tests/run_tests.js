/**
 * 単体・結合テストスイート（GitHub Pages / Drive API v3 / GIS 構成）
 * TASK-001 〜 TASK-007 および BUG-GP-001 〜 BUG-GP-010 リグレッション検証を含む
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT_DIR = path.resolve(__dirname, '..');

let passCount = 0;
let failCount = 0;
const testQueue = [];

function describe(suiteName, fn) {
  testQueue.push({ type: 'suite', name: suiteName });
  fn();
}

function it(desc, fn) {
  testQueue.push({ type: 'test', desc, fn });
}

/**
 * テスト用インメモリ localStorage モックを生成する
 */
function createMockStorage(options = {}) {
  const map = new Map();
  let throwError = Boolean(options.throwError);
  let throwOnRemove = Boolean(options.throwOnRemove);
  return {
    _map: map,
    setThrowError: (v) => { throwError = Boolean(v); },
    setThrowOnRemove: (v) => { throwOnRemove = Boolean(v); },
    get: (key) => {
      if (throwError) return null;
      return map.has(key) ? map.get(key) : null;
    },
    set: (key, val) => {
      if (throwError) return false;
      map.set(key, String(val));
      return true;
    },
    remove: (key) => {
      if (throwError || throwOnRemove) return false;
      map.delete(key);
      return true;
    },
    getItem: (key) => {
      if (throwError) throw new Error('DOMException: SecurityError');
      return map.has(key) ? map.get(key) : null;
    },
    setItem: (key, val) => {
      if (throwError) throw new Error('DOMException: SecurityError');
      map.set(key, String(val));
    },
    removeItem: (key) => {
      if (throwError || throwOnRemove) throw new Error('DOMException: SecurityError');
      map.delete(key);
    }
  };
}

function createMockResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status: status,
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
  };
}

function createTrackingMockUi(logs) {
  return {
    showErrorToast: (t, m) => logs.toasts.push({ type: 'error', t, m }),
    showSuccessToast: (t, m) => logs.toasts.push({ type: 'success', t, m }),
    showInfoToast: (t, m) => logs.toasts.push({ type: 'info', t, m }),
    hideToast: () => {},
    setStatus: (t) => logs.statuses.push(t),
    switchMobileView: (v) => { logs.mobileViews.push(v); },
    getCurrentMobileView: () => 'list',
    renderFileList: (files, _activeId, _cb, emptyCountText) => {
      logs.renderedFiles = files;
      logs.fileCountHistory.push(
        (!files || files.length === 0) ? (emptyCountText || '0 件のファイル') : (files.length + ' 件のファイル')
      );
    },
    highlightActiveFile: (id) => { logs.highlightedFileIds.push(id); },
    setFolderName: (n) => { logs.folderName = n; },
    setFileCountText: (t) => {
      logs.fileCountText = t;
      logs.fileCountHistory.push(t);
    },
    getSearchQuery: () => '',
    clearSearchInput: () => { logs.searchCleared++; },
    showPreviewLoading: (name) => {
      logs.previewLoadingCount++;
      logs.previewTitles.push(name);
      logs.previewActionsVisible = true;
      logs.emptyStateVisible = false;
    },
    hidePreviewLoading: () => { logs.previewLoadingCount = Math.max(0, logs.previewLoadingCount - 1); },
    restorePreviewHeader: (name) => {
      logs.previewTitles.push(name);
      logs.previewActionsVisible = true;
      logs.emptyStateVisible = false;
    },
    setPreviewContent: (c) => {
      logs.previewHtml = c;
      logs.previewUpdates.push(c);
    },
    resetPreview: () => {
      logs.previewHtml = '';
      logs.previewTitles.push('ファイルが選択されていません');
      logs.previewActionsVisible = false;
      logs.emptyStateVisible = true;
      logs.previewResetCount++;
    },
    clearListArea: () => { logs.renderedFiles = []; },
    renderAuthState: (st) => logs.authStates.push(st.status),
    openManualFolderModal: () => { logs.manualModalOpened++; },
    closeManualFolderModal: () => { logs.manualModalClosed++; },
    getManualFolderInput: () => '',
    openSettingsModal: (cfg) => { logs.settingsModalOpened++; logs.lastSettingsModalCfg = cfg; },
    closeSettingsModal: () => { logs.settingsModalClosed++; },
    showSettingsError: (msg) => { logs.settingsErrors.push(msg); },
    getSettingsFormValues: () => ({ clientId: '', apiKey: '', appId: '', defaultFolderId: '' })
  };
}

function createFreshLogs() {
  return {
    toasts: [],
    statuses: [],
    mobileViews: [],
    authStates: [],
    renderedFiles: null,
    fileCountText: '',
    fileCountHistory: [],
    highlightedFileIds: [],
    previewTitles: [],
    previewUpdates: [],
    previewHtml: '',
    previewLoadingCount: 0,
    previewResetCount: 0,
    previewActionsVisible: false,
    emptyStateVisible: true,
    searchCleared: 0,
    manualModalOpened: 0,
    manualModalClosed: 0,
    settingsModalOpened: 0,
    settingsModalClosed: 0,
    settingsErrors: [],
    lastSettingsModalCfg: null
  };
}

// ====================================================
// 1. 構文・静的資産・DOM ID 整合性・GAS廃止チェック
// ====================================================
describe('1. 構文・静的資産・DOM整合性・GAS廃止チェック', () => {
  const jsFiles = [
    'config.js',
    'js/storage.js',
    'js/folder-resolver.js',
    'js/config.js',
    'js/auth.js',
    'js/drive-api.js',
    'js/picker.js',
    'js/preview-stabilizer.js',
    'js/app.js'
  ];

  it('旧 GAS 関連ファイルおよび重複ファイルが削除されていること', () => {
    const legacyFiles = ['コード.js', 'appsscript.json', '.clasp.json', '.claspignore', 'gitignore.txt'];
    legacyFiles.forEach((file) => {
      assert.strictEqual(
        fs.existsSync(path.join(ROOT_DIR, file)),
        false,
        `${file} が削除されていること`
      );
    });
  });

  it('.nojekyll および config.js がルートに存在し、初期設定が空であること', () => {
    assert.strictEqual(fs.existsSync(path.join(ROOT_DIR, '.nojekyll')), true, '.nojekyll が存在すること');
    const defaultConfig = require(path.join(ROOT_DIR, 'config.js'));
    assert.deepStrictEqual(defaultConfig, {
      clientId: '',
      apiKey: '',
      appId: '',
      defaultFolderId: ''
    });
  });

  it('全 JS ファイルに構文エラー、LaTeX パイプ誤記、TODO/省略が存在しないこと', () => {
    jsFiles.forEach((relPath) => {
      const fullPath = path.join(ROOT_DIR, relPath);
      assert.strictEqual(fs.existsSync(fullPath), true, `${relPath} が存在すること`);
      const content = fs.readFileSync(fullPath, 'utf8');
      assert.doesNotThrow(() => new vm.Script(content, { filename: relPath }), `${relPath} に構文エラーがないこと`);
      assert.strictEqual(content.includes('\\vert'), false, `${relPath} に \\vert が含まれないこと`);
      assert.strictEqual(content.includes('\\mid'), false, `${relPath} に \\mid が含まれないこと`);
      assert.strictEqual(/\/\/\s*TODO/i.test(content), false, `${relPath} に TODO が含まれないこと`);
      assert.strictEqual(/\/\/\s*省略/i.test(content), false, `${relPath} に 省略 が含まれないこと`);
      assert.strictEqual(content.includes('google.script'), false, `${relPath} に google.script が含まれないこと`);
    });
  });

  it('index.html に GAS 遺物・LaTeX誤記がなく、スクリプト読み込み順序が正しいこと', () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    assert.strictEqual(html.includes('google.script'), false, 'google.script が残っていないこと');
    assert.strictEqual(html.includes('<?='), false, 'GAS テンプレートタグ <?= が残っていないこと');
    assert.strictEqual(html.includes('?>'), false, 'GAS テンプレートタグ ?> が残っていないこと');
    assert.strictEqual(html.includes('USER_PROPERTIES'), false, 'USER_PROPERTIES が残っていないこと');
    assert.strictEqual(html.includes('\\vert'), false, 'index.html に \\vert が含まれないこと');
    assert.strictEqual(html.includes('\\mid'), false, 'index.html に \\mid が含まれないこと');
    assert.strictEqual(html.includes('https://accounts.google.com/gsi/client'), true, 'GIS クライアントを読み込むこと');
    assert.strictEqual(html.includes('https://apis.google.com/js/api.js'), true, 'Google API Loader を読み込むこと');
    assert.strictEqual(html.includes('sandbox="allow-scripts allow-forms allow-same-origin"'), true, 'iframe sandbox を維持すること');

    const expectedScripts = [
      'src="config.js"',
      'src="js/storage.js"',
      'src="js/folder-resolver.js"',
      'src="js/config.js"',
      'src="js/auth.js"',
      'src="js/drive-api.js"',
      'src="js/picker.js"',
      'src="js/preview-stabilizer.js"',
      'src="js/app.js"'
    ];
    let lastPos = -1;
    expectedScripts.forEach((tag) => {
      const pos = html.indexOf(tag);
      assert.ok(pos > lastPos, `${tag} が正しい順序で配置されていること`);
      lastPos = pos;
    });
  });

  it('DOM ID 整合性チェック: js/app.js が参照する全 getElementById が index.html に存在すること', () => {
    const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    const appJs = fs.readFileSync(path.join(ROOT_DIR, 'js/app.js'), 'utf8');

    const htmlIds = new Set();
    const idRegex = /\bid=["']([^"']+)["']/g;
    let match;
    while ((match = idRegex.exec(html)) !== null) {
      htmlIds.add(match[1]);
    }

    const appRefIds = new Set();
    const getElRegex = /getElementById\(\s*['"]([^'"]+)['"]\s*\)/g;
    while ((match = getElRegex.exec(appJs)) !== null) {
      appRefIds.add(match[1]);
    }

    assert.ok(appRefIds.size >= 40, 'app.js 内の getElementById 参照数が十分抽出されていること');
    appRefIds.forEach((refId) => {
      assert.strictEqual(
        htmlIds.has(refId),
        true,
        `index.html に id="${refId}" が存在すること`
      );
    });

    const requiredUnifiedModalIds = [
      'manualFolderModal', 'closeModalBtn', 'cancelModalBtn', 'folderIdInput', 'submitFolderBtn',
      'folderModalTabBrowser', 'folderModalTabManual', 'folderBrowserPanel', 'folderManualPanel',
      'folderSpaceMyDriveBtn', 'folderSpaceSharedDrivesBtn', 'folderSpaceSharedWithMeBtn',
      'folderSearchInput', 'clearFolderSearchBtn', 'folderSearchSubmitBtn',
      'folderBreadcrumbs', 'folderBrowserList', 'folderLoadMoreWrap', 'folderLoadMoreBtn',
      'selectCurrentFolderBtn', 'openGooglePickerWrap', 'openGooglePickerBtn'
    ];
    requiredUnifiedModalIds.forEach((reqId) => {
      const occurrences = html.match(new RegExp(`\\bid=["']${reqId}["']`, 'g')) || [];
      assert.strictEqual(occurrences.length, 1, `index.html に id="${reqId}" が一意に1つ存在すること`);
    });
  });

  it('モバイル拡大対応: <meta name="viewport"> でズーム制限が解除されていること', () => {
    const rawHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    const html = rawHtml.replace(/<!--[\s\S]*?-->/g, '');
    const viewportMetaMatch = html.match(/<meta\b[^>]*\bname=["']viewport["'][^>]*>/i);
    assert.ok(viewportMetaMatch, '<meta name="viewport"> タグが存在すること');

    const contentMatch = viewportMetaMatch[0].match(/\bcontent=["']([^"']+)["']/i);
    assert.ok(contentMatch, 'viewport メタタグに content 属性が存在すること');
    const content = contentMatch[1];

    assert.ok(/\bwidth=device-width\b/i.test(content), 'width=device-width を含むこと');
    assert.ok(/\binitial-scale=1\.0\b/i.test(content), 'initial-scale=1.0 を含むこと');
    assert.strictEqual(/\buser-scalable\s*=\s*(no|0|false)\b/i.test(content), false, 'user-scalable=no / 0 / false が含まれないこと');
    assert.strictEqual(/\bmaximum-scale\b/i.test(content), false, 'maximum-scale 制限が含まれないこと');
  });

  it('モバイル拡大対応: 動的ビューポート高さ・低画面高モーダル・認証オーバーレイの整合が適用されていること', () => {
    const rawHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    const html = rawHtml.replace(/<!--[\s\S]*?-->/g, '');
    const styleMatch = html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/i);
    assert.ok(styleMatch, '<style> ブロックが存在すること');
    const styleBody = styleMatch[1].replace(/\/\*[\s\S]*?\*\//g, '');

    function extractCssDeclarations(blockBody, propName) {
      const vals = [];
      const re = new RegExp(`(?:^|;|\\s)${propName}\\s*:\\s*([^;\\}]+)`, 'gi');
      let m;
      while ((m = re.exec(blockBody)) !== null) {
        vals.push(m[1].trim().toLowerCase());
      }
      return vals;
    }

    function extractMediaBlock(css, headerRegex) {
      const m = headerRegex.exec(css);
      if (!m) return null;
      const startIdx = m.index + m[0].length;
      let depth = 1;
      let idx = startIdx;
      while (idx < css.length && depth > 0) {
        if (css[idx] === '{') depth++;
        else if (css[idx] === '}') depth--;
        idx++;
      }
      return css.slice(startIdx, idx - 1);
    }

    const appVhRuleMatch = styleBody.match(/\.app-viewport-height\s*\{([\s\S]*?)\}/);
    assert.ok(appVhRuleMatch, '.app-viewport-height が定義されていること');
    const appHeightVals = extractCssDeclarations(appVhRuleMatch[1], 'height');
    const appVhIdx = appHeightVals.indexOf('100vh');
    const appDvhIdx = appHeightVals.indexOf('100dvh');
    assert.ok(appVhIdx !== -1 && appDvhIdx !== -1 && appVhIdx < appDvhIdx, 'height: 100vh の後に height: 100dvh が定義されていること');

    const modalMaxRuleMatch = styleBody.match(/\.modal-max-height\s*\{([\s\S]*?)\}/);
    assert.ok(modalMaxRuleMatch, '.modal-max-height が定義されていること');
    const modalMaxVals = extractCssDeclarations(modalMaxRuleMatch[1], 'max-height');
    const modalVhIdx = modalMaxVals.indexOf('90vh');
    const modalDvhIdx = modalMaxVals.indexOf('90dvh');
    assert.ok(modalVhIdx !== -1 && modalDvhIdx !== -1 && modalVhIdx < modalDvhIdx, 'max-height: 90vh の後に max-height: 90dvh が定義されていること');

    // 低画面高メディアクエリ（BUG-001）検証
    const lowHeightCss = extractMediaBlock(styleBody, /@media\s*\(\s*max-height\s*:\s*540px\s*\)\s*\{/i);
    assert.ok(lowHeightCss, '@media (max-height: 540px) ルールが定義されていること');
    const lowDialogMatch = lowHeightCss.match(/\.folder-modal-dialog\s*\{([\s\S]*?)\}/);
    assert.ok(lowDialogMatch, '低画面高時に .folder-modal-dialog のスタイルが定義されていること');
    assert.ok(extractCssDeclarations(lowDialogMatch[1], 'overflow-y').includes('auto'), '低画面高時に .folder-modal-dialog が overflow-y: auto になること');
    assert.ok(extractCssDeclarations(lowDialogMatch[1], '-webkit-overflow-scrolling').includes('touch'), '低画面高時に .folder-modal-dialog が -webkit-overflow-scrolling: touch を持つこと');

    const lowPanelMatch = lowHeightCss.match(/\.folder-modal-browser-panel[^{]*\{([\s\S]*?)\}/);
    assert.ok(lowPanelMatch, '低画面高時に .folder-modal-browser-panel のスタイルが定義されていること');
    assert.ok(extractCssDeclarations(lowPanelMatch[1], 'overflow').includes('visible'), '低画面高時に .folder-modal-browser-panel が overflow: visible になること');

    const lowListMatch = lowHeightCss.match(/\.folder-modal-list-scroll\s*\{([\s\S]*?)\}/);
    assert.ok(lowListMatch, '低画面高時に .folder-modal-list-scroll のスタイルが定義されていること');
    const lowListMinH = extractCssDeclarations(lowListMatch[1], 'min-height');
    assert.ok(lowListMinH.some((v) => parseFloat(v) >= 120), '低画面高時に一覧領域の min-height が 120px 以上確保されること');
    const lowListMaxH = extractCssDeclarations(lowListMatch[1], 'max-height');
    assert.ok(lowListMaxH.includes('50vh') && lowListMaxH.includes('50dvh'), '低画面高時に一覧領域の max-height に 50vh / 50dvh が設定されること');

    // HTML コメント・隣接改行に依存しない構造解析で各要素クラスを検証
    const tagRegex = /<\/?(div|aside|main)\b([^>]*)>/gi;
    const divStack = [];
    const byId = new Map();
    const directFirstChildDivById = new Map();
    let listPaneParentClasses = null;
    let m;
    while ((m = tagRegex.exec(html)) !== null) {
      const fullTag = m[0];
      const tagName = m[1].toLowerCase();
      const attrs = m[2] || '';
      if (fullTag.startsWith('</')) {
        if (tagName === 'div' && divStack.length > 0) divStack.pop();
        continue;
      }
      const idMatch = attrs.match(/\bid=["']([^"']+)["']/i);
      const classMatch = attrs.match(/\bclass=["']([^"']+)["']/i);
      const id = idMatch ? idMatch[1] : null;
      const classes = classMatch ? classMatch[1].trim().split(/\s+/).filter(Boolean) : [];
      if (id) {
        byId.set(id, { classes, parentDiv: divStack[divStack.length - 1] || null });
        if (id === 'listPane') {
          listPaneParentClasses = divStack.length > 0 ? divStack[divStack.length - 1].classes : null;
        }
      }
      if (tagName === 'div') {
        const parent = divStack[divStack.length - 1];
        if (parent && parent.id && !directFirstChildDivById.has(parent.id)) {
          directFirstChildDivById.set(parent.id, classes);
        }
        divStack.push({ id, classes });
      }
    }

    const bodyMatch = html.match(/<body\b[^>]*\bclass=["']([^"']+)["'][^>]*>/i);
    assert.ok(bodyMatch, '<body> に class 属性が存在すること');
    const bodyClasses = bodyMatch[1].trim().split(/\s+/);
    assert.ok(bodyClasses.includes('app-viewport-height'), '<body> が app-viewport-height を持つこと');
    assert.strictEqual(bodyClasses.includes('h-screen'), false, '<body> が h-screen を持たないこと');

    assert.ok(listPaneParentClasses, '#listPane を包含するメインレイアウトラッパーが存在すること');
    assert.ok(listPaneParentClasses.includes('min-h-0'), 'メインレイアウトラッパーが min-h-0 を持つこと');

    const manualModalClasses = directFirstChildDivById.get('manualFolderModal');
    assert.ok(manualModalClasses, '#manualFolderModal のダイアログ枠が存在すること');
    assert.ok(manualModalClasses.includes('modal-max-height'), '#manualFolderModal ダイアログ枠が modal-max-height を持つこと');
    assert.strictEqual(manualModalClasses.includes('max-h-[90vh]'), false, '#manualFolderModal ダイアログ枠が max-h-[90vh] を持たないこと');
    assert.ok(manualModalClasses.includes('folder-modal-dialog'), '#manualFolderModal ダイアログ枠が folder-modal-dialog を持つこと');
    assert.strictEqual(manualModalClasses.includes('overflow-hidden'), false, '#manualFolderModal ダイアログ枠に競合する overflow-hidden がないこと');

    const browserPanelInfo = byId.get('folderBrowserPanel');
    assert.ok(browserPanelInfo, '#folderBrowserPanel が存在すること');
    assert.ok(browserPanelInfo.classes.includes('folder-modal-browser-panel'), '#folderBrowserPanel が folder-modal-browser-panel を持つこと');
    assert.strictEqual(browserPanelInfo.classes.includes('overflow-hidden'), false, '#folderBrowserPanel に競合する overflow-hidden がないこと');

    const folderListInfo = byId.get('folderBrowserList');
    assert.ok(folderListInfo && folderListInfo.parentDiv, '#folderBrowserList の親スクロール枠が存在すること');
    assert.ok(folderListInfo.parentDiv.classes.includes('folder-modal-list-scroll'), '一覧スクロール枠が folder-modal-list-scroll を持つこと');
    assert.ok(folderListInfo.parentDiv.classes.includes('overflow-y-auto'), '一覧スクロール枠が overflow-y-auto を持つこと');
    assert.ok(folderListInfo.parentDiv.classes.includes('touch-scroll'), '一覧スクロール枠が touch-scroll を持つこと');

    const settingsModalClasses = directFirstChildDivById.get('settingsModal');
    assert.ok(settingsModalClasses, '#settingsModal のダイアログ枠が存在すること');
    assert.ok(settingsModalClasses.includes('modal-max-height'), '#settingsModal ダイアログ枠が modal-max-height を持つこと');
    assert.strictEqual(settingsModalClasses.includes('max-h-[90vh]'), false, '#settingsModal ダイアログ枠が max-h-[90vh] を持たないこと');
    assert.ok(settingsModalClasses.includes('touch-scroll'), '#settingsModal ダイアログ枠が touch-scroll を持つこと');

    const folderManualInfo = byId.get('folderManualPanel');
    assert.ok(folderManualInfo, '#folderManualPanel が存在すること');
    assert.ok(folderManualInfo.classes.includes('folder-modal-manual-panel'), '#folderManualPanel が folder-modal-manual-panel を持つこと');
    assert.ok(folderManualInfo.classes.includes('touch-scroll'), '#folderManualPanel が touch-scroll を持つこと');

    // BUG-002: #authOverlay 縦スクロール対応検証
    const authOverlayInfo = byId.get('authOverlay');
    const authOverlayCardClasses = directFirstChildDivById.get('authOverlay');
    assert.ok(authOverlayInfo && authOverlayCardClasses, '#authOverlay と案内カードが存在すること');
    assert.ok(authOverlayInfo.classes.includes('overflow-y-auto'), '#authOverlay が overflow-y-auto を持つこと');
    assert.ok(authOverlayInfo.classes.includes('touch-scroll'), '#authOverlay が touch-scroll を持つこと');
    assert.strictEqual(authOverlayInfo.classes.includes('items-center'), false, '#authOverlay が items-center（上端クリップ原因）を持たないこと');
    assert.ok(authOverlayCardClasses.includes('my-auto'), '#authOverlay 内側カードが my-auto を持つこと');

    const submitBtnMatch = html.match(/<button\b[^>]*\bid=["']folderSearchSubmitBtn["'][^>]*>/);
    assert.ok(submitBtnMatch, '#folderSearchSubmitBtn が存在すること');
    const submitBtnClasses = submitBtnMatch[0].match(/\bclass=["']([^"']+)["']/)[1].trim().split(/\s+/);
    assert.ok(submitBtnClasses.includes('self-stretch'), '#folderSearchSubmitBtn が self-stretch を持つこと');
  });

  it('モバイル拡大対応: 全7テキスト入力欄がモバイル 16px (text-base) + md: ブレークポイントを持つこと', () => {
    const rawHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    const html = rawHtml.replace(/<!--[\s\S]*?-->/g, '');
    const inputTags = html.match(/<input\b[^>]*>/gi) || [];
    const inputMap = new Map();
    inputTags.forEach((tag) => {
      const idMatch = tag.match(/\bid=["']([^"']+)["']/i);
      const classMatch = tag.match(/\bclass=["']([^"']+)["']/i);
      if (idMatch && classMatch) {
        inputMap.set(idMatch[1], classMatch[1].trim().split(/\s+/));
      }
    });

    assert.strictEqual(inputTags.length, 7, 'index.html 内の input 要素が7件であること');

    ['searchInput', 'folderSearchInput', 'folderIdInput'].forEach((id) => {
      const classes = inputMap.get(id);
      assert.ok(classes, `#${id} が存在すること`);
      assert.ok(classes.includes('text-base'), `#${id} が text-base を持つこと`);
      assert.ok(classes.includes('md:text-sm'), `#${id} が md:text-sm を持つこと`);
      assert.strictEqual(classes.includes('sm:text-sm'), false, `#${id} が sm:text-sm を持たないこと`);
      assert.strictEqual(classes.includes('text-xs'), false, `#${id} が text-xs を持たないこと`);
      assert.strictEqual(classes.includes('text-sm'), false, `#${id} が素の text-sm を持たないこと`);
    });

    ['configClientId', 'configApiKey', 'configAppId', 'configDefaultFolderId'].forEach((id) => {
      const classes = inputMap.get(id);
      assert.ok(classes, `#${id} が存在すること`);
      assert.ok(classes.includes('text-base'), `#${id} が text-base を持つこと`);
      assert.ok(classes.includes('md:text-xs'), `#${id} が md:text-xs を持つこと`);
      assert.strictEqual(classes.includes('text-xs'), false, `#${id} が素の text-xs を持たないこと`);
    });
  });

  it('プレビュー外枠安定化: .preview-frame-stabilized CSS 定義と #previewFrame クラス非競合が正しいこと', () => {
    const rawHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
    const html = rawHtml.replace(/<!--[\s\S]*?-->/g, '');
    const styleMatch = html.match(/<style\b[^>]*>([\s\S]*?)<\/style>/i);
    assert.ok(styleMatch, '<style> ブロックが存在すること');
    const styleBody = styleMatch[1].replace(/\/\*[\s\S]*?\*\//g, '');

    const ruleMatch = styleBody.match(/\.preview-frame-stabilized\s*\{([\s\S]*?)\}/);
    assert.ok(ruleMatch, '.preview-frame-stabilized ルールが定義されていること');
    const decls = ruleMatch[1];
    assert.ok(/\bdisplay\s*:\s*block\b/i.test(decls), 'display: block を持つこと');
    assert.ok(/\bwidth\s*:\s*1px\b/i.test(decls), 'width: 1px を持つこと');
    assert.ok(/\bmin-width\s*:\s*100%(?=[;\s\}]|$)/i.test(decls), 'min-width: 100% を持つこと');
    assert.ok(/\bmax-width\s*:\s*100%(?=[;\s\}]|$)/i.test(decls), 'max-width: 100% を持つこと');
    assert.ok(/\bheight\s*:\s*100%(?=[;\s\}]|$)/i.test(decls), 'height: 100% を持つこと');
    assert.ok(/\bborder\s*:\s*0\b/i.test(decls), 'border: 0 を持つこと');

    const iframeMatch = html.match(/<iframe\b[^>]*\bid=["']previewFrame["'][^>]*>/i);
    assert.ok(iframeMatch, '#previewFrame が存在すること');
    const classMatch = iframeMatch[0].match(/\bclass=["']([^"']+)["']/i);
    assert.ok(classMatch, '#previewFrame に class 属性が存在すること');
    const classes = classMatch[1].trim().split(/\s+/).filter(Boolean);
    assert.ok(classes.includes('preview-frame-stabilized'), 'preview-frame-stabilized クラスを持つこと');
    assert.ok(classes.includes('border-0'), 'border-0 クラスを維持すること');
    assert.strictEqual(classes.includes('w-full'), false, 'Tailwind 競合回避のため w-full を含まないこと');
    assert.strictEqual(classes.includes('h-full'), false, 'Tailwind 競合回避のため h-full を含まないこと');
    assert.ok(/\bsandbox=["']allow-scripts allow-forms allow-same-origin["']/.test(iframeMatch[0]), 'sandbox 属性が不変であること');
  });
});

// ====================================================
// 2. SafeStorage 単体テスト (js/storage.js)
// ====================================================
describe('2. SafeStorage 単体テスト (js/storage.js)', () => {
  const { STORAGE_KEYS, SafeStorage } = require(path.join(ROOT_DIR, 'js/storage.js'));

  it('STORAGE_KEYS 定数が仕様通りに定義されていること', () => {
    assert.strictEqual(STORAGE_KEYS.LAST_FOLDER_ID, 'html_viewer_last_folder_id');
    assert.strictEqual(STORAGE_KEYS.APP_CONFIG, 'html_viewer_app_config');
  });

  it('通常環境で get / set / remove が正常に動作すること', () => {
    const mockStorage = createMockStorage();
    const prevWindow = global.window;
    global.window = { localStorage: mockStorage };
    try {
      assert.strictEqual(SafeStorage.get('k1'), null);
      assert.strictEqual(SafeStorage.set('k1', 'v1'), true);
      assert.strictEqual(SafeStorage.get('k1'), 'v1');
      assert.strictEqual(SafeStorage.remove('k1'), true);
      assert.strictEqual(SafeStorage.get('k1'), null);
    } finally {
      global.window = prevWindow;
    }
  });

  it('SecurityError 例外スロー時・localStorage 未定義時でも安全に null / false を返すこと', () => {
    const prevWindow = global.window;
    const throwingStorage = createMockStorage({ throwError: true });
    global.window = { localStorage: throwingStorage };
    try {
      assert.strictEqual(SafeStorage.get('k1'), null);
      assert.strictEqual(SafeStorage.set('k1', 'v1'), false);
      assert.strictEqual(SafeStorage.remove('k1'), false);

      global.window = {};
      assert.strictEqual(SafeStorage.get('k1'), null);
      assert.strictEqual(SafeStorage.set('k1', 'v1'), false);
      assert.strictEqual(SafeStorage.remove('k1'), false);
    } finally {
      global.window = prevWindow;
    }
  });
});

// ====================================================
// 3. FolderResolver 単体テスト (js/folder-resolver.js)
// ====================================================
describe('3. FolderResolver 単体テスト (js/folder-resolver.js)', () => {
  const FolderResolver = require(path.join(ROOT_DIR, 'js/folder-resolver.js'));

  it('sanitizeFolderId: 通常ID・folders/URL・drive/u/0/folders/URL・open?id=URL を抽出できること', () => {
    assert.strictEqual(FolderResolver.sanitizeFolderId('  1234567890abcdef_XYZ-abc  '), '1234567890abcdef_XYZ-abc');
    assert.strictEqual(
      FolderResolver.sanitizeFolderId('https://drive.google.com/drive/folders/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs7?usp=sharing'),
      '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs7'
    );
    assert.strictEqual(
      FolderResolver.sanitizeFolderId('https://drive.google.com/drive/u/0/folders/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs7'),
      '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs7'
    );
    assert.strictEqual(
      FolderResolver.sanitizeFolderId('https://drive.google.com/open?id=1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs7'),
      '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs7'
    );
  });

  it('sanitizeFolderId: 空文字・不正文字・256文字超を拒否すること', () => {
    assert.throws(() => FolderResolver.sanitizeFolderId(''), /フォルダIDが指定されていません/);
    assert.throws(() => FolderResolver.sanitizeFolderId('   '), /フォルダIDが指定されていません/);
    assert.throws(() => FolderResolver.sanitizeFolderId('invalid id!@#'), /無効なフォルダID形式です/);
    assert.throws(() => FolderResolver.sanitizeFolderId('a'.repeat(257)), /長すぎます/);
  });

  it('getClientUrlFolderId: folderId / f パラメータを抽出し、不正値は空文字にすること', () => {
    assert.strictEqual(FolderResolver.getClientUrlFolderId('?folderId=url_fid_111'), 'url_fid_111');
    assert.strictEqual(FolderResolver.getClientUrlFolderId('?f=url_fid_222'), 'url_fid_222');
    assert.strictEqual(FolderResolver.getClientUrlFolderId(''), '');
    assert.strictEqual(FolderResolver.getClientUrlFolderId("?folderId=';alert(1);//"), '');
  });

  it('resolveInitialFolderId: 3層優先順位 (URL > LOCAL_STORAGE > DEFAULT > NONE) を解決すること', () => {
    const r1 = FolderResolver.resolveInitialFolderId({
      urlParam: 'id_url',
      localStore: 'id_local',
      defaultProp: 'id_default'
    });
    assert.deepStrictEqual(r1, { folderId: 'id_url', source: 'URL' });

    const r2 = FolderResolver.resolveInitialFolderId({
      urlParam: '',
      localStore: 'id_local',
      defaultProp: 'id_default'
    });
    assert.deepStrictEqual(r2, { folderId: 'id_local', source: 'LOCAL_STORAGE' });

    const r3 = FolderResolver.resolveInitialFolderId({
      urlParam: '',
      localStore: null,
      defaultProp: 'id_default'
    });
    assert.deepStrictEqual(r3, { folderId: 'id_default', source: 'DEFAULT' });

    const r4 = FolderResolver.resolveInitialFolderId({
      urlParam: '',
      localStore: '',
      defaultProp: ''
    });
    assert.deepStrictEqual(r4, { folderId: '', source: 'NONE' });
  });
});

// ====================================================
// 4. AppConfigProvider 単体テスト (js/config.js)
// ====================================================
describe('4. AppConfigProvider 単体テスト (js/config.js)', () => {
  const { STORAGE_KEYS } = require(path.join(ROOT_DIR, 'js/storage.js'));
  const AppConfigProvider = require(path.join(ROOT_DIR, 'js/config.js'));

  it('ハイブリッド解決: localStorage > config.js > 空文字で解決し出典情報を返すこと', () => {
    const store = createMockStorage();
    store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({
      clientId: 'local-client-id',
      apiKey: ''
    }));
    const defaults = {
      clientId: 'default-client-id',
      apiKey: 'default-api-key',
      appId: '123456',
      defaultFolderId: ''
    };

    const resolved = AppConfigProvider.loadConfig(defaults, store);
    assert.strictEqual(resolved.clientId, 'local-client-id');
    assert.strictEqual(resolved.apiKey, 'default-api-key');
    assert.strictEqual(resolved.appId, '123456');
    assert.strictEqual(resolved.defaultFolderId, '');
    assert.strictEqual(resolved.sources.clientId, 'LOCAL_STORAGE');
    assert.strictEqual(resolved.sources.apiKey, 'CONFIG_FILE');
    assert.strictEqual(resolved.sources.appId, 'CONFIG_FILE');
    assert.strictEqual(resolved.sources.defaultFolderId, 'NONE');
    assert.strictEqual(resolved.hasLocalOverrides, true);
    assert.strictEqual(resolved.isAuthConfigured, true);
    assert.strictEqual(resolved.isPickerConfigured, true);
  });

  it('破損 JSON が保存されていてもクラッシュせずデフォルトにフォールバックすること', () => {
    const store = createMockStorage();
    store.set(STORAGE_KEYS.APP_CONFIG, '{invalid-json!!!');
    const resolved = AppConfigProvider.loadConfig({ clientId: 'cfg-id' }, store);
    assert.strictEqual(resolved.clientId, 'cfg-id');
    assert.strictEqual(resolved.sources.clientId, 'CONFIG_FILE');
    assert.strictEqual(resolved.hasLocalOverrides, false);
  });

  it('BUG-GP-009: clientId 空保存の拒否・差分オーバーライド保存・clearConfigOverrides の動作', () => {
    const store = createMockStorage();
    const defaults = {
      clientId: 'cfg-cid',
      apiKey: 'cfg-key',
      appId: '111222',
      defaultFolderId: ''
    };

    // clientId 空はエラーになること
    const emptyCidRes = AppConfigProvider.saveConfigOverrides({
      clientId: '   ',
      apiKey: 'cfg-key'
    }, store, defaults);
    assert.strictEqual(emptyCidRes.success, false);
    assert.ok(emptyCidRes.error.includes('OAuth Client ID'));

    // 不正 defaultFolderId / 非数値 appId は拒否されること
    const badFolderRes = AppConfigProvider.saveConfigOverrides({
      clientId: 'cid',
      defaultFolderId: 'bad folder !@#'
    }, store, defaults);
    assert.strictEqual(badFolderRes.success, false);

    const badAppIdRes = AppConfigProvider.saveConfigOverrides({
      clientId: 'cid',
      appId: 'not-a-number'
    }, store, defaults);
    assert.strictEqual(badAppIdRes.success, false);

    // defaultFolderId のみ変更した場合、defaults と同値の clientId/apiKey/appId は localStorage へコピーされないこと
    const diffRes = AppConfigProvider.saveConfigOverrides({
      clientId: 'cfg-cid',
      apiKey: 'cfg-key',
      appId: '111222',
      defaultFolderId: 'https://drive.google.com/drive/folders/1AbcDefGhi_123'
    }, store, defaults);
    assert.strictEqual(diffRes.success, true);
    assert.strictEqual(diffRes.config.defaultFolderId, '1AbcDefGhi_123');
    assert.strictEqual(diffRes.config.sources.clientId, 'CONFIG_FILE');
    assert.strictEqual(diffRes.config.sources.apiKey, 'CONFIG_FILE');
    assert.strictEqual(diffRes.config.sources.appId, 'CONFIG_FILE');
    assert.strictEqual(diffRes.config.sources.defaultFolderId, 'LOCAL_STORAGE');

    const storedObj = JSON.parse(store.get(STORAGE_KEYS.APP_CONFIG));
    assert.deepStrictEqual(storedObj, { defaultFolderId: '1AbcDefGhi_123' });

    // すべて既定値と一致して保存した場合は localStorage キー自体が削除されること
    const revertToDefaultRes = AppConfigProvider.saveConfigOverrides({
      clientId: 'cfg-cid',
      apiKey: 'cfg-key',
      appId: '111222',
      defaultFolderId: ''
    }, store, defaults);
    assert.strictEqual(revertToDefaultRes.success, true);
    assert.strictEqual(store.get(STORAGE_KEYS.APP_CONFIG), null);

    // リセット動作
    AppConfigProvider.saveConfigOverrides({ clientId: 'custom-cid' }, store, defaults);
    assert.strictEqual(AppConfigProvider.clearConfigOverrides(store), true);
    const afterReset = AppConfigProvider.loadConfig({}, store);
    assert.strictEqual(afterReset.clientId, '');
    assert.strictEqual(afterReset.hasLocalOverrides, false);
  });
});

// ====================================================
// 5. AuthService 単体テスト (js/auth.js)
// ====================================================
describe('5. AuthService 単体テスト (js/auth.js)', () => {
  const { DEFAULT_SCOPE, createAuthService } = require(path.join(ROOT_DIR, 'js/auth.js'));

  it('clientId 未設定時は UNCONFIGURED、設定済み未ログイン時は SIGNED_OUT になること', () => {
    const states = [];
    const auth = createAuthService();
    auth.init('', (s) => states.push(s));
    assert.strictEqual(auth.getState().status, 'UNCONFIGURED');

    auth.init('my-client-id', (s) => states.push(s));
    assert.strictEqual(auth.getState().status, 'SIGNED_OUT');
    assert.strictEqual(auth.getValidToken(), null);
  });

  it('signIn 成功でトークンを取得し、drive.readonly スコープのみを要求すること', async () => {
    let capturedInitConfig = null;
    const mockOAuth2 = {
      initTokenClient: (cfg) => {
        capturedInitConfig = cfg;
        return {
          requestAccessToken: () => {
            cfg.callback({ access_token: 'tok-abc-123', expires_in: 3600 });
          }
        };
      },
      revoke: (_tok, cb) => { if (cb) cb(); }
    };

    const auth = createAuthService({ getGoogleOAuth2: () => mockOAuth2 });
    auth.init('client-123', () => {});
    const token = await auth.signIn('');

    assert.strictEqual(capturedInitConfig.scope, DEFAULT_SCOPE);
    assert.strictEqual(capturedInitConfig.scope, 'https://www.googleapis.com/auth/drive.readonly');
    assert.strictEqual(token, 'tok-abc-123');
    assert.strictEqual(auth.getValidToken(), 'tok-abc-123');
    assert.strictEqual(auth.getState().status, 'AUTHENTICATED');
    assert.strictEqual(auth.getState().isAuthenticated, true);
    assert.strictEqual('accessToken' in auth.getState(), false, 'AuthState に生トークンを含めないこと');
  });

  it('有効期限60秒マージン経過後は getValidToken() が null を返すこと', async () => {
    const mockOAuth2 = {
      initTokenClient: (cfg) => ({
        requestAccessToken: () => {
          cfg.callback({ access_token: 'short-tok', expires_in: 30 });
        }
      })
    };
    const auth = createAuthService({ getGoogleOAuth2: () => mockOAuth2 });
    auth.init('client-123', () => {});
    await auth.signIn();
    assert.strictEqual(auth.getValidToken(), null);
  });

  it('error_callback (popup_closed) 時にデッドロックせず元の状態へ復帰すること', async () => {
    const mockOAuth2 = {
      initTokenClient: (cfg) => ({
        requestAccessToken: () => {
          cfg.error_callback({ type: 'popup_closed' });
        }
      })
    };
    const auth = createAuthService({ getGoogleOAuth2: () => mockOAuth2 });
    auth.init('client-123', () => {});

    await assert.rejects(() => auth.signIn(), /ポップアップが閉じられました/);
    assert.strictEqual(auth.getState().status, 'SIGNED_OUT');
  });

  it('BUG-GP-003: handleUnauthorized は AUTHENTICATED / EXPIRED からのみ遷移し未認証状態は上書きしないこと', async () => {
    const revokedTokens = [];
    const mockOAuth2 = {
      initTokenClient: (cfg) => ({
        requestAccessToken: () => {
          cfg.callback({ access_token: 'tok-xyz', expires_in: 3600 });
        }
      }),
      revoke: (tok, cb) => {
        revokedTokens.push(tok);
        if (cb) cb();
      }
    };

    const auth = createAuthService({ getGoogleOAuth2: () => mockOAuth2 });
    auth.init('', () => {});
    auth.handleUnauthorized();
    assert.strictEqual(auth.getState().status, 'UNCONFIGURED');

    auth.init('client-1', () => {});
    auth.handleUnauthorized();
    assert.strictEqual(auth.getState().status, 'SIGNED_OUT');

    await auth.signIn();
    auth.handleUnauthorized();
    assert.strictEqual(auth.getState().status, 'EXPIRED');
    assert.strictEqual(auth.getValidToken(), null);

    await auth.signIn();
    assert.strictEqual(auth.getState().status, 'AUTHENTICATED');

    auth.reinit('client-2');
    assert.strictEqual(auth.getState().status, 'SIGNED_OUT');
    assert.strictEqual(auth.getValidToken(), null);
    assert.deepStrictEqual(revokedTokens, ['tok-xyz']);

    await auth.signIn();
    await auth.signOut();
    assert.strictEqual(auth.getState().status, 'SIGNED_OUT');
    assert.strictEqual(auth.getValidToken(), null);
    assert.strictEqual(revokedTokens.length, 2);
  });
});

// ====================================================
// 6. DriveApiClient 単体テスト (js/drive-api.js)
// ====================================================
describe('6. DriveApiClient 単体テスト (js/drive-api.js)', () => {
  const DriveApi = require(path.join(ROOT_DIR, 'js/drive-api.js'));

  it('getFolderDetails: 共有ドライブ対応パラメータ・ゴミ箱判定・非フォルダ判定が機能すること', async () => {
    const requestedUrls = [];
    const client = DriveApi.createDriveApiClient({
      getAccessToken: () => 'valid-tok',
      fetchImpl: async (url) => {
        requestedUrls.push(url);
        if (url.includes('/trashed_id')) {
          return createMockResponse(200, {
            id: 'trashed_id',
            name: 'Old',
            mimeType: 'application/vnd.google-apps.folder',
            trashed: true
          });
        }
        if (url.includes('/not_folder_id')) {
          return createMockResponse(200, {
            id: 'not_folder_id',
            name: 'readme.html',
            mimeType: 'text/html',
            trashed: false
          });
        }
        return createMockResponse(200, {
          id: 'folder_ok',
          name: 'Shared Docs',
          mimeType: 'application/vnd.google-apps.folder',
          trashed: false
        });
      }
    });

    const ok = await client.getFolderDetails('folder_ok');
    assert.strictEqual(ok.success, true);
    assert.strictEqual(ok.folder.name, 'Shared Docs');
    assert.ok(requestedUrls[0].includes('supportsAllDrives=true'));
    assert.ok(requestedUrls[0].includes('fields=id,name,mimeType,trashed'));

    const trashed = await client.getFolderDetails('trashed_id');
    assert.strictEqual(trashed.success, false);
    assert.strictEqual(trashed.errorCode, 'TRASHED');

    const notFolder = await client.getFolderDetails('not_folder_id');
    assert.strictEqual(notFolder.success, false);
    assert.strictEqual(notFolder.errorCode, 'NOT_A_FOLDER');
  });

  it('BUG-GP-010: ページング結合・厳密HTMLフィルタ・size数値化・不正日時末尾配置の降順ソート', async () => {
    const requestedUrls = [];
    const client = DriveApi.createDriveApiClient({
      getAccessToken: () => 'valid-tok',
      fetchImpl: async (url) => {
        requestedUrls.push(url);
        if (url.includes('/files/folder_1?')) {
          return createMockResponse(200, {
            id: 'folder_1',
            name: 'Main Folder',
            mimeType: 'application/vnd.google-apps.folder',
            trashed: false
          });
        }
        if (!url.includes('pageToken=page2')) {
          return createMockResponse(200, {
            nextPageToken: 'page2',
            files: [
              { id: 'f_invalid_date', name: 'z_bad_date.html', size: '10', modifiedTime: 'invalid-date', mimeType: 'text/html', trashed: false },
              { id: 'f1', name: 'older.html', size: '1024', modifiedTime: '2026-01-01T10:00:00Z', mimeType: 'text/html', trashed: false },
              { id: 'f_bak', name: 'ignore.html.bak', size: '500', modifiedTime: '2026-05-01T10:00:00Z', mimeType: 'text/plain', trashed: false },
              { id: 'f_dir', name: 'sub.html', size: '0', modifiedTime: '2026-05-01T10:00:00Z', mimeType: 'application/vnd.google-apps.folder', trashed: false }
            ]
          });
        }
        return createMockResponse(200, {
          files: [
            { id: 'f2', name: 'newer.HTM', size: '2048', modifiedTime: '2026-03-01T10:00:00Z', mimeType: 'application/octet-stream', trashed: false },
            { id: 'f_no_date', name: 'no_date.html', size: '5', modifiedTime: '', mimeType: 'text/html', trashed: false }
          ]
        });
      }
    });

    const res = await client.getHtmlFileList('folder_1');
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.data.length, 4);
    assert.strictEqual(res.data[0].id, 'f2', '最新日時が先頭であること');
    assert.strictEqual(res.data[1].id, 'f1', '次の有効日時が2番目であること');
    assert.ok(['f_invalid_date', 'f_no_date'].includes(res.data[2].id), '不正・欠損日時は末尾へ配置されること');
    assert.ok(['f_invalid_date', 'f_no_date'].includes(res.data[3].id), '不正・欠損日時は末尾へ配置されること');

    const listUrl = requestedUrls[1];
    assert.ok(listUrl.includes('supportsAllDrives=true'));
    assert.ok(listUrl.includes('includeItemsFromAllDrives=true'));
    assert.ok(listUrl.includes('pageSize=1000'));
  });

  it('BUG-GP-010: searchHtmlFiles が name contains と fullText contains を構築し改行・制御文字を空白正規化すること', async () => {
    const requestedUrls = [];
    const client = DriveApi.createDriveApiClient({
      getAccessToken: () => 'valid-tok',
      fetchImpl: async (url) => {
        requestedUrls.push(url);
        if (url.includes('/files/folder_1?')) {
          return createMockResponse(200, {
            id: 'folder_1',
            name: 'Main',
            mimeType: 'application/vnd.google-apps.folder',
            trashed: false
          });
        }
        return createMockResponse(200, { files: [] });
      }
    });

    await client.searchHtmlFiles("dash\nboard\r\titem", 'folder_1');
    const searchUrl = new URL(requestedUrls[1]);
    const q = searchUrl.searchParams.get('q');
    assert.ok(q.includes("name contains 'dash board item'"), '改行・タブが半角スペースに正規化されること');
    assert.ok(q.includes("fullText contains 'dash board item'"));
    assert.strictEqual(q.includes('title contains'), false);
    assert.strictEqual(q.includes('\n'), false);
    assert.strictEqual(q.includes('\r'), false);
  });

  it('getHtmlFileContent & HTTP エラー分類 (401 / 403詳細 / 404 / 429 / 500 / NOT_DOWNLOADABLE)', async () => {
    let mode = 'ok';
    const client = DriveApi.createDriveApiClient({
      getAccessToken: () => (mode === 'no_tok' ? null : 'tok'),
      fetchImpl: async () => {
        if (mode === 'ok') return createMockResponse(200, '<h1>Hello</h1>');
        if (mode === '401') return createMockResponse(401, { error: { message: 'Invalid Credentials' } });
        if (mode === '403_rate') return createMockResponse(403, { error: { errors: [{ reason: 'userRateLimitExceeded' }] } });
        if (mode === '403_api') return createMockResponse(403, { error: { errors: [{ reason: 'accessNotConfigured' }] } });
        if (mode === '403_doc') return createMockResponse(403, { error: { errors: [{ reason: 'fileNotDownloadable' }] } });
        if (mode === '403_perm') return createMockResponse(403, { error: { errors: [{ reason: 'insufficientFilePermissions' }] } });
        if (mode === '404') return createMockResponse(404, { error: { message: 'Not Found' } });
        if (mode === '429') return createMockResponse(429, { error: { message: 'Too Many Requests' } });
        if (mode === '500') return createMockResponse(500, { error: { message: 'Internal Error' } });
        throw new Error('ECONNRESET');
      }
    });

    const contentRes = await client.getHtmlFileContent('file_1', 'hello.html');
    assert.strictEqual(contentRes.content, '<h1>Hello</h1>');
    assert.strictEqual(contentRes.data.fileName, 'hello.html');

    mode = 'no_tok';
    assert.strictEqual((await client.getHtmlFileContent('file_1')).errorCode, 'UNAUTHORIZED');
    mode = '401';
    assert.strictEqual((await client.getHtmlFileContent('file_1')).errorCode, 'UNAUTHORIZED');
    mode = '403_rate';
    assert.strictEqual((await client.getFolderDetails('f_1')).errorCode, 'RATE_LIMITED');
    mode = '403_api';
    assert.strictEqual((await client.getFolderDetails('f_1')).errorCode, 'API_DISABLED');
    mode = '403_doc';
    assert.strictEqual((await client.getHtmlFileContent('file_1')).errorCode, 'NOT_DOWNLOADABLE');
    mode = '403_perm';
    assert.strictEqual((await client.getFolderDetails('f_1')).errorCode, 'FORBIDDEN');
    mode = '404';
    assert.strictEqual((await client.getFolderDetails('f_1')).errorCode, 'NOT_FOUND');
    mode = '429';
    assert.strictEqual((await client.getFolderDetails('f_1')).errorCode, 'RATE_LIMITED');
    mode = '500';
    assert.strictEqual((await client.getFolderDetails('f_1')).errorCode, 'NETWORK_ERROR');
    mode = 'net';
    assert.strictEqual((await client.getFolderDetails('f_1')).errorCode, 'NETWORK_ERROR');
  });

  it('listSubfolders: MY_DRIVE / SHARED_DRIVES / SHARED_WITH_ME / ページング / 不正入力 / キャンセル / HTTPエラー分類', async () => {
    assert.strictEqual(DriveApi.DRIVE_DRIVES_API_BASE, 'https://www.googleapis.com/drive/v3/drives');

    const capturedUrls = [];
    let forceStatus = 200;
    const client = DriveApi.createDriveApiClient({
      getAccessToken: () => 'valid-tok',
      fetchImpl: async (url) => {
        capturedUrls.push(url);
        if (forceStatus !== 200) {
          return createMockResponse(forceStatus, { error: { message: 'Err ' + forceStatus } });
        }
        return createMockResponse(200, {
          nextPageToken: 'next_p2',
          files: [{ id: 'sub_1', name: 'Sub One', driveId: 'drv_1' }]
        });
      }
    });

    // MY_DRIVE root
    const rMyRoot = await client.listSubfolders({ space: 'MY_DRIVE' });
    assert.strictEqual(rMyRoot.success, true);
    assert.strictEqual(rMyRoot.nextPageToken, 'next_p2');
    assert.strictEqual(rMyRoot.items[0].id, 'sub_1');
    const uMyRoot = new URL(capturedUrls[0]);
    assert.strictEqual(uMyRoot.searchParams.get('q'), "'root' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false");
    assert.strictEqual(uMyRoot.searchParams.get('orderBy'), 'name');
    assert.strictEqual(uMyRoot.searchParams.get('supportsAllDrives'), 'true');
    assert.strictEqual(uMyRoot.searchParams.get('includeItemsFromAllDrives'), 'true');

    // SHARED_DRIVES (parentId 省略時は driveId を親に使い、corpora=drive & driveId を付与)
    const rSharedDrive = await client.listSubfolders({ space: 'SHARED_DRIVES', driveId: 'drv_1', pageToken: 'tok_p1' });
    assert.strictEqual(rSharedDrive.success, true);
    const uSharedDrive = new URL(capturedUrls[1]);
    assert.strictEqual(uSharedDrive.searchParams.get('corpora'), 'drive');
    assert.strictEqual(uSharedDrive.searchParams.get('driveId'), 'drv_1');
    assert.strictEqual(uSharedDrive.searchParams.get('pageToken'), 'tok_p1');
    assert.ok(uSharedDrive.searchParams.get('q').includes("'drv_1' in parents"));

    // SHARED_DRIVES で driveId 欠落は INVALID_INPUT
    const rMissingDrive = await client.listSubfolders({ space: 'SHARED_DRIVES' });
    assert.strictEqual(rMissingDrive.success, false);
    assert.strictEqual(rMissingDrive.errorCode, 'INVALID_INPUT');

    // SHARED_WITH_ME (ルート vs サブフォルダドリルダウン)
    await client.listSubfolders({ space: 'SHARED_WITH_ME' });
    const uSwmRoot = new URL(capturedUrls[2]);
    assert.ok(uSwmRoot.searchParams.get('q').includes('sharedWithMe = true'));

    await client.listSubfolders({ space: 'SHARED_WITH_ME', parentId: 'shared_sub_1' });
    const uSwmSub = new URL(capturedUrls[3]);
    assert.ok(uSwmSub.searchParams.get('q').includes("'shared_sub_1' in parents"));

    // 不正 parentId は INVALID_INPUT
    const rBadParent = await client.listSubfolders({ space: 'MY_DRIVE', parentId: "bad'id" });
    assert.strictEqual(rBadParent.success, false);
    assert.strictEqual(rBadParent.errorCode, 'INVALID_INPUT');

    // キャンセルシグナル検知
    const rCancelled = await client.listSubfolders({ space: 'MY_DRIVE' }, { isCancelled: () => true });
    assert.strictEqual(rCancelled.success, false);
    assert.strictEqual(rCancelled.cancelled, true);

    // HTTP エラー分類
    forceStatus = 401;
    assert.strictEqual((await client.listSubfolders({ space: 'MY_DRIVE' })).errorCode, 'UNAUTHORIZED');
    forceStatus = 403;
    assert.strictEqual((await client.listSubfolders({ space: 'MY_DRIVE' })).errorCode, 'FORBIDDEN');
    forceStatus = 404;
    assert.strictEqual((await client.listSubfolders({ space: 'MY_DRIVE' })).errorCode, 'NOT_FOUND');
    forceStatus = 429;
    assert.strictEqual((await client.listSubfolders({ space: 'MY_DRIVE' })).errorCode, 'RATE_LIMITED');
    forceStatus = 500;
    assert.strictEqual((await client.listSubfolders({ space: 'MY_DRIVE' })).errorCode, 'NETWORK_ERROR');
  });

  it('listSharedDrives: /drive/v3/drives 呼び出し・orderBy 非付与・pageSize クランプ・isSharedDrive 正規化', async () => {
    const capturedUrls = [];
    const client = DriveApi.createDriveApiClient({
      getAccessToken: () => 'valid-tok',
      fetchImpl: async (url) => {
        capturedUrls.push(url);
        return createMockResponse(200, {
          nextPageToken: 'drv_p2',
          drives: [{ id: 'drv_abc', name: 'Team Engineering' }]
        });
      }
    });

    const res = await client.listSharedDrives({ pageSize: 500 });
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.nextPageToken, 'drv_p2');
    assert.deepStrictEqual(res.items, [
      { id: 'drv_abc', name: 'Team Engineering', driveId: 'drv_abc', isSharedDrive: true }
    ]);

    const parsed = new URL(capturedUrls[0]);
    assert.strictEqual(parsed.origin + parsed.pathname, DriveApi.DRIVE_DRIVES_API_BASE);
    assert.strictEqual(parsed.searchParams.has('orderBy'), false, 'drives.list に orderBy を付与しないこと');
    assert.strictEqual(parsed.searchParams.get('pageSize'), '100', 'pageSize が 100 にクランプされること');
  });

  it('searchFolders: corpora=allDrives・改行空白正規化・空文字時 INVALID_INPUT', async () => {
    const capturedUrls = [];
    const client = DriveApi.createDriveApiClient({
      getAccessToken: () => 'valid-tok',
      fetchImpl: async (url) => {
        capturedUrls.push(url);
        return createMockResponse(200, {
          files: [{ id: 'f_hit', name: 'Design Docs', driveId: '' }]
        });
      }
    });

    const emptyRes = await client.searchFolders({ keyword: '   \n\t  ' });
    assert.strictEqual(emptyRes.success, false);
    assert.strictEqual(emptyRes.errorCode, 'INVALID_INPUT');

    const okRes = await client.searchFolders({ keyword: "Design\nDocs\t2026" });
    assert.strictEqual(okRes.success, true);
    assert.strictEqual(okRes.items.length, 1);

    const parsed = new URL(capturedUrls[0]);
    assert.strictEqual(parsed.searchParams.get('corpora'), 'allDrives');
    assert.strictEqual(parsed.searchParams.get('supportsAllDrives'), 'true');
    assert.strictEqual(parsed.searchParams.get('includeItemsFromAllDrives'), 'true');
    assert.ok(parsed.searchParams.get('q').includes("name contains 'Design Docs 2026'"));
  });
});

// ====================================================
// 7. PickerService 単体テスト (js/picker.js)
// ====================================================
describe('7. PickerService 単体テスト (js/picker.js)', () => {
  const { createPickerService } = require(path.join(ROOT_DIR, 'js/picker.js'));

  it('origin 設定・SUPPORT_DRIVES・OAuthToken 設定・PICKED コールバックが動作すること', () => {
    const builderCalls = {};
    const mockPickerNs = {
      ViewId: { FOLDERS: 'FOLDERS' },
      Feature: { SUPPORT_DRIVES: 'SUPPORT_DRIVES' },
      Response: { ACTION: 'action', DOCUMENTS: 'docs' },
      Action: { PICKED: 'picked', CANCEL: 'cancel' },
      Document: { ID: 'id', NAME: 'name' },
      DocsView: function (viewId) {
        builderCalls.viewId = viewId;
        this.setIncludeFolders = (v) => { builderCalls.includeFolders = v; return this; };
        this.setSelectFolderEnabled = (v) => { builderCalls.selectFolder = v; return this; };
      },
      PickerBuilder: function () {
        this.addView = () => this;
        this.enableFeature = (f) => { builderCalls.feature = f; return this; };
        this.setOAuthToken = (t) => { builderCalls.token = t; return this; };
        this.setDeveloperKey = (k) => { builderCalls.apiKey = k; return this; };
        this.setAppId = (a) => { builderCalls.appId = a; return this; };
        this.setSize = () => this;
        this.setLocale = () => this;
        this.setOrigin = (o) => { builderCalls.origin = o; return this; };
        this.setCallback = (cb) => { builderCalls.callback = cb; return this; };
        this.build = () => ({ setVisible: (v) => { builderCalls.visible = v; } });
      }
    };

    const picker = createPickerService({
      getGapi: () => ({ load: (_name, opt) => opt.callback() }),
      getGooglePicker: () => mockPickerNs,
      getOrigin: () => 'https://nankojin-ops.github.io'
    });
    picker.load();
    assert.strictEqual(picker.isLoaded(), true);

    let picked = null;
    picker.openFolderPicker({
      accessToken: 'tok-1',
      apiKey: 'api-key-1',
      appId: '12345',
      onPicked: (folder) => { picked = folder; },
      onFallbackToManual: () => { throw new Error('Should not fallback'); }
    });

    assert.strictEqual(builderCalls.origin, 'https://nankojin-ops.github.io');
    assert.strictEqual(builderCalls.feature, 'SUPPORT_DRIVES');
    assert.strictEqual(builderCalls.token, 'tok-1');
    assert.strictEqual(builderCalls.visible, true);

    builderCalls.callback({
      action: 'picked',
      docs: [{ id: 'picked_dir', name: 'Picked Folder' }]
    });
    assert.deepStrictEqual(picked, { id: 'picked_dir', name: 'Picked Folder' });
  });

  it('apiKey / appId 未設定時は手動モーダルフォールバックが呼ばれること', () => {
    const picker = createPickerService({
      getGapi: () => ({ load: (_n, opt) => opt.callback() }),
      getGooglePicker: () => ({})
    });
    picker.load();

    let fallbackReason = '';
    picker.openFolderPicker({
      accessToken: 'tok-1',
      apiKey: '',
      appId: '12345',
      onPicked: () => {},
      onFallbackToManual: (reason) => { fallbackReason = reason; }
    });
    assert.ok(fallbackReason.length > 0);
  });

  it('連続起動・PICKED・CANCEL 時に前回インスタンスの dispose() が呼ばれ、dispose 未実装モックでも例外が起きないこと', () => {
    let disposeCount = 0;
    let builtCount = 0;
    let latestCallback = null;
    let withDispose = true;

    const mockPickerNs = {
      ViewId: { FOLDERS: 'FOLDERS' },
      Feature: { SUPPORT_DRIVES: 'SUPPORT_DRIVES' },
      Response: { ACTION: 'action', DOCUMENTS: 'docs' },
      Action: { PICKED: 'picked', CANCEL: 'cancel' },
      Document: { ID: 'id', NAME: 'name' },
      DocsView: function () {
        this.setIncludeFolders = () => this;
        this.setSelectFolderEnabled = () => this;
      },
      PickerBuilder: function () {
        this.addView = () => this;
        this.enableFeature = () => this;
        this.setOAuthToken = () => this;
        this.setDeveloperKey = () => this;
        this.setAppId = () => this;
        this.setSize = () => this;
        this.setLocale = () => this;
        this.setOrigin = () => this;
        this.setCallback = (cb) => { latestCallback = cb; return this; };
        this.build = () => {
          builtCount++;
          const inst = { setVisible: () => {} };
          if (withDispose) {
            inst.dispose = () => { disposeCount++; };
          }
          return inst;
        };
      }
    };

    const picker = createPickerService({
      getGapi: () => ({ load: (_n, opt) => opt.callback() }),
      getGooglePicker: () => mockPickerNs
    });
    picker.load();

    // 1回目起動 -> CANCEL で disposeCount === 1
    picker.openFolderPicker({
      accessToken: 'tok-1',
      apiKey: 'k',
      appId: '123',
      onPicked: () => {},
      onCancel: () => {},
      onFallbackToManual: () => {}
    });
    latestCallback({ action: 'cancel' });
    assert.strictEqual(disposeCount, 1, 'CANCEL 時に dispose() が呼ばれること');

    // 2回目起動中に3回目連続起動 -> 再起動前に disposeCount === 2、PICKED で disposeCount === 3
    picker.openFolderPicker({
      accessToken: 'tok-1',
      apiKey: 'k',
      appId: '123',
      onPicked: () => {},
      onFallbackToManual: () => {}
    });
    picker.openFolderPicker({
      accessToken: 'tok-1',
      apiKey: 'k',
      appId: '123',
      onPicked: () => {},
      onFallbackToManual: () => {}
    });
    assert.strictEqual(disposeCount, 2, '連続起動時に前回インスタンスの dispose() が呼ばれること');
    latestCallback({ action: 'picked', docs: [{ id: 'd1', name: 'D1' }] });
    assert.strictEqual(disposeCount, 3, 'PICKED 時に dispose() が呼ばれること');

    // dispose 未実装モックでも例外が起きないこと
    withDispose = false;
    assert.doesNotThrow(() => {
      picker.openFolderPicker({
        accessToken: 'tok-1',
        apiKey: 'k',
        appId: '123',
        onPicked: () => {},
        onFallbackToManual: () => {}
      });
      latestCallback({ action: 'cancel' });
    });
    assert.strictEqual(builtCount, 4);
  });
});

// ====================================================
// 8. AppStateController 結合テスト (js/app.js) & BUG-GP-006〜010 回帰
// ====================================================
describe('8. AppStateController 結合テスト (js/app.js)', () => {
  const { STORAGE_KEYS } = require(path.join(ROOT_DIR, 'js/storage.js'));
  const FolderResolver = require(path.join(ROOT_DIR, 'js/folder-resolver.js'));
  const AppConfigProvider = require(path.join(ROOT_DIR, 'js/config.js'));
  const { createAuthService } = require(path.join(ROOT_DIR, 'js/auth.js'));
  const DriveApi = require(path.join(ROOT_DIR, 'js/drive-api.js'));
  const { createPickerService } = require(path.join(ROOT_DIR, 'js/picker.js'));
  const { createAppController, createDomUiAdapter } = require(path.join(ROOT_DIR, 'js/app.js'));

  it('URL クエリパラメータ優先解決 + サインイン後の初期一覧読み込みと保存', async () => {
    const store = createMockStorage();
    store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({
      clientId: 'cid-1',
      defaultFolderId: 'def_folder'
    }));
    store.set(STORAGE_KEYS.LAST_FOLDER_ID, 'local_folder');

    const logs = createFreshLogs();
    const authService = createAuthService({
      getGoogleOAuth2: () => ({
        initTokenClient: (cfg) => ({
          requestAccessToken: () => cfg.callback({ access_token: 'tok-ok', expires_in: 3600 })
        })
      })
    });

    const driveApi = DriveApi.createDriveApiClient({
      getAccessToken: () => authService.getValidToken(),
      fetchImpl: async (url) => {
        if (url.includes('/files/url_folder?')) {
          return createMockResponse(200, { id: 'url_folder', name: 'URL Folder', mimeType: 'application/vnd.google-apps.folder', trashed: false });
        }
        return createMockResponse(200, {
          files: [{ id: 'html1', name: 'index.html', size: '100', modifiedTime: '2026-06-01T00:00:00Z', mimeType: 'text/html', trashed: false }]
        });
      }
    });

    const controller = createAppController({
      configProvider: AppConfigProvider,
      storage: store,
      storageKeys: STORAGE_KEYS,
      folderResolver: FolderResolver,
      authService,
      driveApi,
      pickerService: createPickerService({ getGapi: () => null, getGooglePicker: () => null }),
      ui: createTrackingMockUi(logs),
      getSearchString: () => '?folderId=url_folder'
    });

    controller.init();
    assert.strictEqual(authService.getState().status, 'SIGNED_OUT');
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 20));

    assert.strictEqual(controller.getCurrentFolderId(), 'url_folder');
    assert.strictEqual(logs.folderName, 'URL Folder');
    assert.strictEqual(logs.renderedFiles.length, 1);
    assert.strictEqual(store.get(STORAGE_KEYS.LAST_FOLDER_ID), 'url_folder');
  });

  it('BUG-GP-010: 無効フォルダ自己修復 + 401 後の検索語 "abc" 再実行 + 通信障害時の保持', async () => {
    const store = createMockStorage();
    store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({
      clientId: 'cid-1',
      defaultFolderId: 'def_folder'
    }));
    store.set(STORAGE_KEYS.LAST_FOLDER_ID, 'deleted_folder');

    const logs = createFreshLogs();
    const searchQueries = [];
    let signInCount = 0;
    const authService = createAuthService({
      getGoogleOAuth2: () => ({
        initTokenClient: (cfg) => ({
          requestAccessToken: () => {
            signInCount++;
            cfg.callback({ access_token: 'tok-' + signInCount, expires_in: 3600 });
          }
        })
      })
    });

    let force401 = false;
    let force500 = false;
    const driveApi = DriveApi.createDriveApiClient({
      getAccessToken: () => authService.getValidToken(),
      fetchImpl: async (url) => {
        if (force401) return createMockResponse(401, { error: { message: 'Expired' } });
        if (force500) return createMockResponse(500, { error: { message: 'Server Error' } });
        if (url.includes('/files/deleted_folder?')) {
          return createMockResponse(404, { error: { message: 'Not found' } });
        }
        if (url.includes('/files/def_folder?')) {
          return createMockResponse(200, { id: 'def_folder', name: 'Default Folder', mimeType: 'application/vnd.google-apps.folder', trashed: false });
        }
        const parsed = new URL(url);
        searchQueries.push(parsed.searchParams.get('q'));
        return createMockResponse(200, {
          files: [{ id: 'matched_1', name: 'abc_report.html', size: '256', modifiedTime: '2026-06-01T00:00:00Z', mimeType: 'text/html', trashed: false }]
        });
      }
    });

    const controller = createAppController({
      configProvider: AppConfigProvider,
      storage: store,
      storageKeys: STORAGE_KEYS,
      folderResolver: FolderResolver,
      authService,
      driveApi,
      pickerService: createPickerService({ getGapi: () => null, getGooglePicker: () => null }),
      ui: createTrackingMockUi(logs),
      getSearchString: () => ''
    });

    controller.init();
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 20));

    assert.strictEqual(controller.getCurrentFolderId(), 'def_folder');
    assert.strictEqual(store.get(STORAGE_KEYS.LAST_FOLDER_ID), 'def_folder');

    // 500 通信障害時でも def_folder は削除されないこと
    force500 = true;
    await controller.executeSearch('test');
    assert.strictEqual(store.get(STORAGE_KEYS.LAST_FOLDER_ID), 'def_folder');
    force500 = false;

    // 401 発生 -> EXPIRED 遷移（def_folder は保持）
    force401 = true;
    await controller.executeSearch('abc');
    assert.strictEqual(authService.getState().status, 'EXPIRED');
    assert.strictEqual(store.get(STORAGE_KEYS.LAST_FOLDER_ID), 'def_folder');

    // 再認証完了後に直前の検索語 'abc' で Drive API 検索が自動再実行されること
    const countBeforeReauth = searchQueries.length;
    force401 = false;
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 20));

    assert.strictEqual(authService.getState().status, 'AUTHENTICATED');
    assert.strictEqual(searchQueries.length, countBeforeReauth + 1);
    assert.ok(searchQueries[searchQueries.length - 1].includes("name contains 'abc'"), '401 再認証後に検索語 abc が再実行されること');
  });

  it('BUG-GP-006: トークン自然失効時の openFolderSelection 及び submitManualFolder 401 の導線', async () => {
    const store = createMockStorage();
    store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1' }));
    const logs = createFreshLogs();

    let nextExpiresIn = 30; // 60秒マージン以下 -> getValidToken() が即 null（自然失効状態）
    const authService = createAuthService({
      getGoogleOAuth2: () => ({
        initTokenClient: (cfg) => ({
          requestAccessToken: () => cfg.callback({ access_token: 'tok-exp', expires_in: nextExpiresIn })
        })
      })
    });

    const driveApi = DriveApi.createDriveApiClient({
      getAccessToken: () => authService.getValidToken(),
      fetchImpl: async (url) => {
        if (url.includes('/files/folder_m?')) {
          return createMockResponse(200, { id: 'folder_m', name: 'Manual', mimeType: 'application/vnd.google-apps.folder', trashed: false });
        }
        return createMockResponse(200, { files: [] });
      }
    });

    const controller = createAppController({
      configProvider: AppConfigProvider,
      storage: store,
      storageKeys: STORAGE_KEYS,
      folderResolver: FolderResolver,
      authService,
      driveApi,
      pickerService: createPickerService({ getGapi: () => null, getGooglePicker: () => null }),
      ui: createTrackingMockUi(logs)
    });

    controller.init();
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 20));

    // 自然失効後に openFolderSelection() -> EXPIRED へ遷移し、再認証で再開すること
    controller.openFolderSelection();
    assert.strictEqual(authService.getState().status, 'EXPIRED');

    // submitManualFolder() でトークン失効時 -> モーダルを閉じて EXPIRED 遷移、再認証後自動適用されること
    const manualRes = await controller.submitManualFolder('folder_m');
    assert.strictEqual(manualRes.errorCode, 'UNAUTHORIZED');
    assert.ok(logs.manualModalClosed >= 1, '401 時に手動モーダルが閉じられること');
    assert.strictEqual(authService.getState().status, 'EXPIRED');

    nextExpiresIn = 3600;
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(controller.getCurrentFolderId(), 'folder_m');
  });

  it('BUG-GP-007: selectFile 失敗時の状態ロールバック及び 0 バイト HTML 再読込', async () => {
    const store = createMockStorage();
    store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1', defaultFolderId: 'f1' }));
    const logs = createFreshLogs();

    const authService = createAuthService({
      getGoogleOAuth2: () => ({
        initTokenClient: (cfg) => ({
          requestAccessToken: () => cfg.callback({ access_token: 'tok-ok', expires_in: 3600 })
        })
      })
    });

    const driveApi = DriveApi.createDriveApiClient({
      getAccessToken: () => authService.getValidToken(),
      fetchImpl: async (url) => {
        if (url.includes('/files/f1?')) {
          return createMockResponse(200, { id: 'f1', name: 'Dir', mimeType: 'application/vnd.google-apps.folder', trashed: false });
        }
        if (url.includes('/files/bad_first?alt=media')) {
          return createMockResponse(404, { error: { message: 'Missing' } });
        }
        if (url.includes('/files/empty_html?alt=media')) {
          return createMockResponse(200, '');
        }
        if (url.includes('/files/bad_second?alt=media')) {
          return createMockResponse(403, { error: { errors: [{ reason: 'fileNotDownloadable' }] } });
        }
        return createMockResponse(200, { files: [] });
      }
    });

    const controller = createAppController({
      configProvider: AppConfigProvider,
      storage: store,
      storageKeys: STORAGE_KEYS,
      folderResolver: FolderResolver,
      authService,
      driveApi,
      pickerService: createPickerService({ getGapi: () => null, getGooglePicker: () => null }),
      ui: createTrackingMockUi(logs)
    });

    controller.init();
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 20));

    // 初回 selectFile 失敗 -> activeFileId は null のまま、resetPreview() で emptyState に戻ること
    await controller.selectFile({ id: 'bad_first', name: 'bad_first.html' });
    assert.strictEqual(controller.getActiveFileId(), null);
    assert.strictEqual(logs.emptyStateVisible, true);
    assert.strictEqual(logs.previewActionsVisible, false);

    // 0 バイト HTML ファイル読み込み成功 -> reloadPreview() が動作すること
    await controller.selectFile({ id: 'empty_html', name: 'empty.html' });
    assert.strictEqual(controller.getActiveFileId(), 'empty_html');
    assert.strictEqual(controller.hasLoadedPreview(), true);
    const updatesBeforeReload = logs.previewUpdates.length;
    controller.reloadPreview();
    await new Promise((r) => setTimeout(r, 70));
    assert.ok(logs.previewUpdates.length > updatesBeforeReload, '0バイトHTMLでも再読込が実行されること');

    // 続けて別ファイル失敗 -> activeFileId とヘッダー名が直前の empty.html にロールバックされること
    await controller.selectFile({ id: 'bad_second', name: 'gdoc.html' });
    assert.strictEqual(controller.getActiveFileId(), 'empty_html');
    assert.strictEqual(logs.previewTitles[logs.previewTitles.length - 1], 'empty.html');
    assert.strictEqual(logs.previewActionsVisible, true);
  });

  it('BUG-GP-008 & BUG-GP-009: フォルダ未選択時の件数表示保持と saveSettings/resetSettings の動作', async () => {
    const store = createMockStorage();
    store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1' }));
    const logs = createFreshLogs();

    const authService = createAuthService({
      getGoogleOAuth2: () => ({
        initTokenClient: (cfg) => ({
          requestAccessToken: () => cfg.callback({ access_token: 'tok-ok', expires_in: 3600 })
        })
      })
    });

    const controller = createAppController({
      configProvider: AppConfigProvider,
      storage: store,
      storageKeys: STORAGE_KEYS,
      folderResolver: FolderResolver,
      authService,
      driveApi: DriveApi.createDriveApiClient({
        getAccessToken: () => authService.getValidToken(),
        fetchImpl: async () => createMockResponse(200, { files: [] })
      }),
      pickerService: createPickerService({ getGapi: () => null, getGooglePicker: () => null }),
      ui: createTrackingMockUi(logs)
    });

    controller.init();
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 20));

    // BUG-GP-008: 未選択時は最後が 'フォルダを選択してください' であり、'0 件のファイル' で上書きされないこと
    assert.strictEqual(
      logs.fileCountHistory[logs.fileCountHistory.length - 1],
      'フォルダを選択してください'
    );

    // BUG-GP-009: 空 clientId の saveSettings は失敗しエラー表示されること
    const badSave = controller.saveSettings({ clientId: '' });
    assert.strictEqual(badSave.success, false);
    assert.ok(logs.settingsErrors.length >= 1);

    // resetSettings() で clearConfigOverrides 失敗時にエラー通知されること
    store.setThrowOnRemove(true);
    const resetFailed = controller.resetSettings();
    assert.strictEqual(resetFailed, false);
    assert.ok(logs.toasts.some((t) => t.type === 'error' && t.t.includes('リセットエラー')));

    // resetSettings() 成功時は未設定状態に戻る
    store.setThrowOnRemove(false);
    const resetOk = controller.resetSettings();
    assert.strictEqual(resetOk, true);
    assert.strictEqual(authService.getState().status, 'UNCONFIGURED');
  });

  it('統合フォルダ選択モーダル: マイドライブ/共有ドライブ/検索/ページング/パンくず/確定フロー', async () => {
    const store = createMockStorage();
    store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({
      clientId: 'cid-1',
      apiKey: 'key-1',
      appId: '123456'
    }));

    const logs = createFreshLogs();
    logs.selectorOpened = [];
    logs.selectorClosed = 0;
    logs.browserRenders = [];
    logs.tabsSwitched = [];

    const ui = Object.assign(createTrackingMockUi(logs), {
      openFolderSelectorModal: (opts) => { logs.selectorOpened.push(opts); },
      closeFolderSelectorModal: () => { logs.selectorClosed++; },
      switchFolderModalTab: (tab) => { logs.tabsSwitched.push(tab); },
      setPickerTriggerVisible: () => {},
      renderFolderBrowserState: (viewState) => { logs.browserRenders.push(viewState); }
    });

    const authService = createAuthService({
      getGoogleOAuth2: () => ({
        initTokenClient: (cfg) => ({
          requestAccessToken: () => cfg.callback({ access_token: 'tok-ok', expires_in: 3600 })
        })
      })
    });

    const driveApi = DriveApi.createDriveApiClient({
      getAccessToken: () => authService.getValidToken(),
      fetchImpl: async (url) => {
        if (url.includes('/drive/v3/drives')) {
          return createMockResponse(200, {
            drives: [{ id: 'drv_team', name: 'Team Drive' }]
          });
        }
        if (url.includes('/files/sub_target?')) {
          return createMockResponse(200, {
            id: 'sub_target',
            name: 'Target Subfolder',
            mimeType: 'application/vnd.google-apps.folder',
            trashed: false
          });
        }
        const parsed = new URL(url);
        const q = parsed.searchParams.get('q') || '';
        const pageToken = parsed.searchParams.get('pageToken') || '';
        if (q.includes("'root' in parents")) {
          if (pageToken === 'p2') {
            return createMockResponse(200, {
              files: [{ id: 'my_2', name: 'My Folder 2', driveId: '' }]
            });
          }
          return createMockResponse(200, {
            nextPageToken: 'p2',
            files: [{ id: 'my_1', name: 'My Folder 1', driveId: '' }]
          });
        }
        if (q.includes("'drv_team' in parents")) {
          return createMockResponse(200, {
            files: [{ id: 'sub_target', name: 'Target Subfolder', driveId: 'drv_team' }]
          });
        }
        if (q.includes("name contains 'Target'")) {
          return createMockResponse(200, {
            files: [{ id: 'sub_target', name: 'Target Subfolder', driveId: 'drv_team' }]
          });
        }
        if (q.includes("'sub_target' in parents") && q.includes("mimeType != 'application/vnd.google-apps.folder'")) {
          return createMockResponse(200, {
            files: [{ id: 'html_a', name: 'report.html', size: '128', modifiedTime: '2026-07-01T00:00:00Z', mimeType: 'text/html', trashed: false }]
          });
        }
        return createMockResponse(200, { files: [] });
      }
    });

    let pickerBuilt = false;
    const mockPickerNs = {
      ViewId: { FOLDERS: 'FOLDERS' },
      Feature: { SUPPORT_DRIVES: 'SUPPORT_DRIVES' },
      Response: { ACTION: 'action', DOCUMENTS: 'docs' },
      Action: { PICKED: 'picked', CANCEL: 'cancel' },
      Document: { ID: 'id', NAME: 'name' },
      DocsView: function () {
        this.setIncludeFolders = () => this;
        this.setSelectFolderEnabled = () => this;
      },
      PickerBuilder: function () {
        this.addView = () => this;
        this.enableFeature = () => this;
        this.setOAuthToken = () => this;
        this.setDeveloperKey = () => this;
        this.setAppId = () => this;
        this.setSize = () => this;
        this.setLocale = () => this;
        this.setOrigin = () => this;
        this.setCallback = () => this;
        this.build = () => {
          pickerBuilt = true;
          return { setVisible: () => {}, dispose: () => {} };
        };
      }
    };

    const pickerService = createPickerService({
      getGapi: () => ({ load: (_n, opt) => opt.callback() }),
      getGooglePicker: () => mockPickerNs
    });

    const controller = createAppController({
      configProvider: AppConfigProvider,
      storage: store,
      storageKeys: STORAGE_KEYS,
      folderResolver: FolderResolver,
      authService,
      driveApi,
      pickerService,
      ui
    });

    controller.init();
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 20));

    // 初期未設定で統合モーダルが自動で開き、Google Picker はいきなり起動しないこと
    assert.strictEqual(pickerBuilt, false, '初期起動で Google Picker が排他起動されないこと');
    assert.strictEqual(logs.selectorOpened.length, 1);
    assert.strictEqual(logs.selectorOpened[0].initialTab, 'browser');
    assert.strictEqual(logs.selectorOpened[0].pickerAvailable, true);
    assert.strictEqual(controller.getFolderBrowserState().items.length, 1);
    assert.strictEqual(controller.getFolderBrowserState().nextPageToken, 'p2');

    // さらに読み込むでページング結合
    await controller.loadMoreBrowserFolders();
    assert.strictEqual(controller.getFolderBrowserState().items.length, 2);
    assert.strictEqual(controller.getFolderBrowserState().nextPageToken, null);

    // 共有ドライブへ切替 -> ドライブへドリルダウン -> サブフォルダへ移動 -> パンくず復帰
    await controller.switchFolderBrowserSpace('SHARED_DRIVES');
    assert.strictEqual(controller.getFolderBrowserState().items[0].id, 'drv_team');
    await controller.openFolderBrowserItem(controller.getFolderBrowserState().items[0]);
    assert.strictEqual(controller.getFolderBrowserState().items[0].id, 'sub_target');
    assert.strictEqual(logs.browserRenders[logs.browserRenders.length - 1].canSelectCurrentFolder, true);

    await controller.navigateFolderBreadcrumb(0);
    assert.strictEqual(controller.getFolderBrowserState().items[0].id, 'drv_team');
    assert.strictEqual(logs.browserRenders[logs.browserRenders.length - 1].canSelectCurrentFolder, false);

    // フォルダ名検索 -> 確定して HTML 一覧取得
    await controller.searchBrowserFolders('Target');
    assert.strictEqual(controller.getFolderBrowserState().items[0].id, 'sub_target');
    await controller.confirmBrowserFolder(controller.getFolderBrowserState().items[0]);

    assert.ok(logs.selectorClosed >= 1);
    assert.strictEqual(controller.getCurrentFolderId(), 'sub_target');
    assert.strictEqual(logs.renderedFiles.length, 1);
    assert.strictEqual(logs.renderedFiles[0].name, 'report.html');
  });

  it('統合フォルダ選択モーダル: Google Picker 補助利用 (CANCEL / Fallback / PICKED) 及び 401 自動再開', async () => {
    const store = createMockStorage();
    store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({
      clientId: 'cid-1',
      apiKey: 'key-1',
      appId: '123456',
      defaultFolderId: 'existing_folder'
    }));

    const logs = createFreshLogs();
    logs.selectorOpened = 0;
    logs.selectorClosed = 0;
    logs.tabsSwitched = [];

    const ui = Object.assign(createTrackingMockUi(logs), {
      openFolderSelectorModal: () => { logs.selectorOpened++; },
      closeFolderSelectorModal: () => { logs.selectorClosed++; },
      switchFolderModalTab: (tab) => { logs.tabsSwitched.push(tab); },
      setPickerTriggerVisible: () => {},
      renderFolderBrowserState: () => {}
    });

    const authService = createAuthService({
      getGoogleOAuth2: () => ({
        initTokenClient: (cfg) => ({
          requestAccessToken: () => cfg.callback({ access_token: 'tok-ok', expires_in: 3600 })
        })
      })
    });

    let forceBrowse401 = false;
    const driveApi = DriveApi.createDriveApiClient({
      getAccessToken: () => authService.getValidToken(),
      fetchImpl: async (url) => {
        if (url.includes('/files/existing_folder?')) {
          return createMockResponse(200, { id: 'existing_folder', name: 'Existing', mimeType: 'application/vnd.google-apps.folder', trashed: false });
        }
        if (url.includes('/files/picked_by_picker?')) {
          return createMockResponse(200, { id: 'picked_by_picker', name: 'Picked Dir', mimeType: 'application/vnd.google-apps.folder', trashed: false });
        }
        if (forceBrowse401) {
          const parsedQ = new URL(url).searchParams.get('q') || '';
          if (parsedQ.includes("mimeType = 'application/vnd.google-apps.folder'")) {
            return createMockResponse(401, { error: { message: 'Expired' } });
          }
        }
        return createMockResponse(200, { files: [] });
      }
    });

    let pickerLoadedFlag = true;
    let latestPickerCb = null;
    const mockPickerNs = {
      ViewId: { FOLDERS: 'FOLDERS' },
      Feature: { SUPPORT_DRIVES: 'SUPPORT_DRIVES' },
      Response: { ACTION: 'action', DOCUMENTS: 'docs' },
      Action: { PICKED: 'picked', CANCEL: 'cancel' },
      Document: { ID: 'id', NAME: 'name' },
      DocsView: function () {
        this.setIncludeFolders = () => this;
        this.setSelectFolderEnabled = () => this;
      },
      PickerBuilder: function () {
        this.addView = () => this;
        this.enableFeature = () => this;
        this.setOAuthToken = () => this;
        this.setDeveloperKey = () => this;
        this.setAppId = () => this;
        this.setSize = () => this;
        this.setLocale = () => this;
        this.setOrigin = () => this;
        this.setCallback = (cb) => { latestPickerCb = cb; return this; };
        this.build = () => ({ setVisible: () => {}, dispose: () => {} });
      }
    };

    const pickerService = createPickerService({
      getGapi: () => ({ load: (_n, opt) => opt.callback() }),
      getGooglePicker: () => (pickerLoadedFlag ? mockPickerNs : null)
    });

    const controller = createAppController({
      configProvider: AppConfigProvider,
      storage: store,
      storageKeys: STORAGE_KEYS,
      folderResolver: FolderResolver,
      authService,
      driveApi,
      pickerService,
      ui
    });

    controller.init();
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(controller.getCurrentFolderId(), 'existing_folder');

    // 統合モーダルを開き、Picker CANCEL -> モーダル維持 & currentFolderId 維持
    await controller.openFolderSelection();
    const closedBeforeCancel = logs.selectorClosed;
    controller.openGooglePickerFromModal();
    latestPickerCb({ action: 'cancel' });
    assert.strictEqual(logs.selectorClosed, closedBeforeCancel, 'Picker CANCEL 時にモーダルが維持されること');
    assert.strictEqual(controller.getCurrentFolderId(), 'existing_folder');

    // Picker が利用不可で onFallbackToManual -> manual タブへ切替
    pickerLoadedFlag = false;
    // pickerService のキャッシュ済み pickerApiLoaded を避けるため別サービスでも検証可能だが、PickerBuilder 例外で再現
    mockPickerNs.PickerBuilder = function () { throw new Error('3PC blocked'); };
    pickerLoadedFlag = true;
    controller.openGooglePickerFromModal();
    assert.strictEqual(logs.tabsSwitched[logs.tabsSwitched.length - 1], 'manual');

    // Picker PICKED -> モーダル閉鎖 & applyFolder
    mockPickerNs.PickerBuilder = function () {
      this.addView = () => this;
      this.enableFeature = () => this;
      this.setOAuthToken = () => this;
      this.setDeveloperKey = () => this;
      this.setAppId = () => this;
      this.setSize = () => this;
      this.setLocale = () => this;
      this.setOrigin = () => this;
      this.setCallback = (cb) => { latestPickerCb = cb; return this; };
      this.build = () => ({ setVisible: () => {}, dispose: () => {} });
    };
    controller.openGooglePickerFromModal();
    latestPickerCb({ action: 'picked', docs: [{ id: 'picked_by_picker', name: 'Picked Dir' }] });
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(controller.getCurrentFolderId(), 'picked_by_picker');
    assert.ok(logs.selectorClosed > closedBeforeCancel);

    // ブラウズ中 401 -> モーダル即閉鎖 -> EXPIRED -> 再認証で openFolderSelection 自動再開
    const openedBefore401 = logs.selectorOpened;
    const closedBefore401 = logs.selectorClosed;
    forceBrowse401 = true;
    await controller.openFolderSelection();
    assert.ok(logs.selectorClosed > closedBefore401, '401 時に統合モーダルが即座に閉じられること');
    assert.strictEqual(authService.getState().status, 'EXPIRED');

    forceBrowse401 = false;
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 20));
    assert.strictEqual(authService.getState().status, 'AUTHENTICATED');
    assert.ok(logs.selectorOpened > openedBefore401 + 1, '再認証後に統合モーダルが自動再開されること');
  });

  it('SHARED_WITH_ME 空間ドリルダウンと confirmCurrentBrowserFolder（ルート/検索中拒否・サブ階層確定）', async () => {
    const store = createMockStorage();
    store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1' }));
    const logs = createFreshLogs();

    const ui = Object.assign(createTrackingMockUi(logs), {
      openFolderSelectorModal: () => {},
      closeFolderSelectorModal: () => {},
      switchFolderModalTab: () => {},
      setPickerTriggerVisible: () => {},
      renderFolderBrowserState: () => {}
    });

    const authService = createAuthService({
      getGoogleOAuth2: () => ({
        initTokenClient: (cfg) => ({
          requestAccessToken: () => cfg.callback({ access_token: 'tok-ok', expires_in: 3600 })
        })
      })
    });

    const capturedQs = [];
    const driveApi = DriveApi.createDriveApiClient({
      getAccessToken: () => authService.getValidToken(),
      fetchImpl: async (url) => {
        if (url.includes('/files/shared_child?')) {
          return createMockResponse(200, { id: 'shared_child', name: 'Shared Child', mimeType: 'application/vnd.google-apps.folder', trashed: false });
        }
        const q = new URL(url).searchParams.get('q') || '';
        capturedQs.push(q);
        if (q.includes('sharedWithMe = true')) {
          return createMockResponse(200, {
            files: [{ id: 'shared_top', name: 'Shared Top', driveId: '' }]
          });
        }
        if (q.includes("'shared_top' in parents") && q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
          return createMockResponse(200, {
            files: [{ id: 'shared_child', name: 'Shared Child', driveId: '' }]
          });
        }
        if (q.includes("'shared_child' in parents") && q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
          return createMockResponse(200, { files: [] });
        }
        if (q.includes("name contains 'Shared'")) {
          return createMockResponse(200, {
            files: [{ id: 'shared_child', name: 'Shared Child', driveId: '' }]
          });
        }
        if (q.includes("'shared_child' in parents") && q.includes("mimeType != 'application/vnd.google-apps.folder'")) {
          return createMockResponse(200, {
            files: [{ id: 'doc_1', name: 'shared.html', size: '64', modifiedTime: '2026-08-01T00:00:00Z', mimeType: 'text/html', trashed: false }]
          });
        }
        return createMockResponse(200, { files: [] });
      }
    });

    const controller = createAppController({
      configProvider: AppConfigProvider,
      storage: store,
      storageKeys: STORAGE_KEYS,
      folderResolver: FolderResolver,
      authService,
      driveApi,
      pickerService: createPickerService({ getGapi: () => null, getGooglePicker: () => null }),
      ui
    });

    controller.init();
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 20));

    // MY_DRIVE ルートでは confirmCurrentBrowserFolder が拒否されること
    const rootConfirm = await controller.confirmCurrentBrowserFolder();
    assert.strictEqual(rootConfirm.success, false);
    assert.strictEqual(rootConfirm.errorCode, 'INVALID_INPUT');

    // SHARED_WITH_ME に切り替え -> ルートは sharedWithMe = true クエリ、かつ確定不可
    await controller.switchFolderBrowserSpace('SHARED_WITH_ME');
    assert.ok(capturedQs.some((q) => q.includes('sharedWithMe = true')));
    assert.strictEqual((await controller.confirmCurrentBrowserFolder()).errorCode, 'INVALID_INPUT');

    // 共有アイテムをドリルダウン -> '<id>' in parents クエリへ切り替わること
    await controller.openFolderBrowserItem({ id: 'shared_top', name: 'Shared Top', driveId: '' });
    assert.ok(capturedQs.some((q) => q.includes("'shared_top' in parents")));
    await controller.openFolderBrowserItem({ id: 'shared_child', name: 'Shared Child', driveId: '' });
    assert.strictEqual(controller.getFolderBrowserState().breadcrumbs.length, 3);

    // 検索中は confirmCurrentBrowserFolder が拒否されること
    await controller.searchBrowserFolders('Shared');
    const searchConfirm = await controller.confirmCurrentBrowserFolder();
    assert.strictEqual(searchConfirm.success, false);
    assert.strictEqual(searchConfirm.errorCode, 'INVALID_INPUT');

    // 空検索で階層へ戻し、confirmCurrentBrowserFolder で現在階層 (shared_child) を確定できること
    await controller.searchBrowserFolders('');
    await controller.confirmCurrentBrowserFolder();
    assert.strictEqual(controller.getCurrentFolderId(), 'shared_child');
    assert.strictEqual(logs.renderedFiles.length, 1);
    assert.strictEqual(logs.renderedFiles[0].name, 'shared.html');
  });

  it('DomUiAdapter: 統合モーダルのクラス切替・flex-shrink-0・scrollTop リセットが正しく機能すること', () => {
    function makeClassList(initialClasses = []) {
      const set = new Set(initialClasses);
      return {
        add: (...names) => names.forEach((n) => set.add(n)),
        remove: (...names) => names.forEach((n) => set.delete(n)),
        contains: (n) => set.has(n)
      };
    }
    function makeMockEl(initialClasses = []) {
      return {
        innerHTML: '',
        textContent: '',
        value: '',
        disabled: false,
        focus: () => {},
        classList: makeClassList(initialClasses)
      };
    }

    const scrollParent = { scrollTop: 180 };
    const elements = new Map();
    elements.set('manualFolderModal', makeMockEl(['hidden']));
    elements.set('folderBrowserPanel', makeMockEl());
    elements.set('folderManualPanel', makeMockEl(['hidden']));
    elements.set('selectCurrentFolderBtn', makeMockEl(['opacity-50', 'cursor-not-allowed']));
    elements.set('submitFolderBtn', makeMockEl(['hidden']));
    elements.set('openGooglePickerWrap', makeMockEl(['hidden']));
    elements.set('folderLoadMoreWrap', makeMockEl(['hidden']));
    elements.set('clearFolderSearchBtn', makeMockEl(['hidden']));
    elements.set('folderBrowserList', Object.assign(makeMockEl(), { parentElement: scrollParent }));

    const mockDoc = {
      getElementById: (id) => {
        if (!elements.has(id)) {
          elements.set(id, makeMockEl());
        }
        return elements.get(id);
      },
      querySelectorAll: () => []
    };

    const domUi = createDomUiAdapter(mockDoc);

    // モーダル開く (browser タブ + pickerAvailable: true)
    domUi.openFolderSelectorModal({ initialTab: 'browser', initialManualValue: 'f_init', pickerAvailable: true });
    assert.strictEqual(mockDoc.getElementById('manualFolderModal').classList.contains('hidden'), false);
    assert.strictEqual(mockDoc.getElementById('folderBrowserPanel').classList.contains('hidden'), false);
    assert.strictEqual(mockDoc.getElementById('folderManualPanel').classList.contains('hidden'), true);
    assert.strictEqual(mockDoc.getElementById('selectCurrentFolderBtn').classList.contains('hidden'), false);
    assert.strictEqual(mockDoc.getElementById('submitFolderBtn').classList.contains('hidden'), true);
    assert.strictEqual(mockDoc.getElementById('openGooglePickerWrap').classList.contains('hidden'), false);

    // manual タブへ切替 -> パネルとフッター確定ボタンが切り替わること
    domUi.switchFolderModalTab('manual');
    assert.strictEqual(mockDoc.getElementById('folderBrowserPanel').classList.contains('hidden'), true);
    assert.strictEqual(mockDoc.getElementById('folderManualPanel').classList.contains('hidden'), false);
    assert.strictEqual(mockDoc.getElementById('selectCurrentFolderBtn').classList.contains('hidden'), true);
    assert.strictEqual(mockDoc.getElementById('submitFolderBtn').classList.contains('hidden'), false);

    // setPickerTriggerVisible(false)
    domUi.setPickerTriggerVisible(false);
    assert.strictEqual(mockDoc.getElementById('openGooglePickerWrap').classList.contains('hidden'), true);

    // isLoading: true で scrollTop が 0 にリセットされること
    domUi.renderFolderBrowserState({
      space: 'MY_DRIVE',
      breadcrumbs: [{ id: 'root', name: 'マイドライブ', driveId: '' }],
      items: [],
      hasMore: false,
      isLoading: true,
      isLoadingMore: false,
      errorMessage: '',
      searchKeyword: '',
      canSelectCurrentFolder: false
    });
    assert.strictEqual(scrollParent.scrollTop, 0, '新規読み込み時に scrollTop が 0 にリセットされること');

    // パンくず末尾 span と検索結果 span に flex-shrink-0 が含まれること、canSelectCurrentFolder で disabled/opacity-50 制御されること
    domUi.renderFolderBrowserState({
      space: 'MY_DRIVE',
      breadcrumbs: [
        { id: 'root', name: 'マイドライブ', driveId: '' },
        { id: 'sub_1', name: '長いサブフォルダ名', driveId: '' }
      ],
      items: [{ id: 'c1', name: 'Child', driveId: '', isSharedDrive: false }],
      hasMore: true,
      isLoading: false,
      isLoadingMore: false,
      errorMessage: '',
      searchKeyword: '',
      canSelectCurrentFolder: true
    });
    const crumbHtml = mockDoc.getElementById('folderBreadcrumbs').innerHTML;
    assert.ok(crumbHtml.includes('truncate flex-shrink-0'), '末尾パンくず span に flex-shrink-0 が付与されていること');
    assert.strictEqual(mockDoc.getElementById('selectCurrentFolderBtn').disabled, false);
    assert.strictEqual(mockDoc.getElementById('selectCurrentFolderBtn').classList.contains('opacity-50'), false);
    assert.strictEqual(mockDoc.getElementById('folderLoadMoreWrap').classList.contains('hidden'), false);

    domUi.renderFolderBrowserState({
      space: 'MY_DRIVE',
      breadcrumbs: [{ id: 'root', name: 'マイドライブ', driveId: '' }],
      items: [],
      hasMore: false,
      isLoading: false,
      isLoadingMore: false,
      errorMessage: '',
      searchKeyword: '検索語',
      canSelectCurrentFolder: false
    });
    const searchCrumbHtml = mockDoc.getElementById('folderBreadcrumbs').innerHTML;
    assert.ok(searchCrumbHtml.includes('text-slate-500 flex-shrink-0'), '検索結果ラベル span に flex-shrink-0 が付与されていること');
    assert.ok(searchCrumbHtml.includes('truncate flex-shrink-0'), '検索語 span に flex-shrink-0 が付与されていること');
    assert.strictEqual(mockDoc.getElementById('selectCurrentFolderBtn').disabled, true);
    assert.strictEqual(mockDoc.getElementById('selectCurrentFolderBtn').classList.contains('opacity-50'), true);
  });
});

// ====================================================
// 9. PreviewStabilizer 単体・DomUiAdapter 結合テスト
// ====================================================
describe('9. PreviewStabilizer 単体・DomUiAdapter 結合テスト (js/preview-stabilizer.js / js/app.js)', () => {
  const PreviewStabilizer = require(path.join(ROOT_DIR, 'js/preview-stabilizer.js'));
  const { createDomUiAdapter } = require(path.join(ROOT_DIR, 'js/app.js'));

  /**
   * Node.js 単体・結合テスト用の忠実なインメモリ DOM モックを構築する
   */
  function createTestDom(options = {}) {
    const styleMap = new Map();
    const listenersMap = new Map();
    const spies = {
      innerHtmlWrites: 0,
      scriptCreations: 0
    };

    function makeNodeBase(nodeType) {
      return {
        nodeType,
        parentNode: null,
        childNodes: []
      };
    }

    function createTextNode(text) {
      const tn = makeNodeBase(3);
      tn.nodeValue = String(text);
      return tn;
    }

    function matchSingleSelector(el, sel) {
      const m = sel.trim().match(/^([a-z0-9*]+)?(?:\[([a-z0-9_-]+)(?:=["']([^"']*)["'])?\])?$/i);
      if (!m) return false;
      const reqTag = m[1] ? m[1].toUpperCase() : null;
      const reqAttr = m[2] || null;
      const reqVal = m[3];
      if (reqTag && reqTag !== '*' && el.tagName !== reqTag) return false;
      if (reqAttr) {
        if (!el.hasAttribute(reqAttr)) return false;
        if (reqVal !== undefined && el.getAttribute(reqAttr) !== reqVal) return false;
      }
      return true;
    }

    function createElement(tagName) {
      const upperTag = String(tagName).toUpperCase();
      if (upperTag === 'SCRIPT') {
        spies.scriptCreations++;
      }
      const attrs = new Map();
      const styleObj = {};
      let textContentVal = '';
      let rectVal = { width: 320, height: 40, left: 0, right: 320, top: 0, bottom: 40 };

      const el = {
        nodeType: 1,
        tagName: upperTag,
        parentNode: null,
        childNodes: [],
        get children() {
          return this.childNodes.filter((c) => c.nodeType === 1);
        },
        get firstChild() {
          return this.childNodes[0] || null;
        },
        style: styleObj,
        clientWidth: 320,
        scrollWidth: 320,
        scrollLeft: 0,
        open: upperTag === 'DETAILS' ? false : undefined,
        offsetParent: (upperTag === 'BODY' || upperTag === 'HTML') ? null : {},
        get id() {
          return attrs.get('id') || '';
        },
        set id(v) {
          if (v === '' || v === null || v === undefined) attrs.delete('id');
          else attrs.set('id', String(v));
        },
        get hidden() {
          return attrs.has('hidden');
        },
        set hidden(v) {
          if (v) attrs.set('hidden', '');
          else attrs.delete('hidden');
        },
        get textContent() {
          return textContentVal;
        },
        set textContent(v) {
          textContentVal = String(v);
        },
        get innerHTML() {
          return '';
        },
        set innerHTML(_v) {
          spies.innerHtmlWrites++;
        },
        set outerHTML(_v) {
          spies.innerHtmlWrites++;
        },
        insertAdjacentHTML() {
          spies.innerHtmlWrites++;
        },
        getAttribute(name) {
          return attrs.has(name) ? attrs.get(name) : null;
        },
        setAttribute(name, val) {
          attrs.set(name, String(val));
        },
        removeAttribute(name) {
          attrs.delete(name);
        },
        hasAttribute(name) {
          return attrs.has(name);
        },
        appendChild(child) {
          if (child.parentNode && typeof child.parentNode.removeChild === 'function') {
            child.parentNode.removeChild(child);
          }
          child.parentNode = this;
          this.childNodes.push(child);
          return child;
        },
        insertBefore(newNode, refNode) {
          if (!refNode) return this.appendChild(newNode);
          if (newNode.parentNode && typeof newNode.parentNode.removeChild === 'function') {
            newNode.parentNode.removeChild(newNode);
          }
          const idx = this.childNodes.indexOf(refNode);
          if (idx === -1) return this.appendChild(newNode);
          newNode.parentNode = this;
          this.childNodes.splice(idx, 0, newNode);
          return newNode;
        },
        removeChild(child) {
          const idx = this.childNodes.indexOf(child);
          if (idx >= 0) {
            this.childNodes.splice(idx, 1);
            child.parentNode = null;
          }
          return child;
        },
        getBoundingClientRect() {
          return typeof rectVal === 'function' ? rectVal() : Object.assign({}, rectVal);
        },
        setRect(r) {
          rectVal = r;
        },
        setComputedStyle(cs) {
          styleMap.set(el, Object.assign({
            display: upperTag === 'TABLE' ? 'table' : (upperTag === 'SPAN' || upperTag === 'A' || upperTag === 'CODE' ? 'inline' : 'block'),
            position: 'static',
            overflowX: 'visible',
            minWidth: 'auto',
            whiteSpace: 'normal',
            flexShrink: '1',
            flexGrow: '0',
            flexBasis: 'auto',
            paddingLeft: '0px',
            paddingRight: '0px',
            marginLeft: '0px',
            marginRight: '0px'
          }, cs));
        },
        addEventListener(type, fn, capture) {
          const key = `${type}:${Boolean(capture)}`;
          if (!listenersMap.has(el)) listenersMap.set(el, new Map());
          const m = listenersMap.get(el);
          if (!m.has(key)) m.set(key, []);
          m.get(key).push(fn);
        },
        removeEventListener(type, fn, capture) {
          const key = `${type}:${Boolean(capture)}`;
          const m = listenersMap.get(el);
          if (!m || !m.has(key)) return;
          m.set(key, m.get(key).filter((f) => f !== fn));
        }
      };

      el.setComputedStyle({});
      return el;
    }

    const documentElement = createElement('HTML');
    const head = options.withoutHead ? null : createElement('HEAD');
    const body = options.withoutBody ? null : createElement('BODY');
    if (head) documentElement.appendChild(head);
    if (body) documentElement.appendChild(body);
    documentElement.clientWidth = options.viewportWidth || 375;
    documentElement.setRect({ width: options.viewportWidth || 375, height: 800, left: 0, right: options.viewportWidth || 375, top: 0, bottom: 800 });
    if (body) {
      body.clientWidth = options.viewportWidth || 375;
      body.setRect({ width: options.viewportWidth || 375, height: 800, left: 0, right: options.viewportWidth || 375, top: 0, bottom: 800 });
    }

    const docListeners = new Map();
    const winListeners = new Map();

    const doc = {
      documentElement: options.withoutRoot ? null : documentElement,
      head,
      body: options.withoutRoot ? null : body,
      createElement,
      createTextNode,
      spies,
      getComputedStyle(el) {
        return styleMap.get(el) || {};
      },
      querySelectorAll(selector) {
        const matched = [];
        const root = doc.documentElement || doc.body;
        if (!root) return matched;
        (function walk(node) {
          if (!node || node.nodeType !== 1) return;
          if (matchSingleSelector(node, selector)) matched.push(node);
          for (const c of node.children) walk(c);
        })(root);
        return matched;
      },
      querySelector(selector) {
        return doc.querySelectorAll(selector)[0] || null;
      },
      getElementById(id) {
        const root = doc.documentElement || doc.body;
        if (!root) return null;
        let found = null;
        (function walk(node) {
          if (!node || node.nodeType !== 1 || found) return;
          if (node.id === id) { found = node; return; }
          for (const c of node.children) walk(c);
        })(root);
        return found;
      },
      addEventListener(type, fn, capture) {
        const key = `${type}:${Boolean(capture)}`;
        if (!docListeners.has(key)) docListeners.set(key, []);
        docListeners.get(key).push(fn);
      },
      removeEventListener(type, fn, capture) {
        const key = `${type}:${Boolean(capture)}`;
        if (!docListeners.has(key)) return;
        docListeners.set(key, docListeners.get(key).filter((f) => f !== fn));
      },
      dispatch(type, evt, capture) {
        const key = `${type}:${Boolean(capture)}`;
        const fns = (docListeners.get(key) || []).slice();
        fns.forEach((fn) => fn(evt || { type }));
      },
      getListenerCount(type, capture) {
        const key = `${type}:${Boolean(capture)}`;
        return (docListeners.get(key) || []).length;
      }
    };

    const win = {
      innerWidth: options.viewportWidth || 375,
      getComputedStyle: doc.getComputedStyle,
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, []);
        winListeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (!winListeners.has(type)) return;
        winListeners.set(type, winListeners.get(type).filter((f) => f !== fn));
      },
      dispatch(type) {
        const fns = (winListeners.get(type) || []).slice();
        fns.forEach((fn) => fn({ type }));
      },
      getListenerCount(type) {
        return (winListeners.get(type) || []).length;
      }
    };

    doc.defaultView = win;
    return { doc, win, documentElement, head, body, createElement, createTextNode, spies };
  }

  it('公開定数・ensureBaseStyles の末尾挿入/冪等性/ID衝突回避/innerHTML・script不使用が保証されること', () => {
    assert.strictEqual(PreviewStabilizer.STYLE_ELEMENT_ID, 'http-viewer-preview-stabilizer');
    assert.strictEqual(PreviewStabilizer.STYLE_MARKER_ATTR, 'data-hv-stabilizer');
    assert.strictEqual(PreviewStabilizer.MAX_SCAN_ELEMENTS, 5000);
    assert.strictEqual(PreviewStabilizer.RESIZE_DEBOUNCE_MS, 100);

    // 1) head あり
    const env1 = createTestDom();
    const s1 = PreviewStabilizer.ensureBaseStyles(env1.doc);
    const s1Again = PreviewStabilizer.ensureBaseStyles(env1.doc);
    assert.strictEqual(s1, s1Again);
    assert.strictEqual(s1.parentNode, env1.head);
    assert.strictEqual(env1.head.children[env1.head.children.length - 1], s1);
    assert.strictEqual(s1.id, PreviewStabilizer.STYLE_ELEMENT_ID);
    assert.strictEqual(s1.getAttribute(PreviewStabilizer.STYLE_MARKER_ATTR), '1');
    assert.ok(s1.textContent.includes(':where(html)'));
    assert.ok(s1.textContent.includes('-webkit-text-size-adjust: 100%'));
    assert.ok(s1.textContent.includes('text-size-adjust: 100%'));
    assert.ok(s1.textContent.includes(':where([data-hv-scroll-table="1"]:not([hidden]))'));
    assert.ok(s1.textContent.includes('[data-hv-table-wrapper="1"]'));
    assert.strictEqual(s1.textContent.includes(':not(#'), false, '詳細度を肥大化させる ID セレクタを含まないこと');
    assert.strictEqual(env1.spies.innerHtmlWrites, 0);
    assert.strictEqual(env1.spies.scriptCreations, 0);

    // 2) head なし -> documentElement 末尾
    const env2 = createTestDom({ withoutHead: true });
    const s2 = PreviewStabilizer.ensureBaseStyles(env2.doc);
    assert.strictEqual(s2.parentNode, env2.documentElement);
    assert.strictEqual(env2.documentElement.children[env2.documentElement.children.length - 1], s2);

    // 3) head なし & documentElement が body のみ（documentElement === body モック）
    const env3 = createTestDom({ withoutHead: true });
    env3.doc.documentElement = null;
    const s3 = PreviewStabilizer.ensureBaseStyles(env3.doc);
    assert.strictEqual(s3.parentNode, env3.body);

    // 4) 同 ID の既存 div 要素がある場合でも上書きせず、id 衝突回避しつつ data-hv-stabilizer 属性で冪等管理すること
    const env4 = createTestDom();
    const conflictDiv = env4.createElement('DIV');
    conflictDiv.id = PreviewStabilizer.STYLE_ELEMENT_ID;
    conflictDiv.textContent = '既存コンテンツ';
    env4.body.appendChild(conflictDiv);

    const s4 = PreviewStabilizer.ensureBaseStyles(env4.doc);
    const s4Again = PreviewStabilizer.ensureBaseStyles(env4.doc);
    assert.strictEqual(s4, s4Again);
    assert.strictEqual(s4.id, '', '衝突時は id を付与しないこと');
    assert.strictEqual(conflictDiv.textContent, '既存コンテンツ');
    assert.strictEqual(env4.doc.querySelectorAll('style[data-hv-stabilizer="1"]').length, 1);
  });

  it('Phase 1: 安全 min-width: 0 の対象限定・6除外条件・UNRESOLVED-001 自己0px誤除外防止が動作すること', () => {
    const env = createTestDom({ viewportWidth: 375 });
    const flexContainer = env.createElement('DIV');
    flexContainer.setComputedStyle({ display: 'flex' });
    flexContainer.clientWidth = 375;
    flexContainer.setRect({ width: 375, height: 600, left: 0, right: 375, top: 0, bottom: 600 });
    env.body.appendChild(flexContainer);

    // 適用対象 (a)+(b): 可変 main + details
    const mainEl = env.createElement('MAIN');
    mainEl.setComputedStyle({ display: 'block', flexGrow: '1', minWidth: 'auto' });
    const fold = env.createElement('DETAILS');
    mainEl.appendChild(fold);
    flexContainer.appendChild(mainEl);

    // 適用対象 (c): 実測超過かつ block 構造（明示 min-width なし、flexGrow: 0、子要素2つ）
    const overflowBlock = env.createElement('DIV');
    overflowBlock.setComputedStyle({ display: 'block', flexGrow: '0', minWidth: 'auto' });
    overflowBlock.scrollWidth = 520;
    overflowBlock.setRect({ width: 520, height: 40, left: 0, right: 520, top: 0, bottom: 40 });
    overflowBlock.appendChild(env.createElement('SPAN'));
    overflowBlock.appendChild(env.createElement('SPAN'));
    flexContainer.appendChild(overflowBlock);

    // 除外1: flex-shrink: 0
    const fixedSide = env.createElement('DIV');
    fixedSide.setComputedStyle({ display: 'block', flexShrink: '0', flexGrow: '0' });
    fixedSide.appendChild(env.createElement('P'));
    flexContainer.appendChild(fixedSide);

    // 除外2: 明示 min-width
    const explicitMw = env.createElement('DIV');
    explicitMw.setComputedStyle({ display: 'block', flexGrow: '1', minWidth: '160px' });
    explicitMw.appendChild(env.createElement('P'));
    flexContainer.appendChild(explicitMw);

    // 除外3: white-space: nowrap
    const nowrapEl = env.createElement('DIV');
    nowrapEl.setComputedStyle({ display: 'block', flexGrow: '1', whiteSpace: 'nowrap' });
    nowrapEl.appendChild(env.createElement('SPAN'));
    nowrapEl.appendChild(env.createElement('SPAN'));
    flexContainer.appendChild(nowrapEl);

    // 除外4: 単一テキストのみの小型ラベル div (hasBlockStructure === false)
    const labelDiv = env.createElement('DIV');
    labelDiv.setComputedStyle({ display: 'block', flexGrow: '1' });
    labelDiv.appendChild(env.createTextNode('Status'));
    flexContainer.appendChild(labelDiv);

    // 除外5: button / input / svg / img / 単一テキスト a
    const btn = env.createElement('BUTTON');
    btn.setComputedStyle({ display: 'inline-block', flexGrow: '1' });
    const linkLeaf = env.createElement('A');
    linkLeaf.setAttribute('href', 'https://example.com');
    linkLeaf.setComputedStyle({ display: 'inline-block', flexGrow: '1' });
    flexContainer.appendChild(btn);
    flexContainer.appendChild(linkLeaf);

    // 除外6: position: fixed
    const fixedPos = env.createElement('DIV');
    fixedPos.setComputedStyle({ display: 'block', position: 'fixed', flexGrow: '1' });
    fixedPos.appendChild(env.createElement('P'));
    flexContainer.appendChild(fixedPos);

    // 除外7: 横スクロールカルーセル & overflow-x: hidden スライダー配下
    const carousel = env.createElement('DIV');
    carousel.setComputedStyle({ display: 'flex', overflowX: 'auto' });
    const card = env.createElement('DIV');
    card.setComputedStyle({ display: 'block', flexGrow: '1' });
    card.appendChild(env.createElement('P'));
    carousel.appendChild(card);
    env.body.appendChild(carousel);

    const slider = env.createElement('DIV');
    slider.setComputedStyle({ display: 'flex', overflowX: 'hidden' });
    const slide = env.createElement('DIV');
    slide.setComputedStyle({ display: 'block', flexGrow: '1' });
    slide.appendChild(env.createElement('P'));
    slider.appendChild(slide);
    env.body.appendChild(slider);

    const rep1 = PreviewStabilizer.stabilizeDocument(env.doc, { windowObj: env.win });
    assert.strictEqual(rep1.applied, true);
    assert.strictEqual(mainEl.getAttribute('data-hv-minwidth-zero'), '1');
    assert.strictEqual(overflowBlock.getAttribute('data-hv-minwidth-zero'), '1');
    assert.strictEqual(fixedSide.getAttribute('data-hv-minwidth-zero'), null);
    assert.strictEqual(explicitMw.getAttribute('data-hv-minwidth-zero'), null);
    assert.strictEqual(nowrapEl.getAttribute('data-hv-minwidth-zero'), null);
    assert.strictEqual(labelDiv.getAttribute('data-hv-minwidth-zero'), null);
    assert.strictEqual(btn.getAttribute('data-hv-minwidth-zero'), null);
    assert.strictEqual(linkLeaf.getAttribute('data-hv-minwidth-zero'), null);
    assert.strictEqual(fixedPos.getAttribute('data-hv-minwidth-zero'), null);
    assert.strictEqual(card.getAttribute('data-hv-minwidth-zero'), null);
    assert.strictEqual(slide.getAttribute('data-hv-minwidth-zero'), null);

    // UNRESOLVED-001 検証: 注入 CSS により minWidth が '0px' と計算される再走査時でも自己除外されず維持されること
    mainEl.setComputedStyle({ display: 'block', flexGrow: '1', minWidth: '0px' });
    overflowBlock.setComputedStyle({ display: 'block', flexGrow: '0', minWidth: '0px' });
    overflowBlock.setRect({ width: 375, height: 40, left: 0, right: 375, top: 0, bottom: 40 }); // 圧縮で見た目の幅は収まったが scrollWidth は 520 のまま
    const rep2 = PreviewStabilizer.stabilizeDocument(env.doc, { windowObj: env.win });
    assert.strictEqual(rep2.applied, true);
    assert.strictEqual(mainEl.getAttribute('data-hv-minwidth-zero'), '1', '再走査時も 0px で自己除外されないこと');
    assert.strictEqual(overflowBlock.getAttribute('data-hv-minwidth-zero'), '1', '(c) は scrollWidth 超過継続中なら維持されること');

    // 後からインライン style.minWidth が指定された場合は解除され、(c) の scrollWidth が収まったら解除されること
    mainEl.style.minWidth = '200px';
    overflowBlock.scrollWidth = 300;
    const rep3 = PreviewStabilizer.stabilizeDocument(env.doc, { windowObj: env.win });
    assert.strictEqual(rep3.applied, true);
    assert.strictEqual(mainEl.getAttribute('data-hv-minwidth-zero'), null);
    assert.strictEqual(overflowBlock.getAttribute('data-hv-minwidth-zero'), null);
  });

  it('Phase 2a / 2b 二段階救済・非表示表非強制・ネスト抑止・scrollLeft 維持・長文折返し・有効親基準が正しく機能すること', () => {
    const env = createTestDom({ viewportWidth: 360 });
    const panel = env.createElement('DIV');
    panel.clientWidth = 340;
    panel.setRect({ width: 360, height: 800, left: 0, right: 360, top: 0, bottom: 800 });
    panel.setComputedStyle({ display: 'block', paddingLeft: '10px', paddingRight: '10px' });
    env.body.appendChild(panel);

    // 1) inline / contents / clientWidth===0 を挟んだ裸超過 table -> Phase 2a で収まる場合はラッパー不使用
    const zeroDiv = env.createElement('DIV');
    zeroDiv.clientWidth = 0;
    const inlineSpan = env.createElement('SPAN');
    inlineSpan.setComputedStyle({ display: 'inline' });
    const bareTable = env.createElement('TABLE');
    bareTable.clientWidth = 340;
    bareTable.scrollWidth = 600;
    bareTable.setRect(() => (
      bareTable.hasAttribute('data-hv-scroll-table')
        ? { width: 340, height: 100, left: 10, right: 350, top: 0, bottom: 100 }
        : { width: 600, height: 100, left: 10, right: 610, top: 0, bottom: 100 }
    ));
    // ネストした内側 table
    const nestedTable = env.createElement('TABLE');
    nestedTable.scrollWidth = 500;
    nestedTable.setRect({ width: 500, height: 40, left: 10, right: 510, top: 0, bottom: 40 });
    bareTable.appendChild(nestedTable);

    inlineSpan.appendChild(bareTable);
    zeroDiv.appendChild(inlineSpan);
    panel.appendChild(zeroDiv);

    // 2) 詳細度負けして Phase 2a 後も幅超過が残る table -> Phase 2b 暫定ラップ発動
    const strongTable = env.createElement('TABLE');
    strongTable.scrollWidth = 520;
    strongTable.setRect({ width: 520, height: 100, left: 10, right: 530, top: 100, bottom: 200 });
    panel.appendChild(strongTable);

    // 3) 非表示表 (.hidden display:none / [hidden]) -> 一切保護・表示変更しない
    const hiddenCssTable = env.createElement('TABLE');
    hiddenCssTable.setComputedStyle({ display: 'none' });
    hiddenCssTable.offsetParent = null;
    hiddenCssTable.scrollWidth = 600;
    hiddenCssTable.setRect({ width: 600, height: 100, left: 0, right: 600, top: 0, bottom: 100 });
    panel.appendChild(hiddenCssTable);

    const hiddenAttrTable = env.createElement('TABLE');
    hiddenAttrTable.hidden = true;
    hiddenAttrTable.offsetParent = null;
    panel.appendChild(hiddenAttrTable);

    // 4) 既存 .table-wrap 内表 vs article 内包広域 overflow-x: auto
    const existingWrap = env.createElement('DIV');
    existingWrap.setComputedStyle({ display: 'block', overflowX: 'auto' });
    const insideWrapTable = env.createElement('TABLE');
    insideWrapTable.scrollWidth = 600;
    insideWrapTable.setRect({ width: 600, height: 80, left: 10, right: 610, top: 0, bottom: 80 });
    existingWrap.appendChild(insideWrapTable);
    panel.appendChild(existingWrap);

    const wideOuterScroll = env.createElement('DIV');
    wideOuterScroll.clientWidth = 340;
    wideOuterScroll.setRect({ width: 340, height: 100, left: 10, right: 350, top: 0, bottom: 100 });
    wideOuterScroll.setComputedStyle({ display: 'block', overflowX: 'auto' });
    const art = env.createElement('ARTICLE');
    art.clientWidth = 340;
    art.setRect({ width: 340, height: 100, left: 10, right: 350, top: 0, bottom: 100 });
    const bareInArt = env.createElement('TABLE');
    bareInArt.scrollWidth = 500;
    bareInArt.setRect(() => (
      bareInArt.hasAttribute('data-hv-scroll-table')
        ? { width: 340, height: 50, left: 10, right: 350, top: 0, bottom: 50 }
        : { width: 500, height: 50, left: 10, right: 510, top: 0, bottom: 50 }
    ));
    art.appendChild(bareInArt);
    wideOuterScroll.appendChild(art);
    panel.appendChild(wideOuterScroll);

    // 5) 裸 pre と長文リーフ div / pre内 code
    const barePre = env.createElement('PRE');
    barePre.clientWidth = 340;
    barePre.scrollWidth = 700;
    barePre.setRect({ width: 340, height: 40, left: 10, right: 350, top: 0, bottom: 40 });
    const codeInPre = env.createElement('CODE');
    codeInPre.setRect({ width: 700, height: 20, left: 10, right: 710, top: 0, bottom: 20 });
    barePre.appendChild(codeInPre);
    panel.appendChild(barePre);

    const leafUrlDiv = env.createElement('DIV');
    leafUrlDiv.appendChild(env.createTextNode('https://example.com/' + 'a'.repeat(100)));
    leafUrlDiv.setRect({ width: 650, height: 20, left: 10, right: 660, top: 0, bottom: 20 });
    panel.appendChild(leafUrlDiv);

    const rep = PreviewStabilizer.stabilizeDocument(env.doc, { windowObj: env.win });
    assert.strictEqual(rep.applied, true);
    assert.strictEqual(bareTable.getAttribute('data-hv-scroll-table'), '1');
    assert.strictEqual(nestedTable.getAttribute('data-hv-scroll-table'), null, 'ネスト内側表へ重複付与しないこと');
    assert.strictEqual(strongTable.parentNode.getAttribute('data-hv-table-wrapper'), '1');
    assert.strictEqual(strongTable.getAttribute('data-hv-scroll-table'), null);
    assert.strictEqual(hiddenCssTable.getAttribute('data-hv-scroll-table'), null);
    assert.strictEqual(hiddenAttrTable.getAttribute('data-hv-scroll-table'), null);
    assert.strictEqual(insideWrapTable.getAttribute('data-hv-scroll-table'), null, '既存ラッパー内表は非保護維持');
    assert.strictEqual(bareInArt.getAttribute('data-hv-scroll-table'), '1', 'majorDocShell 内包外枠配下は保護すること');
    assert.strictEqual(barePre.getAttribute('data-hv-scroll-pre'), '1');
    assert.strictEqual(codeInPre.getAttribute('data-hv-wrap-text'), null, 'pre 内 code は強制折返ししないこと');
    assert.strictEqual(leafUrlDiv.getAttribute('data-hv-wrap-text'), '1');

    // scrollLeft 維持と境界 +1 / +2 判定（左右マージン含む）
    const wrapper = strongTable.parentNode;
    wrapper.clientWidth = 340;
    wrapper.scrollWidth = 520;
    wrapper.scrollLeft = 80;
    bareTable.scrollLeft = 65;

    // 境界 +2px 超過 -> ラッパー維持・scrollLeft 保持
    strongTable.scrollWidth = 322;
    strongTable.setRect({ width: 322, height: 100, left: 10, right: 332, top: 0, bottom: 100 });
    strongTable.setComputedStyle({ display: 'table', marginLeft: '10px', marginRight: '10px' }); // 322 + 20 = 342 > 340 + 1
    wrapper.scrollWidth = 342;
    PreviewStabilizer.stabilizeDocument(env.doc, { windowObj: env.win });
    assert.strictEqual(strongTable.parentNode, wrapper, '+2px 超過中はアンラップしないこと');
    assert.strictEqual(wrapper.scrollLeft, 80, 'scrollLeft が維持されること');
    assert.strictEqual(bareTable.scrollLeft, 65, 'bareTable の scrollLeft も維持されること');

    // 境界 +1px 以内かつ両立 -> 安全アンラップ
    strongTable.scrollWidth = 321;
    strongTable.setRect({ width: 321, height: 100, left: 10, right: 331, top: 0, bottom: 100 }); // 321 + 20 = 341 <= 340 + 1
    wrapper.scrollWidth = 341;
    PreviewStabilizer.stabilizeDocument(env.doc, { windowObj: env.win });
    assert.strictEqual(strongTable.parentNode, panel, '+1px 境界内ではアンラップされること');

    // 動的非表示化で bareTable の data-hv-scroll-table が即解除されること
    bareTable.hidden = true;
    bareTable.offsetParent = null;
    PreviewStabilizer.stabilizeDocument(env.doc, { windowObj: env.win });
    assert.strictEqual(bareTable.getAttribute('data-hv-scroll-table'), null);
  });

  it('attachPreviewFrame: IDLE/DESTROYED 時 refresh no-op・toggle capture・限定 MutationObserver・共有デバウンス・reset/destroy 解放が動作すること', () => {
    const env = createTestDom({ viewportWidth: 375 });
    const table = env.createElement('TABLE');
    table.scrollWidth = 600;
    table.setRect({ width: 600, height: 50, left: 0, right: 600, top: 0, bottom: 50 });
    env.body.appendChild(table);

    let frameListeners = {};
    let scheduledTimers = [];
    let nextTimerId = 1;
    let scheduledRafs = [];
    let nextRafId = 1;
    let moInstance = null;
    let roCallback = null;
    let roDisconnected = false;

    class MockMO {
      constructor(cb) {
        this.cb = cb;
        this.records = [];
        this.disconnected = false;
        this.observeOptions = null;
        moInstance = this;
      }
      observe(_target, opts) { this.observeOptions = opts; }
      disconnect() { this.disconnected = true; }
      takeRecords() { const r = this.records; this.records = []; return r; }
    }

    class MockRO {
      constructor(cb) { roCallback = cb; }
      observe() {}
      disconnect() { roDisconnected = true; }
    }

    const mockFrame = {
      srcdoc: '<html><body><p>ok</p></body></html>',
      contentDocument: env.doc,
      contentWindow: env.win,
      clientWidth: 375,
      getAttribute: () => null,
      addEventListener(type, fn) { frameListeners[type] = fn; },
      removeEventListener(type, fn) { if (frameListeners[type] === fn) delete frameListeners[type]; }
    };

    const handle = PreviewStabilizer.attachPreviewFrame(mockFrame, {
      MutationObserver: MockMO,
      ResizeObserver: MockRO,
      setTimeout: (fn, ms) => {
        const id = nextTimerId++;
        scheduledTimers.push({ id, fn, ms, cleared: false });
        return id;
      },
      clearTimeout: (id) => {
        const t = scheduledTimers.find((x) => x.id === id);
        if (t) t.cleared = true;
      },
      requestAnimationFrame: (fn) => {
        const id = nextRafId++;
        scheduledRafs.push({ id, fn, cancelled: false });
        return id;
      },
      cancelAnimationFrame: (id) => {
        const r = scheduledRafs.find((x) => x.id === id);
        if (r) r.cancelled = true;
      }
    });

    assert.strictEqual(handle.isAttached, true);
    // IDLE 状態の refresh() は完全 no-op
    assert.strictEqual(handle.refresh(), null);
    assert.strictEqual(table.getAttribute('data-hv-scroll-table'), null);
    assert.strictEqual(handle.getStats(), null);

    // load で ACTIVE_DOCUMENT 遷移
    frameListeners.load();
    assert.strictEqual(table.parentNode.getAttribute('data-hv-table-wrapper'), '1');
    assert.strictEqual(env.doc.getListenerCount('toggle', true), 1, 'toggle は capture=true で登録されること');
    assert.strictEqual(env.win.getListenerCount('resize'), 1);
    assert.deepStrictEqual(moInstance.observeOptions, {
      attributes: true,
      attributeFilter: ['open', 'hidden', 'style', 'class', 'aria-expanded'],
      subtree: true,
      childList: false
    });

    // 同フレーム内の toggle 3連打 -> rAF 1件へ集約
    env.doc.dispatch('toggle', { type: 'toggle' }, true);
    env.doc.dispatch('toggle', { type: 'toggle' }, true);
    env.doc.dispatch('toggle', { type: 'toggle' }, true);
    assert.strictEqual(scheduledRafs.filter((r) => !r.cancelled).length, 1);
    scheduledRafs[0].fn();

    // open/aria-expanded は rAF 即時、style/class・resize・ResizeObserver は 100ms 共有デバウンスへ集約
    scheduledRafs.length = 0;
    moInstance.cb([{ type: 'attributes', attributeName: 'aria-expanded' }]);
    assert.strictEqual(scheduledRafs.length, 1);
    scheduledRafs[0].fn();

    // 非監視属性および childList は無視
    scheduledRafs.length = 0;
    moInstance.cb([{ type: 'attributes', attributeName: 'data-custom' }, { type: 'childList' }]);
    assert.strictEqual(scheduledRafs.length, 0);
    assert.strictEqual(scheduledTimers.length, 0);

    // style / resize / ResizeObserver 混在で単一タイマー延長集約
    moInstance.cb([{ type: 'attributes', attributeName: 'style' }]);
    env.win.dispatch('resize');
    roCallback([{ contentRect: { width: 400 } }]);
    const activeTimers = scheduledTimers.filter((t) => !t.cleared);
    assert.strictEqual(activeTimers.length, 1, '単一の共有デバウンスタイマーのみ残ること');

    // reset() で全リスナー・Observer・タイマー/rAF が解放され IDLE に戻ること
    handle.reset();
    assert.strictEqual(env.doc.getListenerCount('toggle', true), 0);
    assert.strictEqual(env.win.getListenerCount('resize'), 0);
    assert.strictEqual(moInstance.disconnected, true);
    assert.strictEqual(scheduledTimers.every((t) => t.cleared), true);
    assert.strictEqual(scheduledRafs.every((r) => r.cancelled), true);
    assert.strictEqual(handle.refresh(), null);

    // destroy() で frame リスナー・ResizeObserver も全解放され以降すべて no-op
    handle.destroy();
    assert.strictEqual(Boolean(frameListeners.load), false);
    assert.strictEqual(roDisconnected, true);
    assert.strictEqual(handle.refresh(), null);
  });

  it('DomUiAdapter 統合: resetPreview/setPreviewContent 連携・switchMobileView 可視化時 refresh・PC復帰時 w-full 除去が動作すること', () => {
    const env = createTestDom({ viewportWidth: 375 });
    const table = env.createElement('TABLE');
    table.scrollWidth = 560;
    table.setRect({ width: 560, height: 60, left: 0, right: 560, top: 0, bottom: 60 });
    env.body.appendChild(table);

    function makeClassList(initial = []) {
      const set = new Set(initial);
      return {
        add: (...names) => names.forEach((n) => set.add(n)),
        remove: (...names) => names.forEach((n) => set.delete(n)),
        contains: (n) => set.has(n)
      };
    }

    const listPane = { classList: makeClassList() };
    const previewPane = { classList: makeClassList(['hidden', 'md:flex']) };
    let loadHandler = null;
    const mockFrame = {
      srcdoc: '',
      contentDocument: env.doc,
      contentWindow: env.win,
      getAttribute: () => null,
      addEventListener(type, fn) { if (type === 'load') loadHandler = fn; },
      removeEventListener(type, fn) { if (type === 'load' && loadHandler === fn) loadHandler = null; }
    };

    const els = new Map([
      ['listPane', listPane],
      ['previewPane', previewPane],
      ['previewFrame', mockFrame]
    ]);
    const hostDoc = {
      getElementById(id) {
        if (!els.has(id)) {
          els.set(id, { innerHTML: '', textContent: '', value: '', disabled: false, classList: makeClassList() });
        }
        return els.get(id);
      },
      querySelectorAll: () => []
    };

    const prevWindow = global.window;
    global.window = { innerWidth: 375 };
    try {
      const ui = createDomUiAdapter(hostDoc);
      const rawHtml = '<!DOCTYPE html><html><body><div>RAW</div></body></html>';

      // 1) setPreviewContent は生 HTML 非改変
      ui.setPreviewContent(rawHtml);
      assert.strictEqual(mockFrame.srcdoc, rawHtml);

      // load 前の IDLE 状態での switchMobileView は安全 no-op（例外なし・過剰走査なし）
      ui.switchMobileView('list');
      assert.strictEqual(table.getAttribute('data-hv-scroll-table'), null);

      // 非表示中に load 発火 -> その後 switchMobileView('preview') で可視遷移して即時 refresh が走ること
      loadHandler();
      // いったんテーブルを追加して非表示時未安定を模擬
      const delayedTable = env.createElement('TABLE');
      delayedTable.scrollWidth = 520;
      delayedTable.setRect({ width: 520, height: 50, left: 0, right: 520, top: 0, bottom: 50 });
      env.body.appendChild(delayedTable);

      ui.switchMobileView('preview');
      assert.strictEqual(previewPane.classList.contains('hidden'), false);
      assert.strictEqual(previewPane.classList.contains('w-full'), true);
      assert.strictEqual(delayedTable.parentNode.getAttribute('data-hv-table-wrapper'), '1', 'hidden->可視遷移で即時 refresh が実行されること');

      // 2) スマホ preview 表示状態から PC 幅復帰 (innerWidth=1024) -> w-full が除去されること
      global.window.innerWidth = 1024;
      ui.switchMobileView(ui.getCurrentMobileView());
      assert.strictEqual(previewPane.classList.contains('w-full'), false, 'PC 復帰時に previewPane から w-full が除去されること');
      assert.strictEqual(previewPane.classList.contains('flex'), true);

      // 3) resetPreview() で srcdoc クリア & 内部リスナー解除されること
      ui.resetPreview();
      assert.strictEqual(mockFrame.srcdoc, '');
      assert.strictEqual(env.doc.getListenerCount('toggle', true), 0);
    } finally {
      global.window = prevWindow;
    }
  });

  it('P1回帰: Flex/Grid 子 div 内包の単一要素 (a/span/code) 長大トークンと伸び切り親 rootSpace 上界キャップおよび非破壊対照が機能すること', () => {
    const env = createTestDom({ viewportWidth: 375 });
    const longUrl = 'https://example.com/' + 'a'.repeat(120);
    const longToken = 'X'.repeat(140);

    // Case A〜C: Flex 子 div (flex: 1) > a / span / code（実測で親 div 自体が 744〜880px へ伸びた中間状態も模擬）
    const flexBox = env.createElement('DIV');
    flexBox.setComputedStyle({ display: 'flex' });
    flexBox.clientWidth = 375;
    flexBox.setRect({ width: 375, height: 200, left: 0, right: 375, top: 0, bottom: 200 });
    env.body.appendChild(flexBox);

    function makeFlexCase(childTag, text, extendedW, isLink) {
      const wrapDiv = env.createElement('DIV');
      wrapDiv.setComputedStyle({ display: 'block', flexGrow: '1', minWidth: 'auto' });
      wrapDiv.clientWidth = extendedW;
      wrapDiv.scrollWidth = extendedW;
      wrapDiv.setRect({ width: extendedW, height: 30, left: 0, right: extendedW, top: 0, bottom: 30 });

      const inner = env.createElement(childTag);
      if (isLink) inner.setAttribute('href', text);
      inner.appendChild(env.createTextNode(text));
      inner.scrollWidth = extendedW;
      inner.setRect({ width: extendedW, height: 20, left: 0, right: extendedW, top: 0, bottom: 20 });

      wrapDiv.appendChild(inner);
      flexBox.appendChild(wrapDiv);
      return { wrapDiv, inner };
    }

    const caseA = makeFlexCase('A', longUrl, 744, true);
    const caseB = makeFlexCase('SPAN', longToken, 810, false);
    const caseC = makeFlexCase('CODE', longToken, 860, false);

    // 対照1: 単一テキストのみの小型ラベル div（flex: 1 でも要素子 0・幅小なので除外維持）
    const labelDiv = env.createElement('DIV');
    labelDiv.setComputedStyle({ display: 'block', flexGrow: '1', minWidth: 'auto' });
    labelDiv.clientWidth = 60;
    labelDiv.scrollWidth = 60;
    labelDiv.setRect({ width: 60, height: 20, left: 0, right: 60, top: 0, bottom: 20 });
    labelDiv.appendChild(env.createTextNode('Status'));
    flexBox.appendChild(labelDiv);

    // 対照2: flex-shrink: 0 固定幅（子要素ありでも Phase 1 除外維持）
    const fixedWrap = env.createElement('DIV');
    fixedWrap.setComputedStyle({ display: 'block', flexShrink: '0', width: '120px' });
    fixedWrap.clientWidth = 120;
    fixedWrap.scrollWidth = 120;
    fixedWrap.setRect({ width: 120, height: 20, left: 0, right: 120, top: 0, bottom: 20 });
    const fixedSpan = env.createElement('SPAN');
    fixedSpan.appendChild(env.createTextNode('FixedLabel'));
    fixedSpan.scrollWidth = 100;
    fixedSpan.setRect({ width: 100, height: 20, left: 0, right: 100, top: 0, bottom: 20 });
    fixedWrap.appendChild(fixedSpan);
    flexBox.appendChild(fixedWrap);

    // Case D〜F: Grid 子 div > a / span / code（min-width: auto で 780〜945px へ膨張したケース）
    const gridBox = env.createElement('DIV');
    gridBox.setComputedStyle({ display: 'grid' });
    gridBox.clientWidth = 375;
    gridBox.setRect({ width: 375, height: 200, left: 0, right: 375, top: 200, bottom: 400 });
    env.body.appendChild(gridBox);

    function makeGridCase(childTag, text, extendedW, isLink) {
      const cellDiv = env.createElement('DIV');
      cellDiv.setComputedStyle({ display: 'block', minWidth: 'auto' });
      cellDiv.clientWidth = extendedW;
      cellDiv.scrollWidth = extendedW;
      cellDiv.setRect({ width: extendedW, height: 30, left: 80, right: 80 + extendedW, top: 0, bottom: 30 });

      const inner = env.createElement(childTag);
      if (isLink) inner.setAttribute('href', text);
      inner.appendChild(env.createTextNode(text));
      inner.scrollWidth = extendedW;
      inner.setRect({ width: extendedW, height: 20, left: 80, right: 80 + extendedW, top: 0, bottom: 20 });

      cellDiv.appendChild(inner);
      gridBox.appendChild(cellDiv);
      return { cellDiv, inner };
    }

    const caseD = makeGridCase('A', longUrl, 780, true);
    const caseE = makeGridCase('SPAN', longToken, 880, false);
    const caseF = makeGridCase('CODE', longToken, 945, false);

    // 対照3: 短文の Grid 子 div > span（超過していないため非付与）
    const shortGridCell = env.createElement('DIV');
    shortGridCell.setComputedStyle({ display: 'block', minWidth: 'auto' });
    shortGridCell.clientWidth = 100;
    shortGridCell.scrollWidth = 100;
    shortGridCell.setRect({ width: 100, height: 20, left: 0, right: 100, top: 0, bottom: 20 });
    const shortSpan = env.createElement('SPAN');
    shortSpan.appendChild(env.createTextNode('ok'));
    shortSpan.scrollWidth = 20;
    shortSpan.setRect({ width: 20, height: 20, left: 0, right: 20, top: 0, bottom: 20 });
    shortGridCell.appendChild(shortSpan);
    gridBox.appendChild(shortGridCell);

    // 対照4: カルーセル内 div > a（長大 URL でもカルーセル境界保護により非破壊）
    const carousel = env.createElement('DIV');
    carousel.setComputedStyle({ display: 'flex', overflowX: 'auto' });
    const carCard = env.createElement('DIV');
    carCard.setComputedStyle({ display: 'block', flexGrow: '1' });
    carCard.clientWidth = 600;
    carCard.scrollWidth = 600;
    carCard.setRect({ width: 600, height: 30, left: 0, right: 600, top: 0, bottom: 30 });
    const carLink = env.createElement('A');
    carLink.setAttribute('href', longUrl);
    carLink.appendChild(env.createTextNode(longUrl));
    carLink.setRect({ width: 600, height: 20, left: 0, right: 600, top: 0, bottom: 20 });
    carCard.appendChild(carLink);
    carousel.appendChild(carCard);
    env.body.appendChild(carousel);

    const rep = PreviewStabilizer.stabilizeDocument(env.doc, { windowObj: env.win });
    assert.strictEqual(rep.applied, true);

    [caseA, caseB, caseC].forEach((c, idx) => {
      assert.strictEqual(c.wrapDiv.getAttribute('data-hv-minwidth-zero'), '1', `Flex Case ${idx} の親 div に minwidth-zero が付与されること`);
      assert.strictEqual(c.inner.getAttribute('data-hv-wrap-text'), '1', `Flex Case ${idx} の内側要素に wrap-text が付与されること`);
    });
    [caseD, caseE, caseF].forEach((c, idx) => {
      assert.strictEqual(c.cellDiv.getAttribute('data-hv-minwidth-zero'), '1', `Grid Case ${idx} の親 div に minwidth-zero が付与されること`);
      assert.strictEqual(c.inner.getAttribute('data-hv-wrap-text'), '1', `Grid Case ${idx} の内側要素に wrap-text が付与されること`);
    });

    assert.strictEqual(labelDiv.getAttribute('data-hv-minwidth-zero'), null, '単一テキスト UI ラベルは引き続き除外されること');
    assert.strictEqual(fixedWrap.getAttribute('data-hv-minwidth-zero'), null, 'flex-shrink:0 固定枠は除外されること');
    assert.strictEqual(fixedSpan.getAttribute('data-hv-wrap-text'), null);
    assert.strictEqual(shortGridCell.getAttribute('data-hv-minwidth-zero'), null);
    assert.strictEqual(shortSpan.getAttribute('data-hv-wrap-text'), null);
    assert.strictEqual(carCard.getAttribute('data-hv-minwidth-zero'), null, 'カルーセル内枠は非破壊であること');
    assert.strictEqual(carLink.getAttribute('data-hv-wrap-text'), null, 'カルーセル内リンクは非破壊であること');
  });

  it('TST-035補強: createAppController.reloadPreview (50msタイマー) と連続切替の結合レースで旧世代が誤適用されないこと', async () => {
    const StorageMod = require(path.join(ROOT_DIR, 'js/storage.js'));
    const FolderResolverMod = require(path.join(ROOT_DIR, 'js/folder-resolver.js'));
    const ConfigMod = require(path.join(ROOT_DIR, 'js/config.js'));
    const AuthMod = require(path.join(ROOT_DIR, 'js/auth.js'));
    const DriveApiMod = require(path.join(ROOT_DIR, 'js/drive-api.js'));
    const PickerMod = require(path.join(ROOT_DIR, 'js/picker.js'));
    const { createAppController } = require(path.join(ROOT_DIR, 'js/app.js'));

    const store = createMockStorage();
    store.set(StorageMod.STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-race', defaultFolderId: 'fld_race' }));

    const envA = createTestDom({ viewportWidth: 375 });
    const tableA = envA.createElement('TABLE');
    tableA.scrollWidth = 600;
    tableA.setRect({ width: 600, height: 40, left: 0, right: 600, top: 0, bottom: 40 });
    envA.body.appendChild(tableA);

    const envE = createTestDom({ viewportWidth: 375 });
    const tableE = envE.createElement('TABLE');
    tableE.scrollWidth = 640;
    tableE.setRect({ width: 640, height: 40, left: 0, right: 640, top: 0, bottom: 40 });
    envE.body.appendChild(tableE);

    const htmlById = {
      file_A: '<html><body>HTML_A</body></html>',
      file_B: '<html><body>HTML_B</body></html>',
      file_E: '<html><body>HTML_E</body></html>'
    };
    const domByHtml = new Map([
      [htmlById.file_A, envA],
      [htmlById.file_E, envE]
    ]);

    function makeClassList(initial = []) {
      const set = new Set(initial);
      return {
        add: (...names) => names.forEach((n) => set.add(n)),
        remove: (...names) => names.forEach((n) => set.delete(n)),
        contains: (n) => set.has(n)
      };
    }

    let loadFn = null;
    const mockFrame = {
      srcdoc: '',
      contentDocument: null,
      contentWindow: null,
      getAttribute: () => null,
      addEventListener(type, fn) { if (type === 'load') loadFn = fn; },
      removeEventListener(type, fn) { if (type === 'load' && loadFn === fn) loadFn = null; }
    };

    const els = new Map([
      ['listPane', { classList: makeClassList() }],
      ['previewPane', { classList: makeClassList(['hidden', 'md:flex']) }],
      ['previewFrame', mockFrame]
    ]);
    const hostDoc = {
      getElementById(id) {
        if (!els.has(id)) {
          els.set(id, { innerHTML: '', textContent: '', value: '', disabled: false, classList: makeClassList(), dataset: {}, style: {} });
        }
        return els.get(id);
      },
      createElement() {
        return { innerHTML: '', textContent: '', dataset: {}, className: '', addEventListener() {}, appendChild() {} };
      },
      querySelectorAll: () => []
    };

    const authService = AuthMod.createAuthService({
      getGoogleOAuth2: () => ({
        initTokenClient: (cfg) => ({
          requestAccessToken: () => cfg.callback({ access_token: 'tok-race', expires_in: 3600 })
        })
      })
    });

    const driveApi = DriveApiMod.createDriveApiClient({
      getAccessToken: () => authService.getValidToken(),
      fetchImpl: async (url) => {
        if (url.includes('/files/fld_race?')) {
          return createMockResponse(200, { id: 'fld_race', name: 'Race Folder', mimeType: 'application/vnd.google-apps.folder', trashed: false });
        }
        if (url.includes('/files/file_A?')) return createMockResponse(200, htmlById.file_A);
        if (url.includes('/files/file_B?')) return createMockResponse(200, htmlById.file_B);
        if (url.includes('/files/file_E?')) return createMockResponse(200, htmlById.file_E);
        return createMockResponse(200, { files: [] });
      }
    });

    const prevWin = global.window;
    global.window = { innerWidth: 1024 };
    try {
      const ui = createDomUiAdapter(hostDoc);
      const controller = createAppController({
        configProvider: ConfigMod,
        storage: store,
        storageKeys: StorageMod.STORAGE_KEYS,
        folderResolver: FolderResolverMod,
        authService,
        driveApi,
        pickerService: PickerMod.createPickerService({ getGapi: () => null, getGooglePicker: () => null }),
        ui,
        getSearchString: () => ''
      });

      controller.init();
      await authService.signIn();
      await new Promise((r) => setTimeout(r, 20));

      // file_A を表示して安定化（envA が ACTIVE_DOCUMENT）
      await controller.selectFile({ id: 'file_A', name: 'a.html' });
      assert.strictEqual(mockFrame.srcdoc, htmlById.file_A);
      mockFrame.contentDocument = envA.doc;
      mockFrame.contentWindow = envA.win;
      loadFn();
      assert.strictEqual(envA.doc.getListenerCount('toggle', true), 1);

      // reloadPreview()（50ms タイマー予約）直後に file_B -> file_E へ高速連続切替
      controller.reloadPreview();
      assert.strictEqual(mockFrame.srcdoc, '', 'reloadPreview 直後は srcdoc がクリアされること');
      assert.strictEqual(envA.doc.getListenerCount('toggle', true), 0, 'reloadPreview 時 reset で envA リスナーが即解放されること');

      const pB = controller.selectFile({ id: 'file_B', name: 'b.html' });
      const pE = controller.selectFile({ id: 'file_E', name: 'e.html' });
      await Promise.all([pB, pE]);

      // 50ms タイマー満了後も最新 currentRawHtml (HTML_E) が維持され、envA が復活しないこと
      await new Promise((r) => setTimeout(r, 80));
      assert.strictEqual(mockFrame.srcdoc, htmlById.file_E);
      const targetEnv = domByHtml.get(mockFrame.srcdoc);
      mockFrame.contentDocument = targetEnv.doc;
      mockFrame.contentWindow = targetEnv.win;
      loadFn();

      assert.strictEqual(envA.doc.getListenerCount('toggle', true), 0, '旧 HTML_A のリスナーが 0 のままであること');
      assert.strictEqual(envE.doc.getListenerCount('toggle', true), 1, '最新 HTML_E のリスナーが重複なく 1 件のみ登録されること');
      assert.strictEqual(tableE.parentNode.getAttribute('data-hv-table-wrapper'), '1', '最新 HTML_E のみが整合して安定化されること');
      ui.resetPreview();
    } finally {
      global.window = prevWin;
    }
  });

  it('TST-037補強: 100ms 共有デバウンス満了から rAF 連鎖実行、および requestAnimationFrame 未定義時の setTimeout(..., 16) フォールバックが動作すること', () => {
    const env = createTestDom({ viewportWidth: 375 });
    const table = env.createElement('TABLE');
    table.scrollWidth = 580;
    table.setRect({ width: 580, height: 40, left: 0, right: 580, top: 0, bottom: 40 });
    env.body.appendChild(table);

    let frameLoad = null;
    let moInstance = null;
    const timers = [];
    const rafs = [];
    let tSeq = 1;
    let rSeq = 1;

    class MockMO {
      constructor(cb) { this.cb = cb; moInstance = this; }
      observe() {}
      disconnect() {}
      takeRecords() { return []; }
    }

    const mockFrame = {
      srcdoc: '<html><body><p>raf</p></body></html>',
      contentDocument: env.doc,
      contentWindow: env.win,
      getAttribute: () => null,
      addEventListener(type, fn) { if (type === 'load') frameLoad = fn; },
      removeEventListener(type, fn) { if (type === 'load' && frameLoad === fn) frameLoad = null; }
    };

    // 1) 100ms デバウンス満了 -> rAF 連鎖実行
    const handle1 = PreviewStabilizer.attachPreviewFrame(mockFrame, {
      MutationObserver: MockMO,
      setTimeout: (fn, ms) => {
        const entry = { id: tSeq++, fn, ms, cleared: false };
        timers.push(entry);
        return entry.id;
      },
      clearTimeout: (id) => {
        const entry = timers.find((x) => x.id === id);
        if (entry) entry.cleared = true;
      },
      requestAnimationFrame: (fn) => {
        const entry = { id: rSeq++, fn, cancelled: false };
        rafs.push(entry);
        return entry.id;
      },
      cancelAnimationFrame: (id) => {
        const entry = rafs.find((x) => x.id === id);
        if (entry) entry.cancelled = true;
      }
    });

    frameLoad();
    let csCalls = 0;
    const origGetCs = env.win.getComputedStyle;
    env.win.getComputedStyle = env.doc.getComputedStyle = (el) => { csCalls++; return origGetCs(el); };

    // style / class / resize を連打
    moInstance.cb([{ type: 'attributes', attributeName: 'style' }]);
    moInstance.cb([{ type: 'attributes', attributeName: 'class' }]);
    env.win.dispatch('resize');

    const activeDebounces = timers.filter((t) => !t.cleared);
    assert.strictEqual(activeDebounces.length, 1);
    assert.strictEqual(activeDebounces[0].ms, 100);
    assert.strictEqual(rafs.length, 0, '100ms デバウンス満了前は rAF がまだ予約されないこと');

    // 100ms タイマー満了を実行 -> rAF が 1 個連鎖予約される（まだ安定化は実行されない）
    activeDebounces[0].fn();
    assert.strictEqual(csCalls, 0, '100ms タイマー満了直後ではなく rAF 内で実行されること');
    assert.strictEqual(rafs.filter((r) => !r.cancelled).length, 1);

    // rAF 実行 -> 安定化が 1 回だけ実行される
    rafs[0].fn();
    assert.ok(csCalls > 0, 'rAF コールバックで安定化が実行されること');
    handle1.destroy();

    // 2) requestAnimationFrame 未定義環境での setTimeout(..., 16) フォールバック検証
    const prevWin = global.window;
    const prevRaf = global.requestAnimationFrame;
    const prevCancelRaf = global.cancelAnimationFrame;
    global.window = undefined;
    global.requestAnimationFrame = undefined;
    global.cancelAnimationFrame = undefined;

    const fbTimers = [];
    let fbSeq = 1;
    try {
      const handle2 = PreviewStabilizer.attachPreviewFrame(mockFrame, {
        MutationObserver: MockMO,
        setTimeout: (fn, ms) => {
          const entry = { id: fbSeq++, fn, ms, cleared: false };
          fbTimers.push(entry);
          return entry.id;
        },
        clearTimeout: (id) => {
          const entry = fbTimers.find((x) => x.id === id);
          if (entry) entry.cleared = true;
        }
      });

      frameLoad();
      env.doc.dispatch('toggle', { type: 'toggle' }, true);
      const active16 = fbTimers.filter((t) => !t.cleared);
      assert.strictEqual(active16.length, 1);
      assert.strictEqual(active16[0].ms, 16, 'rAF 不在時は setTimeout(..., 16) へフォールバックすること');

      // reset() で 16ms フォールバックタイマーも確実にキャンセルされること
      handle2.reset();
      assert.strictEqual(active16[0].cleared, true);

      // 再ロード後に 16ms タイマー満了を実行して安定化が動作すること
      frameLoad();
      csCalls = 0;
      env.doc.dispatch('toggle', { type: 'toggle' }, true);
      const next16 = fbTimers.filter((t) => !t.cleared);
      assert.strictEqual(next16.length, 1);
      assert.strictEqual(next16[0].ms, 16);
      next16[0].fn();
      assert.ok(csCalls > 0, '16ms フォールバックタイマー実行で安定化が完了すること');
      handle2.destroy();
    } finally {
      global.window = prevWin;
      global.requestAnimationFrame = prevRaf;
      global.cancelAnimationFrame = prevCancelRaf;
    }
  });

  it('TST-034補強: Node vm サンドボックス（module/exports なし・window のみ）で UMD ブラウザグローバル公開が動作すること', () => {
    const src = fs.readFileSync(path.join(ROOT_DIR, 'js/preview-stabilizer.js'), 'utf8');
    const browserWindow = {};
    const sandbox = {
      window: browserWindow,
      globalThis: browserWindow
    };
    vm.runInNewContext(src, sandbox, { filename: 'js/preview-stabilizer.js' });

    assert.ok(browserWindow.HttpViewer, 'window.HttpViewer 名前空間が作成されること');
    const Mod = browserWindow.HttpViewer.PreviewStabilizer;
    assert.ok(Mod, 'window.HttpViewer.PreviewStabilizer が公開されること');
    assert.strictEqual(Mod.STYLE_ELEMENT_ID, 'http-viewer-preview-stabilizer');
    assert.strictEqual(typeof Mod.ensureBaseStyles, 'function');
    assert.strictEqual(typeof Mod.stabilizeDocument, 'function');
    assert.strictEqual(typeof Mod.attachPreviewFrame, 'function');

    const env = createTestDom({ viewportWidth: 375 });
    const styleEl = Mod.ensureBaseStyles(env.doc);
    assert.ok(styleEl);
    assert.strictEqual(Mod.attachPreviewFrame({ srcdoc: '' }).isAttached, false);
  });

  it('TST-032補強: SVG/SCRIPT/STYLE/TEMPLATE/NOSCRIPT/display:none/閉鎖DETAILS 計6000超子孫を BFS 枝刈りし末尾可視要素まで安定化すること', () => {
    const env = createTestDom({ viewportWidth: 375 });

    const svgEl = env.createElement('SVG');
    const scriptEl = env.createElement('SCRIPT');
    const styleEl = env.createElement('STYLE');
    const templateEl = env.createElement('TEMPLATE');
    const noscriptEl = env.createElement('NOSCRIPT');
    const hiddenBlock = env.createElement('DIV');
    hiddenBlock.setComputedStyle({ display: 'none' });
    const closedDetails = env.createElement('DETAILS');
    closedDetails.open = false;
    const summaryEl = env.createElement('SUMMARY');
    closedDetails.appendChild(summaryEl);

    const prunedDescendants = [];
    const containers = [svgEl, scriptEl, styleEl, templateEl, noscriptEl, hiddenBlock, closedDetails];
    for (let i = 0; i < 900; i++) {
      for (const parent of containers) {
        const child = env.createElement('DIV');
        child.setComputedStyle({ display: 'block', flexGrow: '1' });
        child.scrollWidth = 700;
        child.setRect({ width: 700, height: 20, left: 0, right: 700, top: 0, bottom: 20 });
        parent.appendChild(child);
        prunedDescendants.push(child);
      }
    }

    containers.forEach((c) => env.body.appendChild(c));

    // 末尾に可視 details + 超過裸 table を配置
    const openDetails = env.createElement('DETAILS');
    openDetails.open = true;
    const openSummary = env.createElement('SUMMARY');
    const trailingTable = env.createElement('TABLE');
    trailingTable.scrollWidth = 650;
    trailingTable.setRect({ width: 650, height: 50, left: 0, right: 650, top: 0, bottom: 50 });
    openDetails.appendChild(openSummary);
    openDetails.appendChild(trailingTable);
    env.body.appendChild(openDetails);

    const rep = PreviewStabilizer.stabilizeDocument(env.doc, { windowObj: env.win });
    assert.strictEqual(rep.applied, true);
    assert.strictEqual(rep.truncated, false, '6,300個の枝刈り対象子孫が走査上限 5,000 を消費しないこと');
    assert.ok(rep.scannedCount < 30, `実走査数が最小に抑えられること (実測 ${rep.scannedCount})`);
    assert.strictEqual(trailingTable.parentNode.getAttribute('data-hv-table-wrapper'), '1', '末尾可視要素まで安定化されること');

    for (const d of prunedDescendants) {
      assert.strictEqual(d.getAttribute('data-hv-minwidth-zero'), null);
      assert.strictEqual(d.getAttribute('data-hv-scroll-table'), null);
      assert.strictEqual(d.getAttribute('data-hv-wrap-text'), null);
    }
  });

  it('FND-001回帰: inline-block 等 Phase 1 対象外の伸び切り親 (550px) 配下の裸 table/pre が rootSpace キャップで保護・維持され、カルーセル/ラッパー内は非破壊であること', () => {
    const env = createTestDom({ viewportWidth: 375 });

    // Phase 1 対象外の伸び切った shrink-to-fit / inline-block 親 (clientWidth=550, rect.width=550)
    const inlineBlockParent = env.createElement('DIV');
    inlineBlockParent.setComputedStyle({ display: 'inline-block' });
    inlineBlockParent.clientWidth = 550;
    inlineBlockParent.scrollWidth = 550;
    inlineBlockParent.setRect({ width: 550, height: 300, left: 0, right: 550, top: 0, bottom: 300 });
    env.body.appendChild(inlineBlockParent);

    // 1) Phase 2a で収まる裸超過 table (500px -> data-hv-scroll-table 付与後は 375px)
    const bareTable = env.createElement('TABLE');
    bareTable.clientWidth = 500;
    bareTable.scrollWidth = 500;
    bareTable.setRect(() => (
      bareTable.hasAttribute('data-hv-scroll-table')
        ? { width: 375, height: 40, left: 0, right: 375, top: 0, bottom: 40 }
        : { width: 500, height: 40, left: 0, right: 500, top: 0, bottom: 40 }
    ));
    inlineBlockParent.appendChild(bareTable);

    // 2) 詳細度負けして Phase 2a 後も 500px のままの裸 table -> Phase 2b ラップ発動
    const strongTable = env.createElement('TABLE');
    strongTable.clientWidth = 500;
    strongTable.scrollWidth = 500;
    strongTable.setRect({ width: 500, height: 40, left: 0, right: 500, top: 40, bottom: 80 });
    inlineBlockParent.appendChild(strongTable);

    // 3) 裸の超過 pre (550px)
    const barePre = env.createElement('PRE');
    barePre.clientWidth = 550;
    barePre.scrollWidth = 550;
    barePre.setRect({ width: 550, height: 30, left: 0, right: 550, top: 80, bottom: 110 });
    inlineBlockParent.appendChild(barePre);

    // 非破壊対照: 伸び切った環境内でも既存 .table-wrap やカルーセル配下は非破壊維持
    const existingWrap = env.createElement('DIV');
    existingWrap.setComputedStyle({ display: 'block', overflowX: 'auto' });
    existingWrap.clientWidth = 550;
    existingWrap.setRect({ width: 550, height: 60, left: 0, right: 550, top: 110, bottom: 170 });
    const wrapTable = env.createElement('TABLE');
    wrapTable.scrollWidth = 600;
    wrapTable.setRect({ width: 600, height: 40, left: 0, right: 600, top: 110, bottom: 150 });
    existingWrap.appendChild(wrapTable);
    env.body.appendChild(existingWrap);

    const carousel = env.createElement('DIV');
    carousel.setComputedStyle({ display: 'flex', overflowX: 'auto' });
    carousel.clientWidth = 550;
    const carPre = env.createElement('PRE');
    carPre.scrollWidth = 580;
    carPre.setRect({ width: 580, height: 30, left: 0, right: 580, top: 170, bottom: 200 });
    carousel.appendChild(carPre);
    env.body.appendChild(carousel);

    const rep1 = PreviewStabilizer.stabilizeDocument(env.doc, { windowObj: env.win });
    assert.strictEqual(rep1.applied, true);
    assert.strictEqual(bareTable.getAttribute('data-hv-scroll-table'), '1', 'inline-block 伸び切り親配下の裸 table が保護されること');
    assert.strictEqual(strongTable.parentNode.getAttribute('data-hv-table-wrapper'), '1', 'Phase 2b ポストチェックも rootSpace キャップでラップ発動すること');
    assert.strictEqual(barePre.getAttribute('data-hv-scroll-pre'), '1', 'inline-block 伸び切り親配下の裸 pre が保護されること');
    assert.strictEqual(wrapTable.getAttribute('data-hv-scroll-table'), null, '既存ラッパー内 table は非破壊であること');
    assert.strictEqual(carPre.getAttribute('data-hv-scroll-pre'), null, 'カルーセル内 pre は非破壊であること');

    // 再走査時（親が依然 550px でも rootSpace=375 キャップにより誤解除・誤アンラップされないこと）
    const wrapper = strongTable.parentNode;
    wrapper.clientWidth = 375;
    wrapper.scrollWidth = 500;
    wrapper.scrollLeft = 40;
    bareTable.clientWidth = 375;
    bareTable.scrollLeft = 30;
    barePre.clientWidth = 375;
    barePre.scrollLeft = 50;

    PreviewStabilizer.stabilizeDocument(env.doc, { windowObj: env.win });
    assert.strictEqual(bareTable.getAttribute('data-hv-scroll-table'), '1', '再走査時も親550pxに引きずられず保護維持すること');
    assert.strictEqual(strongTable.parentNode, wrapper, 'Phase 2b 先行ステップでも誤アンラップされないこと');
    assert.strictEqual(barePre.getAttribute('data-hv-scroll-pre'), '1', '再走査時も pre 保護維持すること');
    assert.strictEqual(wrapper.scrollLeft, 40);
    assert.strictEqual(bareTable.scrollLeft, 30);
    assert.strictEqual(barePre.scrollLeft, 50);
  });

  it('FND-002対称境界: style.minWidth="auto"初期除外・position:absolute除外・barePre scrollLeft維持・table/pre単体マージン込み+1px/+2px境界が成立すること', () => {
    // 1) Phase 1: UNRESOLVED-001 契約（style.minWidth='auto' 初期除外 / min-width:160px 除外 / 自己'0px'維持 / 後発'auto'解除）
    //    および position: absolute 除外（minwidth-zero / wrap-text 非付与）
    const env1 = createTestDom({ viewportWidth: 375 });
    const flex = env1.createElement('DIV');
    flex.setComputedStyle({ display: 'flex' });
    flex.clientWidth = 375;
    flex.setRect({ width: 375, height: 400, left: 0, right: 375, top: 0, bottom: 400 });
    env1.body.appendChild(flex);

    const inlineAutoEl = env1.createElement('DIV');
    inlineAutoEl.setComputedStyle({ display: 'block', flexGrow: '1', minWidth: 'auto' });
    inlineAutoEl.style.minWidth = 'auto';
    inlineAutoEl.appendChild(env1.createElement('P'));
    flex.appendChild(inlineAutoEl);

    const fixed160El = env1.createElement('DIV');
    fixed160El.setComputedStyle({ display: 'block', flexGrow: '1', minWidth: '160px' });
    fixed160El.appendChild(env1.createElement('P'));
    flex.appendChild(fixed160El);

    const autoAppliedEl = env1.createElement('DIV');
    autoAppliedEl.setComputedStyle({ display: 'block', flexGrow: '1', minWidth: 'auto' });
    autoAppliedEl.appendChild(env1.createElement('P'));
    flex.appendChild(autoAppliedEl);

    const absBox = env1.createElement('DIV');
    absBox.setComputedStyle({ display: 'block', position: 'absolute', flexGrow: '1', minWidth: 'auto' });
    absBox.scrollWidth = 700;
    absBox.setRect({ width: 700, height: 40, left: 0, right: 700, top: 0, bottom: 40 });
    const absLink = env1.createElement('A');
    absLink.setAttribute('href', 'https://example.com/' + 'z'.repeat(120));
    absLink.setComputedStyle({ display: 'inline', position: 'absolute' });
    absLink.setRect({ width: 700, height: 20, left: 0, right: 700, top: 0, bottom: 20 });
    absBox.appendChild(absLink);
    flex.appendChild(absBox);

    PreviewStabilizer.stabilizeDocument(env1.doc, { windowObj: env1.win });
    assert.strictEqual(inlineAutoEl.getAttribute('data-hv-minwidth-zero'), null, '未付与時の style.minWidth="auto" 明示要素は除外されること');
    assert.strictEqual(fixed160El.getAttribute('data-hv-minwidth-zero'), null, 'min-width: 160px 指定要素は除外されること');
    assert.strictEqual(autoAppliedEl.getAttribute('data-hv-minwidth-zero'), '1', '未明示の伸長要素には付与されること');
    assert.strictEqual(absBox.getAttribute('data-hv-minwidth-zero'), null, 'position: absolute 要素には minwidth-zero を付与しないこと');
    assert.strictEqual(absLink.getAttribute('data-hv-wrap-text'), null, 'position: absolute 要素には wrap-text を付与しないこと');

    // 再走査: 自己注入で cs.minWidth === '0px' になった場合は維持、その後 style.minWidth = 'auto' になったら解除
    autoAppliedEl.setComputedStyle({ display: 'block', flexGrow: '1', minWidth: '0px' });
    PreviewStabilizer.stabilizeDocument(env1.doc, { windowObj: env1.win });
    assert.strictEqual(autoAppliedEl.getAttribute('data-hv-minwidth-zero'), '1', '既付与時の自己 0px は維持されること');

    autoAppliedEl.style.minWidth = 'auto';
    PreviewStabilizer.stabilizeDocument(env1.doc, { windowObj: env1.win });
    assert.strictEqual(autoAppliedEl.getAttribute('data-hv-minwidth-zero'), null, '既付与後に style.minWidth="auto" が明示されたら解除されること');

    // 2) Phase 2a: barePre の scrollLeft 維持および table / pre 単体の水平マージン込み +1px / +2px 解除境界
    const env2 = createTestDom({ viewportWidth: 360 });
    const panel = env2.createElement('DIV');
    panel.clientWidth = 340;
    panel.setRect({ width: 360, height: 600, left: 0, right: 360, top: 0, bottom: 600 });
    panel.setComputedStyle({ display: 'block', paddingLeft: '10px', paddingRight: '10px' }); // availableWidth = 340
    env2.body.appendChild(panel);

    const bareTable = env2.createElement('TABLE');
    bareTable.clientWidth = 340;
    bareTable.scrollWidth = 520;
    bareTable.setRect(() => (
      bareTable.hasAttribute('data-hv-scroll-table')
        ? { width: 340, height: 40, left: 10, right: 350, top: 0, bottom: 40 }
        : { width: 520, height: 40, left: 10, right: 530, top: 0, bottom: 40 }
    ));
    panel.appendChild(bareTable);

    const barePre = env2.createElement('PRE');
    barePre.clientWidth = 340;
    barePre.scrollWidth = 700;
    barePre.setRect({ width: 340, height: 30, left: 10, right: 350, top: 50, bottom: 80 });
    panel.appendChild(barePre);

    PreviewStabilizer.stabilizeDocument(env2.doc, { windowObj: env2.win });
    assert.strictEqual(bareTable.getAttribute('data-hv-scroll-table'), '1');
    assert.strictEqual(barePre.getAttribute('data-hv-scroll-pre'), '1');

    // 超過継続中の再走査で barePre.scrollLeft が保持されること
    barePre.scrollLeft = 95;
    bareTable.scrollLeft = 45;
    PreviewStabilizer.stabilizeDocument(env2.doc, { windowObj: env2.win });
    assert.strictEqual(barePre.scrollLeft, 95, '再走査後も barePre.scrollLeft が保持されること');
    assert.strictEqual(bareTable.scrollLeft, 45);

    // 境界 +2px 超過（マージン左右各 10px = 計 20px + rect幅 322px = 342px > 340 + 1）
    // -> barePre は data-hv-scroll-pre="1" 単体維持
    // -> bareTable は Phase 2a で解除されず維持 -> さらに外枠幅が 342px 残存のため Phase 2b で data-hv-table-wrapper="1" へ救済昇格
    barePre.setComputedStyle({ display: 'block', marginLeft: '10px', marginRight: '10px' });
    barePre.clientWidth = 322;
    barePre.scrollWidth = 322;
    barePre.setRect({ width: 322, height: 30, left: 10, right: 332, top: 50, bottom: 80 });

    // bareTable 単体維持の境界確認: 外枠はマージン込み +1px 以内 (321 + 20 = 341 <= 340 + 1) で Phase 2b 昇格せず、
    // 内部スクロールのみ +2px 超過 (scrollWidth=323 vs clientWidth=321) なら data-hv-scroll-table="1" 単体のまま維持
    bareTable.setComputedStyle({ display: 'block', marginLeft: '10px', marginRight: '10px' });
    bareTable.clientWidth = 321;
    bareTable.scrollWidth = 323;
    bareTable.setRect({ width: 321, height: 40, left: 10, right: 331, top: 0, bottom: 40 });

    PreviewStabilizer.stabilizeDocument(env2.doc, { windowObj: env2.win });
    assert.strictEqual(barePre.getAttribute('data-hv-scroll-pre'), '1', 'pre 単体マージン込み +2px 境界では解除されず維持されること');
    assert.strictEqual(barePre.scrollLeft, 95);
    assert.strictEqual(bareTable.getAttribute('data-hv-scroll-table'), '1', 'table 単体 +2px 内部超過時は Phase 2a のまま維持されること');
    assert.strictEqual(bareTable.scrollLeft, 45);

    // barePre も外枠マージン込み +1px (321 + 20 = 341) かつ scrollWidth +2px (323 vs 321) なら維持
    barePre.clientWidth = 321;
    barePre.scrollWidth = 323;
    barePre.setRect({ width: 321, height: 30, left: 10, right: 331, top: 50, bottom: 80 });
    PreviewStabilizer.stabilizeDocument(env2.doc, { windowObj: env2.win });
    assert.strictEqual(barePre.getAttribute('data-hv-scroll-pre'), '1', 'pre も scrollWidth > clientWidth + 1 なら維持されること');

    // 両条件成立（マージン込み外枠 +1px 以内かつ scrollWidth <= clientWidth + 1 (322 vs 321)）-> table/pre ともに安全解除
    bareTable.scrollWidth = 322;
    barePre.scrollWidth = 322;
    PreviewStabilizer.stabilizeDocument(env2.doc, { windowObj: env2.win });
    assert.strictEqual(bareTable.getAttribute('data-hv-scroll-table'), null, 'table 単体 +1px 境界内両立時は安全解除されること');
    assert.strictEqual(barePre.getAttribute('data-hv-scroll-pre'), null, 'pre 単体 +1px 境界内両立時は安全解除されること');

    // 補足: table 外枠がマージン込み +2px (322 + 20 = 342 > 340 + 1) で残存超過した場合は Phase 2b ラッパーへ昇格保護されること
    bareTable.setComputedStyle({ display: 'table', overflowX: 'visible', marginLeft: '10px', marginRight: '10px' });
    bareTable.clientWidth = 322;
    bareTable.scrollWidth = 322;
    bareTable.setRect({ width: 322, height: 40, left: 10, right: 332, top: 0, bottom: 40 });
    PreviewStabilizer.stabilizeDocument(env2.doc, { windowObj: env2.win });
    assert.strictEqual(bareTable.parentNode.getAttribute('data-hv-table-wrapper'), '1', 'table 外枠マージン込み +2px 超過時は Phase 2b ラッパーへ昇格すること');
  });
});

// ====================================================
// テストランナー実行
// ====================================================
(async () => {
  for (const item of testQueue) {
    if (item.type === 'suite') {
      console.log(`\n=== ${item.name} ===`);
    } else {
      try {
        await item.fn();
        console.log(`  ✓ ${item.desc}`);
        passCount++;
      } catch (err) {
        console.error(`  ✗ ${item.desc}`);
        console.error(`    ${err.stack || err.message}`);
        failCount++;
      }
    }
  }

  console.log('\n========================================');
  console.log(`テスト結果: 全 ${passCount + failCount} 件中 ${passCount} 件合格, ${failCount} 件失敗`);
  console.log('========================================');

  process.exit(failCount > 0 ? 1 : 0);
})();
