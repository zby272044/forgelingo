# Changelog

All notable changes to ForgeLingo are documented here.

## [Unreleased]

### Added

- `AGENTS.md`: guide for AI coding agents covering architecture, load order, placeholder protocol, UI-string/localization sync rules, extension tasks and testing workflow.

## [2.3.0] — 2026-12-26

### Added

- New translation scope **"Translate all text on the page"** (整页模式): translates every visible text block on the page, including navigation, buttons, headings, repository and author names, timestamps and form labels.
- Full-page mode also translates `<button>` contents; code blocks, inputs, editable areas and the extension widget remain untouched.
- Localized label for the new scope in all 19 non-Chinese UI languages.

## [2.2.0] — 2026-12-26

### Changed

- Settings page and floating-toggle UI strings now come from a bundled static locale table (`ui-locales.js`) covering all 20 languages.
- Switching the target language updates the extension UI instantly, without network requests, model latency or cache races.
- Floating widget applies the localized text before its first paint.

### Fixed

- Settings UI could remain in a previously selected language while the new language's strings were still being translated.
- Floating toggle stayed in Chinese on pages whose content script had not been refreshed after an extension reload.

## [2.1.0] — 2026-12-26

### Added

- Extension UI (settings page and floating widget) now follows the selected target language.
- Background endpoint `GT_UI_STRINGS` with per-language cache and placeholder protection.

## [2.0.0] — 2026-12-26

### Added

- Support for multiple Git hosts: GitHub, GitLab, Codeberg, Bitbucket, Gitee, SourceHut and Gitea/Forgejo instances (including GTA Hub).
- Site-specific selectors for READMEs, release notes, repository descriptions and search-result descriptions.
- Configurable site list with wildcard domains and runtime site-permission requests; optional "enable on all websites".
- 20 target languages, with language-aware skip rules.
- OpenAI-compatible provider (SenseNova / DeepSeek / OpenAI / Ollama) and MyMemory fallback, request timeouts and provider cooldowns.
- Three concurrent translation workers for AI providers.
- Explicit exclusions for repository names, usernames and author names in the default scope.

### Removed

- No API key is bundled in the source code; users provide their own.

## [1.2.3] and earlier

- GTA Hub–focused releases: README / releases / repository description / search-result description translation, SenseNova configuration, floating toggle, caching, concurrency and placeholder-token fixes.
