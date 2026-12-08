/**
 * 敵対的・セキュリティ・回帰検証スクリプト (Adversarial Testing Suite)
 * 設計書・実装計画書 Section 4.3 および BUG-GP-001 〜 BUG-GP-010 の障害モードを検証する
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

const FolderResolver = require(path.join(ROOT_DIR, 'js/folder-resolver.js'));
const { STORAGE_KEYS } = require(path.join(ROOT_DIR, 'js/storage.js'));
const AppConfigProvider = require(path.join(ROOT_DIR, 'js/config.js'));
const { createAuthService } = require(path.join(ROOT_DIR, 'js/auth.js'));
const DriveApi = require(path.join(ROOT_DIR, 'js/drive-api.js'));
const { createPickerService } = require(path.join(ROOT_DIR, 'js/picker.js'));
const PreviewStabilizer = require(path.join(ROOT_DIR, 'js/preview-stabilizer.js'));
const { createAppController, createDomUiAdapter, escapeHtml } = require(path.join(ROOT_DIR, 'js/app.js'));

let passCount = 0;
let failCount = 0;
const issueList = [];
const cases = [];

function testCase(id, title, fn) {
  cases.push({ id, title, fn });
}

function createMockResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
  };
}

function createMemoryStorage() {
  const map = new Map();
  return {
    _map: map,
    get: (k) => (map.has(k) ? map.get(k) : null),
    set: (k, v) => { map.set(k, String(v)); return true; },
    remove: (k) => { map.delete(k); return true; },
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); }
  };
}

function createNoopUi(overrides = {}) {
  return Object.assign({
    showErrorToast: () => {},
    showSuccessToast: () => {},
    showInfoToast: () => {},
    hideToast: () => {},
    setStatus: () => {},
    switchMobileView: () => {},
    getCurrentMobileView: () => 'list',
    renderFileList: () => {},
    highlightActiveFile: () => {},
    setFolderName: () => {},
    setFileCountText: () => {},
    getSearchQuery: () => '',
    clearSearchInput: () => {},
    showPreviewLoading: () => {},
    hidePreviewLoading: () => {},
    restorePreviewHeader: () => {},
    setPreviewContent: () => {},
    resetPreview: () => {},
    clearListArea: () => {},
    renderAuthState: () => {},
    openManualFolderModal: () => {},
    closeManualFolderModal: () => {},
    getManualFolderInput: () => '',
    openSettingsModal: () => {},
    closeSettingsModal: () => {},
    showSettingsError: () => {},
    getSettingsFormValues: () => ({})
  }, overrides);
}

// -----------------------------------------------------------
// 観点1: インジェクション・XSS・入力境界検証
// -----------------------------------------------------------
testCase('ADV-INJ-001', 'Drive クエリインジェクション（特殊文字・改行・制御文字・日本語・絵文字）の無害化', async () => {
  const capturedUrls = [];
  const client = DriveApi.createDriveApiClient({
    getAccessToken: () => 'tok-test',
    fetchImpl: async (url) => {
      capturedUrls.push(url);
      if (url.includes('/files/folder_safe?')) {
        return createMockResponse(200, {
          id: 'folder_safe',
          name: 'Safe',
          mimeType: 'application/vnd.google-apps.folder',
          trashed: false
        });
      }
      return createMockResponse(200, { files: [] });
    }
  });

  const payload = "a' or 1=1 \\\n\r\tテスト 🚀";
  const escaped = DriveApi.sanitizeSearchQuery(payload);
  assert.ok(escaped.includes("\\'"), 'シングルクォートがエスケープされること');
  assert.ok(escaped.includes('\\\\'), 'バックスラッシュがエスケープされること');
  assert.strictEqual(/[\r\n\t]/.test(escaped), false, '改行・タブが空白正規化されること');

  const res = await client.searchHtmlFiles(payload, 'folder_safe');
  assert.strictEqual(res.success, true);

  const parsed = new URL(capturedUrls[1]);
  const q = parsed.searchParams.get('q');
  assert.ok(q.includes("name contains 'a\\' or 1=1 \\\\ テスト 🚀'"));
});

testCase('ADV-XSS-001', 'URL パラメータ XSS (?folderId=\';alert(1);// 等) の無害化', () => {
  assert.strictEqual(FolderResolver.getClientUrlFolderId("?folderId=';alert(1);//"), '');
  assert.strictEqual(FolderResolver.getClientUrlFolderId('?f=abc%0Aalert(1)'), '');
  assert.strictEqual(FolderResolver.getClientUrlFolderId('?folderId=<script>alert(1)</script>'), '');
});

testCase('ADV-XSS-002', 'ファイル名 XSS (<img src=x onerror=alert(1)>.html) の HTML エスケープ', () => {
  const maliciousName = '<img src=x onerror=alert(1)>.html';
  const escaped = escapeHtml(maliciousName);
  assert.strictEqual(escaped.includes('<'), false);
  assert.strictEqual(escaped.includes('>'), false);
  assert.strictEqual(escaped, '&lt;img src=x onerror=alert(1)&gt;.html');
});

testCase('ADV-INP-001', '長大入力・不正文字混入 Drive URL の拒否', () => {
  assert.throws(() => FolderResolver.sanitizeFolderId('a'.repeat(257)), /長すぎます/);
  assert.throws(() => FolderResolver.sanitizeFolderId('a'.repeat(10000)), /長すぎます/);
  assert.throws(() => FolderResolver.sanitizeFolderId('https://drive.google.com/drive/folders/abc!def'), /無効なフォルダID形式/);
  assert.throws(() => FolderResolver.sanitizeFolderId('https://drive.google.com/open?id=abc;drop'), /無効なフォルダID形式/);
});

// -----------------------------------------------------------
// 観点2: トークン非永続化・機密非露出監査 & 認証競合 (BUG-GP-001/003/005)
// -----------------------------------------------------------
testCase('ADV-SEC-001', 'サインイン後にトークンが localStorage / AuthState / window へ一切漏洩しないこと', async () => {
  const secretToken = 'ya29.super-secret-adversarial-token-999';
  const mockStorage = createMemoryStorage();
  const prevWindow = global.window;
  const mockWindow = { localStorage: mockStorage };
  global.window = mockWindow;

  try {
    const auth = createAuthService({
      getGoogleOAuth2: () => ({
        initTokenClient: (cfg) => ({
          requestAccessToken: () => cfg.callback({ access_token: secretToken, expires_in: 3600 })
        })
      })
    });
    auth.init('cid-test', () => {});
    await auth.signIn();

    for (const [k, v] of mockStorage._map.entries()) {
      assert.strictEqual(k.includes(secretToken), false);
      assert.strictEqual(v.includes(secretToken), false);
    }

    const stateJson = JSON.stringify(auth.getState());
    assert.strictEqual(stateJson.includes(secretToken), false);

    assert.strictEqual(JSON.stringify(mockWindow).includes(secretToken), false);
    for (const key of Object.keys(globalThis)) {
      const val = globalThis[key];
      if (typeof val === 'string') {
        assert.strictEqual(val.includes(secretToken), false);
      }
    }
  } finally {
    global.window = prevWindow;
  }
});

testCase('ADV-SEC-002', '全配信静的ファイルに client_secret や GAS テンプレートが残存しないこと', () => {
  const targets = [
    'index.html',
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

  targets.forEach((rel) => {
    const content = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    assert.strictEqual(/client_secret/i.test(content), false, `${rel} に client_secret 記述が含まれないこと`);
    assert.strictEqual(content.includes('google.script'), false, `${rel} に google.script が含まれないこと`);
  });
});

testCase('ADV-AUTH-001', 'BUG-GP-001: GIS ロード待機中に reinit("") / signOut() すると待機中断され後着ライブラリで起動しないこと', async () => {
  let gisLoaded = false;
  let initTokenClientCalls = 0;
  let requestCalls = 0;

  const auth = createAuthService({
    waitForGisTimeoutMs: 1000,
    getGoogleOAuth2: () => {
      if (!gisLoaded) return null;
      return {
        initTokenClient: (cfg) => {
          initTokenClientCalls++;
          return {
            requestAccessToken: () => {
              requestCalls++;
              cfg.callback({ access_token: 'ghost-token', expires_in: 3600 });
            }
          };
        }
      };
    }
  });

  auth.init('cid-initial', () => {});
  const signInPromise = auth.signIn().catch((err) => err);

  // GIS 到着前に設定削除（reinit('')）
  auth.reinit('');
  assert.strictEqual(auth.getState().status, 'UNCONFIGURED');

  // その後 GIS がロードされても古い signIn は絶対に起動しないこと
  gisLoaded = true;
  const result = await signInPromise;
  assert.ok(result instanceof Error, '中断された signIn は Error で reject されること');
  await new Promise((r) => setTimeout(r, 150));

  assert.strictEqual(initTokenClientCalls, 0, 'initTokenClient が呼ばれないこと');
  assert.strictEqual(requestCalls, 0, 'requestAccessToken が呼ばれないこと');
  assert.strictEqual(auth.getState().status, 'UNCONFIGURED');
  assert.strictEqual(auth.getValidToken(), null);
});

testCase('ADV-AUTH-002', 'BUG-GP-003: SIGNED_OUT 状態でのデバウンス/検索発火で EXPIRED へ誤遷移しないこと', async () => {
  const store = createMemoryStorage();
  store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1', defaultFolderId: 'f1' }));

  const authService = createAuthService({
    getGoogleOAuth2: () => ({
      initTokenClient: (cfg) => ({
        requestAccessToken: () => cfg.callback({ access_token: 'tok-1', expires_in: 3600 })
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
    ui: createNoopUi()
  });

  controller.init();
  await authService.signIn();

  // デバウンス検索予約直後にサインアウト
  controller.scheduleSearch('delayed_query', 30);
  controller.handleAuthAction(); // サインアウト
  assert.strictEqual(authService.getState().status, 'SIGNED_OUT');

  // タイマー経過後も SIGNED_OUT のままであること
  await new Promise((r) => setTimeout(r, 60));
  assert.strictEqual(authService.getState().status, 'SIGNED_OUT');

  // 直接 executeSearch を呼んでも EXPIRED に遷移しないこと
  await controller.executeSearch('manual');
  assert.strictEqual(authService.getState().status, 'SIGNED_OUT');
});

testCase('ADV-AUTH-003', 'BUG-GP-005: EXPIRED -> AUTHENTICATING 中の reinit で前アカウント状態がクリアされ旧ポップアップ干渉を防ぐこと', async () => {
  const store = createMemoryStorage();
  store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-A', defaultFolderId: 'folder_A' }));

  const capturedCallbacks = [];
  let requestCount = 0;
  const authService = createAuthService({
    getGoogleOAuth2: () => ({
      initTokenClient: (cfg) => {
        capturedCallbacks.push(cfg);
        return {
          requestAccessToken: () => {
            requestCount++;
            if (requestCount === 1) {
              cfg.callback({ access_token: 'tok-A', expires_in: 3600 });
            }
          }
        };
      },
      revoke: (_tok, cb) => { if (cb) cb(); }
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
      fetchImpl: async (url) => {
        if (url.includes('/files/folder_A?')) {
          return createMockResponse(200, { id: 'folder_A', name: 'Folder A', mimeType: 'application/vnd.google-apps.folder', trashed: false });
        }
        return createMockResponse(200, { files: [] });
      }
    }),
    pickerService: createPickerService({ getGapi: () => null, getGooglePicker: () => null }),
    ui: createNoopUi()
  });

  controller.init();
  await authService.signIn();
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(controller.getCurrentFolderId(), 'folder_A');

  // EXPIRED -> AUTHENTICATING 状態へ（マイクロタスク進めて tokenClient 生成済み・応答待機状態にする）
  authService.handleUnauthorized();
  assert.strictEqual(authService.getState().status, 'EXPIRED');
  const pendingSignInA = authService.signIn().catch((e) => e);
  await Promise.resolve();
  assert.strictEqual(authService.getState().status, 'AUTHENTICATING');

  // AUTHENTICATING のまま設定変更（cid-B へ変更 -> reinit）
  controller.saveSettings({ clientId: 'cid-B' });
  await pendingSignInA;

  assert.strictEqual(authService.getState().status, 'SIGNED_OUT');
  assert.strictEqual(controller.getCurrentFolderId(), '', '旧フォルダIDがクリアされていること');

  // 新クライアント cid-B でサインイン開始中に、旧クライアント cid-A のポップアップが閉じたイベントが遅延発火しても干渉しないこと
  const pendingSignInB = authService.signIn();
  await Promise.resolve();
  assert.strictEqual(authService.getState().status, 'AUTHENTICATING');
  assert.strictEqual(capturedCallbacks.length, 2, 'cid-B 用に新しい tokenClient が生成されていること');
  capturedCallbacks[0].error_callback({ type: 'popup_closed' });
  assert.strictEqual(authService.getState().status, 'AUTHENTICATING', '旧クライアントの error_callback で新認証が中断されないこと');

  capturedCallbacks[capturedCallbacks.length - 1].callback({ access_token: 'tok-B', expires_in: 3600 });
  const tokB = await pendingSignInB;
  assert.strictEqual(tokB, 'tok-B');
  assert.strictEqual(authService.getState().status, 'AUTHENTICATED');
});

// -----------------------------------------------------------
// 観点3: ページネーション無限ループ・キャンセル・並行競合制御
// -----------------------------------------------------------
testCase('ADV-PAG-001', '異常な nextPageToken ループに対して maxPages / 同一トークン検出で必ず停止すること', async () => {
  let pageHits = 0;
  const client = DriveApi.createDriveApiClient({
    getAccessToken: () => 'tok-test',
    maxPages: 3,
    fetchImpl: async (url) => {
      if (url.includes('/files/folder_loop?')) {
        return createMockResponse(200, {
          id: 'folder_loop',
          name: 'Loop',
          mimeType: 'application/vnd.google-apps.folder',
          trashed: false
        });
      }
      pageHits++;
      return createMockResponse(200, {
        nextPageToken: 'token_' + pageHits,
        files: [{ id: 'f_' + pageHits, name: `p${pageHits}.html`, size: '10', modifiedTime: '2026-01-01T00:00:00Z', mimeType: 'text/html', trashed: false }]
      });
    }
  });

  const res = await client.getHtmlFileList('folder_loop');
  assert.strictEqual(res.success, true);
  assert.strictEqual(pageHits, 3);
  assert.strictEqual(res.truncated, true);
});

testCase('ADV-CON-001', 'ページング途中での検索キャンセルが即座に中断されること', async () => {
  let cancelled = false;
  let listCallCount = 0;
  const client = DriveApi.createDriveApiClient({
    getAccessToken: () => 'tok-test',
    fetchImpl: async (url) => {
      if (url.includes('/files/folder_c?')) {
        return createMockResponse(200, {
          id: 'folder_c',
          name: 'Cancel',
          mimeType: 'application/vnd.google-apps.folder',
          trashed: false
        });
      }
      listCallCount++;
      cancelled = true;
      return createMockResponse(200, {
        nextPageToken: 'page_2',
        files: [{ id: 'f1', name: 'a.html', size: '10', modifiedTime: '2026-01-01T00:00:00Z', mimeType: 'text/html', trashed: false }]
      });
    }
  });

  const res = await client.getHtmlFileList('folder_c', { isCancelled: () => cancelled });
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.cancelled, true);
  assert.strictEqual(listCallCount, 1);
});

testCase('ADV-CON-002', 'ファイルプレビュー競合（A遅延中にB選択）で古いAの応答がBを上書きしないこと', async () => {
  const store = createMemoryStorage();
  store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1' }));

  const previewUpdates = [];
  let resolveFileA;
  const authService = createAuthService({
    getGoogleOAuth2: () => ({
      initTokenClient: (cfg) => ({
        requestAccessToken: () => cfg.callback({ access_token: 'tok-race', expires_in: 3600 })
      })
    })
  });

  const driveApi = DriveApi.createDriveApiClient({
    getAccessToken: () => authService.getValidToken(),
    fetchImpl: (url) => {
      if (url.includes('/files/file_A?alt=media')) {
        return new Promise((resolve) => {
          resolveFileA = () => resolve(createMockResponse(200, '<h1>OLD_A</h1>'));
        });
      }
      if (url.includes('/files/file_B?alt=media')) {
        return Promise.resolve(createMockResponse(200, '<h1>NEW_B</h1>'));
      }
      return Promise.resolve(createMockResponse(200, { files: [] }));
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
    ui: createNoopUi({ setPreviewContent: (html) => previewUpdates.push(html) })
  });

  controller.init();
  await authService.signIn();

  const promiseA = controller.selectFile({ id: 'file_A', name: 'A.html' });
  const promiseB = controller.selectFile({ id: 'file_B', name: 'B.html' });
  await promiseB;
  resolveFileA();
  await promiseA;

  assert.deepStrictEqual(previewUpdates, ['<h1>NEW_B</h1>']);
});

testCase('ADV-CON-003', 'BUG-GP-002: プレビュー取得中に applyFolder でフォルダ切替した場合、旧フォルダの遅延HTMLが描画されないこと', async () => {
  const store = createMemoryStorage();
  store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1' }));

  const previewEvents = [];
  let resolveOldFile;

  const authService = createAuthService({
    getGoogleOAuth2: () => ({
      initTokenClient: (cfg) => ({
        requestAccessToken: () => cfg.callback({ access_token: 'tok-switch', expires_in: 3600 })
      })
    })
  });

  const driveApi = DriveApi.createDriveApiClient({
    getAccessToken: () => authService.getValidToken(),
    fetchImpl: (url) => {
      if (url.includes('/files/old_file?alt=media')) {
        return new Promise((resolve) => {
          resolveOldFile = () => resolve(createMockResponse(200, '<h1>OLD_FOLDER_HTML</h1>'));
        });
      }
      if (url.includes('/files/folder_2?')) {
        return Promise.resolve(createMockResponse(200, {
          id: 'folder_2',
          name: 'Folder 2',
          mimeType: 'application/vnd.google-apps.folder',
          trashed: false
        }));
      }
      return Promise.resolve(createMockResponse(200, { files: [] }));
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
    ui: createNoopUi({
      setPreviewContent: (html) => previewEvents.push(html),
      resetPreview: () => previewEvents.push('__RESET__')
    })
  });

  controller.init();
  await authService.signIn();

  const oldPreviewPromise = controller.selectFile({ id: 'old_file', name: 'old.html' });
  await controller.applyFolder('folder_2', 'Folder 2');

  resolveOldFile();
  await oldPreviewPromise;

  assert.strictEqual(previewEvents.includes('<h1>OLD_FOLDER_HTML</h1>'), false, 'フォルダ切替後の遅延応答が描画されないこと');
  assert.strictEqual(previewEvents[previewEvents.length - 1], '__RESET__');
});

testCase('ADV-CON-004', 'BUG-GP-004: 検索デバウンス待機中に cancelPendingSearch + executeSearch("") すると古い検索語で上書きされないこと', async () => {
  const store = createMemoryStorage();
  store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1', defaultFolderId: 'f1' }));

  const queriesExecuted = [];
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
        return createMockResponse(200, { id: 'f1', name: 'F1', mimeType: 'application/vnd.google-apps.folder', trashed: false });
      }
      queriesExecuted.push(new URL(url).searchParams.get('q'));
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
    ui: createNoopUi()
  });

  controller.init();
  await authService.signIn();
  await new Promise((r) => setTimeout(r, 20));
  queriesExecuted.length = 0;

  controller.scheduleSearch('stale_keyword', 30);
  controller.cancelPendingSearch();
  await controller.executeSearch('');
  await new Promise((r) => setTimeout(r, 60));

  assert.strictEqual(queriesExecuted.length, 1);
  assert.strictEqual(queriesExecuted[0].includes('stale_keyword'), false);
});

// -----------------------------------------------------------
// 観点4: 一時障害時の誤消去防止 & 無限フォールバック防止
// -----------------------------------------------------------
testCase('ADV-REC-001', '403 rateLimitExceeded / 429 / 500 / 401 時に保存済み LAST_FOLDER_ID が誤消去されないこと', async () => {
  const scenarios = [
    { status: 403, body: { error: { errors: [{ reason: 'rateLimitExceeded' }] } } },
    { status: 429, body: { error: { message: 'Rate limited' } } },
    { status: 500, body: { error: { message: 'Backend down' } } },
    { status: 401, body: { error: { message: 'Token expired' } } }
  ];

  for (const sc of scenarios) {
    const store = createMemoryStorage();
    store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1', defaultFolderId: 'def_1' }));
    store.set(STORAGE_KEYS.LAST_FOLDER_ID, 'valid_saved_folder');

    const authService = createAuthService({
      getGoogleOAuth2: () => ({
        initTokenClient: (cfg) => ({
          requestAccessToken: () => cfg.callback({ access_token: 'tok-1', expires_in: 3600 })
        })
      })
    });

    const driveApi = DriveApi.createDriveApiClient({
      getAccessToken: () => authService.getValidToken(),
      fetchImpl: async () => createMockResponse(sc.status, sc.body)
    });

    const controller = createAppController({
      configProvider: AppConfigProvider,
      storage: store,
      storageKeys: STORAGE_KEYS,
      folderResolver: FolderResolver,
      authService,
      driveApi,
      pickerService: createPickerService({ getGapi: () => null, getGooglePicker: () => null }),
      ui: createNoopUi(),
      getSearchString: () => ''
    });

    controller.init();
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 15));

    assert.strictEqual(
      store.get(STORAGE_KEYS.LAST_FOLDER_ID),
      'valid_saved_folder',
      `HTTP ${sc.status} 時に保存済みフォルダが削除されないこと`
    );
  }
});

testCase('ADV-REC-002', 'URL指定フォルダもデフォルトフォルダも404の場合に自己修復が1回で停止し無限ループしないこと', async () => {
  const store = createMemoryStorage();
  store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1', defaultFolderId: 'broken_default' }));

  let fetchCount = 0;
  let manualOpenCount = 0;

  const authService = createAuthService({
    getGoogleOAuth2: () => ({
      initTokenClient: (cfg) => ({
        requestAccessToken: () => cfg.callback({ access_token: 'tok-1', expires_in: 3600 })
      })
    })
  });

  const driveApi = DriveApi.createDriveApiClient({
    getAccessToken: () => authService.getValidToken(),
    fetchImpl: async () => {
      fetchCount++;
      return createMockResponse(404, { error: { message: 'Not found' } });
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
    ui: createNoopUi({ openManualFolderModal: () => { manualOpenCount++; } }),
    getSearchString: () => '?folderId=broken_url'
  });

  controller.init();
  await authService.signIn();
  await new Promise((r) => setTimeout(r, 30));

  assert.strictEqual(fetchCount, 2, 'broken_url と broken_default の2回のみで停止すること');
  assert.strictEqual(manualOpenCount, 1, '最終的に手動入力モーダル誘導で停止すること');
});

// -----------------------------------------------------------
// 観点5: 統合フォルダ選択モーダル・フォルダブラウザ敵対的検証
// -----------------------------------------------------------
testCase('ADV-XSS-003', 'フォルダブラウザの DomUiAdapter 描画で悪意あるフォルダ名・共有ドライブ名・パンくず・検索語が XSS エスケープされること', () => {
  function makeMockEl() {
    const cls = new Set();
    return {
      innerHTML: '',
      textContent: '',
      value: '',
      disabled: false,
      classList: {
        add: (...names) => names.forEach((n) => cls.add(n)),
        remove: (...names) => names.forEach((n) => cls.delete(n)),
        contains: (n) => cls.has(n)
      }
    };
  }

  const elements = new Map();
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
  const xssFolderName = '<img src=x onerror=alert(1)>';
  const xssDriveName = '"><script>alert(1)</script>';
  const xssErrorMsg = '<svg onload=alert(1)>エラー';

  domUi.renderFolderBrowserState({
    space: 'SHARED_DRIVES',
    breadcrumbs: [
      { id: '', name: '共有ドライブ', driveId: '' },
      { id: 'drv_1', name: xssDriveName, driveId: 'drv_1' }
    ],
    items: [
      { id: 'f_xss', name: xssFolderName, driveId: 'drv_1', isSharedDrive: false },
      { id: 'd_xss', name: xssDriveName, driveId: 'd_xss', isSharedDrive: true }
    ],
    hasMore: false,
    isLoading: false,
    isLoadingMore: false,
    errorMessage: '',
    searchKeyword: '',
    canSelectCurrentFolder: true
  });

  const listHtml = mockDoc.getElementById('folderBrowserList').innerHTML;
  const crumbHtml = mockDoc.getElementById('folderBreadcrumbs').innerHTML;

  assert.strictEqual(listHtml.includes('<img'), false, '一覧HTMLに生の <img> タグが挿入されないこと');
  assert.strictEqual(listHtml.includes('<script'), false, '一覧HTMLに生の <script> タグが挿入されないこと');
  assert.strictEqual(crumbHtml.includes('<script'), false, 'パンくずHTMLに生の <script> タグが挿入されないこと');
  assert.ok(listHtml.includes('&lt;img src=x onerror=alert(1)&gt;'), 'フォルダ名が HTML エスケープされていること');
  assert.ok(listHtml.includes('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;'), '共有ドライブ名が HTML エスケープされていること');

  domUi.renderFolderBrowserState({
    space: 'MY_DRIVE',
    breadcrumbs: [{ id: 'root', name: 'マイドライブ', driveId: '' }],
    items: [],
    hasMore: false,
    isLoading: false,
    isLoadingMore: false,
    errorMessage: xssErrorMsg,
    searchKeyword: xssFolderName,
    canSelectCurrentFolder: false
  });

  const errListHtml = mockDoc.getElementById('folderBrowserList').innerHTML;
  const searchCrumbHtml = mockDoc.getElementById('folderBreadcrumbs').innerHTML;
  assert.strictEqual(errListHtml.includes('<svg onload'), false, 'エラーメッセージ内の <svg onload> がエスケープされること');
  assert.strictEqual(searchCrumbHtml.includes('<img'), false, '検索語表示の <img> がエスケープされること');
});

testCase('ADV-INJ-002', 'searchFolders クエリインジェクション無害化と listSubfolders 不正 ID 拒否 (INVALID_INPUT)', async () => {
  const capturedUrls = [];
  const client = DriveApi.createDriveApiClient({
    getAccessToken: () => 'tok-test',
    fetchImpl: async (url) => {
      capturedUrls.push(url);
      return createMockResponse(200, { files: [] });
    }
  });

  const injPayload = "' or 1=1 \\\n\r";
  const searchRes = await client.searchFolders({ keyword: injPayload });
  assert.strictEqual(searchRes.success, true);
  const q = new URL(capturedUrls[0]).searchParams.get('q');
  assert.ok(q.includes("name contains '\\' or 1=1 \\\\'"));
  assert.strictEqual(/[\r\n]/.test(q), false);

  const badParentRes = await client.listSubfolders({ space: 'MY_DRIVE', parentId: "abc' or '1'='1" });
  assert.strictEqual(badParentRes.success, false);
  assert.strictEqual(badParentRes.errorCode, 'INVALID_INPUT');

  const badDriveRes = await client.listSubfolders({ space: 'SHARED_DRIVES', driveId: 'drv;drop' });
  assert.strictEqual(badDriveRes.success, false);
  assert.strictEqual(badDriveRes.errorCode, 'INVALID_INPUT');
});

testCase('ADV-CON-005', 'フォルダブラウザ連続操作レースコンディションとモーダル閉鎖後の遅延応答破棄', async () => {
  const store = createMemoryStorage();
  store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1' }));

  const renderedSnapshots = [];
  let resolveSlowMyDrive;
  let resolveSlowSearch;

  const authService = createAuthService({
    getGoogleOAuth2: () => ({
      initTokenClient: (cfg) => ({
        requestAccessToken: () => cfg.callback({ access_token: 'tok-race', expires_in: 3600 })
      })
    })
  });

  const driveApi = DriveApi.createDriveApiClient({
    getAccessToken: () => authService.getValidToken(),
    fetchImpl: (url) => {
      if (url.includes('/drive/v3/drives')) {
        return Promise.resolve(createMockResponse(200, {
          drives: [{ id: 'drv_latest', name: 'Latest Shared Drive' }]
        }));
      }
      const q = new URL(url).searchParams.get('q') || '';
      if (q.includes("'root' in parents")) {
        return new Promise((resolve) => {
          resolveSlowMyDrive = () => resolve(createMockResponse(200, {
            files: [{ id: 'stale_my_drive', name: 'Stale MyDrive', driveId: '' }]
          }));
        });
      }
      if (q.includes("name contains 'stale'")) {
        return new Promise((resolve) => {
          resolveSlowSearch = () => resolve(createMockResponse(200, {
            files: [{ id: 'stale_search', name: 'Stale Search', driveId: '' }]
          }));
        });
      }
      return Promise.resolve(createMockResponse(200, { files: [] }));
    }
  });

  const ui = createNoopUi({
    openFolderSelectorModal: () => {},
    closeFolderSelectorModal: () => {},
    switchFolderModalTab: () => {},
    setPickerTriggerVisible: () => {},
    renderFolderBrowserState: (viewState) => {
      if (!viewState.isLoading) {
        renderedSnapshots.push(viewState);
      }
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
  await new Promise((r) => setTimeout(r, 15));

  // 1) MY_DRIVE 遅延中に SHARED_DRIVES へ切り替え -> 古い MY_DRIVE 応答が上書きしないこと
  const slowMyPromise = controller.openFolderSelection();
  await controller.switchFolderBrowserSpace('SHARED_DRIVES');
  resolveSlowMyDrive();
  await slowMyPromise;

  assert.strictEqual(controller.getFolderBrowserState().space, 'SHARED_DRIVES');
  assert.strictEqual(controller.getFolderBrowserState().items[0].id, 'drv_latest');
  assert.strictEqual(renderedSnapshots[renderedSnapshots.length - 1].items[0].id, 'drv_latest');

  // 2) 検索リクエスト中にモーダルを閉じた後、遅延応答が到着しても UI を更新しないこと
  const countBeforeClose = renderedSnapshots.length;
  const slowSearchPromise = controller.searchBrowserFolders('stale');
  controller.closeFolderModal();
  resolveSlowSearch();
  await slowSearchPromise;

  assert.strictEqual(renderedSnapshots.length, countBeforeClose, 'モーダル閉鎖後の遅延応答で UI が更新されないこと');
});

testCase('ADV-REC-003', 'フォルダブラウズ中の 401 / 429 / 500 発生時に既存の currentFolderId と LAST_FOLDER_ID が保持されること', async () => {
  const statuses = [401, 429, 500];

  for (const status of statuses) {
    const store = createMemoryStorage();
    store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1', defaultFolderId: 'active_folder' }));
    store.set(STORAGE_KEYS.LAST_FOLDER_ID, 'active_folder');

    const authService = createAuthService({
      getGoogleOAuth2: () => ({
        initTokenClient: (cfg) => ({
          requestAccessToken: () => cfg.callback({ access_token: 'tok-1', expires_in: 3600 })
        })
      })
    });

    let failBrowse = false;
    const driveApi = DriveApi.createDriveApiClient({
      getAccessToken: () => authService.getValidToken(),
      fetchImpl: async (url) => {
        if (url.includes('/files/active_folder?')) {
          return createMockResponse(200, { id: 'active_folder', name: 'Active', mimeType: 'application/vnd.google-apps.folder', trashed: false });
        }
        if (failBrowse) {
          const parsedQ = new URL(url).searchParams.get('q') || '';
          if (parsedQ.includes("mimeType = 'application/vnd.google-apps.folder'")) {
            return createMockResponse(status, { error: { message: 'Browse err ' + status } });
          }
        }
        return createMockResponse(200, { files: [] });
      }
    });

    let modalClosedCount = 0;
    const controller = createAppController({
      configProvider: AppConfigProvider,
      storage: store,
      storageKeys: STORAGE_KEYS,
      folderResolver: FolderResolver,
      authService,
      driveApi,
      pickerService: createPickerService({ getGapi: () => null, getGooglePicker: () => null }),
      ui: createNoopUi({
        openFolderSelectorModal: () => {},
        closeFolderSelectorModal: () => { modalClosedCount++; },
        switchFolderModalTab: () => {},
        setPickerTriggerVisible: () => {},
        renderFolderBrowserState: () => {}
      })
    });

    controller.init();
    await authService.signIn();
    await new Promise((r) => setTimeout(r, 15));
    assert.strictEqual(controller.getCurrentFolderId(), 'active_folder');

    failBrowse = true;
    await controller.openFolderSelection();

    assert.strictEqual(controller.getCurrentFolderId(), 'active_folder', `HTTP ${status} 時も currentFolderId が保持されること`);
    assert.strictEqual(store.get(STORAGE_KEYS.LAST_FOLDER_ID), 'active_folder', `HTTP ${status} 時も LAST_FOLDER_ID が保持されること`);
    if (status === 401) {
      assert.ok(modalClosedCount >= 1, '401 時は統合モーダルが閉じられること');
      assert.strictEqual(authService.getState().status, 'EXPIRED');
    }
  }
});

testCase('ADV-CON-006', 'BUG-001回帰: scheduleFolderBrowserSearch デバウンス待機中の loadMore / openItem / confirmCurrent 競合防止', async () => {
  const store = createMemoryStorage();
  store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1' }));

  const capturedQs = [];
  const authService = createAuthService({
    getGoogleOAuth2: () => ({
      initTokenClient: (cfg) => ({
        requestAccessToken: () => cfg.callback({ access_token: 'tok-debounce', expires_in: 3600 })
      })
    })
  });

  const driveApi = DriveApi.createDriveApiClient({
    getAccessToken: () => authService.getValidToken(),
    fetchImpl: async (url) => {
      if (url.includes('/files/sub_confirm?')) {
        return createMockResponse(200, { id: 'sub_confirm', name: 'Sub Confirm', mimeType: 'application/vnd.google-apps.folder', trashed: false });
      }
      const parsed = new URL(url);
      const q = parsed.searchParams.get('q') || '';
      const pageToken = parsed.searchParams.get('pageToken') || '';
      capturedQs.push({ q, pageToken, corpora: parsed.searchParams.get('corpora') || '' });

      if (q.includes("'root' in parents")) {
        if (pageToken === 'my_p2') {
          return createMockResponse(200, {
            files: [{ id: 'my_f2', name: 'My F2', driveId: '' }]
          });
        }
        return createMockResponse(200, {
          nextPageToken: 'my_p2',
          files: [{ id: 'my_f1', name: 'My F1', driveId: '' }]
        });
      }
      if (q.includes("name contains 'foo'")) {
        return createMockResponse(200, {
          files: [{ id: 'hit_shared', name: 'Hit Shared', driveId: 'drv_shared_1' }]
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
    ui: createNoopUi({
      openFolderSelectorModal: () => {},
      closeFolderSelectorModal: () => {},
      switchFolderModalTab: () => {},
      setPickerTriggerVisible: () => {},
      renderFolderBrowserState: () => {}
    })
  });

  controller.init();
  await authService.signIn();
  await new Promise((r) => setTimeout(r, 15));

  // ケース A: マイドライブ直下で検索デバウンス待機中に loadMoreBrowserFolders() -> 検索クエリに化けず my_p2 が取得されること
  await controller.openFolderSelection();
  capturedQs.length = 0;
  controller.scheduleFolderBrowserSearch('foo', 40);
  assert.strictEqual(controller.getFolderBrowserState().searchKeyword, '', 'タイマー発火前に searchKeyword が書き換わらないこと');
  await controller.loadMoreBrowserFolders();
  await new Promise((r) => setTimeout(r, 60));

  assert.strictEqual(capturedQs.length, 1, '保留中の検索デバウンスがキャンセルされ余分な検索が飛ばないこと');
  assert.ok(capturedQs[0].q.includes("'root' in parents"), 'マイドライブ次ページ取得クエリが維持されること');
  assert.strictEqual(controller.getFolderBrowserState().items.length, 2);

  // デバウンス自体が正常に発火することも検証
  controller.scheduleFolderBrowserSearch('foo', 20);
  await new Promise((r) => setTimeout(r, 40));
  assert.strictEqual(controller.getFolderBrowserState().searchKeyword, 'foo');
  assert.strictEqual(controller.getFolderBrowserState().items[0].id, 'hit_shared');

  // ケース B: 検索結果表示中に検索欄を全削除（空文字デバウンス待機）中に検索結果フォルダを開く -> 空間/パンくずが共有ドライブへ正しく遷移すること
  controller.scheduleFolderBrowserSearch('', 40);
  await controller.openFolderBrowserItem({ id: 'hit_shared', name: 'Hit Shared', driveId: 'drv_shared_1' });
  await new Promise((r) => setTimeout(r, 60));
  assert.strictEqual(controller.getFolderBrowserState().space, 'SHARED_DRIVES');
  assert.strictEqual(controller.getFolderBrowserState().breadcrumbs[1].driveId, 'drv_shared_1');

  // ケース C: サブ階層表示中に検索デバウンス待機中でも confirmCurrentBrowserFolder が正常確定すること
  await controller.openFolderSelection();
  await controller.openFolderBrowserItem({ id: 'sub_confirm', name: 'Sub Confirm', driveId: '' });
  controller.scheduleFolderBrowserSearch('bar', 40);
  await controller.confirmCurrentBrowserFolder();
  await new Promise((r) => setTimeout(r, 60));
  assert.strictEqual(controller.getCurrentFolderId(), 'sub_confirm');
});

testCase('ADV-CON-007', 'BUG-003回帰: submitManualFolder 通信中のモーダル閉鎖後に遅延応答が到着しても破棄されること', async () => {
  const store = createMemoryStorage();
  store.set(STORAGE_KEYS.APP_CONFIG, JSON.stringify({ clientId: 'cid-1', defaultFolderId: 'initial_ok' }));

  const toastErrors = [];
  const statuses = [];
  let resolveDelayedOk;
  let resolveDelayedErr;

  const authService = createAuthService({
    getGoogleOAuth2: () => ({
      initTokenClient: (cfg) => ({
        requestAccessToken: () => cfg.callback({ access_token: 'tok-manual', expires_in: 3600 })
      })
    })
  });

  const driveApi = DriveApi.createDriveApiClient({
    getAccessToken: () => authService.getValidToken(),
    fetchImpl: (url) => {
      if (url.includes('/files/initial_ok?')) {
        return Promise.resolve(createMockResponse(200, { id: 'initial_ok', name: 'Initial OK', mimeType: 'application/vnd.google-apps.folder', trashed: false }));
      }
      if (url.includes('/files/manual_delayed_ok?')) {
        return new Promise((resolve) => {
          resolveDelayedOk = () => resolve(createMockResponse(200, { id: 'manual_delayed_ok', name: 'Delayed OK', mimeType: 'application/vnd.google-apps.folder', trashed: false }));
        });
      }
      if (url.includes('/files/manual_delayed_404?')) {
        return new Promise((resolve) => {
          resolveDelayedErr = () => resolve(createMockResponse(404, { error: { message: 'Not Found' } }));
        });
      }
      return Promise.resolve(createMockResponse(200, { files: [] }));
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
    ui: createNoopUi({
      openFolderSelectorModal: () => {},
      closeFolderSelectorModal: () => {},
      switchFolderModalTab: () => {},
      setPickerTriggerVisible: () => {},
      renderFolderBrowserState: () => {},
      showErrorToast: (t, m) => toastErrors.push({ t, m }),
      setStatus: (s) => statuses.push(s)
    })
  });

  controller.init();
  await authService.signIn();
  await new Promise((r) => setTimeout(r, 15));
  assert.strictEqual(controller.getCurrentFolderId(), 'initial_ok');

  // 1) 成功応答の遅延到着前にモーダルを閉鎖 -> 適用が破棄され initial_ok が維持されること
  const pOk = controller.submitManualFolder('manual_delayed_ok');
  controller.closeFolderModal();
  resolveDelayedOk();
  const resOk = await pOk;
  assert.strictEqual(resOk.cancelled, true);
  assert.strictEqual(controller.getCurrentFolderId(), 'initial_ok');
  assert.strictEqual(store.get(STORAGE_KEYS.LAST_FOLDER_ID), 'initial_ok');

  // 2) エラー応答の遅延到着前にモーダルを閉鎖 -> トーストやエラー状態が出ないこと
  const errorsBefore = toastErrors.length;
  statuses.length = 0;
  const pErr = controller.submitManualFolder('manual_delayed_404');
  controller.closeFolderModal();
  resolveDelayedErr();
  const resErr = await pErr;
  assert.strictEqual(resErr.cancelled, true);
  assert.strictEqual(toastErrors.length, errorsBefore);
  assert.strictEqual(statuses.includes('エラー'), false);
});

// -----------------------------------------------------------
// 観点6: モバイル画面拡大・iOS 自動ズーム抑止・プレビュー非改変・低画面高回帰検証
// -----------------------------------------------------------
function stripHtmlAndStyleComments(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (m, css) => m.replace(css, css.replace(/\/\*[\s\S]*?\*\//g, '')));
}

function stripJsComments(code) {
  let out = '';
  let i = 0;
  const n = code.length;
  let canStartRegex = true;
  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < n && code[i] !== '\n' && code[i] !== '\r') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const quote = ch;
      out += ch;
      i++;
      while (i < n) {
        const c = code[i];
        out += c;
        if (c === '\\' && i + 1 < n) {
          out += code[i + 1];
          i += 2;
          continue;
        }
        i++;
        if (c === quote) break;
      }
      canStartRegex = false;
      continue;
    }
    if (ch === '/' && canStartRegex) {
      out += ch;
      i++;
      let inCharClass = false;
      while (i < n) {
        const c = code[i];
        out += c;
        if (c === '\\' && i + 1 < n) {
          out += code[i + 1];
          i += 2;
          continue;
        }
        if (c === '[') inCharClass = true;
        else if (c === ']') inCharClass = false;
        else if (c === '/' && !inCharClass) {
          i++;
          break;
        }
        i++;
      }
      canStartRegex = false;
      continue;
    }
    out += ch;
    if (!/\s/.test(ch)) {
      if (/[({\[:,;!?&|^~+\-*%<>=\n]/.test(ch)) {
        canStartRegex = true;
      } else if (/[a-zA-Z0-9_$]/.test(ch)) {
        const prevIdentMatch = out.match(/(?:^|[^a-zA-Z0-9_$])(return|case|throw|typeof|void|delete|in|instanceof|new|else|do)$/);
        canStartRegex = Boolean(prevIdentMatch);
      } else {
        canStartRegex = false;
      }
    }
    i++;
  }
  return out;
}

testCase('ADV-MOB-001', 'ピンチズーム・タッチ操作阻害記述の再混入防止と全入力要素のモバイル 16px 網羅検証', () => {
  const targets = [
    'index.html',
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

  targets.forEach((rel) => {
    const raw = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    const content = rel.endsWith('.html') ? stripHtmlAndStyleComments(raw) : stripJsComments(raw);
    assert.strictEqual(/\buser-scalable\s*=\s*(no|0|false)\b/i.test(content), false, `${rel} に user-scalable=no / 0 / false が含まれないこと`);
    assert.strictEqual(/\bmaximum-scale\b/i.test(content), false, `${rel} に maximum-scale 制限が含まれないこと`);
    assert.strictEqual(/touch-action\s*:\s*(none|pan-x|pan-y|pan-left|pan-right|pan-up|pan-down)\b/i.test(content), false, `${rel} にズーム阻害 touch-action CSS が含まれないこと`);
    assert.strictEqual(/\btouch-(none|pan-x|pan-y|pan-left|pan-right|pan-up|pan-down)\b/.test(content), false, `${rel} に Tailwind ズーム阻害クラス (touch-none / touch-pan-*) が含まれないこと`);
    assert.strictEqual(/\.touchAction\s*=\s*(?!['"](auto|manipulation|pinch-zoom)['"])/i.test(content), false, `${rel} に JS による touchAction 制限代入が含まれないこと`);
    assert.strictEqual(/\b(gesturestart|gesturechange|gestureend)\b/i.test(content), false, `${rel} に gesture* イベント抑止記述が含まれないこと`);
    assert.strictEqual(/addEventListener\s*\(\s*['"]touch(start|move)['"][\s\S]{0,200}preventDefault\s*\(/i.test(content), false, `${rel} に touchstart/touchmove の preventDefault 抑止が含まれないこと`);
  });

  const cleanHtml = stripHtmlAndStyleComments(fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8'));
  const formControls = cleanHtml.match(/<(input|textarea|select)\b[^>]*>/gi) || [];
  assert.ok(formControls.length >= 7, 'index.html 内の全入力要素 (input/textarea/select) が抽出されていること');

  const mobileShrinkSizeClassRe = /^(?:(?:sm|max-sm|max-md):)?text-(?:xs|sm|\[[^\]]+\])$/;
  formControls.forEach((tag) => {
    const idMatch = tag.match(/\bid=["']([^"']+)["']/i);
    const label = idMatch ? `#${idMatch[1]}` : tag;
    const classMatch = tag.match(/\bclass=["']([^"']+)["']/i);
    assert.ok(classMatch, `${label} に class 属性が存在すること`);
    const classes = classMatch[1].trim().split(/\s+/).filter(Boolean);
    assert.ok(classes.includes('text-base'), `${label} にモバイル 16px 用 text-base が付与されていること`);
    assert.strictEqual(
      classes.some((c) => mobileShrinkSizeClassRe.test(c) || /^sm:text-/.test(c)),
      false,
      `${label} に 768px 未満で文字サイズを縮小・上書きするクラス (text-xs/text-sm/sm:text-*/max-md:text-*) が混入していないこと`
    );
  });
});

testCase('ADV-MOB-002', 'プレビュー iframe sandbox 不変性および DomUiAdapter.setPreviewContent の生 HTML 非改変検証', () => {
  const html = stripHtmlAndStyleComments(fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8'));
  const iframeMatch = html.match(/<iframe\b[^>]*\bid=["']previewFrame["'][^>]*>/i);
  assert.ok(iframeMatch, '<iframe id="previewFrame"> が存在すること');
  const sandboxMatch = iframeMatch[0].match(/\bsandbox=["']([^"']+)["']/i);
  assert.ok(sandboxMatch, 'previewFrame に sandbox 属性が存在すること');
  assert.strictEqual(sandboxMatch[1], 'allow-scripts allow-forms allow-same-origin', 'sandbox 属性が不変であること');

  const elements = new Map();
  const mockFrame = { srcdoc: '' };
  elements.set('previewFrame', mockFrame);
  const mockDoc = {
    getElementById: (id) => {
      if (!elements.has(id)) {
        elements.set(id, {
          innerHTML: '',
          textContent: '',
          value: '',
          disabled: false,
          classList: { add: () => {}, remove: () => {}, contains: () => false }
        });
      }
      return elements.get(id);
    },
    querySelectorAll: () => []
  };

  const domUi = createDomUiAdapter(mockDoc);
  const rawHtml = '<!DOCTYPE html><html><head><meta name="viewport" content="width=1200"><style>body{width:1200px;}</style></head><body><h1>PC Layout</h1><script>window.__rawCheck=true;</script></body></html>';
  domUi.setPreviewContent(rawHtml);
  assert.strictEqual(mockFrame.srcdoc, rawHtml, 'setPreviewContent が生 HTML 文字列を一切改変せず srcdoc へ設定すること');

  domUi.resetPreview();
  assert.strictEqual(mockFrame.srcdoc, '', 'resetPreview で srcdoc が空文字にリセットされること');
});

testCase('ADV-MOB-003', 'BUG-001/BUG-002回帰: 低画面高時における #manualFolderModal 一覧潰れ・#authOverlay 上端クリップ防止構造の検証', () => {
  const html = stripHtmlAndStyleComments(fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8'));
  const tagRegex = /<\/?(div|aside|main)\b([^>]*)>/gi;
  const divStack = [];
  const byId = new Map();
  const directFirstChildDivById = new Map();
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
    }
    if (tagName === 'div') {
      const parent = divStack[divStack.length - 1];
      if (parent && parent.id && !directFirstChildDivById.has(parent.id)) {
        directFirstChildDivById.set(parent.id, classes);
      }
      divStack.push({ id, classes });
    }
  }

  // BUG-001 回帰: ダイアログ枠・パネルの overflow-hidden 競合不在と一覧最小高さメディアクエリ確認
  const modalDialogClasses = directFirstChildDivById.get('manualFolderModal') || [];
  assert.ok(modalDialogClasses.includes('folder-modal-dialog'), '#manualFolderModal ダイアログ枠が folder-modal-dialog を持つこと');
  assert.strictEqual(modalDialogClasses.includes('overflow-hidden'), false, '#manualFolderModal ダイアログ枠に低画面高スクロールを阻害する overflow-hidden がないこと');
  const browserPanel = byId.get('folderBrowserPanel');
  assert.ok(browserPanel && browserPanel.classes.includes('folder-modal-browser-panel'), '#folderBrowserPanel が folder-modal-browser-panel を持つこと');
  assert.strictEqual(browserPanel.classes.includes('overflow-hidden'), false, '#folderBrowserPanel に overflow-hidden がないこと');
  const listParent = byId.get('folderBrowserList') && byId.get('folderBrowserList').parentDiv;
  assert.ok(listParent && listParent.classes.includes('folder-modal-list-scroll') && listParent.classes.includes('overflow-y-auto'), '一覧枠が folder-modal-list-scroll と overflow-y-auto を持つこと');

  // BUG-002 回帰: #authOverlay に items-center が再混入せず overflow-y-auto + my-auto 構成が維持されていること
  const authOverlay = byId.get('authOverlay');
  const authCardClasses = directFirstChildDivById.get('authOverlay') || [];
  assert.ok(authOverlay && authOverlay.classes.includes('overflow-y-auto') && authOverlay.classes.includes('touch-scroll'), '#authOverlay が overflow-y-auto touch-scroll を持つこと');
  assert.strictEqual(authOverlay.classes.includes('items-center'), false, '#authOverlay に上端クリップの原因となる items-center が混入していないこと');
  assert.ok(authCardClasses.includes('my-auto'), '#authOverlay 内側カードが my-auto を持つこと');
});

// -----------------------------------------------------------
// 観点7: プレビュー安定化モジュールの境界・セキュリティ・DoS・競合・フォールバック検証
// -----------------------------------------------------------
function createAdversarialMiniDom(options = {}) {
  const styleMap = new Map();
  let innerHtmlAssignments = 0;
  let scriptTagCreations = 0;

  function makeEl(tagName) {
    const tag = String(tagName).toUpperCase();
    if (tag === 'SCRIPT') scriptTagCreations++;
    const attrs = new Map();
    const style = {};
    let textContent = '';
    let rect = { width: 320, height: 30, left: 0, right: 320, top: 0, bottom: 30 };

    const el = {
      nodeType: 1,
      tagName: tag,
      parentNode: null,
      childNodes: [],
      get children() { return this.childNodes.filter((c) => c.nodeType === 1); },
      get firstChild() { return this.childNodes[0] || null; },
      style,
      clientWidth: 320,
      scrollWidth: 320,
      open: tag === 'DETAILS' ? false : undefined,
      offsetParent: (tag === 'BODY' || tag === 'HTML') ? null : {},
      get id() { return attrs.get('id') || ''; },
      set id(v) { if (!v) attrs.delete('id'); else attrs.set('id', String(v)); },
      get hidden() { return attrs.has('hidden'); },
      set hidden(v) { if (v) attrs.set('hidden', ''); else attrs.delete('hidden'); },
      get textContent() { return textContent; },
      set textContent(v) { textContent = String(v); },
      get innerHTML() { return ''; },
      set innerHTML(_v) { innerHtmlAssignments++; },
      getAttribute(n) { return attrs.has(n) ? attrs.get(n) : null; },
      setAttribute(n, v) { attrs.set(n, String(v)); },
      removeAttribute(n) { attrs.delete(n); },
      hasAttribute(n) { return attrs.has(n); },
      appendChild(c) {
        if (c.parentNode) c.parentNode.removeChild(c);
        c.parentNode = this;
        this.childNodes.push(c);
        return c;
      },
      insertBefore(n, ref) {
        if (!ref) return this.appendChild(n);
        if (n.parentNode) n.parentNode.removeChild(n);
        const i = this.childNodes.indexOf(ref);
        if (i < 0) return this.appendChild(n);
        n.parentNode = this;
        this.childNodes.splice(i, 0, n);
        return n;
      },
      removeChild(c) {
        const i = this.childNodes.indexOf(c);
        if (i >= 0) {
          this.childNodes.splice(i, 1);
          c.parentNode = null;
        }
        return c;
      },
      getBoundingClientRect() { return Object.assign({}, rect); },
      setRect(r) { rect = r; },
      setCs(cs) {
        styleMap.set(el, Object.assign({
          display: tag === 'TABLE' ? 'table' : 'block',
          position: 'static',
          overflowX: 'visible',
          minWidth: 'auto',
          whiteSpace: 'normal',
          paddingLeft: '0px',
          paddingRight: '0px',
          marginLeft: '0px',
          marginRight: '0px'
        }, cs));
      }
    };
    el.setCs({});
    return el;
  }

  const documentElement = makeEl('HTML');
  const head = options.withoutHead ? null : makeEl('HEAD');
  const body = options.withoutBody ? null : makeEl('BODY');
  if (head) documentElement.appendChild(head);
  if (body) documentElement.appendChild(body);
  documentElement.clientWidth = 375;
  documentElement.setRect({ width: 375, height: 800, left: 0, right: 375, top: 0, bottom: 800 });
  if (body) {
    body.clientWidth = 375;
    body.setRect({ width: 375, height: 800, left: 0, right: 375, top: 0, bottom: 800 });
  }

  const docListeners = new Map();
  const doc = {
    documentElement: options.withoutRoot ? null : documentElement,
    head,
    body: options.withoutRoot ? null : body,
    createElement: makeEl,
    getComputedStyle: (el) => styleMap.get(el) || {},
    querySelectorAll(sel) {
      const m = sel.trim().match(/^([a-z0-9*]+)?(?:\[([a-z0-9_-]+)(?:=["']([^"']*)["'])?\])?$/i);
      const out = [];
      const root = doc.documentElement || doc.body;
      if (!m || !root) return out;
      const reqTag = m[1] ? m[1].toUpperCase() : null;
      const reqAttr = m[2] || null;
      const reqVal = m[3];
      (function walk(node) {
        if (!node || node.nodeType !== 1) return;
        let ok = true;
        if (reqTag && reqTag !== '*' && node.tagName !== reqTag) ok = false;
        if (ok && reqAttr) {
          if (!node.hasAttribute(reqAttr)) ok = false;
          else if (reqVal !== undefined && node.getAttribute(reqAttr) !== reqVal) ok = false;
        }
        if (ok) out.push(node);
        for (const c of node.children) walk(c);
      })(root);
      return out;
    },
    querySelector(sel) { return doc.querySelectorAll(sel)[0] || null; },
    getElementById(id) {
      const root = doc.documentElement || doc.body;
      if (!root) return null;
      let hit = null;
      (function walk(node) {
        if (!node || node.nodeType !== 1 || hit) return;
        if (node.id === id) { hit = node; return; }
        for (const c of node.children) walk(c);
      })(root);
      return hit;
    },
    addEventListener(type, fn, cap) {
      const k = `${type}:${Boolean(cap)}`;
      if (!docListeners.has(k)) docListeners.set(k, []);
      docListeners.get(k).push(fn);
    },
    removeEventListener(type, fn, cap) {
      const k = `${type}:${Boolean(cap)}`;
      if (docListeners.has(k)) docListeners.set(k, docListeners.get(k).filter((f) => f !== fn));
    },
    getListenerCount(type, cap) {
      return (docListeners.get(`${type}:${Boolean(cap)}`) || []).length;
    }
  };

  doc.defaultView = {
    innerWidth: 375,
    getComputedStyle: doc.getComputedStyle,
    addEventListener() {},
    removeEventListener() {}
  };

  return {
    doc,
    head,
    body,
    documentElement,
    makeEl,
    getSpies: () => ({ innerHtmlAssignments, scriptTagCreations })
  };
}

testCase('ADV-PRV-001', 'クロスオリジン SecurityError・contentDocument===null・getComputedStyle 不在で例外を送出せず IDLE へ安全遷移すること', () => {
  // 1) contentDocument getter が SecurityError を throw するフレーム
  const listeners1 = {};
  const throwingFrame = {
    srcdoc: '<html><body><p>cross</p></body></html>',
    get contentDocument() {
      const err = new Error('Blocked a frame with origin from accessing a cross-origin frame.');
      err.name = 'SecurityError';
      throw err;
    },
    addEventListener(type, fn) { listeners1[type] = fn; },
    removeEventListener(type, fn) { if (listeners1[type] === fn) delete listeners1[type]; }
  };
  const h1 = PreviewStabilizer.attachPreviewFrame(throwingFrame);
  assert.doesNotThrow(() => listeners1.load());
  assert.strictEqual(h1.refresh(), null);
  assert.strictEqual(h1.getStats(), null);
  h1.destroy();

  // 2) アクティブ状態から途中クロスオリジン化したフレーム -> refresh() でリスナー解放・IDLE遷移
  const dom = createAdversarialMiniDom();
  let crossOriginNow = false;
  let loadCb = null;
  const switchingFrame = {
    srcdoc: '<html><body><p>same</p></body></html>',
    get contentDocument() {
      if (crossOriginNow) throw new Error('SecurityError');
      return dom.doc;
    },
    get contentWindow() {
      if (crossOriginNow) throw new Error('SecurityError');
      return dom.doc.defaultView;
    },
    addEventListener(t, fn) { if (t === 'load') loadCb = fn; },
    removeEventListener(t, fn) { if (t === 'load' && loadCb === fn) loadCb = null; }
  };
  const h2 = PreviewStabilizer.attachPreviewFrame(switchingFrame);
  loadCb();
  assert.strictEqual(dom.doc.getListenerCount('toggle', true), 1);

  crossOriginNow = true;
  assert.doesNotThrow(() => h2.refresh());
  assert.strictEqual(h2.getStats(), null);
  assert.strictEqual(dom.doc.getListenerCount('toggle', true), 0, 'SecurityError 発生時に旧文書リスナーが確実に解放されること');
  h2.destroy();

  // 3) contentDocument === null および getComputedStyle 不在環境
  const nullFrame = {
    srcdoc: '<html></html>',
    contentDocument: null,
    addEventListener(t, fn) { if (t === 'load') loadCb = fn; },
    removeEventListener() {}
  };
  const h3 = PreviewStabilizer.attachPreviewFrame(nullFrame);
  assert.doesNotThrow(() => loadCb());
  assert.strictEqual(h3.getStats(), null);
  h3.destroy();

  const noCsDoc = { body: { tagName: 'BODY' }, documentElement: { tagName: 'HTML' } };
  const noCsRes = PreviewStabilizer.stabilizeDocument(noCsDoc);
  assert.strictEqual(noCsRes.applied, false);
  assert.strictEqual(noCsRes.skippedReason, 'NO_COMPUTED_STYLE');
});

testCase('ADV-PRV-002', 'BFS 上限境界 (4999 / 5000 / 5001 / 10000 要素) と枝刈り DoS 耐性の厳密検証', () => {
  function buildDomWithExactCount(totalElements) {
    const dom = createAdversarialMiniDom();
    // rootEl = body が 1 要素目なので残りを body 直下＋末尾超過テーブルで構成
    for (let i = 1; i < totalElements - 1; i++) {
      const sp = dom.makeEl('SPAN');
      dom.body.appendChild(sp);
    }
    let lastTable = null;
    if (totalElements >= 2) {
      lastTable = dom.makeEl('TABLE');
      lastTable.scrollWidth = 700;
      lastTable.setRect({ width: 700, height: 40, left: 0, right: 700, top: 0, bottom: 40 });
      dom.body.appendChild(lastTable);
    }
    return { dom, lastTable };
  }

  // 4,999 要素 -> truncated: false
  const d4999 = buildDomWithExactCount(4999);
  const r4999 = PreviewStabilizer.stabilizeDocument(d4999.dom.doc, { windowObj: d4999.dom.doc.defaultView });
  assert.strictEqual(r4999.scannedCount, 4999);
  assert.strictEqual(r4999.truncated, false);
  assert.strictEqual(d4999.lastTable.parentNode.getAttribute('data-hv-table-wrapper'), '1');

  // 5,000 要素 -> truncated: false（上限ちょうど完了）
  const d5000 = buildDomWithExactCount(5000);
  const r5000 = PreviewStabilizer.stabilizeDocument(d5000.dom.doc, { windowObj: d5000.dom.doc.defaultView });
  assert.strictEqual(r5000.scannedCount, 5000);
  assert.strictEqual(r5000.truncated, false);
  assert.strictEqual(d5000.lastTable.parentNode.getAttribute('data-hv-table-wrapper'), '1');

  // 5,001 要素 -> scannedCount === 5000, truncated === true, 5001 番目は未走査
  const d5001 = buildDomWithExactCount(5001);
  const r5001 = PreviewStabilizer.stabilizeDocument(d5001.dom.doc, { windowObj: d5001.dom.doc.defaultView });
  assert.strictEqual(r5001.scannedCount, 5000);
  assert.strictEqual(r5001.truncated, true);
  assert.strictEqual(d5001.lastTable.getAttribute('data-hv-scroll-table'), null);
  assert.strictEqual(d5001.lastTable.parentNode, d5001.dom.body);

  // 10,000 要素 -> 高速打ち切り (scannedCount === 5000, truncated === true)
  const d10000 = buildDomWithExactCount(10000);
  const t0 = Date.now();
  const r10000 = PreviewStabilizer.stabilizeDocument(d10000.dom.doc, { windowObj: d10000.dom.doc.defaultView });
  const elapsed = Date.now() - t0;
  assert.strictEqual(r10000.scannedCount, 5000);
  assert.strictEqual(r10000.truncated, true);
  assert.ok(elapsed < 1000, `10000 要素でも高速完了すること (実測 ${elapsed}ms)`);

  // 先頭に大量子孫の枝刈り要素群 (SVG/SCRIPT/STYLE/TEMPLATE/NOSCRIPT/display:none/閉鎖DETAILS 計6000超) を置いても後続要素まで到達すること
  const dPrune = createAdversarialMiniDom();
  const svg = dPrune.makeEl('SVG');
  const scriptEl = dPrune.makeEl('SCRIPT');
  const styleEl = dPrune.makeEl('STYLE');
  const templateEl = dPrune.makeEl('TEMPLATE');
  const noscriptEl = dPrune.makeEl('NOSCRIPT');
  const hiddenDiv = dPrune.makeEl('DIV');
  hiddenDiv.setCs({ display: 'none' });
  const closedDetails = dPrune.makeEl('DETAILS');
  closedDetails.open = false;
  const summary = dPrune.makeEl('SUMMARY');
  closedDetails.appendChild(summary);
  for (let i = 0; i < 900; i++) {
    svg.appendChild(dPrune.makeEl('PATH'));
    scriptEl.appendChild(dPrune.makeEl('DIV'));
    styleEl.appendChild(dPrune.makeEl('DIV'));
    templateEl.appendChild(dPrune.makeEl('SPAN'));
    noscriptEl.appendChild(dPrune.makeEl('P'));
    hiddenDiv.appendChild(dPrune.makeEl('SPAN'));
    closedDetails.appendChild(dPrune.makeEl('DIV'));
  }
  const trailingTable = dPrune.makeEl('TABLE');
  trailingTable.scrollWidth = 700;
  trailingTable.setRect({ width: 700, height: 40, left: 0, right: 700, top: 0, bottom: 40 });
  dPrune.body.appendChild(svg);
  dPrune.body.appendChild(scriptEl);
  dPrune.body.appendChild(styleEl);
  dPrune.body.appendChild(templateEl);
  dPrune.body.appendChild(noscriptEl);
  dPrune.body.appendChild(hiddenDiv);
  dPrune.body.appendChild(closedDetails);
  dPrune.body.appendChild(trailingTable);

  const rPrune = PreviewStabilizer.stabilizeDocument(dPrune.doc, { windowObj: dPrune.doc.defaultView });
  assert.strictEqual(rPrune.truncated, false);
  assert.ok(rPrune.scannedCount < 25, `枝刈りにより走査数が最小に抑えられること (実測 ${rPrune.scannedCount})`);
  assert.strictEqual(trailingTable.parentNode.getAttribute('data-hv-table-wrapper'), '1');
});

testCase('ADV-PRV-003', '破損 HTML・最小モック・ID 衝突・XSS ペイロード投入時もスクリプト生成や破壊が起きないこと', () => {
  // 1) ルート欠落ドキュメント
  const noRoot = createAdversarialMiniDom({ withoutRoot: true });
  const rNoRoot = PreviewStabilizer.stabilizeDocument(noRoot.doc);
  assert.strictEqual(rNoRoot.applied, false);
  assert.strictEqual(rNoRoot.skippedReason, 'NO_ROOT');

  // 2) ID 衝突 + 疑似ブレイクアウト文字列属性入り HTML
  const xssDom = createAdversarialMiniDom({ withoutHead: true });
  const trapDiv = xssDom.makeEl('DIV');
  trapDiv.id = PreviewStabilizer.STYLE_ELEMENT_ID;
  trapDiv.setAttribute('data-evil', '</style><script>window.__xss=true</script>');
  trapDiv.textContent = 'existing-node';
  xssDom.body.appendChild(trapDiv);

  const rep = PreviewStabilizer.stabilizeDocument(xssDom.doc, { windowObj: xssDom.doc.defaultView });
  assert.strictEqual(rep.applied, true);
  assert.strictEqual(trapDiv.textContent, 'existing-node', '既存同名 ID 要素が破壊されないこと');
  const injectedStyle = xssDom.doc.querySelector('style[data-hv-stabilizer="1"]');
  assert.ok(injectedStyle);
  assert.strictEqual(injectedStyle.textContent.includes('<script'), false);
  assert.strictEqual(xssDom.getSpies().innerHtmlAssignments, 0);
  assert.strictEqual(xssDom.getSpies().scriptTagCreations, 0);

  // 3) 最小モック（addEventListener / classList.contains 非実装）でも DomUiAdapter がクラッシュしないこと
  const minimalMockFrame = { srcdoc: '' };
  const minimalMockPane = { classList: { add: () => {}, remove: () => {} } }; // contains 欠落
  const minimalDoc = {
    getElementById: (id) => {
      if (id === 'previewFrame') return minimalMockFrame;
      if (id === 'previewPane' || id === 'listPane') return minimalMockPane;
      return {
        innerHTML: '',
        textContent: '',
        value: '',
        disabled: false,
        classList: { add: () => {}, remove: () => {}, contains: () => false }
      };
    },
    querySelectorAll: () => []
  };
  const prevWin = global.window;
  global.window = { innerWidth: 375 };
  try {
    const ui = createDomUiAdapter(minimalDoc);
    assert.doesNotThrow(() => ui.setPreviewContent('<div>test</div>'));
    assert.strictEqual(minimalMockFrame.srcdoc, '<div>test</div>');
    assert.doesNotThrow(() => ui.switchMobileView('preview'));
    assert.doesNotThrow(() => ui.resetPreview());
    assert.strictEqual(minimalMockFrame.srcdoc, '');
  } finally {
    global.window = prevWin;
  }
});

testCase('ADV-PRV-004', '自己ミューテーション非ループ (isApplying+takeRecords) と高速連続切替時の旧 generationId 破棄検証', () => {
  const dom = createAdversarialMiniDom();
  const table = dom.makeEl('TABLE');
  table.scrollWidth = 620;
  table.setRect({ width: 620, height: 50, left: 0, right: 620, top: 0, bottom: 50 });
  dom.body.appendChild(table);

  let loadFn = null;
  let moInstance = null;
  let takeRecordsCalled = 0;
  const queuedTimers = [];
  const queuedRafs = [];
  let timerSeq = 1;
  let rafSeq = 1;

  // setAttribute 発生時に records へ蓄積する忠実な MutationObserver モック
  class SpyMO {
    constructor(cb) {
      this.cb = cb;
      this.records = [];
      moInstance = this;
    }
    observe() {}
    disconnect() { this.records = []; }
    takeRecords() {
      takeRecordsCalled++;
      const out = this.records.slice();
      this.records.length = 0;
      return out;
    }
  }

  const origSetAttr = table.setAttribute.bind(table);
  table.setAttribute = (k, v) => {
    origSetAttr(k, v);
    if (moInstance) moInstance.records.push({ type: 'attributes', attributeName: k, target: table });
  };

  const mockFrame = {
    srcdoc: '<html><body>A</body></html>',
    contentDocument: dom.doc,
    contentWindow: dom.doc.defaultView,
    addEventListener(t, fn) { if (t === 'load') loadFn = fn; },
    removeEventListener(t, fn) { if (t === 'load' && loadFn === fn) loadFn = null; }
  };

  const handle = PreviewStabilizer.attachPreviewFrame(mockFrame, {
    MutationObserver: SpyMO,
    setTimeout: (fn, ms) => {
      const id = timerSeq++;
      queuedTimers.push({ id, fn, ms, cleared: false });
      return id;
    },
    clearTimeout: (id) => {
      const t = queuedTimers.find((x) => x.id === id);
      if (t) t.cleared = true;
    },
    requestAnimationFrame: (fn) => {
      const id = rafSeq++;
      queuedRafs.push({ id, fn, cancelled: false });
      return id;
    },
    cancelAnimationFrame: (id) => {
      const r = queuedRafs.find((x) => x.id === id);
      if (r) r.cancelled = true;
    }
  });

  // 初回 load 実行 -> takeRecords により自己ミューテーションキューが排出され、後続再トリガが 0 回であること
  loadFn();
  assert.ok(takeRecordsCalled >= 1, '安定化完了時に takeRecords() が呼ばれること');
  const remainingRecords = moInstance.records.slice();
  moInstance.cb(remainingRecords);
  assert.strictEqual(queuedRafs.length, 0, '自己ミューテーションで rAF 再トリガされないこと');
  assert.strictEqual(queuedTimers.length, 0, '自己ミューテーションでタイマー再トリガされないこと');

  // 旧 generationId 破棄テスト: style 変更で旧世代のタイマーを予約した直後に reset() + 再 load
  moInstance.cb([{ type: 'attributes', attributeName: 'style' }]);
  assert.strictEqual(queuedTimers.length, 1);
  const staleTimerFn = queuedTimers[0].fn;

  // 高速切替を模擬し別ドキュメントへ遷移
  const domNew = createAdversarialMiniDom();
  const pNew = domNew.makeEl('P');
  domNew.body.appendChild(pNew);
  handle.reset();
  mockFrame.contentDocument = domNew.doc;
  mockFrame.contentWindow = domNew.doc.defaultView;
  mockFrame.srcdoc = '<html><body>E</body></html>';
  loadFn();

  // 仮にクリア漏れ経路から古い世代コールバックが強制呼び出しされても一切適用されないこと
  let newDocGetCsCount = 0;
  const origGetCs = domNew.doc.getComputedStyle;
  domNew.doc.getComputedStyle = (el) => { newDocGetCsCount++; return origGetCs(el); };
  staleTimerFn();
  assert.strictEqual(queuedRafs.filter((r) => !r.cancelled).length, 0, '旧 generationId タイマーは即破棄されること');
  assert.strictEqual(newDocGetCsCount, 0, '旧世代から新ドキュメントへの誤適用がないこと');
  handle.destroy();
});

testCase('ADV-PRV-005', 'NOOP_STUB / IDLE / DESTROYED 状態での refresh() 安全 no-op 検証', () => {
  const stubNull = PreviewStabilizer.attachPreviewFrame(null);
  assert.strictEqual(stubNull.isAttached, false);
  assert.strictEqual(stubNull.refresh(), null);
  assert.strictEqual(stubNull.getStats(), null);
  assert.doesNotThrow(() => { stubNull.reset(); stubNull.destroy(); });

  const stubMinimal = PreviewStabilizer.attachPreviewFrame({ srcdoc: '' });
  assert.strictEqual(stubMinimal.isAttached, false);
  assert.strictEqual(stubMinimal.refresh(), null);

  let getAccessCount = 0;
  const idleFrame = {
    srcdoc: '',
    get contentDocument() { getAccessCount++; return null; },
    addEventListener() {},
    removeEventListener() {}
  };
  const hIdle = PreviewStabilizer.attachPreviewFrame(idleFrame);
  assert.strictEqual(hIdle.refresh(), null);
  assert.strictEqual(getAccessCount, 0, 'IDLE 状態の refresh() は contentDocument すら参照しないこと');
  hIdle.destroy();
  assert.strictEqual(hIdle.refresh(), null);
  assert.strictEqual(getAccessCount, 0, 'DESTROYED 状態の refresh() も完全 no-op であること');
});

// ====================================================
// 実行
// ====================================================
(async () => {
  console.log('====================================================');
  console.log('QA Adversarial Test Suite - Execution Started');
  console.log('====================================================');

  for (const c of cases) {
    try {
      await c.fn();
      console.log(`  [PASS] ${c.id}: ${c.title}`);
      passCount++;
    } catch (err) {
      console.log(`  [FAIL/ISSUE] ${c.id}: ${c.title}`);
      console.log(`         Error: ${err.message}`);
      failCount++;
      issueList.push({ id: c.id, title: c.title, error: err.message });
    }
  }

  console.log('\n====================================================');
  console.log(`QA Adversarial Suite Finished: PASS=${passCount}, FAIL/ISSUES=${failCount}`);
  console.log('====================================================');

  if (issueList.length > 0) {
    console.log('\n[発見された課題・障害モード一覧]');
    issueList.forEach((iss, idx) => {
      console.log(`\n#${idx + 1} [${iss.id}] ${iss.title}`);
      console.log(`   詳細: ${iss.error}`);
    });
    process.exit(1);
  }
  process.exit(0);
})();
