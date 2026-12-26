'use strict';

const DEFAULTS = {
  enabled: true,
  provider: 'auto',
  target: 'zh-CN',
  scope: 'target',
  showFab: true,
  sites: typeof GT_DEFAULT_SITES !== 'undefined' ? GT_DEFAULT_SITES.slice() : [],
  translateAllSites: false,
  myMemoryEmail: '',
  aiBaseUrl: 'https://token.sensenova.cn/v1',
  aiApiKey: '',
  aiModel: 'sensenova-6.9-flash',
  settingsVersion: 3
};

const $ = (id) => document.getElementById(id);
let savedTimer = null;
let UI = typeof GT_UI_STRINGS !== 'undefined' ? { ...GT_UI_STRINGS } : {};

function formatUi(str, vars) {
  let out = String(str == null ? '' : str);
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      out = out.split(`{${k}}`).join(String(v));
    }
  }
  return out;
}

function t(key, vars) {
  const s = UI[key] || (typeof GT_UI_STRINGS !== 'undefined' ? GT_UI_STRINGS[key] : key) || key;
  return formatUi(s, vars);
}

function applyStaticI18n() {
  document.title = t('opt.title');
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    const key = el.getAttribute('data-i18n');
    if (!key) return;
    el.textContent = t(key);
  });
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

async function applyUiLanguage(target) {
  // 20 种内置语言直接使用打包好的静态文案，立即生效，不依赖网络与模型
  const staticUi = staticUiFor(target);
  if (staticUi) {
    UI = staticUi;
    document.documentElement.lang = target || 'zh-CN';
    applyStaticI18n();
    return;
  }

  let strings = typeof GT_UI_STRINGS !== 'undefined' ? { ...GT_UI_STRINGS } : {};
  if (target && target !== 'zh-CN') {
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'GT_UI_STRINGS', target });
      if (resp && resp.strings && typeof resp.strings === 'object') {
        strings = { ...GT_UI_STRINGS, ...resp.strings };
      }
    } catch (_err) {
      /* 后台不可用时保持中文源文案 */
    }
  }
  UI = strings;
  document.documentElement.lang = target || 'zh-CN';
  applyStaticI18n();
}

function showSaved(text, targetId = 'saved') {
  const finalText = text || t('opt.saved');
  const el = $(targetId);
  if (!el) return;
  el.textContent = finalText;
  el.classList.add('show');
  if (targetId === 'saved') {
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }
}

function setControl(id, value) {
  const el = $(id);
  if (!el) return;
  if (el.type === 'checkbox') el.checked = !!value;
  else el.value = value;
}

function parseSites(text) {
  const out = [];
  const seen = new Set();
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const host = gtNormalizeHost(line);
    if (!host || seen.has(host)) continue;
    seen.add(host);
    out.push(host);
  }
  return out;
}

function populateLanguages() {
  const sel = $('target');
  if (!sel) return;
  sel.innerHTML = '';
  for (const lang of GT_LANGUAGES) {
    const opt = document.createElement('option');
    opt.value = lang.code;
    opt.textContent = `${lang.name} (${lang.code})`;
    sel.appendChild(opt);
  }
}

async function loadSettings() {
  let stored = {};
  try {
    stored = await chrome.storage.local.get(Object.keys(DEFAULTS).concat(['settingsVersion']));
  } catch (_err) {
    stored = {};
  }
  const s = { ...DEFAULTS, ...stored };

  // 旧版升级：只补新字段与版本号，不覆盖用户已保存的 API Key / 目标语言 / 翻译服务。
  if (stored.settingsVersion === undefined) {
    const base = String(stored.aiBaseUrl || '');
    const key = String(stored.aiApiKey || '').trim();
    const patch = { settingsVersion: 3 };
    if (!base || (/api\.deepseek\.com/i.test(base) && !key)) {
      patch.aiBaseUrl = DEFAULTS.aiBaseUrl;
      patch.aiModel = DEFAULTS.aiModel;
    }
    if (!Array.isArray(stored.sites)) patch.sites = DEFAULTS.sites;
    if (stored.translateAllSites === undefined) patch.translateAllSites = false;
    Object.assign(s, patch);
    chrome.storage.local.set(patch).catch(() => {});
  }

  if (!Array.isArray(s.sites) || !s.sites.length) s.sites = DEFAULTS.sites;

  setControl('enabled', s.enabled);
  setControl('showFab', s.showFab);
  setControl('provider', s.provider);
  setControl('target', s.target);
  setControl('scope', s.scope);
  setControl('myMemoryEmail', s.myMemoryEmail || '');
  setControl('aiBaseUrl', s.aiBaseUrl || DEFAULTS.aiBaseUrl);
  setControl('aiApiKey', s.aiApiKey || '');
  setControl('aiModel', s.aiModel || DEFAULTS.aiModel);
  setControl('translateAllSites', !!s.translateAllSites);
  setControl('sites', (Array.isArray(s.sites) ? s.sites : DEFAULTS.sites).join('\n'));
  return s.target || 'zh-CN';
}

function bindSettings() {
  const save = (patch) => {
    return chrome.storage.local
      .set(patch)
      .then(() => showSaved(t('opt.saved')))
      .catch(() => showSaved(t('opt.saveFail')));
  };

  $('enabled').addEventListener('change', (e) => save({ enabled: e.target.checked }));
  $('showFab').addEventListener('change', (e) => save({ showFab: e.target.checked }));
  $('provider').addEventListener('change', (e) => save({ provider: e.target.value }));
  $('target').addEventListener('change', (e) => {
    const target = e.target.value;
    save({ target }).then(() => applyUiLanguage(target)).catch(() => {});
  });
  $('scope').addEventListener('change', (e) => save({ scope: e.target.value }));
  $('translateAllSites').addEventListener('change', (e) => save({ translateAllSites: e.target.checked }));

  const debounceSave = (id, key, transform) => {
    let timer = null;
    $(id).addEventListener('input', (e) => {
      clearTimeout(timer);
      const value = transform ? transform(e.target.value) : e.target.value.trim();
      timer = setTimeout(() => save({ [key]: value }), 500);
    });
  };
  debounceSave('myMemoryEmail', 'myMemoryEmail');
  debounceSave('aiBaseUrl', 'aiBaseUrl');
  debounceSave('aiApiKey', 'aiApiKey');
  debounceSave('aiModel', 'aiModel');
  debounceSave('sites', 'sites', parseSites);
}

function collectSiteOrigins() {
  const origins = new Set();
  const sites = parseSites($('sites').value);
  const wantsAll =
    $('translateAllSites').checked ||
    sites.some((s) => {
      const h = gtNormalizeHost(s);
      return h === '*' || h === 'all';
    });

  if (wantsAll) {
    origins.add('https://*/*');
    origins.add('http://*/*');
    return [...origins];
  }

  for (const raw of sites) {
    const host = gtNormalizeHost(raw);
    if (!host || gtStaticCovered(host)) continue;
    origins.add(`https://${host}/*`);
    origins.add(`http://${host}/*`);
  }
  return [...origins];
}

async function onGrantSites() {
  const btn = $('grantSites');
  const state = $('sitePermState');
  btn.disabled = true;
  state.classList.remove('show');
  try {
    const sites = parseSites($('sites').value);
    const translateAllSites = $('translateAllSites').checked;
    setControl('sites', sites.join('\n'));
    await chrome.storage.local.set({ sites, translateAllSites });

    const origins = collectSiteOrigins();
    let granted = true;
    if (origins.length && chrome.permissions && chrome.permissions.request) {
      granted = await chrome.permissions.request({ origins });
    }

    try {
      await chrome.runtime.sendMessage({ type: 'GT_SYNC_SCRIPTS' });
    } catch (_err) {
      /* 后台未响应时仍会由 storage.onChanged / permissions.onAdded 触发同步 */
    }

    showSaved(
      granted ? t('opt.permGranted') : t('opt.permDenied'),
      'sitePermState'
    );
  } catch (err) {
    showSaved(t('opt.permFailed', { msg: err && err.message ? err.message : String(err) }), 'sitePermState');
  } finally {
    btn.disabled = false;
  }
}

async function testBuiltin(text, target) {
  if (!('Translator' in self) || !self.Translator) {
    throw new Error('当前浏览器不支持内置 Translator API（需要较新的 Chrome / Edge）');
  }
  if (target === 'en') {
    throw new Error('内置模型以英语为源语言，目标语言为英语时请改用其他翻译服务测试或翻译');
  }
  const lang = gtGetLang(target);
  const pair = {
    sourceLanguage: 'en',
    targetLanguage: lang.builtin || target
  };
  const availability = await self.Translator.availability(pair);
  if (availability === 'unavailable') {
    throw new Error('当前浏览器或语言对不支持内置翻译');
  }
  const translator = await self.Translator.create(pair);
  return await translator.translate(text);
}

async function onTest() {
  const btn = $('testBtn');
  const out = $('testOut');
  const provider = $('provider').value;
  const target = $('target').value;
  const text = $('testText').value.trim() || 'Hello world. This is a translation test.';

  out.hidden = false;
  out.className = 'test-out';
  out.textContent = t('opt.testing');
  btn.disabled = true;

  try {
    let translated;
    if (provider === 'builtin') {
      translated = await testBuiltin(text, target);
    } else {
      const resp = await chrome.runtime.sendMessage({
        type: 'GT_TEST',
        text,
        target,
        provider,
        _fromOptions: true
      });
      if (!resp) throw new Error('扩展后台无响应，请重新加载扩展后再试');
      if (!resp.ok) throw new Error(resp.error || '翻译失败');
      translated = resp.text;
    }
    out.className = 'test-out ok';
    out.textContent = t('opt.result', { msg: translated });
  } catch (err) {
    out.className = 'test-out err';
    out.textContent = t('opt.testFailed', { msg: err && err.message ? err.message : String(err) });
  } finally {
    btn.disabled = false;
  }
}

async function onClearCache() {
  const btn = $('clearCache');
  const original = t('opt.clear');
  btn.disabled = true;
  let okCount = 0;
  try {
    const tabs = await chrome.tabs.query({});
    for (const tab of tabs) {
      try {
        const resp = await chrome.tabs.sendMessage(tab.id, { type: 'GT_CLEAR_CACHE' });
        if (resp && resp.ok) okCount++;
      } catch (_err) {
        /* 该标签页未注入内容脚本 */
      }
    }
    btn.textContent = okCount > 0 ? t('opt.clearDone', { n: okCount }) : t('opt.clearNone');
  } catch (_err) {
    btn.textContent = t('opt.clearFail');
  } finally {
    setTimeout(() => {
      btn.textContent = original;
      btn.disabled = false;
    }, 1800);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  populateLanguages();
  bindSettings();
  loadSettings()
    .then((target) => applyUiLanguage(target))
    .catch(() => applyUiLanguage('zh-CN'));
  $('testBtn').addEventListener('click', onTest);
  $('testText').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') onTest();
  });
  $('clearCache').addEventListener('click', onClearCache);
  $('grantSites').addEventListener('click', onGrantSites);
});
