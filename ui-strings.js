'use strict';

/*
 * ForgeLingo 界面文案（以简体中文为源语言）。
 * target 为 zh-CN 时直接使用；其它目标语言由后台通过翻译服务翻译一次并缓存到 chrome.storage.local。
 * {n} 与 {msg} 是占位符。
 */

var GT_UI_STRINGS = {
  // 设置页
  'opt.title': 'ForgeLingo · 设置',
  'opt.heading': 'ForgeLingo — Git 网站自动翻译',
  'opt.subheading': '自动翻译 Git 网站的 README、Releases、仓库简介和搜索简介。',
  'opt.enable': '启用自动翻译',
  'opt.enableDesc': '关闭后页面保持原文。',
  'opt.showFab': '显示右上角悬浮开关',
  'opt.showFabDesc': '隐藏后仍可在这里开关翻译。',
  'opt.sitesTitle': '翻译站点',
  'opt.allSites': '在所有网站启用',
  'opt.allSitesDesc': '需要授予所有网站权限。',
  'opt.sitesList': '站点列表',
  'opt.sitesHint': '每行一个域名，支持 *.example.com 通配符，# 开头为注释。自定义站点需保存并授权，修改后刷新页面。',
  'opt.grant': '保存并授权站点',
  'opt.permGranted': '已保存并授权，刷新目标页面后生效',
  'opt.permDenied': '权限被拒绝：仅已授权站点生效',
  'opt.permFailed': '操作失败：{msg}',
  'opt.settingsTitle': '翻译设置',
  'opt.target': '目标语言',
  'opt.scope': '翻译范围',
  'opt.scopeTarget': '只翻译 README、Releases、仓库简介与搜索结果简介',
  'opt.scopeAll': '翻译页面上的所有 Markdown（含 Issue、Wiki）',
  'opt.scopeFull': '翻译网页上的所有文字（整页，含导航、按钮、标题与名称）',
  'opt.provider': '翻译服务',
  'opt.provAuto': '自动（AI → 内置模型 → Google → MyMemory → Bing）',
  'opt.provOpenai': 'OpenAI 兼容接口（需 API Key）',
  'opt.provBuiltin': '浏览器内置翻译模型',
  'opt.provGoogle': 'Google 翻译接口',
  'opt.provMymemory': 'MyMemory 翻译接口',
  'opt.provBing': 'Bing 翻译接口',
  'opt.aiBaseUrl': 'AI 接口地址',
  'opt.aiKey': 'API Key',
  'opt.aiModel': 'AI 模型',
  'opt.email': 'MyMemory 邮箱',
  'opt.settingsHint': '代码块与源码不翻译；仓库名、用户名、作者名不翻译。API Key 只保存在本机。',
  'opt.testTitle': '测试与维护',
  'opt.testBtn': '测试翻译',
  'opt.testing': '测试中…',
  'opt.result': '译文：{msg}',
  'opt.testFailed': '失败：{msg}',
  'opt.clear': '清除所有标签页的翻译缓存',
  'opt.clearDone': '已清除（{n} 个标签页）',
  'opt.clearNone': '请先打开已启用翻译的 Git 页面',
  'opt.clearFail': '清除失败',
  'opt.saved': '已保存',
  'opt.saveFail': '保存失败',
  'opt.footer1': '网络翻译会把你选择的页面文字发送给对应翻译服务；内置模型在本地运行。',
  'opt.footer2': 'API Key 与邮箱只保存在本机浏览器。',

  // 页面悬浮开关与状态
  'widget.aria': '自动翻译开关',
  'widget.translateOn': '翻译 开',
  'widget.translateOff': '翻译 关',
  'widget.titleOn': '自动翻译：开（点击关闭并恢复原文）',
  'widget.titleOff': '自动翻译：关（点击开启）',
  'widget.settings': '翻译设置',
  'widget.preparing': '准备翻译…',
  'widget.progress': '翻译中… 已处理 {n} 段',
  'widget.done': '已翻译 {n} 段',
  'widget.off': '已关闭',
  'widget.error': '翻译失败：{msg}',
  'widget.failed': '有 {n} 段翻译失败，点击右上角开关重试',
  'widget.builtinEnable': '正在启用内置翻译模型…',
  'widget.builtinDownloading': '正在下载内置翻译模型…',
  'widget.builtinPercent': '正在下载内置翻译模型 {n}%',
  'widget.builtinUnavailable': '内置翻译模型不可用：需要较新的 Chrome/Edge，且已下载对应语言包',
  'widget.builtinFailed': '内置模型翻译失败：{msg}',
  'widget.noResponse': '扩展后台无响应，请刷新页面或重新加载扩展'
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { GT_UI_STRINGS };
}
