---
name: meldiko
description: 根据业务代码、需求或已有 Meldiko 项目创建和修改 UI 设计稿、可点击原型，校验、截图并交付离线 HTML 预览。根据 Meldiko 设计稿开发业务页面时，优先复用已有源码和资源。
---

# Meldiko

设计稿统一放在当前业务项目根目录的 `meldiko/`。优先用 MCP，确认项目根目录后将 `directory` 设为 `<项目根目录>/meldiko` 绝对路径，单工作区可省略。设计稿源码随项目一起管理。仅忽略 `meldiko/dist/` 预览产物，拉取后用 `preview_open` 重新生成。用户要求提交项目时一并提交相关设计稿源码和资源。若有 `meldiko/project.json` 就继续维护，不重复初始化。仅在用户要求独立多套设计时用子目录。保留用户显式指定的工作区。若客户端未正确传递项目根目录，用文末 CLI 指定项目内的绝对路径，不在插件目录、用户主目录或业务源码目录直接初始化。

按需读相关需求、路由、组件和主题，沿用品牌和文案，模拟数据脱敏。未经要求不改业务代码。

## 从设计稿开发业务页面

- 用户要求实现或优化业务界面时，先查 `meldiko/project.json`，按需读取对应画板源码、共享组件、主题、资源和交互。保留设计稿源码供后续迭代，不依赖 `dist/` 预览产物。
- 技术栈兼容时直接复用 HTML、CSS 和适用的 JS，在已有业务组件上按差异调整，避免整页重写。Vue、React 等项目沿用布局和样式，按项目约定转换模板和事件。原生界面复用设计参数、资源和交互规则。
- 用真实数据、路由和业务逻辑替换模拟数据与原型跳转，保留已有业务行为。运行项目检查，对照画板验证布局和关键交互。

## 先定位，再增量修改

- 已知目标且修改明确时直接局部写入。否则用 `project_inspect` 的 `query` 搜画板名或 ID，或 `compact:true` 取简表。加 `page` 查单页依赖和交互。读元素只传 `page` 或 `component` 加 `selector`，仅在重构时单独传 `page` 读整页。
- `page_update` 一次提交同页多个改动，例如 `{"id":"home","patches":[{"selector":"#buy","text":"预订","style":{"color":"#5544db"}},{"find":"原价","replace":"参考价"}]}`。按序唯一匹配，支持 #id、.类、标签、[data-action=值]。text 只改纯文本，attrs 和 style 用键值对象，null 删除。混合内容用精确 find/replace。保留无关内容，更新绑定时同传 flow。
- 相似页面用 `page_add` 传新 id 和源画板 `clone`，同目录复用源码和交互，再改差异。共享修改先用 `project_inspect` 的 `component` 或 `theme:true` 查 affected，确认范围后用 `shared_update` 传 component 和 patches，或 `theme:{"--accent":"#5544db"}`。单页修改不影响共享源。

## 从零设计

- `project_init` 用稳定英文短 ID、目标 width/height（默认 390×844）和首屏 html。用返回目录定位源码。每页完整 UTF-8 HTML，唯一 `<main data-page="画板ID">`，资源用本地路径。用 `shared_update` 的 component 和 create 新建片段，多页用 `<template data-component="组件ID"></template>` 引用。复用 tokens/theme.css。
- 先建目标页再添加入口。每个 data-action 对应一个触发器，如 `flow:{"triggers":[{"element":"open","action":"go","target":"detail"}]}`。back 的 target 是直接打开时的回退页。triggers 和 related 数组整体替换。表单传值等细节按需查[规范](../../docs/HTML设计稿规范.md)。

## 设计稿交付

写入已自动校验，直接改文件后用 `project_validate`。只对可信项目执行脚本。按需用 `screenshot_capture` 检查受影响画板，避免重复截图。最后调用 `preview_open` 指定首屏 page，已包含导出，要求打开时传 open:true。验证关键交互，给出可点击的 url、entry 绝对路径、试用建议和限制。仅打包用 `project_export`，交付整个 dist，修改保留在源码。

无 MCP 时从本文件真实路径向上三级定位插件根目录，运行 `node "<根目录>/packages/cli/meldiko.mjs" --help`，命令加 `--json`，使用设计目录绝对路径。
