'use strict';

/*
 * ForgeLingo —— 页面内容脚本
 *
 * 工作方式：
 *  - 适配 GitHub / GitLab / Gitea / Forgejo（含 GTA Hub、Codeberg）/ Gitee 等 Git 站点：
 *    默认处理 README、Releases 更新说明、仓库简介/搜索结果简介；可在设置里改成“所有 Markdown”。
 *    不处理仓库名、用户名、作者名、话题标签、更新时间等元素。
 *  - 以“叶子块级元素”（p、li、h1~h6、td、th、blockquote…）为单位翻译：
 *    把行内标签（a、strong、code…）替换成 [[[GT0]]] 之类的占位标记，
 *    译文返回后再按标记还原标签，从而保留链接、加粗、行内代码和列表结构。
 *  - 代码块 <pre>、行内 <code>/<kbd> 等不翻译；译文按段缓存到页面 localStorage。
 *  - 右上角悬浮开关随时开启/关闭；MutationObserver 处理动态加载的内容。
 */

(() => {
  const DEFAULTS = {
    enabled: true,
    provider: 'auto',
    target: 'zh-CN',
    scope: 'target',
    showFab: true,
    sites: typeof GT_DEFAULT_SITES !== 'undefined' ? GT_DEFAULT_SITES : [],
    translateAllSites: false
  };

  // 各站点的目标容器（只包含 README / Release 正文 / 仓库简介 / 搜索结果简介，不包含名称与作者）
  const SITE_SELECTORS = {
    github: [
      '.markdown-body',
      '[class*="SharedMarkdownContent__"]',
      'p[class*="description__"]',
      '[class^="resultRow__"] [class^="Content__"]'
    ],
    gitlab: [
      '.md',
      '.markdown-body',
      '.home-panel-description-markdown',
      '.project-description',
      '.release-block .description',
      '[data-testid="markdown-content"]',
      '[itemprop="description"]'
    ],
    gitee: [
      '.readme-content',
      '.file_content.markdown-body',
      '.markdown-body',
      '.project-description',
      '.repo-description'
    ],
    gitea: [
      '.file-view.markup',
      '.markup',
      '.github-release-notes',
      '.release-notes',
      '.repo-description',
      '.repository-description',
      '.explore.repositories .flex-item-main > .flex-item-body'
    ],
    generic: [
      '.markdown-body',
      '.markup',
      '.md',
      '.readme-content',
      '.repo-description',
      '.repository-description',
      '.project-description',
      '[itemprop="description"]',
      '[data-testid="markdown-content"]',
      '[data-testid="readme"]'
    ]
  };

  // “所有 Markdown”范围额外加入的容器
  const ALL_MARKDOWN_SELECTORS = ['.markup', '.markdown-body', '.md', '.readme-content', '[data-testid="markdown-content"]'];

  function getSiteKind() {
    const host = location.hostname.toLowerCase();
    if (host === 'github.com' || host.endsWith('.github.com')) return 'github';
    if (host === 'gitlab.com' || host.endsWith('.gitlab.com')) return 'gitlab';
    if (host === 'gitee.com' || host.endsWith('.gitee.com')) return 'gitee';
    return 'other';
  }

  function getTargetSelector() {
    const kind = getSiteKind();
    let list;
    if (kind === 'github') list = SITE_SELECTORS.github;
    else if (kind === 'gitlab') list = SITE_SELECTORS.gitlab;
    else if (kind === 'gitee') list = SITE_SELECTORS.gitee;
    else list = [...SITE_SELECTORS.gitea, ...SITE_SELECTORS.generic];

    if (settings.scope === 'all') {
      list = [...new Set([...list, ...ALL_MARKDOWN_SELECTORS])];
    }
    return [...new Set(list)].join(', ');
  }

  const BLOCK_TAGS = new Set([
    'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'CAPTION', 'DD', 'DETAILS', 'DIALOG',
    'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2',
    'H3', 'H4', 'H5', 'H6', 'HEADER', 'HGROUP', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P',
    'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TBODY', 'TD', 'TFOOT', 'TH', 'THEAD', 'TR', 'UL'
  ]);
  const BLOCK_SELECTOR = Array.from(BLOCK_TAGS, (t) => t.toLowerCase()).join(',');

  // 保留标签但翻译内部文字的行内元素
  const PAIR_INLINE = new Set([
    'A', 'ABBR', 'B', 'BDI', 'BDO', 'BUTTON', 'CITE', 'DATA', 'DEL', 'DFN', 'EM', 'FONT', 'I', 'INS',
    'LABEL', 'MARK', 'Q', 'RUBY', 'RT', 'RP', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP',
    'TIME', 'U'
  ]);

  // 整块原样保留（不翻译内部内容）的行内元素
  const VOID_INLINE = new Set([
    'AUDIO', 'BR', 'CANVAS', 'CODE', 'IFRAME', 'IMG', 'INPUT', 'KBD', 'METER',
    'OUTPUT', 'PICTURE', 'PROGRESS', 'SAMP', 'SELECT', 'SVG', 'TEXTAREA', 'VAR', 'VIDEO', 'WBR'
  ]);

  const SKIP_ANCESTOR = 'pre, script, style, textarea, svg, math, template, noscript, [data-gt-skip]';

  const TOKEN_SRC = '\\[\\[\\[\\s*(\\/?)\\s*(GTX|GT)\\s*(\\d+)\\s*\\]\\]\\]';
  const TOKEN_RE_G = new RegExp(TOKEN_SRC, 'g');
  const TOKEN_RE = new RegExp(TOKEN_SRC);

  const CACHE_KEY_BASE = 'gtahub-translate-cache-v1:';
  const CACHE_LIMIT = 600;

  let settings = { ...DEFAULTS };
  let aiConfigured = false; // chrome.storage 里是否配置了 AI API Key（决定是否并发请求）
  let runId = 0;
  let records = [];
  let observer = null;
  let scanTimer = null;
  let pumpRunning = false;
  let pumpAgain = false;
  let translatedCount = 0;
  let failedCount = 0;
  let lastError = '';
  let statusTimer = null;
  let saveCacheTimer = null;
  let lastHref = location.href;

  let builtinTranslator = null;
  let builtinState = 'unknown'; // unknown | ready | unavailable

  let cache = new Map();

  // 界面/悬浮开关文案：默认中文源文案；目标语言不是 zh-CN 时向后台取翻译后的文案
  let UI = typeof GT_UI_STRINGS !== 'undefined' ? { ...GT_UI_STRINGS } : {};
  let uiLoadSeq = 0;
  let lastStatus = null;

  function ui(key, vars) {
    let str = UI[key] || (typeof GT_UI_STRINGS !== 'undefined' ? GT_UI_STRINGS[key] : '') || key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        str = str.split(`{${k}}`).join(String(v));
      }
    }
    return str;
  }

  function staticUiFor(target) {
    if (!target || target === 'zh-CN') {
      return typeof GT_UI_STRINGS !== 'undefined' ? { ...GT_UI_STRINGS } : {};
    }
    if (typeof GT_UI_LOCALES !== 'undefined' && GT_UI_LOCALES[target]) {
      return { ...GT_UI_STRINGS, ...GT_UI_LOCALES[target] };
    }
    return null;
  }

  async function loadUiStrings(target) {
    const seq = ++uiLoadSeq;

    // 20 种内置语言直接使用打包好的静态文案，立即可用
    const staticUi = staticUiFor(target);
    if (staticUi) {
      if (seq !== uiLoadSeq) return;
      UI = staticUi;
      refreshUiTexts();
      return;
    }

    let strings = typeof GT_UI_STRINGS !== 'undefined' ? { ...GT_UI_STRINGS } : {};
    if (target && target !== 'zh-CN') {
      try {
        const resp = await chrome.runtime.sendMessage({ type: 'GT_UI_STRINGS', target });
        if (seq !== uiLoadSeq) return;
        if (resp && resp.strings && typeof resp.strings === 'object') {
          strings = { ...GT_UI_STRINGS, ...resp.strings };
        }
      } catch (_err) {
        /* 后台不可用时保留中文源文案 */
      }
    }
    if (seq !== uiLoadSeq) return;
    UI = strings;
    refreshUiTexts();
  }

  /* ------------------------------------------------------------------ */
  /* 基础工具                                                            */
  /* ------------------------------------------------------------------ */

  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(36);
  }

  function cacheKey(text) {
    return `${settings.target}|${fnv1a(text)}|${text.length.toString(36)}`;
  }

  function loadCache() {
    cache = new Map();
    try {
      const raw = localStorage.getItem(CACHE_KEY_BASE + settings.target);
      if (!raw) return;
      const obj = JSON.parse(raw);
      if (obj && typeof obj === 'object') {
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === 'string') cache.set(k, v);
        }
      }
    } catch (_err) {
      /* localStorage 不可用时忽略缓存 */
    }
  }

  function setCache(key, value) {
    cache.set(key, value);
    saveCacheSoon();
  }

  function saveCacheSoon() {
    if (saveCacheTimer) return;
    saveCacheTimer = setTimeout(() => {
      saveCacheTimer = null;
      try {
        while (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
        const obj = {};
        for (const [k, v] of cache) obj[k] = v;
        localStorage.setItem(CACHE_KEY_BASE + settings.target, JSON.stringify(obj));
      } catch (_err) {
        // 超出配额时丢弃最旧的一半再存一次
        try {
          const keys = Array.from(cache.keys());
          for (let i = 0; i < Math.floor(keys.length / 2); i++) cache.delete(keys[i]);
          const obj = {};
          for (const [k, v] of cache) obj[k] = v;
          localStorage.setItem(CACHE_KEY_BASE + settings.target, JSON.stringify(obj));
        } catch (_err2) {
          /* 忽略 */
        }
      }
    }, 700);
  }

  function clearOwnCache() {
    cache = new Map();
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(CACHE_KEY_BASE)) keys.push(k);
      }
      keys.forEach((k) => localStorage.removeItem(k));
    } catch (_err) {
      /* 忽略 */
    }
  }

  /* ------------------------------------------------------------------ */
  /* 悬浮开关                                                            */
  /* ------------------------------------------------------------------ */

  function createWidget() {
    if (document.getElementById('gt-hub-widget')) return;
    const root = document.createElement('div');
    root.id = 'gt-hub-widget';
    root.setAttribute('data-gt-skip', '');
    root.innerHTML =
      '<div class="gt-bubble" role="group" aria-label="ForgeLingo">' +
      '  <button class="gt-toggle" type="button" aria-pressed="false" title="">' +
      '    <span class="gt-ico" aria-hidden="true">译</span>' +
      '    <span class="gt-text">ForgeLingo</span>' +
      '    <span class="gt-switch" aria-hidden="true"><i></i></span>' +
      '  </button>' +
      '  <button class="gt-gear" type="button" title="" aria-label="">&#9881;</button>' +
      '</div>' +
      '<div class="gt-status" hidden></div>';
    (document.documentElement || document.body).appendChild(root);

    root.querySelector('.gt-toggle').addEventListener('click', () => {
      settings.enabled = !settings.enabled;
      chrome.storage.local.set({ enabled: settings.enabled }).catch(() => {});
      applyEnabled();
    });

    root.querySelector('.gt-gear').addEventListener('click', () => {
      try {
        chrome.runtime.sendMessage({ type: 'GT_OPEN_OPTIONS' }).catch(() => {});
      } catch (_err) {
        /* 忽略 */
      }
    });
  }

  function updateWidget() {
    const root = document.getElementById('gt-hub-widget');
    if (!root) return;
    root.classList.toggle('gt-on', !!settings.enabled);
    root.classList.toggle('gt-off', !settings.enabled);
    root.style.display = settings.showFab ? '' : 'none';

    const btn = root.querySelector('.gt-toggle');
    if (btn) {
      btn.setAttribute('aria-pressed', String(!!settings.enabled));
      btn.title = settings.enabled ? ui('widget.titleOn') : ui('widget.titleOff');
    }
    const bubble = root.querySelector('.gt-bubble');
    if (bubble) bubble.setAttribute('aria-label', ui('widget.aria'));
    const label = root.querySelector('.gt-text');
    if (label) label.textContent = settings.enabled ? ui('widget.translateOn') : ui('widget.translateOff');
    const gear = root.querySelector('.gt-gear');
    if (gear) {
      gear.title = ui('widget.settings');
      gear.setAttribute('aria-label', ui('widget.settings'));
    }
  }

  function renderStatus(text, state, autoHide) {
    const root = document.getElementById('gt-hub-widget');
    if (!root) return;
    const el = root.querySelector('.gt-status');
    if (!el) return;
    el.hidden = !text;
    el.textContent = text || '';
    el.dataset.state = state;
    root.classList.toggle('gt-busy', state === 'busy');
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = null;
    if (autoHide && text) {
      statusTimer = setTimeout(() => {
        el.hidden = true;
      }, 2600);
    }
  }

  // 由 key 驱动、可在切换界面语言时重新渲染的状态
  function setStatusKey(key, vars, state = 'idle', autoHide = false) {
    lastStatus = { key, vars: vars || null, state, autoHide };
    renderStatus(key ? ui(key, vars) : '', state, autoHide);
  }

  function setStatus(text, state = 'idle', autoHide = false) {
    lastStatus = null;
    renderStatus(text, state, autoHide);
  }

  function refreshUiTexts() {
    updateWidget();
    if (lastStatus && lastStatus.key) {
      renderStatus(ui(lastStatus.key, lastStatus.vars), lastStatus.state, lastStatus.autoHide);
    }
  }

  /* ------------------------------------------------------------------ */
  /* 目标块识别                                                          */
  /* ------------------------------------------------------------------ */

  function isSkipped(el) {
    if (!(el instanceof Element)) return true;
    if (el.closest('#gt-hub-widget')) return true;
    if (el.closest(SKIP_ANCESTOR)) return true;

    if (settings.scope === 'full') {
      // 整页模式：除代码/控件外翻译所有文字（包括导航、按钮、仓库名、作者名、时间）
      if (el.closest('input, select, option, [contenteditable="true"]')) return true;
      return false;
    }

    // 明确不翻译仓库名、用户名、作者名所在的容器
    if (el.closest('.search-title, .flex-item-title, .repo-list-name, .project-name, [itemprop="name"]')) return true;
    // Gitea/Forgejo 搜索结果卡片里的更新时间行（含 <relative-time>）不翻译，只翻译它上面的简介行
    if (el.matches('.flex-item-body') && el.querySelector('relative-time, time')) return true;
    // GitHub 搜索结果里的元数据/时间行不翻译
    if (el.matches('[class^="Content__"]') && el.querySelector('relative-time, time')) return true;
    return false;
  }

  function hasBlockChild(el) {
    for (const child of el.children) {
      if (BLOCK_TAGS.has(child.tagName)) return true;
    }
    return false;
  }

  /**
   * 整页模式：不限定 README / 简介容器，收集整个页面里所有叶子块级元素。
   */
  function collectFullPageBlocks() {
    const root = document.body;
    const out = [];
    if (!root) return out;

    const seen = new Set();
    const candidates = [];
    if (!hasBlockChild(root)) candidates.push(root);
    for (const el of root.querySelectorAll(BLOCK_SELECTOR)) {
      if (!hasBlockChild(el)) candidates.push(el);
    }

    for (const el of candidates) {
      if (seen.has(el)) continue;
      seen.add(el);
      if (el.hasAttribute('data-gt-state') || el.hasAttribute('data-gt-pending')) continue;
      if (isSkipped(el)) continue;
      const text = (el.textContent || '').trim();
      if (text.length < 2 || text.length > 20000) continue;
      out.push(el);
    }
    return out;
  }

  function collectBlocks() {
    if (settings.scope === 'full') return collectFullPageBlocks();

    const selector = getTargetSelector();
    const out = [];
    const seen = new Set();

    for (const container of document.querySelectorAll(selector)) {
      if (isSkipped(container)) continue;

      const candidates = [];
      if (!hasBlockChild(container)) {
        candidates.push(container);
      } else {
        for (const el of container.querySelectorAll(BLOCK_SELECTOR)) {
          if (!hasBlockChild(el)) candidates.push(el);
        }
      }

      for (const el of candidates) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (el.hasAttribute('data-gt-state') || el.hasAttribute('data-gt-pending')) continue;
        if (isSkipped(el)) continue;
        if ((el.textContent || '').trim().length < 2) continue;
        out.push(el);
      }
    }
    return out;
  }

  function needsTranslation(text) {
    const plain = String(text).replace(TOKEN_RE_G, ' ').trim();
    if (plain.length < 2) return false;
    if (!/\p{L}{2,}/u.test(plain)) return false;

    const letters = (plain.match(/\p{L}/gu) || []).length;
    if (!letters) return false;

    const target = settings.target;
    const cjk = (plain.match(/[\u3400-\u9fff\uf900-\ufaff]/g) || []).length;

    // 目标为中文：已是中文为主的段落跳过
    if ((target === 'zh-CN' || target === 'zh-TW') && cjk / letters > 0.25) return false;

    // 目标为日语：已有假名的段落视为日语，跳过
    if (target === 'ja') {
      const kana = (plain.match(/[\u3040-\u30ff]/g) || []).length;
      if (kana >= 2 && kana / letters > 0.05) return false;
    }

    // 目标为韩语：已有韩文的段落跳过
    if (target === 'ko') {
      const hangul = (plain.match(/[\uac00-\ud7af\u1100-\u11ff]/g) || []).length;
      if (hangul / letters > 0.25) return false;
    }

    // 目标为英语：纯拉丁文本视为已是英语/拉丁语言，跳过（避免英文站点英译英）
    if (target === 'en') {
      const latin = (plain.match(/[A-Za-z]/g) || []).length;
      if (latin / letters > 0.8) return false;
    }

    return true;
  }

  /* ------------------------------------------------------------------ */
  /* 块 → 带占位标记的文本 → 还原 DOM                                    */
  /* ------------------------------------------------------------------ */

  function serializeBlock(block) {
    const tokens = [];
    let out = '';
    let nextId = 0;

    const walk = (parent) => {
      for (const child of parent.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          out += child.nodeValue || '';
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          const tag = child.tagName;
          if (PAIR_INLINE.has(tag)) {
            const id = nextId++;
            tokens.push({ id, kind: 'pair', node: child });
            out += `[[[GT${id}]]]`;
            walk(child);
            out += `[[[/GT${id}]]]`;
          } else {
            // code / kbd / img / br / button / 未知标签：整块保留，不翻译内部
            const id = nextId++;
            tokens.push({ id, kind: 'void', node: child });
            out += `[[[GTX${id}]]]`;
          }
        }
      }
    };

    walk(block);
    return { source: out, tokens };
  }

  /**
   * 按占位标记把译文还原为 DOM；标记缺失、重复或嵌套错乱时返回 null。
   */
  function rebuildBlock(translated, tokens) {
    if (typeof translated !== 'string' || !translated.trim()) return null;

    // 第一遍：校验
    // 注意：成对标签的占位标记是「开 + 闭」两个标记共用同一个 id，必须各出现一次；
    // 不可见元素（code/img/br 等）的占位标记只出现一次。
    const checkRe = new RegExp(TOKEN_SRC, 'g');
    const opened = new Set();
    const closed = new Set();
    const seenVoid = new Set();
    const stack = [];
    let m;
    let used = 0;

    while ((m = checkRe.exec(translated))) {
      const isClose = m[1] === '/';
      const kind = m[2];
      const id = Number(m[3]);
      const tok = tokens[id];
      if (!tok) return null;

      if (tok.kind === 'void') {
        if (kind !== 'GTX' || isClose) return null;
        if (seenVoid.has(id)) return null;
        seenVoid.add(id);
      } else {
        if (kind !== 'GT') return null;
        if (isClose) {
          if (!opened.has(id) || closed.has(id)) return null;
          if (!stack.length || stack[stack.length - 1] !== id) return null;
          stack.pop();
          closed.add(id);
        } else {
          if (opened.has(id)) return null;
          opened.add(id);
          stack.push(id);
        }
      }
      used++;
    }

    const expectedMarks = tokens.reduce((n, tok) => n + (tok.kind === 'pair' ? 2 : 1), 0);
    if (used !== expectedMarks || stack.length) return null;
    if (closed.size !== opened.size) return null;
    if (opened.size + seenVoid.size !== tokens.length) return null;

    // 第二遍：重建
    const frag = document.createDocumentFragment();
    const parents = [frag];
    const re = new RegExp(TOKEN_SRC, 'g');
    let last = 0;

    const pushText = (txt) => {
      if (txt) parents[parents.length - 1].appendChild(document.createTextNode(txt));
    };

    while ((m = re.exec(translated))) {
      pushText(translated.slice(last, m.index));
      last = re.lastIndex;

      const isClose = m[1] === '/';
      const id = Number(m[3]);
      const tok = tokens[id];

      if (tok.kind === 'void') {
        parents[parents.length - 1].appendChild(tok.node.cloneNode(true));
      } else if (!isClose) {
        const el = tok.node.cloneNode(false);
        parents[parents.length - 1].appendChild(el);
        parents.push(el);
      } else {
        parents.pop();
      }
    }
    pushText(translated.slice(last));

    return frag;
  }

  function applyBlockTranslation(item, translated) {
    const frag = rebuildBlock(translated, item.tokens);
    if (!frag) return false;

    const nodes = Array.from(item.block.childNodes);
    records.push({ kind: 'block', block: item.block, nodes });
    item.block.replaceChildren(frag);
    item.block.setAttribute('data-gt-state', 'done');
    return true;
  }

  function collectTextNodes(block) {
    const nodes = [];
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (parent.closest('pre, code, kbd, samp, button, script, style, textarea, svg, math, [data-gt-skip]')) {
          return NodeFilter.FILTER_REJECT;
        }
        if (!needsTranslation(node.nodeValue)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    return nodes;
  }

  /**
   * 占位标记还原失败时的退路：逐个文本节点翻译，标签结构不动。
   */
  async function fallbackTextNodes(item, run) {
    const { block } = item;
    const nodes = collectTextNodes(block);
    if (!nodes.length) {
      block.setAttribute('data-gt-state', 'same');
      return;
    }

    const sources = nodes.map((n) => n.nodeValue);
    const translations = await translateSources(sources, run);
    if (run !== runId || !settings.enabled) return;

    nodes.forEach((node, i) => {
      let t = translations[i];
      if (typeof t !== 'string' || !t.trim()) return;
      t = t.trim();
      if (/^\s/.test(node.nodeValue)) t = ' ' + t;
      if (/\s$/.test(node.nodeValue)) t = t + ' ';
      if (t === node.nodeValue) return;
      records.push({ kind: 'text', node, original: node.nodeValue });
      node.nodeValue = t;
    });

    block.setAttribute('data-gt-state', 'done');
  }

  /* ------------------------------------------------------------------ */
  /* 内置翻译模型（Chrome / Edge Translator API）                        */
  /* ------------------------------------------------------------------ */

  async function initBuiltin(allowDownload) {
    if (settings.provider === 'google' || settings.provider === 'bing') return false;
    if (settings.target === 'en') return false; // 内置模型以英语为源语言，目标英语时跳过
    if (builtinTranslator) return true;
    if (builtinState === 'unavailable') return false;
    if (typeof self.Translator === 'undefined' || !self.Translator) {
      builtinState = 'unavailable';
      return false;
    }

    try {
      const lang = typeof gtGetLang === 'function' ? gtGetLang(settings.target) : { builtin: 'zh' };
      const pair = {
        sourceLanguage: 'en',
        targetLanguage: lang.builtin || settings.target
      };
      const availability = await self.Translator.availability(pair);
      if (availability === 'unavailable') {
        builtinState = 'unavailable';
        return false;
      }
      if (availability !== 'available' && !allowDownload) return false;

      setStatusKey(
        availability === 'available' ? 'widget.builtinEnable' : 'widget.builtinDownloading',
        null,
        'busy'
      );

      builtinTranslator = await self.Translator.create({
        ...pair,
        monitor(m) {
          m.addEventListener('downloadprogress', (e) => {
            const pct = Math.round((Number(e.loaded) || 0) * 100);
            setStatusKey('widget.builtinPercent', { n: pct }, 'busy');
          });
        }
      });
      builtinState = 'ready';
      return true;
    } catch (err) {
      console.warn('[ForgeLingo] 内置翻译模型初始化失败', err);
      // 用户手势不足（NotAllowedError）时保留重试机会
      if (!err || err.name !== 'NotAllowedError') builtinState = 'unavailable';
      return false;
    }
  }

  async function translateWithBuiltin(texts) {
    const out = [];
    for (const text of texts) {
      out.push(await builtinTranslator.translate(text));
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* 翻译请求（带缓存）                                                  */
  /* ------------------------------------------------------------------ */

  async function requestTranslations(texts) {
    let useBuiltin = false;

    if (settings.provider === 'builtin') {
      await initBuiltin(false);
      if (!builtinTranslator) {
        throw new Error(ui('widget.builtinUnavailable'));
      }
      useBuiltin = true;
    } else if (settings.provider === 'auto' && builtinTranslator) {
      useBuiltin = true;
    }

    if (useBuiltin) {
      try {
        return await translateWithBuiltin(texts);
      } catch (err) {
        if (settings.provider === 'builtin') {
          throw new Error(ui('widget.builtinFailed', { msg: err && err.message ? err.message : err }));
        }
        console.warn('[ForgeLingo] 内置模型翻译失败，改用网络服务', err);
        builtinTranslator = null;
        builtinState = 'unavailable';
      }
    }

    let resp;
    try {
      resp = await chrome.runtime.sendMessage({
        type: 'GT_TRANSLATE',
        texts,
        target: settings.target,
        provider: settings.provider === 'builtin' ? 'auto' : settings.provider
      });
    } catch (err) {
      throw new Error(ui('widget.noResponse'));
    }

    if (!resp) throw new Error(ui('widget.noResponse'));
    if (!resp.ok) throw new Error(resp.error || '翻译服务返回错误');
    if (!Array.isArray(resp.translations) || resp.translations.length !== texts.length) {
      throw new Error('翻译结果数量不匹配');
    }
    return resp.translations;
  }

  async function translateSources(sources, run) {
    const results = new Array(sources.length);
    const missIdx = [];

    for (let i = 0; i < sources.length; i++) {
      const key = cacheKey(sources[i]);
      if (cache.has(key)) results[i] = cache.get(key);
      else missIdx.push(i);
    }

    if (missIdx.length) {
      const missTexts = missIdx.map((i) => sources[i]);
      const translated = await requestTranslations(missTexts);
      if (run !== runId) return results;

      missIdx.forEach((idx, j) => {
        const t = translated[j];
        results[idx] = t;
        if (typeof t === 'string' && t) setCache(cacheKey(sources[idx]), t);
      });
    }

    return results;
  }

  /* ------------------------------------------------------------------ */
  /* 批量处理                                                            */
  /* ------------------------------------------------------------------ */

  async function processBatch(items) {
    const run = runId;
    const sources = items.map((it) => it.source);
    const translations = await translateSources(sources, run);
    if (run !== runId || !settings.enabled) return;

    let done = 0;
    let failed = 0;

    for (let i = 0; i < items.length; i++) {
      if (run !== runId || !settings.enabled) return;
      const item = items[i];
      const raw = translations[i];

      let applied = false;
      if (typeof raw === 'string' && raw.trim()) {
        applied = applyBlockTranslation(item, raw.trim());
      }

      if (applied) {
        done++;
        continue;
      }

      // 标记被翻译器破坏：退回逐文本节点翻译
      try {
        await fallbackTextNodes(item, run);
        if (run !== runId || !settings.enabled) return;
        if (item.block.getAttribute('data-gt-state') === 'error') failed++;
        else done++;
      } catch (err) {
        console.warn('[ForgeLingo] 逐节点回退失败', err);
        item.block.setAttribute('data-gt-state', 'error');
        failed++;
      }
    }

    if (run !== runId || !settings.enabled) return;
    translatedCount += done;
    failedCount += failed;
  }

  function isAiProvider() {
    return settings.provider === 'openai' || (settings.provider === 'auto' && aiConfigured);
  }

  /**
   * 取出一批尚未处理的块并立刻打上 pending 标记（同步执行，多个 worker 不会拿到同一块）。
   */
  function buildBatch() {
    const blocks = collectBlocks();
    if (!blocks.length) return [];

    const batch = [];
    let chars = 0;
    // AI 接口单次请求上下文大，批量放大一些以减少往返次数；免费翻译接口保持小批量。
    const aiMode = settings.provider === 'openai' || settings.provider === 'auto';
    const maxItems = aiMode ? 16 : 8;
    const maxChars = aiMode ? 4000 : 2400;

    for (const block of blocks) {
      const ser = serializeBlock(block);
      if (!needsTranslation(ser.source)) {
        block.setAttribute('data-gt-state', 'same');
        continue;
      }
      block.setAttribute('data-gt-pending', '1');
      batch.push({ block, source: ser.source, tokens: ser.tokens });
      chars += ser.source.length;
      if (batch.length >= maxItems || chars >= maxChars) break;
    }
    return batch;
  }

  async function workerLoop(run) {
    while (run === runId && settings.enabled) {
      const batch = buildBatch();
      if (!batch.length) return;

      setStatusKey('widget.progress', { n: translatedCount }, 'busy');

      let failed = false;
      try {
        await processBatch(batch);
      } catch (err) {
        failed = true;
        console.warn('[ForgeLingo] 批次失败', err);
        const msg = err && err.message ? err.message : String(err);
        if (!lastError) lastError = msg;
        for (const it of batch) {
          it.block.setAttribute('data-gt-state', 'error');
        }
        failedCount += batch.length;
        if (run === runId) setStatusKey('widget.error', { msg }, 'err');
      } finally {
        for (const it of batch) it.block.removeAttribute('data-gt-pending');
      }

      if (failed) return;
    }
  }

  async function pump() {
    if (pumpRunning) {
      pumpAgain = true;
      return;
    }
    pumpRunning = true;

    try {
      do {
        pumpAgain = false;
        const run = runId;
        if (!settings.enabled) break;

        // AI 接口延迟高，多个批次并发请求明显加快整页翻译；免费接口保持串行避免限流。
        const workers = isAiProvider() ? 3 : 1;
        lastError = '';
        await Promise.all(Array.from({ length: workers }, () => workerLoop(run)));
      } while (pumpAgain && settings.enabled);
    } finally {
      pumpRunning = false;
      if (pumpAgain && settings.enabled) setTimeout(() => pump().catch(() => {}), 0);
      else finishStatus();
    }
  }

  function finishStatus() {
    if (!settings.enabled) return;
    if (lastError) {
      setStatusKey('widget.error', { msg: lastError }, 'err');
    } else if (failedCount > 0) {
      setStatusKey('widget.failed', { n: failedCount }, 'err');
    } else if (translatedCount > 0) {
      setStatusKey('widget.done', { n: translatedCount }, 'ok', true);
    } else {
      setStatus('', 'idle');
    }
  }

  /* ------------------------------------------------------------------ */
  /* 恢复原文                                                            */
  /* ------------------------------------------------------------------ */

  function restoreAll() {
    for (let i = records.length - 1; i >= 0; i--) {
      const r = records[i];
      try {
        if (r.kind === 'block') {
          r.block.replaceChildren(...r.nodes);
        } else if (r.kind === 'text') {
          r.node.nodeValue = r.original;
        }
      } catch (_err) {
        /* 节点可能已随页面导航移除 */
      }
    }
    records = [];

    document.querySelectorAll('[data-gt-state]').forEach((el) => el.removeAttribute('data-gt-state'));
    document.querySelectorAll('[data-gt-pending]').forEach((el) => el.removeAttribute('data-gt-pending'));
  }

  /* ------------------------------------------------------------------ */
  /* 观察动态内容 / SPA 导航                                             */
  /* ------------------------------------------------------------------ */

  function scheduleScan() {
    if (!settings.enabled) return;
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      pump().catch((err) => console.warn('[ForgeLingo] 扫描失败', err));
    }, 320);
  }

  function startObserver() {
    stopObserver();
    if (!document.body) return;
    observer = new MutationObserver((mutations) => {
      if (!settings.enabled) return;
      for (const m of mutations) {
        if (m.type !== 'childList') continue;
        const target = m.target;
        if (target instanceof Element) {
          if (target.closest('#gt-hub-widget')) continue;
          if (target.closest('[data-gt-state]')) continue;
        }
        let relevant = false;
        for (const n of m.addedNodes || []) {
          if (n.nodeType === Node.ELEMENT_NODE) {
            if (!(n instanceof Element && n.closest('#gt-hub-widget'))) {
              relevant = true;
              break;
            }
          } else if (n.nodeType === Node.TEXT_NODE && (n.nodeValue || '').trim()) {
            relevant = true;
            break;
          }
        }
        if (relevant) {
          scheduleScan();
          return;
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    clearTimeout(scanTimer);
    scanTimer = null;
  }

  /* ------------------------------------------------------------------ */
  /* 启停与生命周期                                                      */
  /* ------------------------------------------------------------------ */

  function applyEnabled() {
    runId++;
    stopObserver();
    restoreAll();
    translatedCount = 0;
    failedCount = 0;
    lastError = '';
    updateWidget();

    if (settings.enabled) {
      setStatusKey('widget.preparing', null, 'busy');
      startRun();
    } else {
      setStatusKey('widget.off', null, 'idle', true);
    }
  }

  async function startRun() {
    const run = runId;
    if (settings.provider !== 'google' && settings.provider !== 'bing') {
      await initBuiltin(settings.provider === 'builtin');
    }
    if (run !== runId || !settings.enabled) return;
    startObserver();
    await pump();
  }

  function onNavigate() {
    runId++;
    stopObserver();
    restoreAll();
    translatedCount = 0;
    failedCount = 0;
    lastError = '';
    if (settings.enabled) {
      setStatusKey('widget.preparing', null, 'busy');
      startRun();
    }
  }

  /* ------------------------------------------------------------------ */
  /* 初始化                                                              */
  /* ------------------------------------------------------------------ */

  async function init() {
    // 静态注入 + 动态注入可能同时命中同一页面，已有浮窗时直接退出
    if (document.getElementById('gt-hub-widget')) return;

    try {
      const stored = await chrome.storage.local.get(Object.keys(DEFAULTS).concat(['aiApiKey']));
      settings = { ...DEFAULTS };
      for (const key of Object.keys(DEFAULTS)) {
        if (stored[key] !== undefined) settings[key] = stored[key];
      }
      aiConfigured = !!(stored.aiApiKey && String(stored.aiApiKey).trim());
    } catch (_err) {
      settings = { ...DEFAULTS };
      aiConfigured = false;
    }

    // 站点开关：未启用的站点不创建浮窗、不翻译
    try {
      if (typeof gtSiteEnabled === 'function' && !gtSiteEnabled(settings.sites, settings.translateAllSites, location.hostname)) {
        return;
      }
    } catch (_err) {
      /* 辅助函数缺失时不拦截 */
    }

    // 先同步套用静态界面文案，保证浮窗第一次绘制就是目标语言
    const initialUi = staticUiFor(settings.target);
    if (initialUi) UI = initialUi;

    createWidget();
    loadCache();
    updateWidget();
    loadUiStrings(settings.target).catch(() => {});

    if (settings.enabled) {
      setStatusKey('widget.preparing', null, 'busy');
      startRun();
    } else {
      setStatusKey('widget.off', null, 'idle', true);
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      let touched = false;
      let targetChanged = false;

      for (const key of Object.keys(DEFAULTS)) {
        if (!changes[key]) continue;
        const nv = changes[key].newValue === undefined ? DEFAULTS[key] : changes[key].newValue;
        if (nv === settings[key]) continue;
        // 站点列表变化需要刷新页面后生效，这里只更新内存值，不重跑当前页面
        if (key === 'sites' || key === 'translateAllSites') {
          settings[key] = nv;
          continue;
        }
        settings[key] = nv;
        touched = true;
        if (key === 'target') targetChanged = true;
      }

      if (changes.aiApiKey) {
        const nv = changes.aiApiKey.newValue;
        const nowConfigured = !!(nv && String(nv).trim());
        if (nowConfigured !== aiConfigured) {
          aiConfigured = nowConfigured;
          touched = true;
        }
      }

      if (!touched) return;
      if (targetChanged) {
        loadCache();
        loadUiStrings(settings.target).catch(() => {});
      }
      updateWidget();
      applyEnabled();
    });

    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (msg && msg.type === 'GT_CLEAR_CACHE') {
        clearOwnCache();
        sendResponse({ ok: true });
      }
    });

    // 部分 Gitea 页面使用 AJAX 局部刷新，变化时重新扫描
    setInterval(() => {
      if (location.href === lastHref) return;
      lastHref = location.href;
      onNavigate();
    }, 1500);
  }

  init().catch((err) => console.warn('[ForgeLingo] 初始化失败', err));
})();
