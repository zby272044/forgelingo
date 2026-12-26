'use strict';

importScripts('languages.js', 'ui-strings.js', 'ui-locales.js');

/*
 * ForgeLingo —— 后台 Service Worker
 * 负责：
 *   - 动态注册用户自定义站点的内容脚本（默认站点由 manifest 静态注入）
 *   - 发起翻译请求：OpenAI 兼容接口（SenseNova/DeepSeek/Ollama 等）、Google、MyMemory、Bing
 * 内建翻译模型（Chrome Translator API）由 content.js 在页面内直接调用，不经过这里。
 */

const DEFAULT_SETTINGS = {
  enabled: true,
  provider: 'auto', // auto | builtin | google | mymemory | bing | openai
  target: 'zh-CN',  // 见 languages.js 的 GT_LANGUAGES
  scope: 'target',  // target | all
  showFab: true,
  sites: GT_DEFAULT_SITES.slice(),
  translateAllSites: false,
  myMemoryEmail: '',
  aiBaseUrl: 'https://token.sensenova.cn/v1',
  aiApiKey: '',
  aiModel: 'sensenova-6.9-flash',
  settingsVersion: 3
};

const MAX_BATCH_ITEMS = 8;
const MAX_BATCH_CHARS = 1400; // 控制 GET URL 长度，英文原文一般足够放下一整批块
const MAX_RAW_CHARS = 1400;

// 每个翻译服务的单次请求超时（毫秒）。Google 在部分网络下会一直无响应，必须设上限。
const FETCH_TIMEOUT_MS = { google: 7000, bing: 9000, mymemory: 15000 };

// 自动模式下，某个服务失败后冷却 10 分钟，避免每一批都先等它超时
const COOLDOWN_MS = 10 * 60 * 1000;
const providerDownUntil = { google: 0, bing: 0, mymemory: 0, openai: 0 };

async function isProviderDown(name) {
  if (Date.now() < providerDownUntil[name]) return true;
  try {
    const stored = await chrome.storage.session.get('gtProviderCooldown');
    const map = stored.gtProviderCooldown || {};
    if (map[name] && Date.now() < map[name]) {
      providerDownUntil[name] = map[name];
      return true;
    }
  } catch (_err) {
    /* storage.session 不可用时只用内存标记 */
  }
  return false;
}

async function markProviderDown(name) {
  providerDownUntil[name] = Date.now() + COOLDOWN_MS;
  try {
    const stored = await chrome.storage.session.get('gtProviderCooldown');
    const map = { ...(stored.gtProviderCooldown || {}), [name]: providerDownUntil[name] };
    await chrome.storage.session.set({ gtProviderCooldown: map });
  } catch (_err) {
    /* 忽略 */
  }
}

async function markProviderUp(name) {
  providerDownUntil[name] = 0;
  try {
    const stored = await chrome.storage.session.get('gtProviderCooldown');
    if (stored.gtProviderCooldown && stored.gtProviderCooldown[name]) {
      const map = { ...stored.gtProviderCooldown };
      delete map[name];
      await chrome.storage.session.set({ gtProviderCooldown: map });
    }
  } catch (_err) {
    /* 忽略 */
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('请求超时')), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (err && (err.name === 'AbortError' || /aborted|timeout/i.test(String(err.message || err)))) {
      throw new Error(`请求超时（${Math.round(timeoutMs / 1000)} 秒）`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function errorText(err) {
  if (!err) return '未知错误';
  return String(err.message || err);
}

chrome.runtime.onInstalled.addListener(async () => {
  try {
    const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
    const patch = {};
    for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
      // settingsVersion 由 migrateSettings() 统一写入，不能在这里先填成当前版本，否则迁移会被跳过
      if (key === 'settingsVersion') continue;
      if (stored[key] === undefined) patch[key] = value;
    }
    if (Object.keys(patch).length) await chrome.storage.local.set(patch);
  } catch (err) {
    console.warn('[ForgeLingo] 初始化设置失败', err);
  }
  await ensureMigrated();
  syncDynamicScripts().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  ensureMigrated().catch(() => {});
  syncDynamicScripts().catch(() => {});
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (changes.sites || changes.translateAllSites)) {
    syncDynamicScripts().catch(() => {});
  }
});

if (chrome.permissions && chrome.permissions.onAdded) {
  chrome.permissions.onAdded.addListener(() => syncDynamicScripts().catch(() => {}));
  chrome.permissions.onRemoved.addListener(() => syncDynamicScripts().catch(() => {}));
}

chrome.action.onClicked.addListener(() => {
  chrome.runtime.openOptionsPage();
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return undefined;

  if (msg.type === 'GT_TRANSLATE') {
    const texts = Array.isArray(msg.texts) ? msg.texts.map((t) => String(t ?? '')) : [];
    translateTexts(texts, msg.target || 'zh-CN', msg.provider || 'auto')
      .then((translations) => sendResponse({ ok: true, translations }))
      .catch((err) => sendResponse({ ok: false, error: errorText(err) }));
    return true;
  }

  if (msg.type === 'GT_TEST') {
    const target = msg.target || 'zh-CN';
    const provider = msg.provider || 'auto';
    const text = String(msg.text || 'Hello world. This is a translation test.');
    translateTexts([text], target, provider)
      .then((translations) => sendResponse({ ok: true, text: translations[0] }))
      .catch((err) => sendResponse({ ok: false, error: errorText(err) }));
    return true;
  }

  if (msg.type === 'GT_OPEN_OPTIONS') {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return undefined;
  }

  if (msg.type === 'GT_SYNC_SCRIPTS') {
    syncDynamicScripts()
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: errorText(err) }));
    return true;
  }

  if (msg.type === 'GT_UI_STRINGS') {
    getUiStrings(msg.target || 'zh-CN')
      .then((strings) => sendResponse({ ok: true, strings }))
      .catch((err) => sendResponse({ ok: false, error: errorText(err), strings: { ...GT_UI_STRINGS } }));
    return true;
  }

  return undefined;
});

/* ------------------------------------------------------------------ */
/* 界面文案本地化：把 ui-strings.js 的中文源文案翻译成目标语言并缓存     */
/* ------------------------------------------------------------------ */

const UI_CACHE_KEY = 'gtUiStringsCacheV1';

function normalizeTranslatedUi(original, translated) {
  let t = String(translated || '')
    .replace(/\[\[\[\s*GTX77\s*\]\]\]/g, '{n}')
    .replace(/\[\[\[\s*GT77\s*\]\]\]/g, '{msg}')
    .trim();
  if (!t) return original;
  if (original.includes('{msg}') && !t.includes('{msg}')) t += ' {msg}';
  if (original.includes('{n}') && !t.includes('{n}')) t += ' {n}';
  return t;
}

async function getUiStrings(target) {
  const code = target || 'zh-CN';
  if (code === 'zh-CN') return { ...GT_UI_STRINGS };
  // 20 种内置语言的界面文案已离线翻译并打包在 ui-locales.js，直接返回，无需联网
  if (typeof GT_UI_LOCALES !== 'undefined' && GT_UI_LOCALES[code]) {
    return { ...GT_UI_STRINGS, ...GT_UI_LOCALES[code] };
  }

  let cache = {};
  try {
    const stored = await chrome.storage.local.get(UI_CACHE_KEY);
    cache = stored[UI_CACHE_KEY] && typeof stored[UI_CACHE_KEY] === 'object' ? stored[UI_CACHE_KEY] : {};
  } catch (_err) {
    cache = {};
  }

  const existing = cache[code] && typeof cache[code] === 'object' ? cache[code] : {};
  const keys = Object.keys(GT_UI_STRINGS);
  const missing = keys.filter((k) => typeof existing[k] !== 'string' || !existing[k]);
  if (!missing.length) return { ...existing };

  const merged = { ...existing };
  // 每 12 条一批，降低一次请求里标记过多导致对不齐的概率；失败时该批逐条回退
  for (let start = 0; start < missing.length; start += 12) {
    const batchKeys = missing.slice(start, start + 12);
    const srcTexts = batchKeys.map((k) =>
      GT_UI_STRINGS[k].replace(/\{n\}/g, '[[[GTX77]]]').replace(/\{msg\}/g, '[[[GT77]]]')
    );
    const translations = await translateTexts(srcTexts, code, 'auto');
    batchKeys.forEach((k, i) => {
      merged[k] = normalizeTranslatedUi(GT_UI_STRINGS[k], translations[i]);
    });
    // 每批完成先写入缓存，避免中途失败导致已翻译部分丢失
    cache[code] = merged;
    try {
      await chrome.storage.local.set({ [UI_CACHE_KEY]: cache });
    } catch (_err) {
      /* 忽略 */
    }
  }

  cache[code] = merged;
  try {
    await chrome.storage.local.set({ [UI_CACHE_KEY]: cache });
  } catch (_err) {
    /* 配额不足时忽略，仍返回本次译文 */
  }
  return { ...merged };
}

/* ------------------------------------------------------------------ */
/* 自定义站点：动态注册内容脚本                                         */
/* ------------------------------------------------------------------ */

const DYNAMIC_SCRIPT_ID = 'forgelingo-dynamic';

async function syncDynamicScripts() {
  if (!chrome.scripting || !chrome.scripting.registerContentScripts) return;

  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({ ids: [DYNAMIC_SCRIPT_ID] });
    if (existing.length) {
      await chrome.scripting.unregisterContentScripts({ ids: [DYNAMIC_SCRIPT_ID] });
    }
  } catch (_err) {
    /* 尚未注册过 */
  }

  try {
    const stored = await chrome.storage.local.get(['sites', 'translateAllSites']);
    const sites = Array.isArray(stored.sites) ? stored.sites : GT_DEFAULT_SITES;
    const patterns = new Set();

    if (stored.translateAllSites === true) {
      patterns.add('https://*/*');
      patterns.add('http://*/*');
    } else {
      for (const raw of sites) {
        const host = gtNormalizeHost(raw);
        if (!host) continue;
        if (host === '*' || host === 'all') {
          patterns.add('https://*/*');
          patterns.add('http://*/*');
          continue;
        }
        if (gtStaticCovered(host)) continue;
        patterns.add(`https://${host}/*`);
        patterns.add(`http://${host}/*`);
      }
    }

    if (!patterns.size) return;

    const granted = [];
    for (const pattern of patterns) {
      try {
        if (await chrome.permissions.contains({ origins: [pattern] })) granted.push(pattern);
      } catch (_err) {
        /* 忽略非法 pattern */
      }
    }
    if (!granted.length) return;

    await chrome.scripting.registerContentScripts([
      {
        id: DYNAMIC_SCRIPT_ID,
        matches: granted,
        js: ['languages.js', 'ui-strings.js', 'ui-locales.js', 'content.js'],
        css: ['content.css'],
        runAt: 'document_idle',
        allFrames: false,
        persistAcrossSessions: true
      }
    ]);
  } catch (err) {
    console.warn('[ForgeLingo] 注册自定义站点脚本失败', err);
  }
}

/* ------------------------------------------------------------------ */
/* 调度                                                                */
/* ------------------------------------------------------------------ */

const PROVIDERS = {
  openai: openaiTranslate,
  google: googleTranslate,
  mymemory: myMemoryTranslate,
  bing: bingTranslate
};

async function translateTexts(texts, target, provider) {
  if (!Array.isArray(texts) || !texts.length) return [];

  if (provider === 'builtin') {
    throw new Error('内置翻译模型在页面内运行，后台接口不处理 builtin');
  }

  if (provider && provider !== 'auto') {
    const fn = PROVIDERS[provider];
    if (!fn) throw new Error(`未知翻译服务：${provider}`);
    return fn(texts, target);
  }

  // 自动：已配置 API Key 的 OpenAI 兼容接口 → Google → MyMemory → Bing。
  // 失败的服务冷却 5 分钟，后续批次直接跳过。
  // （Google 在部分网络不可达；Bing 网页接口在部分网络会返回 401/403/限流；MyMemory 可国内直连但免费额度有限。）
  const ai = await getAiConfig();
  const order = [];
  if (ai.apiKey) order.push('openai');
  order.push('google', 'mymemory', 'bing');

  const errors = [];
  let tried = 0;

  for (const name of order) {
    if (await isProviderDown(name)) continue;
    tried++;
    try {
      const out = await PROVIDERS[name](texts, target);
      await markProviderUp(name);
      return out;
    } catch (err) {
      await markProviderDown(name);
      errors.push(`${name}: ${errorText(err)}`);
    }
  }

  if (!tried && errors.length === 0) {
    throw new Error('所有翻译服务最近都失败了，请稍后再试或在设置里换一个服务');
  }
  throw new Error(errors.join('；'));
}

/* ------------------------------------------------------------------ */
/* 分批标记：把多个文本块合并成一次请求，再用特殊标记拆回去           */
/* ------------------------------------------------------------------ */

function marker(i) {
  return `[[[GTSEP${i}]]]`;
}

function joinWithMarkers(group) {
  return group.map((text, i) => `${marker(i)}\n${text}`).join('\n\n');
}

function splitByMarkers(raw, count) {
  const re = /\[\[\[\s*GTSEP\s*(\d+)\s*\]\]\]/g;
  const matches = [];
  let m;
  while ((m = re.exec(raw))) {
    matches.push({ id: Number(m[1]), start: m.index, end: re.lastIndex });
  }
  if (matches.length !== count) return null;
  for (let i = 0; i < count; i++) {
    if (matches[i].id !== i) return null;
  }
  const out = [];
  for (let i = 0; i < count; i++) {
    const from = matches[i].end;
    const to = i + 1 < count ? matches[i + 1].start : raw.length;
    out.push(raw.slice(from, to).trim());
  }
  return out;
}

/*
 * 长文本切块：优先按段落、换行、句子、空格切，尽量避免把句子/标记切断。
 */
function splitChunks(text, limit) {
  if (text.length <= limit) return [text];
  const chunks = [];
  let rest = text;
  while (rest.length > limit) {
    const win = rest.slice(0, limit);
    let cut = -1;

    const para = win.lastIndexOf('\n\n');
    if (para > limit * 0.4) cut = para + 2;

    if (cut < 0) {
      const nl = win.lastIndexOf('\n');
      if (nl > limit * 0.4) cut = nl + 1;
    }

    if (cut < 0) {
      const m = win.match(/^[\s\S]*[.!?。！？][”’"'\])]*\s+/);
      if (m && m[0].length > limit * 0.4) cut = m[0].length;
    }

    if (cut < 0) {
      const sp = win.lastIndexOf(' ');
      if (sp > limit * 0.4) cut = sp + 1;
    }

    if (cut <= 0) cut = limit;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest) chunks.push(rest);
  return chunks;
}

function groupTexts(texts) {
  const groups = [];
  let i = 0;
  while (i < texts.length) {
    const group = [];
    let chars = 0;
    while (i + group.length < texts.length) {
      const t = texts[i + group.length];
      if (group.length >= MAX_BATCH_ITEMS) break;
      if (group.length && chars + t.length > MAX_BATCH_CHARS) break;
      group.push(t);
      chars += t.length + 24;
      if (t.length > MAX_BATCH_CHARS) break;
    }
    groups.push(group);
    i += group.length;
  }
  return groups;
}

/* ------------------------------------------------------------------ */
/* Google                                                              */
/* ------------------------------------------------------------------ */

async function googleRaw(text, target) {
  const params = new URLSearchParams({
    client: 'gtx',
    sl: 'auto',
    tl: gtGetLang(target).google,
    dt: 't',
    q: text
  });
  const res = await fetchWithTimeout(
    `https://translate.googleapis.com/translate_a/single?${params.toString()}`,
    {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store'
    },
    FETCH_TIMEOUT_MS.google
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data) || !Array.isArray(data[0])) throw new Error('返回格式异常');
  return data[0]
    .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
    .join('');
}

async function googleOne(text, target) {
  if (!text.trim()) return text;
  const chunks = splitChunks(text, MAX_RAW_CHARS);
  if (chunks.length === 1) return googleRaw(text, target);
  let out = '';
  for (const chunk of chunks) {
    out += await googleRaw(chunk, target);
    await sleep(40);
  }
  return out;
}

async function googleTranslate(texts, target) {
  const out = new Array(texts.length);
  const groups = groupTexts(texts);
  let index = 0;

  for (const group of groups) {
    const start = index;
    index += group.length;

    if (group.length === 1) {
      out[start] = await googleOne(group[0], target);
    } else {
      let parsed = null;
      try {
        const raw = await googleRaw(joinWithMarkers(group), target);
        parsed = splitByMarkers(raw, group.length);
      } catch (err) {
        parsed = null;
      }

      if (parsed) {
        for (let i = 0; i < group.length; i++) out[start + i] = parsed[i];
      } else {
        // 标记被翻译器破坏时，退回逐块请求
        for (let i = 0; i < group.length; i++) out[start + i] = await googleOne(group[i], target);
      }
    }

    if (index < texts.length) await sleep(60);
  }

  return out;
}

/* ------------------------------------------------------------------ */
/* Bing（备用）                                                         */
/* ------------------------------------------------------------------ */

let bingSession = null;

async function getBingSession() {
  if (bingSession && Date.now() < bingSession.expiresAt) return bingSession;

  const res = await fetchWithTimeout(
    'https://www.bing.com/translator?setlang=zh-Hans',
    {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store'
    },
    FETCH_TIMEOUT_MS.bing
  );
  if (!res.ok) throw new Error(`Bing 页面 HTTP ${res.status}`);
  const html = await res.text();

  const helper = html.match(/params_AbusePreventionHelper\s*=\s*\[\s*(\d+)\s*,\s*"([^"]+)"\s*,\s*(\d+)\s*\]/);
  const ig = html.match(/IG:"([0-9A-Fa-f]+)"/);
  const iid = html.match(/data-iid="(translator\.\d+)/);
  if (!helper || !ig || !iid) throw new Error('Bing 令牌解析失败');

  const ttl = Math.max(60_000, Math.min(Number(helper[3]) || 600_000, 900_000));
  bingSession = {
    key: helper[1],
    token: helper[2],
    ig: ig[1],
    iid: iid[1],
    expiresAt: Date.now() + ttl - 30_000
  };
  return bingSession;
}

async function bingRaw(text, target) {
  const session = await getBingSession();
  const to = gtGetLang(target).bing;
  const body = new URLSearchParams({
    fromLang: 'auto-detect',
    text,
    to,
    token: session.token,
    key: session.key
  });

  const res = await fetchWithTimeout(
    `https://www.bing.com/ttranslatev3?isVertical=1&IG=${encodeURIComponent(session.ig)}&IID=${encodeURIComponent(session.iid)}.1`,
    {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString()
    },
    FETCH_TIMEOUT_MS.bing
  );

  if (!res.ok) {
    bingSession = null;
    throw new Error(`HTTP ${res.status}`);
  }

  const data = await res.json().catch(() => null);
  const textOut =
    data && data[0] && data[0].translations && data[0].translations[0]
      ? data[0].translations[0].text
      : null;
  if (!textOut) {
    bingSession = null;
    throw new Error('返回格式异常');
  }
  return textOut;
}

async function bingOne(text, target) {
  if (!text.trim()) return text;
  const chunks = splitChunks(text, MAX_RAW_CHARS);
  let out = '';
  for (const chunk of chunks) {
    out += await bingRaw(chunk, target);
    await sleep(80);
  }
  return out;
}

async function bingTranslate(texts, target) {
  const out = new Array(texts.length);
  for (let i = 0; i < texts.length; i++) {
    out[i] = await bingOne(texts[i], target);
    if (i < texts.length - 1) await sleep(120);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* MyMemory（国内可直连的免费接口，限额 5000 字符/天；填邮箱后 50000/天） */
/* ------------------------------------------------------------------ */

const MYMEMORY_ENDPOINT = 'https://api.mymemory.translated.net/get';
const MYMEMORY_MAX_BYTES = 450; // 单次查询上限 500 字节，留点余量

const textEncoder = new TextEncoder();
function byteLength(str) {
  return textEncoder.encode(str).length;
}

async function getMyMemoryEmail() {
  try {
    const stored = await chrome.storage.local.get('myMemoryEmail');
    const email = String(stored.myMemoryEmail || '').trim();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
  } catch (_err) {
    return '';
  }
}

/**
 * 按 MyMemory 的 500 字节上限切块，同时保证 [[[GT…]]] 占位标记不会被切断。
 */
function splitPreservingTokens(text, maxBytes = MYMEMORY_MAX_BYTES) {
  const pieces = String(text).split(/(\[\[\[[^\]]*\]\]\])/g).filter(Boolean);
  const chunks = [];
  let cur = '';

  const flush = () => {
    if (cur) {
      chunks.push(cur);
      cur = '';
    }
  };

  const append = (piece) => {
    if (!piece) return;
    if (cur && byteLength(cur) + byteLength(piece) > maxBytes) flush();
    cur += piece;
  };

  for (const piece of pieces) {
    if (piece.startsWith('[[[')) {
      if (byteLength(piece) > maxBytes) {
        flush();
        chunks.push(piece);
      } else {
        append(piece);
      }
      continue;
    }

    if (byteLength(piece) <= maxBytes) {
      append(piece);
      continue;
    }

    // 长文本先按句子/空格切，再保证字节数不超限
    let subs = splitChunks(piece, maxBytes);
    for (let s of subs) {
      while (byteLength(s) > maxBytes) {
        let cut = Math.min(maxBytes, s.length);
        while (cut > 1 && byteLength(s.slice(0, cut)) > maxBytes) cut--;
        const sp = s.lastIndexOf(' ', cut);
        if (sp > cut * 0.5) cut = sp + 1;
        append(s.slice(0, cut));
        s = s.slice(cut);
      }
      if (s) append(s);
    }
  }

  flush();
  return chunks.filter((c) => c.length);
}

function decodeBasicEntities(str) {
  return String(str)
    .replace(/&(#x?[0-9a-fA-F]+|quot|amp|lt|gt|apos|#39);/g, (m, code) => {
      if (code === 'quot') return '"';
      if (code === 'amp') return '&';
      if (code === 'lt') return '<';
      if (code === 'gt') return '>';
      if (code === 'apos' || code === '#39') return "'";
      if (code.startsWith('#x') || code.startsWith('#X')) {
        const n = parseInt(code.slice(2), 16);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      if (code.startsWith('#')) {
        const n = parseInt(code.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return m;
    });
}

async function myMemoryRaw(text, target) {
  if (!text.trim()) return text;

  const params = new URLSearchParams({
    q: text,
    langpair: 'autodetect|' + gtGetLang(target).mymemory
  });
  const email = await getMyMemoryEmail();
  if (email) params.set('de', email);

  const res = await fetchWithTimeout(
    `${MYMEMORY_ENDPOINT}?${params.toString()}`,
    { method: 'GET', credentials: 'omit', cache: 'no-store' },
    FETCH_TIMEOUT_MS.mymemory
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  let data;
  try {
    data = await res.json();
  } catch (_err) {
    throw new Error('返回格式异常');
  }

  const translated = data && data.responseData && data.responseData.translatedText;
  if (typeof translated !== 'string' || !translated) {
    const detail = data && (data.responseDetails || data.responseStatus);
    throw new Error(detail ? String(detail) : '返回格式异常');
  }
  if (/MYMEMORY WARNING/i.test(translated)) {
    throw new Error('今日免费额度已用完；在设置里填写 MyMemory 邮箱可提高到 50000 字符/天');
  }

  const status = data.responseStatus === undefined ? 200 : Number(data.responseStatus);
  if (status !== 200) {
    throw new Error(data.responseDetails ? String(data.responseDetails) : `状态 ${status}`);
  }

  return decodeBasicEntities(translated);
}

async function myMemoryTranslate(texts, target) {
  const plans = texts.map((t) => splitPreservingTokens(t, MYMEMORY_MAX_BYTES));
  const results = plans.map((chunks) => new Array(chunks.length).fill(''));
  const tasks = [];
  plans.forEach((chunks, ti) => {
    chunks.forEach((chunk, ci) => tasks.push({ ti, ci, text: chunk }));
  });

  let next = 0;
  let firstError = null;

  const worker = async () => {
    while (!firstError) {
      const k = next++;
      if (k >= tasks.length) return;
      const task = tasks[k];

      let lastErr = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          results[task.ti][task.ci] = await myMemoryRaw(task.text, target);
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (attempt === 0) await sleep(450);
        }
      }

      if (lastErr) {
        if (!firstError) firstError = lastErr;
        return;
      }
      await sleep(70);
    }
  };

  const workerCount = Math.min(4, tasks.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (firstError) throw firstError;
  return results.map((parts) => parts.join(''));
}

/* ------------------------------------------------------------------ */
/* OpenAI 兼容接口（DeepSeek / OpenAI / Ollama / LM Studio 等）         */
/* ------------------------------------------------------------------ */

let migrationPromise = null;

function ensureMigrated() {
  if (!migrationPromise) migrationPromise = migrateSettings();
  return migrationPromise;
}

/**
 * v2.0.0（多站点 / 多语言版本）迁移：
 *  - 只把设置版本号升级到 3，补齐新字段（sites / translateAllSites）；
 *  - 旧版若还是空的 DeepSeek 默认地址且没有 Key，则改成 SenseNova 默认地址；
 *  - 不再覆盖用户已经保存的 API Key、provider 或语言。
 */
async function migrateSettings() {
  try {
    const stored = await chrome.storage.local.get(null);
    if (Number(stored.settingsVersion) >= 3) return;

    const patch = { settingsVersion: 3 };
    const base = String(stored.aiBaseUrl || '');
    const key = String(stored.aiApiKey || '').trim();
    if (!base || (/api\.deepseek\.com/i.test(base) && !key)) {
      patch.aiBaseUrl = DEFAULT_SETTINGS.aiBaseUrl;
      patch.aiModel = DEFAULT_SETTINGS.aiModel;
    }
    if (!Array.isArray(stored.sites)) patch.sites = GT_DEFAULT_SITES.slice();
    if (stored.translateAllSites === undefined) patch.translateAllSites = false;

    await chrome.storage.local.set(patch);
  } catch (_err) {
    /* chrome.storage 不可用时忽略 */
  }
}

async function getAiConfig() {
  await ensureMigrated();
  try {
    const stored = await chrome.storage.local.get(['aiBaseUrl', 'aiApiKey', 'aiModel']);
    return {
      baseUrl: String(stored.aiBaseUrl || DEFAULT_SETTINGS.aiBaseUrl).trim(),
      apiKey: String(stored.aiApiKey || '').trim(),
      model: String(stored.aiModel || DEFAULT_SETTINGS.aiModel).trim() || DEFAULT_SETTINGS.aiModel
    };
  } catch (_err) {
    return {
      baseUrl: DEFAULT_SETTINGS.aiBaseUrl,
      apiKey: DEFAULT_SETTINGS.aiApiKey,
      model: DEFAULT_SETTINGS.aiModel
    };
  }
}

function chatEndpoint(base) {
  let b = String(base || '').trim().replace(/\/+$/, '');
  if (!b) b = DEFAULT_SETTINGS.aiBaseUrl;
  if (/\/chat\/completions$/i.test(b)) return b;
  if (/\/v\d+$/i.test(b)) return b + '/chat/completions';
  return b + '/v1/chat/completions';
}

function openaiSystemPrompt(target) {
  const lang = gtGetLang(target);
  return (
    `You are a precise translation engine. Translate the user's text into ${lang.prompt}. ` +
    'The source text may be written in English or another language; detect the source language automatically and translate from it. ' +
    'The text may contain placeholder tokens like [[[GT0]]], [[[/GT0]]], [[[GTX0]]] and segment markers like [[[GTSEP0]]]. ' +
    'Keep every placeholder token and separator marker EXACTLY unchanged (same characters, digits, slashes and brackets); ' +
    'do not translate them and do not insert spaces inside them. ' +
    'Translate every segment and return only the translated text with the original segment markers in the same order. ' +
    'No explanations, no extra text, no code fences.'
  );
}

async function openaiRequest(userContent, target, ai) {
  const endpoint = chatEndpoint(ai.baseUrl);
  const payload = {
    model: ai.model,
    temperature: 0.1,
    stream: false,
    messages: [
      { role: 'system', content: openaiSystemPrompt(target) },
      { role: 'user', content: userContent }
    ]
  };
  // SenseNova 6.9 Flash 默认会输出很长的思考过程，翻译任务用不上；
  // 显式关闭思考可把单批耗时从数秒降到 1~2 秒，也避免长文档翻译慢到看起来像没反应。
  if (/sensenova\.cn/i.test(endpoint)) {
    payload.reasoning_effort = 'none';
  }

  const res = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      credentials: 'omit',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ai.apiKey}`
      },
      body: JSON.stringify(payload)
    },
    90000
  );

  if (!res.ok) {
    let detail = '';
    try {
      const errData = await res.json();
      detail = (errData && errData.error && errData.error.message) || JSON.stringify(errData).slice(0, 200);
    } catch (_err) {
      detail = '';
    }
    throw new Error(`HTTP ${res.status}${detail ? ' - ' + detail : ''}`);
  }

  let data;
  try {
    data = await res.json();
  } catch (_err) {
    throw new Error('返回格式异常');
  }
  const content =
    data && data.choices && data.choices[0] && data.choices[0].message
      ? data.choices[0].message.content
      : null;
  if (typeof content !== 'string' || !content.trim()) throw new Error('返回格式异常');

  return content
    .replace(/^```[a-zA-Z]*\s*\n?/, '')
    .replace(/\n?```\s*$/, '')
    .trim();
}

async function openaiTranslate(texts, target) {
  const ai = await getAiConfig();
  if (!ai.apiKey) {
    throw new Error('还没有填写 OpenAI 兼容接口的 API Key（设置 → 翻译服务）');
  }

  const out = new Array(texts.length);
  let index = 0;

  while (index < texts.length) {
    const group = [];
    let chars = 0;
    while (index + group.length < texts.length) {
      const t = texts[index + group.length];
      if (group.length && chars + t.length > 5000) break;
      if (group.length >= 20) break;
      group.push(t);
      chars += t.length + 24;
      if (t.length > 5000) break;
    }
    const start = index;
    index += group.length;

    if (group.length === 1) {
      out[start] = await openaiRequest(group[0], target, ai);
      continue;
    }

    let parts = null;
    try {
      const content = await openaiRequest(joinWithMarkers(group), target, ai);
      parts = splitByMarkers(content, group.length);
    } catch (_err) {
      parts = null;
    }

    if (parts) {
      for (let n = 0; n < group.length; n++) out[start + n] = parts[n];
    } else {
      for (let n = 0; n < group.length; n++) {
        out[start + n] = await openaiRequest(group[n], target, ai);
      }
    }

    if (index < texts.length) await sleep(120);
  }

  return out;
}
