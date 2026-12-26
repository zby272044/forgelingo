# AGENTS.md

Guide for AI coding agents working on **ForgeLingo** (repository folder: `gtahub-auto-translate`).

## Project in one paragraph

ForgeLingo is a Chromium **Manifest V3** browser extension written in plain JavaScript / HTML / CSS (no build step, no framework, no dependencies). It translates content on Git hosting websites — GitHub, GitLab, Gitea / Forgejo (including GTA Hub and Codeberg), Gitee and custom hosts — into one of 20 target languages. It translates READMEs, release notes, repository descriptions and search-result descriptions, and can optionally translate all Markdown or every text block on the page. A floating toggle in the top-right corner turns translation on/off. Translation providers are OpenAI-compatible APIs (SenseNova, DeepSeek, OpenAI, Ollama), Chrome/Edge built-in Translator API, Google, MyMemory and Bing.

## Repository layout

| Path | Role |
| --- | --- |
| `manifest.json` | MV3 manifest: permissions, static `content_scripts` sites, host permissions, optional host permissions, options page. |
| `languages.js` | Shared globals: `GT_LANGUAGES` (20 languages + per-provider codes), `GT_DEFAULT_SITES`, `GT_STATIC_SITES`, `gtGetLang`, `gtNormalizeHost`, `gtHostMatches`, `gtSiteEnabled`, `gtStaticCovered`. Loaded first everywhere. |
| `ui-strings.js` | UI source strings `GT_UI_STRINGS` (Simplified Chinese, 65 keys: `opt.*` for options page, `widget.*` for the floating toggle/status). |
| `ui-locales.js` | Static UI translations `GT_UI_LOCALES` for 19 non-Chinese languages (65 keys each). |
| `background.js` | Service worker (`importScripts('languages.js', 'ui-strings.js', 'ui-locales.js')`): dynamic content-script registration for custom sites, translation provider chain with timeouts/cool-downs, UI-string endpoint. |
| `content.js` | Content script: site detection, scope/selector logic, floating widget, placeholder-preserving block translation, 3-worker queue for AI providers, cache, MutationObserver, SPA navigation handling. |
| `content.css` | Floating toggle styles. |
| `options.html` / `options.css` / `options.js` | Settings page: enable/disable, site list + permission request, target language, scope, provider, API key, MyMemory e-mail, test button, cache clearing. |
| `icons/` | 16 / 32 / 48 / 128 px icons. |
| `docs/` | README banner and options screenshot. |
| `README.md`, `README.en.md` | Chinese and English documentation. Keep both in sync for user-facing changes. |
| `PRIVACY.md`, `CHANGELOG.md`, `LICENSE` | Privacy statement, changelog, MIT license. |

## Hard rules (do not break)

1. **Never commit secrets.** `aiApiKey` defaults to `''` in `background.js` and `options.js`. No `sk-...` tokens, passwords, personal e-mails or local paths in source, docs, commits or test fixtures. Users enter their own key in options; it is stored in `chrome.storage.local` only.
2. **No build step.** Files are loaded directly. Keep compatibility with Chromium MV3 (Chrome / Edge 109+), plain ES2020+ JavaScript, no npm packages.
3. **Respect script load order.** Content scripts and dynamic registrations load `languages.js` → `ui-strings.js` → `ui-locales.js` → `content.js`. If you add a shared file, update:
   - `manifest.json` → `content_scripts[0].js`
   - `background.js` → `importScripts(...)`
   - `background.js` → `syncDynamicScripts()` registration `js` array
   - `options.html` → `<script>` tags
4. **Default scope must not translate names.** Repository names, usernames, author names, language badges, star/fork counts and `Updated …` rows are excluded in `scope: 'target'` and `'all'` via scoped selectors plus the explicit skip list in `isSkipped()` (`.search-title`, `.flex-item-title`, `.repo-list-name`, `.project-name`, `[itemprop="name"]`, Gitea `relative-time`, GitHub `Content__` with `relative-time`). Only `scope: 'full'` (all text on the page) is allowed to translate names.
5. **UI language is static for the 20 built-in languages.** Do not reintroduce runtime translation for known locales. `options.js` and `content.js` read `GT_UI_LOCALES[target]` synchronously; the background `GT_UI_STRINGS` endpoint is only a fallback for unknown language codes.
6. **Keep `ui-strings.js` and `ui-locales.js` in sync.** Every language in `GT_UI_LOCALES` must have exactly the same keys as `GT_UI_STRINGS` (currently 65). Preserve placeholders `{n}` and `{msg}` exactly. Chinese (`zh-CN`) is the source and has no entry in `GT_UI_LOCALES`.
7. **Keep site lists in sync.** `languages.js` `GT_DEFAULT_SITES` / `GT_STATIC_SITES` must match the static `content_scripts[0].matches` and site entries in `host_permissions` in `manifest.json`. Custom hosts are handled through `optional_host_permissions` and `chrome.scripting.registerContentScripts`.
8. **Do not translate code.** `<pre>`, `<code>`, `<kbd>`, `<samp>`, `<script>`, `<style>`, `<textarea>`, `<svg>`, `<math>`, `<noscript>`, inputs and editable areas stay untouched in every scope.
9. **Placeholder protocol.** Markdown-compatible blocks are serialized with tokens `[[[GT0]]]` (open), `[[[/GT0]]]` (close), `[[[GTX0]]]` (void inline element) and translated in batches with `[[[GTSEP0]]]` separators. If tokens are lost or malformed, `rebuildBlock()` returns `null` and the code falls back to per-text-node translation. Do not change token syntax without updating `TOKEN_SRC`, background prompts and marker handling together.
10. **Version + changelog.** When shipping a change, bump `manifest.json` `version` and add an entry to `CHANGELOG.md`. Keep README language counts/site tables accurate.
11. **Settings migrations.** `background.js` `migrateSettings()` upgrades existing users once via `settingsVersion` (currently `3`). Never reset user settings, API keys, site lists, target language or provider. New settings need defaults in both `background.js` `DEFAULT_SETTINGS` and `options.js` `DEFAULTS`.

## Architecture quick reference

### Translation flow

1. `content.js` → `init()` reads settings from `chrome.storage.local`; if the current host is not enabled (`gtSiteEnabled`) it exits without creating the widget. Duplicate injection guard checks for `#gt-hub-widget`.
2. `collectBlocks()`:
   - `scope === 'full'` → `collectFullPageBlocks()` (all leaf block elements under `document.body`).
   - otherwise → `getTargetSelector()` picks site-specific containers from `SITE_SELECTORS` (`github`, `gitlab`, `gitee`; unknown hosts get `gitea` + `generic`); `scope === 'all'` adds `ALL_MARKDOWN_SELECTORS`.
3. `buildBatch()` marks blocks with `data-gt-pending` and groups up to 16 items / 4000 chars in AI mode (8 / 2400 otherwise).
4. `processBatch()` → `translateSources()` checks `localStorage` cache (`gtahub-translate-cache-v1:<target>`) → `requestTranslations()`:
   - tries built-in `Translator` API inside the page when `provider` is `auto`/`builtin` (English source; skipped for target `en`);
   - otherwise sends `GT_TRANSLATE` to the background service worker.
5. Background `translateTexts()` in `auto` mode tries in order: `openai` (only if an API key is configured) → `google` → `mymemory` → `bing`. Failed providers are skipped for 10 minutes (`providerDownUntil` + `chrome.storage.session`).
6. Provider adapters: `openaiRequest()` posts to an OpenAI-compatible `/chat/completions` (adds `reasoning_effort: 'none'` for `sensenova.cn`); `googleRaw()` uses `translate_a/single`; `myMemoryRaw()` splits text to ≤450 bytes while preserving tokens and uses `langpair=autodetect|<target>`; `bingRaw()` scrapes page tokens and posts to `ttranslatev3`.
7. `applyBlockTranslation()` rebuilds DOM from tokens and stores original nodes for `restoreAll()` when the toggle is turned off.

### Scopes (`settings.scope`)

| Value | Behavior |
| --- | --- |
| `target` (default) | README / releases / repo descriptions / search descriptions; names & metadata excluded. |
| `all` | Adds all Markdown containers (issues, wiki, comments). |
| `full` | `collectFullPageBlocks()` — every visible text block on the page, including navigation, buttons, headings, names, timestamps. `isSkipped()` skips only code/inputs/editable areas in this mode. |

### Site selectors (`content.js` → `SITE_SELECTORS`)

- `github`: `.markdown-body`, `[class*="SharedMarkdownContent__"]`, `p[class*="description__"]`, `[class^="resultRow__"] [class^="Content__"]`.
- `gitlab`: `.md`, `.markdown-body`, `.home-panel-description-markdown`, `.project-description`, `.release-block .description`, `[data-testid="markdown-content"]`, `[itemprop="description"]`.
- `gitee`: `.readme-content`, `.file_content.markdown-body`, `.markdown-body`, `.project-description`, `.repo-description`.
- `gitea`: `.file-view.markup`, `.markup`, `.github-release-notes`, `.release-notes`, `.repo-description`, `.repository-description`, `.explore.repositories .flex-item-main > .flex-item-body`.
- `generic`: safe Markdown/description containers for unknown hosts.

### UI strings and localization

- Source strings: `ui-strings.js` → `GT_UI_STRINGS` (zh-CN).
- Static translations: `ui-locales.js` → `GT_UI_LOCALES[langCode]` for 19 languages.
- Options page: elements carry `data-i18n="opt.*"`; `options.js` → `applyUiLanguage(target)` sets `UI`, document language, and calls `applyStaticI18n()`; dynamic messages use `t(key, vars)`.
- Widget/status: `content.js` uses `ui(key, vars)` and `setStatusKey(key, vars, state, autoHide)` so visible status re-renders when UI strings change. Widget title/label strings: `widget.translateOn`, `widget.translateOff`, `widget.titleOn`, `widget.titleOff`, `widget.settings`, `widget.aria`; status keys: `widget.preparing`, `widget.progress`, `widget.done`, `widget.off`, `widget.error`, `widget.failed`, `widget.builtin*`, `widget.noResponse`.
- For a new UI string, add the source key to `ui-strings.js`, add the same key for every language in `ui-locales.js` (placeholders preserved), then reference it from HTML via `data-i18n` or JS via `t()` / `ui()`.

## Common tasks

### Validate changes (no build)

```bash
node --check languages.js
node --check ui-strings.js
node --check ui-locales.js
node --check background.js
node --check content.js
node --check options.js
node -e "JSON.parse(require('fs').readFileSync('manifest.json','utf8')); console.log('manifest ok')"
node -e "const u=require('./ui-strings.js'); const fs=require('fs'),vm=require('vm'); const c={}; vm.createContext(c); vm.runInContext(fs.readFileSync('./ui-locales.js','utf8')+'\nthis.x=GT_UI_LOCALES',c); const base=Object.keys(u.GT_UI_STRINGS).length; for(const [k,v] of Object.entries(c.x)) if(Object.keys(v).length!==base) throw new Error(k+': '+Object.keys(v).length+' != '+base); console.log('locales ok', Object.keys(c.x).length, base)"
```

Optional secret scan before commit:

```bash
grep -RInE "sk-[A-Za-z0-9]{16,}" --exclude-dir=.git .
```

### Add or adjust a site selector

1. Find the Markdown/description container classes in the site's rendered DOM (do not target repository-name/author containers).
2. Add selectors under the appropriate key in `SITE_SELECTORS` (or `generic` for unknown hosts).
3. Add the host to `GT_DEFAULT_SITES` and `GT_STATIC_SITES` in `languages.js`, and to `manifest.json` (`content_scripts[0].matches` + `host_permissions`) only if it is a default static site. Otherwise leave it as a custom site the user adds in options (dynamic registration handles it).
4. Update the site table in `README.md` and `README.en.md`.

### Add a target language

1. Add an entry to `GT_LANGUAGES` in `languages.js` with `code`, `name`, `google`, `mymemory`, `bing`, `builtin`, `prompt`.
2. Add a complete `GT_UI_LOCALES[code]` entry (same 65 keys as `GT_UI_STRINGS`, placeholders preserved).
3. Verify `needsTranslation()` in `content.js` has sensible already-in-target-language skip logic (currently specific to zh/ja/ko/en; others fall through to translate).
4. Update language counts/lists in README files.

### Add a translation provider

1. Implement `async function <name>Translate(texts, target)` in `background.js` (use `fetchWithTimeout`, `gtGetLang(target)` for language codes, preserve `[[[GT…]]]` / `[[[GTSEP…]]]` markers).
2. Register it in `PROVIDERS`, `providerDownUntil`, and the `auto` order in `translateTexts()`.
3. Add its host to `manifest.json` `host_permissions`.
4. Add an `<option>` in `options.html` (`data-i18n="opt.prov…"`) and the corresponding key in `ui-strings.js` + all 19 locale entries.
5. Document it in README files.

### Test the extension manually / with automation

Manual:

1. `chrome://extensions` or `edge://extensions` → Developer mode → **Load unpacked** → select the repo folder.
2. Open a Git page (or a local fixture served on `http://127.0.0.1:8765`).
3. Open options, set target language, scope, provider and (for AI) API key, then **Test translation**.
4. Widget status is rendered under the pill: `翻译中… 已处理 N 段` → `已翻译 N 段` / `翻译失败：…`. Toggle off restores original nodes.

Automated smoke test pattern (used during development):

- Copy the extension to a temp folder; in the copy only, add `http://127.0.0.1:8765/*` to `content_scripts[0].matches` and `'127.0.0.1'` to `GT_DEFAULT_SITES` / `GT_STATIC_SITES`.
- Serve a fixture directory with `python -m http.server 8765 --bind 127.0.0.1`.
- Launch `msedge.exe --headless=new --load-extension=<copy> --disable-extensions-except=<copy> --remote-debugging-port=9333 --user-data-dir=<temp profile> <url>`.
- Use CDP (`/json/list` + `Runtime.evaluate`) to inspect `#gt-hub-widget`, `[data-gt-state="done"]`, `.gt-status` text, translated text and exceptions.
- Never commit the temp mock/key edits back to the repo.

Test providers without spending a real key: in a temp copy, replace `openaiRequest` with a mock that returns the input with tokens preserved; set `aiApiKey: 'mock-key'` in the temp copy's `DEFAULT_SETTINGS`.

### Settings page / widget UI checks

- After changing target language, options page must switch immediately (static locale table, no network).
- Widget label should read `翻訳 オン` for `ja`, `Translation On` for `en`, `翻译 开` for `zh-CN`, etc.
- Status strings must use `setStatusKey` (not hardcoded Chinese) so they survive language switches.
- `data-i18n` elements in `options.html` must all have an existing `opt.*` key in `ui-strings.js` and in every locale.

### Publishing checklist

1. `manifest.json` version bumped and `CHANGELOG.md` updated.
2. No secrets in diff (`grep` above), no temp/mock edits committed, `README.md` + `README.en.md` accurate.
3. Commit to `main`; tag `vX.Y.Z`; push main and tags.
4. GitHub About description/topics already configured on the remote repo; update them if scope changes.

## Known constraints / gotchas

- Content scripts run in an isolated world; shared helpers must be global `var`/function declarations in files listed before `content.js` (currently `languages.js`, `ui-strings.js`, `ui-locales.js`).
- `chrome.storage.session` may be unavailable in some contexts; background wraps accesses in try/catch.
- Dynamic site scripts only register when `chrome.permissions.contains({ origins })` is true; `options.js` requests permissions from the **保存并授权站点** button (`chrome.permissions.request` must be called from a user gesture).
- Full-page mode scans the whole DOM and can be slow/costly on large pages; it is intentionally opt-in (`scope: 'full'`).
- Remote-only selectors: GitHub and Gitea/Forgejo flows are tested against live pages/fixtures; GitLab/Gitee selectors are based on their rendered DOM. Bitbucket and other SPAs use generic selectors and may need new selectors after UI changes.
- SenseNova 6.9 Flash is a reasoning model: `reasoning_effort: 'none'` is added in `openaiRequest()` to keep batches fast. Keep this for `sensenova.cn` endpoints.
- `provider` cooldown state is persisted in `chrome.storage.session`; when switching providers in tests, remember stale cooldowns can make auto mode skip a provider for 10 minutes.
