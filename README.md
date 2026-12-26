<p align="center">
  <img src="docs/banner.svg" alt="ForgeLingo — Git 网站自动翻译" width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-22c55e?style=flat-square"></a>
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-4f8cff?style=flat-square">
  <img alt="Version" src="https://img.shields.io/badge/version-2.3.0-8b5cf6?style=flat-square">
  <img alt="Languages" src="https://img.shields.io/badge/languages-20-f59e0b?style=flat-square">
  <img alt="Platform" src="https://img.shields.io/badge/Chrome%20%7C%20Edge-supported-0ea5e9?style=flat-square">
</p>

<p align="center">
  <b>中文</b> · <a href="README.en.md">English</a> · <a href="CHANGELOG.md">更新日志</a> · <a href="PRIVACY.md">隐私说明</a>
</p>

**ForgeLingo** 是一个 Manifest V3 浏览器扩展：浏览 GitHub、GitLab、Gitea / Forgejo（含 GTA Hub、Codeberg）、Gitee 等 Git 站点时，自动把 README、Releases 更新说明、仓库简介和搜索结果简介翻译成你选择的目标语言。页面右上角的悬浮小球可随时开启或关闭翻译，关闭后立即恢复原文。

> 仓库目录名沿用 `gtahub-auto-translate`，扩展显示名为 **ForgeLingo — Git 网站自动翻译**。

<p align="center">
  <img src="docs/screenshot-options.png" alt="ForgeLingo 设置页" width="760">
</p>

## 目录

- [特性](#特性)
- [安装](#安装chrome--edge开发者模式)
- [支持的站点](#支持的站点)
- [翻译范围](#翻译范围)
- [设置说明](#设置说明)
- [翻译服务与网络](#翻译服务与网络)
- [工作原理](#工作原理)
- [目录结构](#目录结构)
- [开发与校验](#开发与校验)
- [已知限制](#已知限制)
- [常见问题](#常见问题)
- [参与贡献](#参与贡献)
- [许可证](#许可证)

## 特性

- **README**：GitHub / GitLab / Gitea / Forgejo / Gitee 仓库首页与文件页中的 README 渲染区。
- **Releases**：发布列表与单个 Release 标签页的更新说明。
- **仓库简介**：仓库页右侧“仓库信息 / About”中的项目描述。
- **搜索结果简介**：GitHub 搜索结果、Gitea/Forgejo 探索与搜索页结果卡片中的描述。
- **不翻译名称与元数据（默认范围）**：仓库名、用户名、作者名、语言标签、星标 / fork 数量、`Updated …` 更新时间行均不翻译。
- **整页翻译选项**：选择“翻译网页上的所有文字”后，除代码块、输入框、脚本/样式、编辑区与悬浮小球外，页面上所有可见文本（导航、按钮、标题、名称、时间、表单标签等）都会翻译。
- **20 种目标语言**：简体中文、繁體中文、English、日本語、한국어、Español、Français、Deutsch、Русский、Português、Italiano、العربية、Türkçe、Tiếng Việt、ไทย、Bahasa Indonesia、हिन्दी、Polski、Nederlands、Українська。
- **界面跟随目标语言**：设置页和悬浮开关的全部文案内置 19 种语言静态翻译（简体中文为源文案），切换后立即生效，不依赖网络。
- **可配置翻译站点**：内置主流 Git 站点默认启用；可在设置页增删域名或通配符（`*.example.com`），也可选择“在所有网站启用”。自定义站点通过浏览器可选权限按需授权。
- **保留格式**：段落、标题、列表、表格、引用、链接、加粗、斜体、行内代码都会保留；`<pre>` 代码块与源码不翻译。
- **多批次并发**：AI 接口下同时运行 3 个批次，长 README 翻译更快；免费接口保持串行避免限流。
- **译文缓存**：按目标语言缓存在当前站点的 `localStorage`，同一段文字不会重复请求。
- **动态内容**：AJAX 局部刷新、滚动加载出来的内容会自动补译。
- **多家翻译服务**：OpenAI 兼容接口（SenseNova / DeepSeek / OpenAI / 本地 Ollama / LM Studio）、浏览器内置 Translator 模型、Google、MyMemory、Bing；带超时、失败冷却与自动回退。

## 安装（Chrome / Edge，开发者模式）

1. 下载本仓库（`Code → Download ZIP` 并解压，或 `git clone`）。
2. 打开扩展管理页：
   - Chrome：`chrome://extensions`
   - Edge：`edge://extensions`
3. 打开 **开发者模式**。
4. 点击 **加载已解压的扩展程序**，选择包含 `manifest.json` 的文件夹。
5. 打开任意受支持的 Git 页面，右上角出现悬浮胶囊“译 翻译 开”（或对应目标语言），页面内容自动翻译。
6. 点击胶囊上的齿轮，或扩展管理页的“扩展程序选项”，进入设置页配置目标语言、站点与翻译服务。

> 需要支持 Manifest V3 的 Chromium 内核浏览器（建议 Chrome / Edge 109+）。
> 扩展未上架商店；更新文件后在扩展管理页点“重新加载”，并刷新目标页面。

## 支持的站点

| 站点 | 翻译的内容容器 |
| --- | --- |
| GitHub | `.markdown-body`（README / Release 正文 / Wiki）、`[class*="SharedMarkdownContent__"]`、`p[class*="description__"]`（About 简介）、`[class^="resultRow__"] [class^="Content__"]`（搜索结果简介） |
| GitLab | `.md`、`.markdown-body`、`.home-panel-description-markdown`、`.project-description`、`.release-block .description`、`[data-testid="markdown-content"]`、`[itemprop="description"]` |
| Gitea / Forgejo（GTA Hub、Codeberg、自建实例） | `.file-view.markup`、`.markup`、`.github-release-notes`、`.release-notes`、`.repo-description`、`.repository-description`、`.explore.repositories .flex-item-main > .flex-item-body`（搜索简介，自动跳过 `relative-time` 更新时间行） |
| Gitee | `.readme-content`、`.file_content.markdown-body`、`.markdown-body`、`.project-description`、`.repo-description` |
| 其它自定义站点 | 通用选择器：`.markdown-body`、`.markup`、`.md`、`.readme-content`、`.repo-description`、`.project-description`、`[itemprop="description"]`、`[data-testid="markdown-content"]`、`[data-testid="readme"]` |

默认范围明确跳过：`.search-title`、`.flex-item-title`、`.repo-list-name`、`.project-name`、`[itemprop="name"]` 等名称 / 作者容器，以及 `<pre>`、`<code>`、`<kbd>`、`<samp>`、`<script>`、`<style>`、`<textarea>`、SVG / MathML。

## 翻译范围

| 选项 | 说明 |
| --- | --- |
| 只翻译 README、Releases、仓库简介与搜索结果简介（默认） | 只处理上表中的内容容器，跳过仓库名、用户名、作者名、语言标签与更新时间 |
| 翻译页面上的所有 Markdown（含 Issue、Wiki） | 在默认范围基础上加入 `.markup` / `.md` 等通用 Markdown 容器 |
| 翻译网页上的所有文字（整页，含导航、按钮、标题与名称） | 扫描整个页面，翻译导航、按钮、标题、仓库名、作者名、时间、表单标签等所有可见文本；仍跳过代码块、输入框、编辑区、脚本/样式与悬浮小球 |

## 设置说明

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| 启用自动翻译 | 开 | 总开关，与页面悬浮开关同步 |
| 显示右上角悬浮开关 | 开 | 隐藏悬浮球后仍可在设置页开关翻译 |
| 在所有网站启用 | 关 | 勾选后需要授予所有网站权限；一般不建议 |
| 站点列表 | GitHub、GitLab、Codeberg、Bitbucket、Gitee、SourceHut、GTA Hub | 每行一个域名，支持 `*.example.com` 与 `#` 注释；自定义站点需点击“保存并授权站点”并在浏览器弹窗中允许 |
| 目标语言 | 简体中文 | 20 种语言；切换后设置页与悬浮开关文字立即跟随 |
| 翻译范围 | 只翻译 README、Releases、仓库简介与搜索结果简介 | 见上表三档 |
| 翻译服务 | 自动 | 已填 Key 的 AI 接口 → 内置模型 → Google → MyMemory → Bing；也可强制指定某一种 |
| AI 接口地址 | `https://token.sensenova.cn/v1` | OpenAI 兼容地址，以 `/v1` 结尾；DeepSeek 用 `https://api.deepseek.com/v1`，本地 Ollama 用 `http://127.0.0.1:11434/v1` |
| API Key | 空 | 只保存在本机 `chrome.storage.local`，**源码不内置 Key**；填写后“自动”优先使用 AI 接口 |
| AI 模型 | `sensenova-6.9-flash` | 也可换成 `deepseek-chat`、`gpt-4o-mini`、`qwen2.5` 等 |
| MyMemory 邮箱 | 空 | 填写后 MyMemory 每日免费额度从 5000 提升到 50000 字符 |

### 站点与权限

- 内置站点通过 manifest 的 `content_scripts` 静态注入，无需额外授权；把某个内置站点从列表中删掉并刷新页面即可停用。
- 自行添加的站点需在设置页点击 **保存并授权站点**，浏览器弹出权限确认后，扩展使用 `chrome.scripting.registerContentScripts` 为该站点注册内容脚本。被拒绝的站点不会注入。
- “在所有网站启用”需要授予所有 `http(s)` 站点权限，适合临时使用。
- 修改站点列表或翻译范围后，已打开页面会自动重新翻译；若未生效请刷新页面。

## 翻译服务与网络

“自动”模式按顺序尝试以下服务；某个服务失败后会冷却 10 分钟：

1. **OpenAI 兼容接口**（推荐用于大量翻译与高质量需求）：SenseNova 示例 `https://token.sensenova.cn/v1` / `sensenova-6.9-flash`，DeepSeek `https://api.deepseek.com/v1` / `deepseek-chat`，本地 Ollama `http://127.0.0.1:11434/v1`。对 SenseNova 自动附加 `reasoning_effort: "none"` 关闭思考过程。提示词会要求原样保留 `[[[GT0]]]`、`[[[GTSEP0]]]` 等占位标记。
2. **Chrome / Edge 内置 Translator 模型**：本地运行，以英语为源语言；目标语言为英语时自动跳过。
3. **Google 翻译**：`translate.googleapis.com/translate_a/single`，7 秒超时；国内直连通常不可达。
4. **MyMemory**：`api.mymemory.translated.net/get`，使用 `langpair=autodetect|<目标语言>`，单次上限 500 字节，扩展自动按句切块并保证占位标记不被切断；国内可直连但免费额度有限。
5. **Bing 翻译**：`www.bing.com/ttranslatev3`，最后备用。

网络翻译只发送被翻译的页面文字，不包含 Cookie、账号或浏览记录；扩展本身不收集任何数据。API Key 与 MyMemory 邮箱只保存在本机，详见 [PRIVACY.md](PRIVACY.md)。

## 工作原理

1. 内容脚本按站点类型选择目标容器（README / Release 正文 / 仓库简介 / 搜索结果简介），整页模式则扫描 `document.body` 下所有叶子块级元素。
2. 把块内行内标签替换成占位标记：`Run <code>vodka.exe</code> and see <a>the guide</a>.` → `Run [[[GTX0]]] and see [[[GT1]]]the guide[[[/GT1]]].`
3. 整块批量发送给翻译服务；返回后按标记还原 `<code>`、`<a>`、`<strong>`、`<button>` 等元素，保留链接地址与代码内容。
4. 若翻译器破坏标记，自动退回“逐文本节点翻译”（只替换文字，不动标签结构）。
5. 根据目标语言做去重判断：目标中文跳过已是中文为主的段落；目标日语跳过已有假名的段落；目标英语跳过纯拉丁文本等。
6. 块级译文写入缓存；关闭开关时把原始节点原样放回。AI 模式下 3 个批次并发执行。

## 目录结构

```
gtahub-auto-translate/
├─ manifest.json        # Manifest V3 清单：静态站点、可选权限、翻译服务 host 权限
├─ languages.js         # 20 种目标语言 + 默认站点 + 域名匹配工具（后台/内容脚本/设置页共用）
├─ ui-strings.js        # 设置页与悬浮开关的界面文案（简体中文源文案）
├─ ui-locales.js        # 19 种非中文语言的界面文案静态翻译（共 65 条/语言）
├─ background.js        # Service Worker：动态注册自定义站点脚本、翻译请求、供应商回退、界面文案接口
├─ content.js           # 页面脚本：站点识别、目标选择、悬浮开关、占位翻译、并发队列、缓存
├─ content.css          # 悬浮开关与状态提示样式
├─ options.html/css/js  # 设置页：站点授权、目标语言、翻译范围、翻译服务、测试、清缓存
├─ icons/               # 16 / 32 / 48 / 128 图标
├─ docs/                # banner.svg 与设置页截图
├─ .github/workflows/   # CI：JS 语法检查、manifest 文件校验、密钥扫描
├─ LICENSE              # MIT
├─ PRIVACY.md / CHANGELOG.md
├─ README.md / README.en.md
```

## 开发与校验

无需构建工具，直接编辑文件即可。提交前可运行：

```bash
node --check languages.js
node --check ui-strings.js
node --check ui-locales.js
node --check background.js
node --check content.js
node --check options.js
```

然后在扩展管理页点击“重新加载”，刷新目标页面进行验证。仓库内置 GitHub Actions（`.github/workflows/ci.yml`）会在 push / PR 时执行同样的语法检查、manifest 引用检查和 API Key 泄漏扫描。

## 已知限制

- 代码块 `<pre>`、行内 `<code>/<kbd>/<samp>`、数学公式（MathML/SVG）、按钮以外的不可编辑控件和图片 `alt` 不翻译。
- 嵌套列表（`<li>文字<ul>…</ul></li>`）里外层的直接文字可能不翻译，内层列表项正常翻译。
- 非 GitHub/GitLab/Gitee 的站点使用通用选择器，遇到改版的自建 Git 服务可能需要在 `content.js` 的 `SITE_SELECTORS` 里补充选择器。
- Bitbucket 等重度 SPA 站点的 DOM 可能随版本变化，默认选择器覆盖不到时需要补充。
- 整页模式文字量很大，首次翻译会明显更慢，并消耗更多 AI tokens / MyMemory 字符额度。
- 机器翻译对版本号、命令参数、专有名词可能出现误译；关键命令以英文原文为准（关闭开关即可看原文）。

## 常见问题

**添加了自定义站点但没有翻译？**
先在设置页点击“保存并授权站点”并在浏览器弹窗中允许权限，然后刷新目标页面；页面右上角应出现悬浮开关。若之前拒绝过权限，需要到扩展管理页的“网站访问权限”里手动允许该域名。

**点了开关但没有翻译？**
看胶囊下方状态文字。显示“翻译失败：…”时按服务名排查网络或 API Key；没有任何状态提示则说明当前页面没有匹配到可翻译容器，或当前站点未启用。

**设置了目标语言，但设置页/悬浮球还是旧的？**
v2.2.0 起界面文案已内置静态翻译并立即生效。若仍显示旧文字，请确认扩展已重载到最新版并 **刷新目标页面**（旧标签页里是旧内容脚本画的悬浮球）；设置页需关闭后重新打开。

**MyMemory 提示今日免费额度已用完？**
填写 MyMemory 邮箱（提升到 50000 字符/天），或填写 SenseNova / DeepSeek 等 OpenAI 兼容接口的 API Key。

**更新代码后如何生效？**
到扩展管理页点“重新加载”，然后刷新目标页面。

## 参与贡献

- 提交 Issue 时请附上：浏览器及版本、扩展版本、目标站点 URL、目标语言、翻译服务、悬浮球下方的状态/错误文字。
- 若要适配新的 Git 站点，可在 `content.js` 的 `SITE_SELECTORS` 中新增一组选择器，并在 `languages.js` 的默认站点中加入该域名。
- 若新增界面文案，请在 `ui-strings.js` 中添加简体中文源文案，并同步更新 `ui-locales.js` 中 19 种语言的翻译（保持每条 65 个键及 `{n}` / `{msg}` 占位符）。

## 许可证

[MIT](LICENSE)
