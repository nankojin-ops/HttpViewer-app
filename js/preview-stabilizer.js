/**
 * プレビュー内部文書安定化モジュール（PreviewStabilizer）
 *
 * プレビュー iframe 内の HTML 文字列（srcdoc）や sandbox 属性を改変せず、
 * load 後の contentDocument に対して非破壊の安定化スタイル（詳細度 0,0,0 の :where ルール）と
 * 差分更新型の Flex/Grid min-width: 0 制御、裸の超過 table/pre 局所スクロール制御、
 * 長文折返し制御を適用し、補足展開時やリサイズ時の横幅膨張・文字縮尺崩れを防ぐ。
 */
(function (root) {
  'use strict';

  var STYLE_ELEMENT_ID = 'http-viewer-preview-stabilizer';
  var STYLE_MARKER_ATTR = 'data-hv-stabilizer';
  var MAX_SCAN_ELEMENTS = 5000;
  var RESIZE_DEBOUNCE_MS = 100;

  var ATTR_MIN_WIDTH_ZERO = 'data-hv-minwidth-zero';
  var ATTR_SCROLL_TABLE = 'data-hv-scroll-table';
  var ATTR_TABLE_WRAPPER = 'data-hv-table-wrapper';
  var ATTR_SCROLL_PRE = 'data-hv-scroll-pre';
  var ATTR_WRAP_TEXT = 'data-hv-wrap-text';

  var STABILIZER_CSS_TEXT = [
    ':where(html) {',
    '  -webkit-text-size-adjust: 100%;',
    '  text-size-adjust: 100%;',
    '}',
    ':where([data-hv-minwidth-zero="1"]) {',
    '  min-width: 0;',
    '}',
    ':where([data-hv-scroll-table="1"]:not([hidden])) {',
    '  display: block;',
    '  min-width: 0;',
    '  max-width: 100%;',
    '  overflow-x: auto;',
    '  -webkit-overflow-scrolling: touch;',
    '}',
    ':where([data-hv-scroll-pre="1"]) {',
    '  max-width: 100%;',
    '  overflow-x: auto;',
    '  -webkit-overflow-scrolling: touch;',
    '}',
    ':where([data-hv-wrap-text="1"]) {',
    '  overflow-wrap: anywhere;',
    '  word-break: normal;',
    '}',
    '[data-hv-table-wrapper="1"] {',
    '  display: block;',
    '  min-width: 0;',
    '  max-width: 100%;',
    '  overflow-x: auto;',
    '  -webkit-overflow-scrolling: touch;',
    '}'
  ].join('\n');

  var PRUNE_TAGS = {
    SVG: true,
    SCRIPT: true,
    STYLE: true,
    TEMPLATE: true,
    NOSCRIPT: true
  };

  var BLOCK_LAYOUT_TAGS = {
    DIV: true,
    P: true,
    MAIN: true,
    SECTION: true,
    ARTICLE: true,
    DETAILS: true,
    TABLE: true,
    PRE: true,
    UL: true,
    OL: true,
    BLOCKQUOTE: true,
    ASIDE: true,
    HEADER: true,
    FOOTER: true,
    NAV: true,
    FORM: true,
    FIELDSET: true,
    FIGURE: true
  };

  var LEAF_UI_TAGS = {
    BUTTON: true,
    INPUT: true,
    SELECT: true,
    TEXTAREA: true,
    IMG: true,
    VIDEO: true,
    CANVAS: true,
    SVG: true
  };

  var WRAP_CANDIDATE_TAGS = {
    A: true,
    CODE: true,
    P: true,
    LI: true,
    DD: true,
    DT: true,
    FIGCAPTION: true
  };

  function getUpperTagName(el) {
    return (el && el.tagName) ? String(el.tagName).toUpperCase() : '';
  }

  function getAttr(el, name) {
    if (!el || typeof el.getAttribute !== 'function') return null;
    try {
      return el.getAttribute(name);
    } catch (e) {
      return null;
    }
  }

  function hasAttr(el, name) {
    if (!el) return false;
    if (typeof el.hasAttribute === 'function') {
      try {
        return Boolean(el.hasAttribute(name));
      } catch (e) {
        return false;
      }
    }
    return getAttr(el, name) !== null;
  }

  function setAttr(el, name, value) {
    if (!el || typeof el.setAttribute !== 'function') return;
    try {
      el.setAttribute(name, value);
    } catch (e) {
      // 属性付与不可要素は安全に無視
    }
  }

  function removeAttr(el, name) {
    if (!el || typeof el.removeAttribute !== 'function') return;
    try {
      el.removeAttribute(name);
    } catch (e) {
      // 属性解除不可要素は安全に無視
    }
  }

  function getElementChildren(el) {
    if (!el) return [];
    if (el.children && typeof el.children.length === 'number') {
      return el.children;
    }
    if (el.childNodes && typeof el.childNodes.length === 'number') {
      var list = [];
      for (var i = 0; i < el.childNodes.length; i++) {
        var child = el.childNodes[i];
        if (child && child.nodeType === 1) {
          list.push(child);
        }
      }
      return list;
    }
    return [];
  }

  function safeQuerySelectorAll(doc, selector) {
    if (!doc || typeof doc.querySelectorAll !== 'function') return [];
    try {
      var res = doc.querySelectorAll(selector);
      return res ? Array.prototype.slice.call(res) : [];
    } catch (e) {
      return [];
    }
  }

  function safeGetRect(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') {
      return { width: 0, height: 0, left: 0, right: 0, top: 0, bottom: 0 };
    }
    try {
      var r = el.getBoundingClientRect();
      if (!r) return { width: 0, height: 0, left: 0, right: 0, top: 0, bottom: 0 };
      return {
        width: Number(r.width) || 0,
        height: Number(r.height) || 0,
        left: Number(r.left) || 0,
        right: Number(r.right) || 0,
        top: Number(r.top) || 0,
        bottom: Number(r.bottom) || 0
      };
    } catch (e) {
      return { width: 0, height: 0, left: 0, right: 0, top: 0, bottom: 0 };
    }
  }

  function resolveGetComputedStyle(doc, options) {
    if (options && typeof options.getComputedStyle === 'function') {
      return options.getComputedStyle;
    }
    if (options && options.windowObj && typeof options.windowObj.getComputedStyle === 'function') {
      return options.windowObj.getComputedStyle.bind(options.windowObj);
    }
    if (doc && doc.defaultView && typeof doc.defaultView.getComputedStyle === 'function') {
      return doc.defaultView.getComputedStyle.bind(doc.defaultView);
    }
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      return window.getComputedStyle.bind(window);
    }
    if (typeof globalThis !== 'undefined' && typeof globalThis.getComputedStyle === 'function') {
      return globalThis.getComputedStyle.bind(globalThis);
    }
    return null;
  }

  function safeGetComputedStyle(getCsFn, el) {
    if (!getCsFn || !el) return {};
    try {
      return getCsFn(el) || {};
    } catch (e) {
      return {};
    }
  }

  function isElementHidden(el, cs) {
    if (!el) return true;
    if (el.hidden === true || hasAttr(el, 'hidden')) return true;
    if (cs && cs.display === 'none') return true;
    var tag = getUpperTagName(el);
    if (tag !== 'BODY' && tag !== 'HTML' && el.offsetParent === null && (!cs || cs.position !== 'fixed')) {
      return true;
    }
    return false;
  }

  function getHorizontalMargins(cs) {
    if (!cs) return 0;
    var ml = parseFloat(cs.marginLeft) || 0;
    var mr = parseFloat(cs.marginRight) || 0;
    return Math.max(0, ml) + Math.max(0, mr);
  }

  function isLeafTextDivOrSpan(el, tag) {
    if (tag !== 'DIV' && tag !== 'SPAN') return false;
    var children = getElementChildren(el);
    if (children && children.length > 0) return false;
    if (el.childNodes && typeof el.childNodes.length === 'number') {
      for (var i = 0; i < el.childNodes.length; i++) {
        var cn = el.childNodes[i];
        if (cn && cn.nodeType === 3 && cn.nodeValue && String(cn.nodeValue).trim().length > 0) {
          return true;
        }
      }
      return false;
    }
    return typeof el.textContent === 'string' && el.textContent.trim().length > 0;
  }

  function createEmptyReport(overrides) {
    var base = {
      applied: false,
      skippedReason: '',
      scannedCount: 0,
      truncated: false,
      minWidthZeroCount: 0,
      scrollTableCount: 0,
      tableWrapperCount: 0,
      scrollPreCount: 0,
      wrapTextCount: 0
    };
    if (overrides) {
      var keys = Object.keys(overrides);
      for (var i = 0; i < keys.length; i++) {
        base[keys[i]] = overrides[keys[i]];
      }
    }
    return base;
  }

  /**
   * 安定化用のベース CSS (<style data-hv-stabilizer="1">) を文書末尾へ注入する
   * 既存の同名 ID 非 <style> 要素との衝突を回避し、二重挿入を防止する
   * @param {Document} doc
   * @return {HTMLStyleElement|null}
   */
  function ensureBaseStyles(doc) {
    try {
      if (!doc || typeof doc.createElement !== 'function') {
        return null;
      }

      var existing = null;
      if (typeof doc.querySelector === 'function') {
        try {
          var found = doc.querySelector('style[' + STYLE_MARKER_ATTR + '="1"]');
          if (found && getUpperTagName(found) === 'STYLE') {
            existing = found;
          }
        } catch (eQuery) {
          existing = null;
        }
      }

      var container = doc.head || doc.documentElement || doc.body;
      if (!existing && container) {
        var kids = getElementChildren(container);
        for (var i = 0; i < kids.length; i++) {
          if (getUpperTagName(kids[i]) === 'STYLE' && getAttr(kids[i], STYLE_MARKER_ATTR) === '1') {
            existing = kids[i];
            break;
          }
        }
      }

      if (existing) {
        if (existing.textContent !== STABILIZER_CSS_TEXT) {
          existing.textContent = STABILIZER_CSS_TEXT;
        }
        return existing;
      }

      if (!container || typeof container.appendChild !== 'function') {
        return null;
      }

      var styleEl = doc.createElement('style');
      if (!styleEl) {
        return null;
      }
      setAttr(styleEl, STYLE_MARKER_ATTR, '1');
      styleEl.textContent = STABILIZER_CSS_TEXT;

      var existingById = null;
      if (typeof doc.getElementById === 'function') {
        try {
          existingById = doc.getElementById(STYLE_ELEMENT_ID);
        } catch (eId) {
          existingById = null;
        }
      }
      if (!existingById) {
        styleEl.id = STYLE_ELEMENT_ID;
      }

      container.appendChild(styleEl);
      return styleEl;
    } catch (e) {
      return null;
    }
  }

  /**
   * プレビュー内ドキュメントのレイアウトを差分更新により非破壊で安定化する
   * @param {Document} doc
   * @param {Object} [options]
   * @return {Object} 安定化実行レポート
   */
  function stabilizeDocument(doc, options) {
    try {
      if (!doc) {
        return createEmptyReport({ skippedReason: 'NO_DOCUMENT' });
      }
      var rootEl = doc.body || doc.documentElement;
      if (!rootEl) {
        return createEmptyReport({ skippedReason: 'NO_ROOT' });
      }

      var opts = options || {};
      var maxScan = (typeof opts.maxScanElements === 'number' && opts.maxScanElements > 0)
        ? Math.floor(opts.maxScanElements)
        : MAX_SCAN_ELEMENTS;

      ensureBaseStyles(doc);

      var getCsFn = resolveGetComputedStyle(doc, opts);
      if (!getCsFn) {
        return createEmptyReport({ skippedReason: 'NO_COMPUTED_STYLE' });
      }

      var winObj = opts.windowObj || doc.defaultView || (typeof window !== 'undefined' ? window : null);

      // 1. BFS 探索（枝刈り付き、上限 maxScan 要素）
      var nodes = [];
      var parentIdx = [];
      var csList = [];
      var tagList = [];
      var containsMajorDocShell = [];
      var hasBlockStructure = [];
      var descHasDetailsTablePre = [];
      var hasElementChildren = [];
      var nodeIndexByEl = (typeof Map === 'function') ? new Map() : null;

      var queue = [{ el: rootEl, pIdx: -1 }];
      var qHead = 0;
      var truncated = false;

      while (qHead < queue.length) {
        if (nodes.length >= maxScan) {
          truncated = true;
          break;
        }

        var current = queue[qHead++];
        var el = current.el;
        var pIdx = current.pIdx;
        if (!el) continue;

        var idx = nodes.length;
        var tag = getUpperTagName(el);
        var cs = safeGetComputedStyle(getCsFn, el);
        var children = getElementChildren(el);

        nodes.push(el);
        parentIdx.push(pIdx);
        csList.push(cs);
        tagList.push(tag);
        containsMajorDocShell.push(tag === 'MAIN' || tag === 'ARTICLE' || tag === 'DETAILS');
        hasBlockStructure.push(Boolean(children && children.length >= 2));
        descHasDetailsTablePre.push(tag === 'DETAILS' || tag === 'TABLE' || tag === 'PRE');
        hasElementChildren.push(Boolean(children && children.length > 0));

        if (nodeIndexByEl) {
          nodeIndexByEl.set(el, idx);
        }

        var shouldPruneChildren = Boolean(PRUNE_TAGS[tag]) || cs.display === 'none';
        if (!shouldPruneChildren && children && children.length > 0) {
          var isClosedDetails = (tag === 'DETAILS') && (el.open === false || (el.open === undefined && !hasAttr(el, 'open')));
          for (var c = 0; c < children.length; c++) {
            if (queue.length > maxScan) {
              break;
            }
            var child = children[c];
            if (!child) continue;
            if (isClosedDetails && getUpperTagName(child) !== 'SUMMARY') {
              continue;
            }
            queue.push({ el: child, pIdx: idx });
          }
        }
      }

      var n = nodes.length;

      // 2. ボトムアップ 1 パス集約 O(N)
      for (var i = n - 1; i >= 0; i--) {
        var parentIndex = parentIdx[i];
        if (parentIndex >= 0) {
          if (containsMajorDocShell[i]) {
            containsMajorDocShell[parentIndex] = true;
          }
          if (descHasDetailsTablePre[i]) {
            descHasDetailsTablePre[parentIndex] = true;
          }
          if (BLOCK_LAYOUT_TAGS[tagList[i]] || hasBlockStructure[i]) {
            hasBlockStructure[parentIndex] = true;
          }
        }
      }

      // 3. トップダウン 1 パス状態伝播 O(N)
      var inCarousel = new Array(n);
      var inTablePreWrapper = new Array(n);
      var nearestBlockParentIdx = new Array(n);
      var inTableOrPreTag = new Array(n);
      var carouselBoundaryCache = new Array(n);

      function isCarouselBoundaryParent(idxTarget) {
        if (carouselBoundaryCache[idxTarget] !== undefined) {
          return carouselBoundaryCache[idxTarget];
        }
        var pTag = tagList[idxTarget];
        if (pTag === 'HTML' || pTag === 'BODY' || pTag === 'MAIN' || pTag === 'ARTICLE' || pTag === 'DETAILS') {
          carouselBoundaryCache[idxTarget] = false;
          return false;
        }
        if (containsMajorDocShell[idxTarget]) {
          carouselBoundaryCache[idxTarget] = false;
          return false;
        }
        var pcs = csList[idxTarget];
        if (pcs.overflowX !== 'auto' && pcs.overflowX !== 'scroll' && pcs.overflowX !== 'hidden') {
          carouselBoundaryCache[idxTarget] = false;
          return false;
        }
        if (
          pcs.display === 'flex' ||
          pcs.display === 'inline-flex' ||
          pcs.display === 'grid' ||
          pcs.display === 'inline-grid' ||
          pcs.overflowX === 'auto' ||
          pcs.overflowX === 'scroll'
        ) {
          carouselBoundaryCache[idxTarget] = true;
          return true;
        }

        var directChildren = getElementChildren(nodes[idxTarget]);
        for (var dc = 0; dc < directChildren.length; dc++) {
          var childEl = directChildren[dc];
          var cIdx = nodeIndexByEl ? nodeIndexByEl.get(childEl) : undefined;
          var ccs = (cIdx !== undefined) ? csList[cIdx] : safeGetComputedStyle(getCsFn, childEl);
          if (
            ccs.display === 'flex' ||
            ccs.display === 'inline-flex' ||
            ccs.display === 'grid' ||
            ccs.display === 'inline-grid' ||
            ccs.overflowX === 'auto' ||
            ccs.overflowX === 'scroll'
          ) {
            carouselBoundaryCache[idxTarget] = true;
            return true;
          }
        }

        carouselBoundaryCache[idxTarget] = false;
        return false;
      }

      for (var j = 0; j < n; j++) {
        var pj = parentIdx[j];
        if (pj < 0) {
          inCarousel[j] = false;
          inTablePreWrapper[j] = false;
          nearestBlockParentIdx[j] = -1;
          inTableOrPreTag[j] = false;
        } else {
          var pEl = nodes[pj];
          var pcs = csList[pj];
          var pTag = tagList[pj];

          inCarousel[j] = Boolean(inCarousel[pj] || isCarouselBoundaryParent(pj));

          var pIsWrapper = hasAttr(pEl, ATTR_TABLE_WRAPPER) || (
            pTag !== 'HTML' &&
            pTag !== 'BODY' &&
            !containsMajorDocShell[pj] &&
            (pcs.overflowX === 'auto' || pcs.overflowX === 'scroll')
          );
          inTablePreWrapper[j] = Boolean(inTablePreWrapper[pj] || pIsWrapper);

          if (pcs.display !== 'inline' && pcs.display !== 'contents' && (Number(pEl.clientWidth) || 0) > 0) {
            nearestBlockParentIdx[j] = pj;
          } else {
            nearestBlockParentIdx[j] = nearestBlockParentIdx[pj];
          }

          inTableOrPreTag[j] = Boolean(inTableOrPreTag[pj] || pTag === 'TABLE' || pTag === 'PRE');
        }
      }

      function computeAvailableSpaceFromParent(parentEl) {
        if (!parentEl) {
          return { availableWidth: 0, limitLeft: 0, limitRight: 0 };
        }
        var pRect = safeGetRect(parentEl);
        var pcs = safeGetComputedStyle(getCsFn, parentEl);
        var padLeft = parseFloat(pcs.paddingLeft) || 0;
        var padRight = parseFloat(pcs.paddingRight) || 0;
        if (pRect.width > 0) {
          return {
            availableWidth: Math.max(0, pRect.width - padLeft - padRight),
            limitLeft: pRect.left + padLeft,
            limitRight: pRect.right - padRight
          };
        }
        var cw = Number(parentEl.clientWidth) || 0;
        if (cw > 0) {
          return {
            availableWidth: Math.max(0, cw - padLeft - padRight),
            limitLeft: padLeft,
            limitRight: cw - padRight
          };
        }
        return { availableWidth: 0, limitLeft: 0, limitRight: 0 };
      }

      function getAvailableSpaceForNode(idxTarget) {
        var blockParentIdx = nearestBlockParentIdx[idxTarget];
        var parentEl = (blockParentIdx >= 0) ? nodes[blockParentIdx] : (doc.documentElement || rootEl);
        var info = computeAvailableSpaceFromParent(parentEl);
        if (info.availableWidth <= 0 && blockParentIdx < 0 && winObj && (Number(winObj.innerWidth) || 0) > 0) {
          var vw = Number(winObj.innerWidth);
          return { availableWidth: vw, limitLeft: 0, limitRight: vw };
        }
        return info;
      }

      function getAvailableSpaceForElement(el) {
        var idxFound = nodeIndexByEl ? nodeIndexByEl.get(el) : undefined;
        if (idxFound !== undefined) {
          return getAvailableSpaceForNode(idxFound);
        }
        var cur = el ? el.parentNode : null;
        while (cur && cur.nodeType === 1) {
          var ccs = safeGetComputedStyle(getCsFn, cur);
          if (ccs.display !== 'inline' && ccs.display !== 'contents' && (Number(cur.clientWidth) || 0) > 0) {
            return computeAvailableSpaceFromParent(cur);
          }
          cur = cur.parentNode;
        }
        var fallbackInfo = computeAvailableSpaceFromParent(doc.documentElement || rootEl);
        if (fallbackInfo.availableWidth <= 0 && winObj && (Number(winObj.innerWidth) || 0) > 0) {
          var vw = Number(winObj.innerWidth);
          return { availableWidth: vw, limitLeft: 0, limitRight: vw };
        }
        return fallbackInfo;
      }

      function capSpaceWithRoot(space, rootSp) {
        if (!rootSp || rootSp.availableWidth <= 0) return space;
        if (!space || space.availableWidth <= 0) return rootSp;
        return {
          availableWidth: Math.min(space.availableWidth, rootSp.availableWidth),
          limitLeft: Math.max(space.limitLeft, rootSp.limitLeft),
          limitRight: Math.min(space.limitRight, rootSp.limitRight)
        };
      }

      // ドキュメントルート基準の有効幅上限（伸び切った中間親より大きい幅を許さない上界基準）
      var rootSpace = computeAvailableSpaceFromParent(doc.documentElement || rootEl);
      if (winObj && (Number(winObj.innerWidth) || 0) > 0) {
        var vwRoot = Number(winObj.innerWidth);
        if (rootSpace.availableWidth <= 0 || rootSpace.availableWidth > vwRoot) {
          rootSpace.availableWidth = vwRoot;
        }
        if (rootSpace.limitRight <= 0 || rootSpace.limitRight > rootSpace.limitLeft + rootSpace.availableWidth) {
          rootSpace.limitRight = rootSpace.limitLeft + rootSpace.availableWidth;
        }
      }

      // 4. Phase 1: Flex / Grid アイテムの安全な min-width: 0 差分適用
      var minWidthToAdd = [];
      var minWidthToRemove = [];
      var activeMinWidthCount = 0;
      var trackedMinWidthEls = (typeof Set === 'function') ? new Set() : null;

      for (var p1 = 0; p1 < n; p1++) {
        var el1 = nodes[p1];
        var pIdx1 = parentIdx[p1];
        var alreadyHasMw = hasAttr(el1, ATTR_MIN_WIDTH_ZERO);

        if (pIdx1 < 0) {
          if (alreadyHasMw) minWidthToRemove.push(el1);
          continue;
        }

        var parentDisplay = csList[pIdx1].display;
        var isFlexOrGridChild = (
          parentDisplay === 'flex' ||
          parentDisplay === 'inline-flex' ||
          parentDisplay === 'grid' ||
          parentDisplay === 'inline-grid'
        );

        if (!isFlexOrGridChild) {
          if (alreadyHasMw) minWidthToRemove.push(el1);
          continue;
        }

        var cs1 = csList[p1];
        var tag1 = tagList[p1];
        var inlineMw = (el1.style && el1.style.minWidth) ? String(el1.style.minWidth).trim() : '';
        var csMw = cs1.minWidth ? String(cs1.minWidth).trim() : '';

        // UNRESOLVED-001 裁定準拠: 自己注入 '0px' による再走査時の誤除外を防止
        var hasExplicitMinWidth = false;
        if (alreadyHasMw) {
          hasExplicitMinWidth = (csMw !== '' && csMw !== '0px' && csMw !== 'auto') || Boolean(inlineMw);
        } else {
          hasExplicitMinWidth = (csMw !== '' && csMw !== 'auto') || inlineMw === 'auto';
        }

        var isHardUiLeaf = Boolean(LEAF_UI_TAGS[tag1]) || (tag1 === 'A' && !hasBlockStructure[p1]);

        var excluded1 = false;
        if (isElementHidden(el1, cs1)) {
          excluded1 = true;
        } else if (inCarousel[p1]) {
          excluded1 = true;
        } else if (cs1.position === 'fixed' || cs1.position === 'absolute') {
          excluded1 = true;
        } else if ((parentDisplay === 'flex' || parentDisplay === 'inline-flex') && parseFloat(cs1.flexShrink) === 0) {
          excluded1 = true;
        } else if (hasExplicitMinWidth) {
          excluded1 = true;
        } else if (cs1.whiteSpace === 'nowrap' || (cs1.whiteSpace === 'pre' && !descHasDetailsTablePre[p1])) {
          excluded1 = true;
        } else if (isHardUiLeaf) {
          excluded1 = true;
        }

        var matches1 = false;
        if (!excluded1) {
          var condA = false;
          if (parentDisplay === 'flex' || parentDisplay === 'inline-flex') {
            condA = ((parseFloat(cs1.flexGrow) || 0) > 0 || cs1.flexBasis === '0px' || cs1.flexBasis === '0%');
          } else {
            condA = hasBlockStructure[p1];
          }
          var condB = descHasDetailsTablePre[p1];
          var hasStructOrChild = hasBlockStructure[p1] || descHasDetailsTablePre[p1] || hasElementChildren[p1];

          var needMeasure1 = (!hasStructOrChild) || (!condA && !condB);
          var exceedsEff1 = false;
          if (needMeasure1) {
            var effAvail1 = capSpaceWithRoot(getAvailableSpaceForNode(p1), rootSpace);
            if (effAvail1.availableWidth > 0) {
              var rect1 = safeGetRect(el1);
              var sw1 = Number(el1.scrollWidth) || 0;
              exceedsEff1 = (sw1 > effAvail1.availableWidth + 1) ||
                (rect1.width > effAvail1.availableWidth + 1) ||
                (rect1.right > effAvail1.limitRight + 1);
            }
          }

          // 要素子 0 個かつ有効幅非超過の単一テキスト DIV 等のみ小型 UI リーフとして除外（TST-018 非破壊）
          var isSmallUiLeaf = !hasStructOrChild && !exceedsEff1;
          if (!isSmallUiLeaf) {
            matches1 = condA || condB || exceedsEff1;
          }
        }

        if (matches1) {
          if (!alreadyHasMw) {
            minWidthToAdd.push(el1);
          }
          activeMinWidthCount++;
          if (trackedMinWidthEls) trackedMinWidthEls.add(el1);
        } else if (alreadyHasMw) {
          minWidthToRemove.push(el1);
        }
      }

      // Write フェーズ (Phase 1)
      for (var mwRm = 0; mwRm < minWidthToRemove.length; mwRm++) {
        removeAttr(minWidthToRemove[mwRm], ATTR_MIN_WIDTH_ZERO);
      }
      for (var mwAdd = 0; mwAdd < minWidthToAdd.length; mwAdd++) {
        setAttr(minWidthToAdd[mwAdd], ATTR_MIN_WIDTH_ZERO, '1');
      }

      // BFS 外で非表示化等された既存の data-hv-minwidth-zero 要素を解除
      var existingMwAll = safeQuerySelectorAll(doc, '[' + ATTR_MIN_WIDTH_ZERO + '="1"]');
      for (var em = 0; em < existingMwAll.length; em++) {
        var mwEl = existingMwAll[em];
        if (trackedMinWidthEls && trackedMinWidthEls.has(mwEl)) continue;
        var mwCs = safeGetComputedStyle(getCsFn, mwEl);
        if (isElementHidden(mwEl, mwCs)) {
          removeAttr(mwEl, ATTR_MIN_WIDTH_ZERO);
        }
      }

      // 5. Phase 2b 先行ステップ: 既存 [data-hv-table-wrapper="1"] ラッパーの維持・アンラップ独立評価
      var existingWrappers = safeQuerySelectorAll(doc, '[' + ATTR_TABLE_WRAPPER + '="1"]');
      if (existingWrappers.length === 0) {
        for (var wn = 0; wn < n; wn++) {
          if (hasAttr(nodes[wn], ATTR_TABLE_WRAPPER)) {
            existingWrappers.push(nodes[wn]);
          }
        }
      }

      var wrappersToUnwrap = [];
      var keptWrapperSet = (typeof Set === 'function') ? new Set() : null;
      var keptWrapperCount = 0;

      for (var w = 0; w < existingWrappers.length; w++) {
        var wrapperEl = existingWrappers[w];
        var wChildren = getElementChildren(wrapperEl);
        var wrappedTable = null;
        for (var wc = 0; wc < wChildren.length; wc++) {
          if (getUpperTagName(wChildren[wc]) === 'TABLE') {
            wrappedTable = wChildren[wc];
            break;
          }
        }

        var wIdx = nodeIndexByEl ? nodeIndexByEl.get(wrapperEl) : undefined;
        if (!wrappedTable) {
          wrappersToUnwrap.push({ wrapper: wrapperEl, table: null, wrapperIdx: wIdx });
          continue;
        }

        var wrapperInOuter = (wIdx !== undefined) ? Boolean(inTablePreWrapper[wIdx]) : false;
        var tableCs = safeGetComputedStyle(getCsFn, wrappedTable);

        if (wrapperInOuter || isElementHidden(wrappedTable, tableCs)) {
          wrappersToUnwrap.push({ wrapper: wrapperEl, table: wrappedTable, wrapperIdx: wIdx });
          continue;
        }

        var availW = capSpaceWithRoot(getAvailableSpaceForElement(wrapperEl), rootSpace);
        var tableRectW = safeGetRect(wrappedTable);
        var hMarginsW = getHorizontalMargins(tableCs);
        var wrapperFits = (Number(wrapperEl.scrollWidth) || 0) <= (Number(wrapperEl.clientWidth) || 0) + 1;
        var tableFits = availW.availableWidth > 0 && (tableRectW.width + hMarginsW <= availW.availableWidth + 1);

        if (wrapperFits && tableFits) {
          wrappersToUnwrap.push({ wrapper: wrapperEl, table: wrappedTable, wrapperIdx: wIdx });
        } else {
          keptWrapperCount++;
          if (keptWrapperSet) keptWrapperSet.add(wrapperEl);
        }
      }

      // アンラップ Write パス
      var unwrappedWrapperParents = (typeof Map === 'function') ? new Map() : null;
      for (var uw = 0; uw < wrappersToUnwrap.length; uw++) {
        var uwItem = wrappersToUnwrap[uw];
        var uwWrapper = uwItem.wrapper;
        var uwParent = uwWrapper.parentNode;
        if (uwParent && typeof uwParent.insertBefore === 'function' && typeof uwParent.removeChild === 'function') {
          var moveChild;
          while ((moveChild = uwWrapper.firstChild || (uwWrapper.childNodes && uwWrapper.childNodes[0]))) {
            uwParent.insertBefore(moveChild, uwWrapper);
          }
          uwParent.removeChild(uwWrapper);

          if (unwrappedWrapperParents && uwItem.wrapperIdx !== undefined) {
            unwrappedWrapperParents.set(uwItem.wrapperIdx, parentIdx[uwItem.wrapperIdx]);
          } else if (uwItem.table && nodeIndexByEl) {
            var uwTableIdx = nodeIndexByEl.get(uwItem.table);
            if (uwTableIdx !== undefined) {
              inTablePreWrapper[uwTableIdx] = (uwItem.wrapperIdx !== undefined)
                ? Boolean(inTablePreWrapper[uwItem.wrapperIdx])
                : false;
              if (uwItem.wrapperIdx !== undefined) {
                nearestBlockParentIdx[uwTableIdx] = nearestBlockParentIdx[uwItem.wrapperIdx];
              }
            }
          }
        }
      }

      // アンラップで DOM から切り離されたラッパーを指す parentIdx / nearestBlockParentIdx / inTablePreWrapper を O(N) で再整合
      if (unwrappedWrapperParents && unwrappedWrapperParents.size > 0) {
        for (var ur = 0; ur < n; ur++) {
          if (unwrappedWrapperParents.has(ur)) {
            parentIdx[ur] = -1;
            inTablePreWrapper[ur] = false;
            nearestBlockParentIdx[ur] = -1;
            continue;
          }
          var upj = parentIdx[ur];
          while (upj >= 0 && unwrappedWrapperParents.has(upj)) {
            upj = unwrappedWrapperParents.get(upj);
          }
          parentIdx[ur] = upj;
          if (upj < 0) {
            inTablePreWrapper[ur] = false;
            nearestBlockParentIdx[ur] = -1;
          } else {
            var upEl = nodes[upj];
            var upCs = csList[upj];
            var upTag = tagList[upj];
            var upIsWrapper = hasAttr(upEl, ATTR_TABLE_WRAPPER) || (
              upTag !== 'HTML' &&
              upTag !== 'BODY' &&
              !containsMajorDocShell[upj] &&
              (upCs.overflowX === 'auto' || upCs.overflowX === 'scroll')
            );
            inTablePreWrapper[ur] = Boolean(inTablePreWrapper[upj] || upIsWrapper);
            if (upCs.display !== 'inline' && upCs.display !== 'contents' && (Number(upEl.clientWidth) || 0) > 0) {
              nearestBlockParentIdx[ur] = upj;
            } else {
              nearestBlockParentIdx[ur] = nearestBlockParentIdx[upj];
            }
          }
        }
      }

      // 6. Phase 2a: 裸の超過 <table> / <pre> 差分保護と長文折返し保護
      // まず BFS 外で非表示化済みの既存属性を解除
      var existingScrollTables = safeQuerySelectorAll(doc, '[' + ATTR_SCROLL_TABLE + '="1"]');
      for (var st = 0; st < existingScrollTables.length; st++) {
        var stEl = existingScrollTables[st];
        if (isElementHidden(stEl, safeGetComputedStyle(getCsFn, stEl))) {
          removeAttr(stEl, ATTR_SCROLL_TABLE);
        }
      }
      var existingScrollPres = safeQuerySelectorAll(doc, '[' + ATTR_SCROLL_PRE + '="1"]');
      for (var sp = 0; sp < existingScrollPres.length; sp++) {
        var spEl = existingScrollPres[sp];
        if (isElementHidden(spEl, safeGetComputedStyle(getCsFn, spEl))) {
          removeAttr(spEl, ATTR_SCROLL_PRE);
        }
      }
      var existingWrapTexts = safeQuerySelectorAll(doc, '[' + ATTR_WRAP_TEXT + '="1"]');
      for (var wt = 0; wt < existingWrapTexts.length; wt++) {
        var wtEl = existingWrapTexts[wt];
        if (isElementHidden(wtEl, safeGetComputedStyle(getCsFn, wtEl))) {
          removeAttr(wtEl, ATTR_WRAP_TEXT);
        }
      }

      var tableToAdd = [];
      var tableToRemove = [];
      var activeScrollTables = [];
      var preToAdd = [];
      var preToRemove = [];
      var activeScrollPreCount = 0;
      var wrapToAdd = [];
      var wrapToRemove = [];
      var activeWrapTextCount = 0;

      var hasProtectedTablePreAncestor = new Array(n);
      var isProtectedTablePreNode = new Array(n);

      for (var k = 0; k < n; k++) {
        var el2 = nodes[k];
        var tag2 = tagList[k];
        var cs2 = csList[k];
        var pIdx2 = parentIdx[k];

        hasProtectedTablePreAncestor[k] = (pIdx2 >= 0)
          ? Boolean(hasProtectedTablePreAncestor[pIdx2] || isProtectedTablePreNode[pIdx2])
          : false;
        isProtectedTablePreNode[k] = Boolean(keptWrapperSet && keptWrapperSet.has(el2));

        // --- 裸の超過 <table> ---
        if (tag2 === 'TABLE') {
          var alreadyScrollTable = hasAttr(el2, ATTR_SCROLL_TABLE);
          if (
            inTablePreWrapper[k] ||
            hasProtectedTablePreAncestor[k] ||
            cs2.position === 'fixed' ||
            cs2.position === 'absolute'
          ) {
            if (alreadyScrollTable) tableToRemove.push(el2);
          } else if (alreadyScrollTable) {
            if (isElementHidden(el2, cs2)) {
              tableToRemove.push(el2);
            } else {
              var availT = capSpaceWithRoot(getAvailableSpaceForNode(k), rootSpace);
              var rectT = safeGetRect(el2);
              var hMarginT = getHorizontalMargins(cs2);
              var fitsSelfT = (Number(el2.scrollWidth) || 0) <= (Number(el2.clientWidth) || 0) + 1;
              var fitsParentT = availT.availableWidth > 0 && (rectT.width + hMarginT <= availT.availableWidth + 1);
              if (fitsSelfT && fitsParentT) {
                tableToRemove.push(el2);
              } else {
                isProtectedTablePreNode[k] = true;
                activeScrollTables.push({ el: el2, idx: k });
              }
            }
          } else if (!isElementHidden(el2, cs2) && cs2.display === 'table' && cs2.overflowX === 'visible') {
            var availTNew = capSpaceWithRoot(getAvailableSpaceForNode(k), rootSpace);
            if (availTNew.availableWidth > 0) {
              var rectTNew = safeGetRect(el2);
              var hMarginTNew = getHorizontalMargins(cs2);
              var swTNew = Number(el2.scrollWidth) || 0;
              var exceedsT = Math.max(swTNew, rectTNew.width + hMarginTNew) > availTNew.availableWidth + 1 ||
                rectTNew.right > availTNew.limitRight + 1 ||
                rectTNew.left < availTNew.limitLeft - 1;
              if (exceedsT) {
                tableToAdd.push(el2);
                isProtectedTablePreNode[k] = true;
                activeScrollTables.push({ el: el2, idx: k });
              }
            }
          }
          continue;
        }

        // --- 裸の超過 <pre> ---
        if (tag2 === 'PRE') {
          var alreadyScrollPre = hasAttr(el2, ATTR_SCROLL_PRE);
          if (
            inTablePreWrapper[k] ||
            hasProtectedTablePreAncestor[k] ||
            cs2.position === 'fixed' ||
            cs2.position === 'absolute'
          ) {
            if (alreadyScrollPre) preToRemove.push(el2);
          } else if (alreadyScrollPre) {
            if (isElementHidden(el2, cs2)) {
              preToRemove.push(el2);
            } else {
              var availP = capSpaceWithRoot(getAvailableSpaceForNode(k), rootSpace);
              var rectP = safeGetRect(el2);
              var hMarginP = getHorizontalMargins(cs2);
              var fitsSelfP = (Number(el2.scrollWidth) || 0) <= (Number(el2.clientWidth) || 0) + 1;
              var fitsParentP = availP.availableWidth > 0 && (rectP.width + hMarginP <= availP.availableWidth + 1);
              if (fitsSelfP && fitsParentP) {
                preToRemove.push(el2);
              } else {
                isProtectedTablePreNode[k] = true;
                activeScrollPreCount++;
              }
            }
          } else if (!isElementHidden(el2, cs2) && cs2.overflowX === 'visible') {
            var availPNew = capSpaceWithRoot(getAvailableSpaceForNode(k), rootSpace);
            if (availPNew.availableWidth > 0) {
              var rectPNew = safeGetRect(el2);
              var hMarginPNew = getHorizontalMargins(cs2);
              var swPNew = Number(el2.scrollWidth) || 0;
              var exceedsP = Math.max(swPNew, rectPNew.width + hMarginPNew) > availPNew.availableWidth + 1 ||
                rectPNew.right > availPNew.limitRight + 1;
              if (exceedsP) {
                preToAdd.push(el2);
                isProtectedTablePreNode[k] = true;
                activeScrollPreCount++;
              }
            }
          }
          continue;
        }

        // --- 長文 URL / 連続英数字テキストの折返し保護 ---
        var isWrapCandidate = (tag2 === 'A' ? hasAttr(el2, 'href') : Boolean(WRAP_CANDIDATE_TAGS[tag2])) ||
          isLeafTextDivOrSpan(el2, tag2);
        var alreadyWrapText = hasAttr(el2, ATTR_WRAP_TEXT);

        if (!isWrapCandidate) {
          if (alreadyWrapText) wrapToRemove.push(el2);
          continue;
        }

        var wrapExcluded = inCarousel[k] ||
          inTablePreWrapper[k] ||
          inTableOrPreTag[k] ||
          cs2.whiteSpace === 'nowrap' ||
          cs2.whiteSpace === 'pre' ||
          cs2.whiteSpace === 'pre-line' ||
          cs2.position === 'fixed' ||
          cs2.position === 'absolute' ||
          isElementHidden(el2, cs2);

        if (wrapExcluded) {
          if (alreadyWrapText) wrapToRemove.push(el2);
          continue;
        }

        if (alreadyWrapText) {
          // 既付与時は除外条件に該当しない限り維持（折返しによる幅改善後の解除ピンポンを防止）
          activeWrapTextCount++;
        } else {
          var availWText = capSpaceWithRoot(getAvailableSpaceForNode(k), rootSpace);
          if (availWText.availableWidth > 0) {
            var rectWText = safeGetRect(el2);
            var swWText = Number(el2.scrollWidth) || 0;
            var cwWText = Number(el2.clientWidth) || 0;
            var exceedsWrap = rectWText.width > availWText.availableWidth + 1 ||
              rectWText.right > availWText.limitRight + 1 ||
              swWText > availWText.availableWidth + 1 ||
              (cs2.display !== 'inline' && cwWText > 0 && swWText > cwWText + 1);
            if (exceedsWrap) {
              wrapToAdd.push(el2);
              activeWrapTextCount++;
            }
          }
        }
      }

      // Phase 2a 一括 Write パス
      for (var tRm = 0; tRm < tableToRemove.length; tRm++) {
        removeAttr(tableToRemove[tRm], ATTR_SCROLL_TABLE);
      }
      for (var tAdd = 0; tAdd < tableToAdd.length; tAdd++) {
        setAttr(tableToAdd[tAdd], ATTR_SCROLL_TABLE, '1');
      }
      for (var pRm = 0; pRm < preToRemove.length; pRm++) {
        removeAttr(preToRemove[pRm], ATTR_SCROLL_PRE);
      }
      for (var pAdd = 0; pAdd < preToAdd.length; pAdd++) {
        setAttr(preToAdd[pAdd], ATTR_SCROLL_PRE, '1');
      }
      for (var wRm = 0; wRm < wrapToRemove.length; wRm++) {
        removeAttr(wrapToRemove[wRm], ATTR_WRAP_TEXT);
      }
      for (var wAdd = 0; wAdd < wrapToAdd.length; wAdd++) {
        setAttr(wrapToAdd[wAdd], ATTR_WRAP_TEXT, '1');
      }

      // 7. Phase 2b ポストチェック: 残存超過 <table> への暫定ラッパーフォールバック
      var tablesToWrap = [];
      var remainingScrollTableCount = 0;

      for (var pc = 0; pc < activeScrollTables.length; pc++) {
        var entry = activeScrollTables[pc];
        var tEl = entry.el;
        if (!hasAttr(tEl, ATTR_SCROLL_TABLE)) continue;

        var availPost = capSpaceWithRoot(getAvailableSpaceForNode(entry.idx), rootSpace);
        var rectPost = safeGetRect(tEl);
        var csPost = safeGetComputedStyle(getCsFn, tEl);
        var hMarginPost = getHorizontalMargins(csPost);

        var stillExceeds = availPost.availableWidth > 0 && (
          rectPost.width + hMarginPost > availPost.availableWidth + 1 ||
          rectPost.right > availPost.limitRight + 1
        );

        if (stillExceeds && tEl.parentNode && typeof doc.createElement === 'function') {
          tablesToWrap.push(tEl);
        } else {
          remainingScrollTableCount++;
        }
      }

      var createdWrapperCount = 0;
      for (var tw = 0; tw < tablesToWrap.length; tw++) {
        var targetTable = tablesToWrap[tw];
        var tParent = targetTable.parentNode;
        if (!tParent || typeof tParent.insertBefore !== 'function') {
          remainingScrollTableCount++;
          continue;
        }
        var wrapperDiv = doc.createElement('div');
        if (!wrapperDiv || typeof wrapperDiv.appendChild !== 'function') {
          remainingScrollTableCount++;
          continue;
        }
        setAttr(wrapperDiv, ATTR_TABLE_WRAPPER, '1');
        removeAttr(targetTable, ATTR_SCROLL_TABLE);
        tParent.insertBefore(wrapperDiv, targetTable);
        wrapperDiv.appendChild(targetTable);
        createdWrapperCount++;
      }

      return createEmptyReport({
        applied: true,
        skippedReason: '',
        scannedCount: n,
        truncated: truncated,
        minWidthZeroCount: activeMinWidthCount,
        scrollTableCount: remainingScrollTableCount,
        tableWrapperCount: keptWrapperCount + createdWrapperCount,
        scrollPreCount: activeScrollPreCount,
        wrapTextCount: activeWrapTextCount
      });
    } catch (e) {
      return createEmptyReport({
        applied: false,
        skippedReason: 'EXCEPTION'
      });
    }
  }

  /**
   * プレビュー iframe に安定化ライフサイクル管理を接続する
   * 最小モック（addEventListener 非実装）や null が渡された場合は安全な no-op スタブを返す
   * @param {HTMLIFrameElement|Object|null} frame
   * @param {Object} [options]
   * @return {Object} FrameStabilizerHandle
   */
  function attachPreviewFrame(frame, options) {
    if (!frame || typeof frame.addEventListener !== 'function') {
      return {
        isAttached: false,
        refresh: function () { return null; },
        reset: function () {},
        destroy: function () {},
        getStats: function () { return null; }
      };
    }

    var opts = options || {};
    var debounceMs = (typeof opts.debounceMs === 'number' && opts.debounceMs >= 0)
      ? opts.debounceMs
      : RESIZE_DEBOUNCE_MS;

    var state = 'IDLE'; // 'IDLE' | 'ACTIVE_DOCUMENT' | 'DESTROYED'
    var generationId = 0;
    var isApplying = false;
    var lastStats = null;
    var currentDoc = null;
    var currentWin = null;
    var mutationObserver = null;
    var resizeObserver = null;
    var debounceTimerId = null;
    var rafId = null;
    var rafIsTimeout = false;
    var lastObservedFrameWidth = null;

    function getSetTimeoutFn() {
      return (typeof opts.setTimeout === 'function') ? opts.setTimeout : setTimeout;
    }

    function getClearTimeoutFn() {
      return (typeof opts.clearTimeout === 'function') ? opts.clearTimeout : clearTimeout;
    }

    function getRafFn() {
      if (typeof opts.requestAnimationFrame === 'function') return opts.requestAnimationFrame;
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        return window.requestAnimationFrame.bind(window);
      }
      if (typeof globalThis !== 'undefined' && typeof globalThis.requestAnimationFrame === 'function') {
        return globalThis.requestAnimationFrame;
      }
      return null;
    }

    function getCancelRafFn() {
      if (typeof opts.cancelAnimationFrame === 'function') return opts.cancelAnimationFrame;
      if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') {
        return window.cancelAnimationFrame.bind(window);
      }
      if (typeof globalThis !== 'undefined' && typeof globalThis.cancelAnimationFrame === 'function') {
        return globalThis.cancelAnimationFrame;
      }
      return null;
    }

    function resolveMutationObserverCtor() {
      if (typeof opts.MutationObserver === 'function') return opts.MutationObserver;
      if (typeof window !== 'undefined' && typeof window.MutationObserver === 'function') {
        return window.MutationObserver;
      }
      if (typeof MutationObserver === 'function') return MutationObserver;
      return null;
    }

    function resolveResizeObserverCtor() {
      if (typeof opts.ResizeObserver === 'function') return opts.ResizeObserver;
      if (typeof window !== 'undefined' && typeof window.ResizeObserver === 'function') {
        return window.ResizeObserver;
      }
      if (typeof ResizeObserver === 'function') return ResizeObserver;
      return null;
    }

    function cancelScheduledTasks() {
      var clearTimeoutFn = getClearTimeoutFn();
      if (debounceTimerId !== null) {
        try {
          clearTimeoutFn(debounceTimerId);
        } catch (e) {
          // 既に解放済みのタイマーは無視
        }
        debounceTimerId = null;
      }
      if (rafId !== null) {
        try {
          if (rafIsTimeout) {
            clearTimeoutFn(rafId);
          } else {
            var cRaf = getCancelRafFn();
            if (cRaf) cRaf(rafId);
          }
        } catch (e) {
          // 既に解放済みのフレーム要求は無視
        }
        rafId = null;
        rafIsTimeout = false;
      }
    }

    function detachInnerListeners() {
      if (mutationObserver) {
        try {
          mutationObserver.disconnect();
        } catch (e) {
          // 切断時例外は安全に無視
        }
        mutationObserver = null;
      }
      if (currentDoc && typeof currentDoc.removeEventListener === 'function') {
        try {
          currentDoc.removeEventListener('toggle', onInnerToggle, true);
        } catch (e) {
          // クロスオリジン等での解除例外は無視
        }
      }
      if (currentWin && typeof currentWin.removeEventListener === 'function') {
        try {
          currentWin.removeEventListener('resize', onInnerResize);
        } catch (e) {
          // クロスオリジン等での解除例外は無視
        }
      }
      currentDoc = null;
      currentWin = null;
    }

    function readFrameDocAndWin() {
      try {
        var srcdocVal = frame.srcdoc;
        var hasSrcAttr = false;
        if (typeof frame.getAttribute === 'function') {
          hasSrcAttr = Boolean(frame.getAttribute('src'));
        } else if (frame.src) {
          hasSrcAttr = true;
        }
        if (srcdocVal === '' && !hasSrcAttr) {
          return { ok: false, reason: 'EMPTY_SRCDOC' };
        }

        var doc = frame.contentDocument || null;
        if (!doc) {
          return { ok: false, reason: 'NO_CONTENT_DOCUMENT' };
        }
        var rootCheck = doc.documentElement || doc.body;
        if (!rootCheck) {
          return { ok: false, reason: 'NO_ROOT' };
        }

        var win = null;
        try {
          win = frame.contentWindow || doc.defaultView || null;
        } catch (eWin) {
          win = doc.defaultView || null;
        }

        return { ok: true, doc: doc, win: win };
      } catch (e) {
        return { ok: false, reason: 'SECURITY_ERROR' };
      }
    }

    function runStabilizeNow(doc, win) {
      if (!doc || state === 'DESTROYED') return null;
      isApplying = true;
      var stats = null;
      try {
        stats = stabilizeDocument(doc, {
          maxScanElements: opts.maxScanElements,
          windowObj: win || undefined,
          getComputedStyle: opts.getComputedStyle
        });
        lastStats = stats;
      } finally {
        if (mutationObserver && typeof mutationObserver.takeRecords === 'function') {
          try {
            mutationObserver.takeRecords();
          } catch (e) {
            // takeRecords 例外は安全に無視
          }
        }
        isApplying = false;
      }
      return stats;
    }

    function transitionToIdle() {
      generationId++;
      cancelScheduledTasks();
      detachInnerListeners();
      state = 'IDLE';
      lastStats = null;
    }

    function performScheduledStabilize(expectedGen) {
      if (expectedGen !== generationId || state !== 'ACTIVE_DOCUMENT') {
        return;
      }
      var check = readFrameDocAndWin();
      if (!check.ok) {
        transitionToIdle();
        return;
      }
      currentDoc = check.doc;
      currentWin = check.win;
      runStabilizeNow(check.doc, check.win);
    }

    function scheduleToggleRaf(expectedGen) {
      if (expectedGen !== generationId || state !== 'ACTIVE_DOCUMENT') {
        return;
      }
      if (rafId !== null) {
        return;
      }
      var rafFn = getRafFn();
      var runCb = function () {
        rafId = null;
        rafIsTimeout = false;
        performScheduledStabilize(expectedGen);
      };
      try {
        if (rafFn) {
          rafIsTimeout = false;
          rafId = rafFn(runCb);
        } else {
          rafIsTimeout = true;
          rafId = getSetTimeoutFn()(runCb, 16);
        }
      } catch (e) {
        rafId = null;
        rafIsTimeout = false;
      }
    }

    function scheduleSharedDebounced(expectedGen) {
      if (expectedGen !== generationId || state !== 'ACTIVE_DOCUMENT') {
        return;
      }
      var setTimeoutFn = getSetTimeoutFn();
      var clearTimeoutFn = getClearTimeoutFn();
      if (debounceTimerId !== null) {
        try {
          clearTimeoutFn(debounceTimerId);
        } catch (e) {
          // 既解放タイマーは無視
        }
        debounceTimerId = null;
      }
      try {
        debounceTimerId = setTimeoutFn(function () {
          debounceTimerId = null;
          if (expectedGen !== generationId || state !== 'ACTIVE_DOCUMENT') {
            return;
          }
          scheduleToggleRaf(expectedGen);
        }, debounceMs);
      } catch (e) {
        debounceTimerId = null;
      }
    }

    function onInnerToggle() {
      if (isApplying || state !== 'ACTIVE_DOCUMENT') return;
      scheduleToggleRaf(generationId);
    }

    function onInnerResize() {
      if (isApplying || state !== 'ACTIVE_DOCUMENT') return;
      scheduleSharedDebounced(generationId);
    }

    function onMutations(records) {
      if (isApplying || state !== 'ACTIVE_DOCUMENT') return;
      if (!records || !records.length) return;
      var hasImmediateAttr = false;
      var hasDebouncedAttr = false;
      for (var i = 0; i < records.length; i++) {
        var rec = records[i];
        if (!rec || rec.type !== 'attributes') continue;
        var attr = rec.attributeName;
        if (attr === 'open' || attr === 'hidden' || attr === 'aria-expanded') {
          hasImmediateAttr = true;
          break;
        }
        if (attr === 'style' || attr === 'class') {
          hasDebouncedAttr = true;
        }
      }
      if (hasImmediateAttr) {
        scheduleToggleRaf(generationId);
      } else if (hasDebouncedAttr) {
        scheduleSharedDebounced(generationId);
      }
    }

    function onLoad() {
      if (state === 'DESTROYED') return;
      generationId++;
      cancelScheduledTasks();
      detachInnerListeners();

      var check = readFrameDocAndWin();
      if (!check.ok) {
        state = 'IDLE';
        lastStats = null;
        return;
      }

      currentDoc = check.doc;
      currentWin = check.win;
      state = 'ACTIVE_DOCUMENT';
      lastObservedFrameWidth = (typeof frame.clientWidth === 'number') ? frame.clientWidth : null;

      if (typeof currentDoc.addEventListener === 'function') {
        try {
          currentDoc.addEventListener('toggle', onInnerToggle, true);
        } catch (e) {
          // 非対応文書では無視
        }
      }
      if (currentWin && typeof currentWin.addEventListener === 'function') {
        try {
          currentWin.addEventListener('resize', onInnerResize);
        } catch (e) {
          // 非対応ウィンドウでは無視
        }
      }

      var MO = resolveMutationObserverCtor();
      var targetEl = currentDoc.documentElement || currentDoc.body;
      if (MO && targetEl) {
        try {
          mutationObserver = new MO(onMutations);
          mutationObserver.observe(targetEl, {
            attributes: true,
            attributeFilter: ['open', 'hidden', 'style', 'class', 'aria-expanded'],
            subtree: true,
            childList: false
          });
        } catch (e) {
          mutationObserver = null;
        }
      }

      runStabilizeNow(currentDoc, currentWin);
    }

    frame.addEventListener('load', onLoad);

    var RO = resolveResizeObserverCtor();
    if (RO) {
      try {
        resizeObserver = new RO(function (entries) {
          if (state !== 'ACTIVE_DOCUMENT') return;
          var newWidth = null;
          if (entries && entries.length > 0 && entries[0] && entries[0].contentRect) {
            newWidth = entries[0].contentRect.width;
          } else if (typeof frame.clientWidth === 'number') {
            newWidth = frame.clientWidth;
          }
          if (newWidth !== null && lastObservedFrameWidth !== null && Math.abs(newWidth - lastObservedFrameWidth) < 0.5) {
            return;
          }
          if (newWidth !== null) {
            lastObservedFrameWidth = newWidth;
          }
          scheduleSharedDebounced(generationId);
        });
        resizeObserver.observe(frame);
      } catch (e) {
        resizeObserver = null;
      }
    }

    function refresh() {
      if (state !== 'ACTIVE_DOCUMENT') {
        return null;
      }
      var check = readFrameDocAndWin();
      if (!check.ok) {
        transitionToIdle();
        return null;
      }
      currentDoc = check.doc;
      currentWin = check.win;
      return runStabilizeNow(check.doc, check.win);
    }

    function reset() {
      if (state === 'DESTROYED') return;
      transitionToIdle();
    }

    function destroy() {
      if (state === 'DESTROYED') return;
      transitionToIdle();
      state = 'DESTROYED';
      if (typeof frame.removeEventListener === 'function') {
        try {
          frame.removeEventListener('load', onLoad);
        } catch (e) {
          // 破棄時の解除例外は無視
        }
      }
      if (resizeObserver) {
        try {
          resizeObserver.disconnect();
        } catch (e) {
          // 切断時例外は無視
        }
        resizeObserver = null;
      }
    }

    return {
      isAttached: true,
      refresh: refresh,
      reset: reset,
      destroy: destroy,
      getStats: function () { return lastStats; }
    };
  }

  var exported = {
    STYLE_ELEMENT_ID: STYLE_ELEMENT_ID,
    STYLE_MARKER_ATTR: STYLE_MARKER_ATTR,
    MAX_SCAN_ELEMENTS: MAX_SCAN_ELEMENTS,
    RESIZE_DEBOUNCE_MS: RESIZE_DEBOUNCE_MS,
    ATTR_MIN_WIDTH_ZERO: ATTR_MIN_WIDTH_ZERO,
    ATTR_SCROLL_TABLE: ATTR_SCROLL_TABLE,
    ATTR_TABLE_WRAPPER: ATTR_TABLE_WRAPPER,
    ATTR_SCROLL_PRE: ATTR_SCROLL_PRE,
    ATTR_WRAP_TEXT: ATTR_WRAP_TEXT,
    ensureBaseStyles: ensureBaseStyles,
    stabilizeDocument: stabilizeDocument,
    attachPreviewFrame: attachPreviewFrame
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.HttpViewer = root.HttpViewer || {};
    root.HttpViewer.PreviewStabilizer = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
