'use strict';

/*
 * ForgeLingo 共享配置：目标语言表 + 站点匹配工具。
 * 同时被 background service worker（importScripts）、content script（manifest 依次注入）和 options 页面加载。
 */

var GT_LANGUAGES = [
  { code: 'zh-CN', name: '简体中文', google: 'zh-CN', mymemory: 'zh-CN', bing: 'zh-Hans', builtin: 'zh', prompt: 'Simplified Chinese (简体中文)' },
  { code: 'zh-TW', name: '繁體中文', google: 'zh-TW', mymemory: 'zh-TW', bing: 'zh-Hant', builtin: 'zh-Hant', prompt: 'Traditional Chinese (繁體中文)' },
  { code: 'en', name: 'English', google: 'en', mymemory: 'en', bing: 'en', builtin: 'en', prompt: 'English' },
  { code: 'ja', name: '日本語', google: 'ja', mymemory: 'ja', bing: 'ja', builtin: 'ja', prompt: 'Japanese (日本語)' },
  { code: 'ko', name: '한국어', google: 'ko', mymemory: 'ko', bing: 'ko', builtin: 'ko', prompt: 'Korean (한국어)' },
  { code: 'es', name: 'Español', google: 'es', mymemory: 'es', bing: 'es', builtin: 'es', prompt: 'Spanish (Español)' },
  { code: 'fr', name: 'Français', google: 'fr', mymemory: 'fr', bing: 'fr', builtin: 'fr', prompt: 'French (Français)' },
  { code: 'de', name: 'Deutsch', google: 'de', mymemory: 'de', bing: 'de', builtin: 'de', prompt: 'German (Deutsch)' },
  { code: 'ru', name: 'Русский', google: 'ru', mymemory: 'ru', bing: 'ru', builtin: 'ru', prompt: 'Russian (Русский)' },
  { code: 'pt', name: 'Português', google: 'pt', mymemory: 'pt', bing: 'pt', builtin: 'pt', prompt: 'Portuguese (Português)' },
  { code: 'it', name: 'Italiano', google: 'it', mymemory: 'it', bing: 'it', builtin: 'it', prompt: 'Italian (Italiano)' },
  { code: 'ar', name: 'العربية', google: 'ar', mymemory: 'ar', bing: 'ar', builtin: 'ar', prompt: 'Arabic (العربية)' },
  { code: 'tr', name: 'Türkçe', google: 'tr', mymemory: 'tr', bing: 'tr', builtin: 'tr', prompt: 'Turkish (Türkçe)' },
  { code: 'vi', name: 'Tiếng Việt', google: 'vi', mymemory: 'vi', bing: 'vi', builtin: 'vi', prompt: 'Vietnamese (Tiếng Việt)' },
  { code: 'th', name: 'ไทย', google: 'th', mymemory: 'th', bing: 'th', builtin: 'th', prompt: 'Thai (ไทย)' },
  { code: 'id', name: 'Bahasa Indonesia', google: 'id', mymemory: 'id', bing: 'id', builtin: 'id', prompt: 'Indonesian (Bahasa Indonesia)' },
  { code: 'hi', name: 'हिन्दी', google: 'hi', mymemory: 'hi', bing: 'hi', builtin: 'hi', prompt: 'Hindi (हिन्दी)' },
  { code: 'pl', name: 'Polski', google: 'pl', mymemory: 'pl', bing: 'pl', builtin: 'pl', prompt: 'Polish (Polski)' },
  { code: 'nl', name: 'Nederlands', google: 'nl', mymemory: 'nl', bing: 'nl', builtin: 'nl', prompt: 'Dutch (Nederlands)' },
  { code: 'uk', name: 'Українська', google: 'uk', mymemory: 'uk', bing: 'uk', builtin: 'uk', prompt: 'Ukrainian (Українська)' }
];

// 默认启用的 Git 站点（与 manifest.json 的静态 content_scripts 对应）
var GT_DEFAULT_SITES = [
  'github.com',
  'gitlab.com',
  'codeberg.org',
  'bitbucket.org',
  'gitee.com',
  'git.sr.ht',
  'git.gtahub.st',
  '*.gtahub.st',
  'gtahub.pk',
  '*.gtahub.pk'
];

// manifest 静态注入覆盖的站点；背景脚本不为这些站点重复注册动态脚本
var GT_STATIC_SITES = [
  'github.com',
  'gitlab.com',
  'codeberg.org',
  'bitbucket.org',
  'gitee.com',
  'git.sr.ht',
  'git.gtahub.st',
  '*.gtahub.st',
  'gtahub.pk',
  '*.gtahub.pk'
];

function gtGetLang(code) {
  for (const lang of GT_LANGUAGES) {
    if (lang.code === code) return lang;
  }
  return GT_LANGUAGES[0];
}

/** "https://Git.Example.com:8443/foo/bar" → "git.example.com"；支持保留 "*.example.com" */
function gtNormalizeHost(input) {
  let s = String(input == null ? '' : input).trim().toLowerCase();
  if (!s || s.startsWith('#')) return '';
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  s = s.split('/')[0];
  s = s.split('?')[0];
  s = s.replace(/:\d+$/, '');
  s = s.replace(/^\.+/, '').replace(/\.+$/, '');
  s = s.replace(/\s+/g, '');
  return s;
}

function gtHostMatches(pattern, hostname) {
  const p = gtNormalizeHost(pattern);
  const h = String(hostname || '').trim().toLowerCase();
  if (!p) return false;
  if (p === '*' || p === 'all') return true;
  if (p.startsWith('*.')) {
    const base = p.slice(2);
    return h === base || h.endsWith('.' + base);
  }
  return h === p;
}

function gtSiteEnabled(sites, translateAllSites, hostname) {
  if (translateAllSites) return true;
  const list = Array.isArray(sites) && sites.length ? sites : GT_DEFAULT_SITES;
  if (list.some((s) => gtNormalizeHost(s) === '*' || gtNormalizeHost(s) === 'all')) return true;
  return list.some((pattern) => gtHostMatches(pattern, hostname));
}

function gtStaticCovered(host) {
  const h = gtNormalizeHost(host);
  if (!h) return true;
  return GT_STATIC_SITES.some((pattern) => gtHostMatches(pattern, h));
}
