# Privacy Policy / 隐私说明

ForgeLingo runs entirely in your browser. The extension has no analytics, no telemetry, no ads and no server of its own.

## What is processed

- **Page content** that you choose to translate (README, releases, repository descriptions, search-result descriptions, or the whole page when "Translate all text on the page" is selected) is sent only to the translation service you configured:
  - the OpenAI-compatible endpoint you entered (for example SenseNova, DeepSeek, OpenAI, or a local Ollama / LM Studio server);
  - Google Translate (`translate.googleapis.com`);
  - MyMemory (`api.mymemory.translated.net`);
  - Bing Translator (`www.bing.com`).
- When the browser's built-in Translator API is used, text stays on the device.

## What is stored locally

The following values are stored in the browser's local storage (`chrome.storage.local` / the page's `localStorage`) and never uploaded by the extension:

- settings: target language, translation scope, enabled sites, provider choice;
- API base URL, model name, API key and optional MyMemory e-mail address — only if you enter them;
- translation cache and localized UI strings.

## What is not collected

- No browsing history, cookies, accounts, form inputs or analytics are collected or transmitted.
- No data is sent anywhere by the extension itself; only translation requests to the provider you selected.

## Removing your data

Clear the extension's storage from the browser's extension management page, or remove the extension. Translation caches can also be cleared from the extension's settings page.

_Last updated: 2026-12-26_
