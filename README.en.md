<p align="center">
  <img src="docs/banner.svg" alt="ForgeLingo banner" width="100%">
</p>

# ForgeLingo — automatic translation for Git websites

[中文](README.md) · English

A Manifest V3 browser extension that automatically translates repository pages on GitHub, GitLab, Gitea / Forgejo (including GTA Hub and Codeberg), Gitee and other Git hosts into the target language of your choice. A floating toggle in the top-right corner switches translation on and off and restores the original text immediately.

## Highlights

- **README, releases, repository descriptions and search-result descriptions** are translated automatically.
- **Repository names, usernames, author names, language badges and "Updated …" timestamps are not translated** in the default scope.
- **20 target languages**: 简体中文, 繁體中文, English, 日本語, 한국어, Español, Français, Deutsch, Русский, Português, Italiano, العربية, Türkçe, Tiếng Việt, ไทย, Bahasa Indonesia, हिन्दी, Polski, Nederlands, Українська.
- **Localized extension UI**: the settings page and floating toggle follow the selected target language using bundled static translations (no network request needed).
- **Configurable sites**: enable/disable built-in hosts, add custom Git hosts (wildcards supported), or enable on all websites.
- **Three translation scopes**: README / releases / descriptions (default), all Markdown (issues, wiki, comments), or **all text on the page** (navigation, buttons, headings, names, timestamps…).
- **Providers**: OpenAI-compatible API (SenseNova, DeepSeek, OpenAI, Ollama, LM Studio), browser built-in Translator API, Google, MyMemory and Bing, with automatic fallback, request timeouts and provider cooldowns.
- **Fast and polite**: three concurrent batches for AI providers, per-language cache, code blocks and inline code never translated, formatting and links preserved.

## Install (Chrome / Edge, unpacked)

1. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this folder (the one containing `manifest.json`).
4. Open any supported Git page. A floating pill appears in the top-right corner; README, releases, repository descriptions and search-result descriptions are translated automatically.
5. Open the extension options (gear button on the pill, or the extension's Options page) to choose the target language, translation service, API key and sites.

> Requires a Chromium-based browser with Manifest V3 support (Chrome / Edge 109+ recommended).

## Screenshots

![ForgeLingo settings page](docs/screenshot-options.png)

## Supported sites

| Site | What is translated |
| --- | --- |
| GitHub | README / release / wiki `.markdown-body`, `SharedMarkdownContent`, About description, repository search-result descriptions |
| GitLab | `.md`, `.markdown-body`, project description, release description, `[data-testid="markdown-content"]` |
| Gitea / Forgejo (GTA Hub, Codeberg, self-hosted) | `.file-view.markup`, `.markup`, release notes, `.repo-description`, explore/search card descriptions |
| Gitee | `.readme-content`, `.file_content.markdown-body`, `.markdown-body`, project descriptions |
| Bitbucket / SourceHut / custom hosts | Generic Markdown and description selectors; add the host in settings and grant permission |

Names, usernames, author names, language labels, star/fork counts and update timestamps are explicitly skipped in the default scope. In full-page mode they are translated together with everything else.

## Translation providers

"Auto" tries providers in this order, with a 10-minute cooldown after a failure:

1. OpenAI-compatible endpoint if an API key is configured (SenseNova / DeepSeek / OpenAI / local Ollama or LM Studio);
2. Browser built-in Translator API (English source, local);
3. Google Translate free endpoint (7-second timeout);
4. MyMemory (works from mainland China; 5,000 chars/day anonymous, 50,000 chars/day with e-mail);
5. Bing Translator (best-effort fallback).

Example endpoints:

- SenseNova: `https://token.sensenova.cn/v1`, model `sensenova-6.9-flash`
- DeepSeek: `https://api.deepseek.com/v1`, model `deepseek-chat`
- Ollama: `http://127.0.0.1:11434/v1`, model name of your local model

No API key is bundled with the source. Enter your own key in the options page; it is stored only in local browser storage.

## Privacy

The extension has no telemetry and no server. Only the text you choose to translate is sent to the translation provider you configured. See [PRIVACY.md](PRIVACY.md).

## Development

The extension is plain JavaScript/HTML/CSS with no build step.

```bash
node --check background.js
node --check content.js
node --check options.js
node --check languages.js
node --check ui-strings.js
node --check ui-locales.js
```

Load the folder via **Load unpacked** after changes, then reload the extension and refresh the target page.

```
manifest.json        MV3 manifest
languages.js         20 target languages + default sites + host matching helpers
ui-strings.js        UI source strings (Simplified Chinese)
ui-locales.js        Bundled UI translations for 19 languages
background.js        Service worker: dynamic site scripts, translation requests, provider chain
content.js           Content script: site selectors, widget, placeholder-preserving block translation, worker pool
content.css          Floating toggle styles
options.html/css/js  Settings page
icons/               Extension icons
docs/                Banner and screenshots
```

## License

[MIT](LICENSE)
