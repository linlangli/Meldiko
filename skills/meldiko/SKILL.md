---
name: meldiko
description: 用 Meldiko 创建、补建或修改可点击的 HTML 设计稿，提取参考图的设计语言，检查布局与跨页一致性并交付离线预览。也可对照业务代码同步差异、复用设计稿开发界面。
---

# Meldiko

优先用 MCP，确认业务项目根目录，在其 `meldiko/` 下维护设计。多工作区传绝对路径 `directory`，尊重显式工作区。已有 `project.json` 就继续维护，独立多套设计才用子目录。不要在插件目录、主目录或业务源码根目录直接初始化。仅忽略 `meldiko/dist/`，用户要求提交时包含设计源码和资源。拉取后用 `preview_open` 重建。

按需读相关需求、路由、组件和主题，沿用品牌和文案，模拟数据脱敏。未经要求不改业务代码。

## 从已有页面补稿

已有实现、需要还原现状或补齐缺页时，先读[补稿流程](references/from-existing.md)。优先用本地 `import` 直接复用 HTML 和依赖。按原页面核对布局与交互，仅补缺失内容，保留已有设计和业务源文件。

已有画板需要与业务代码对照或同步时，按[差异与同步](references/sync.md)先用本地 CLI `sync` 只读预检。只在用户要求的方向和范围内应用。

## 从设计稿开发业务页面

- 用户要求实现或优化业务界面时，先查 `meldiko/project.json`，按需读取对应画板源码、共享组件、主题、资源和交互。保留设计稿源码供后续迭代，不依赖 `dist/` 预览产物。
- 技术栈兼容时直接复用 HTML、CSS 和适用的 JS，在已有业务组件上按差异调整，避免整页重写。Vue、React 等项目沿用布局和样式，按项目约定转换模板和事件。原生界面复用设计参数、资源和交互规则。
- 用真实数据、路由和业务逻辑替换模拟数据与原型跳转，保留已有业务行为。运行项目检查，对照画板验证布局和关键交互。

## 先定位，再增量修改

- `project_inspect` 用 `query` 搜画板，或 `limit:5` 取简表，避免无参全量读。用 `text`、`role`、`target`（跳转目标）搜元素，加 `page` 限定画板。需要更多时把 next 传给 offset。单页依赖和交互用 `page + compact:true`，整页源码仅按需取。
- 收到预览定位后核对项目。用 `selector` 加 `component`（优先）或 `page` 局部查，写入时在 `patches` 同级带上源码 `revision`。版本变化先重新定位。只改组件实例时用 page 加 usage.selector 读引用，用 usage.revision 保护 page_update，修改引用的 data-* 参数。共享源改动影响所有实例。
- `page_update` 一次提交同页多个改动，例如 `{"id":"home","patches":[{"selector":"#buy","text":"预订","style":{"color":"#5544db"}},{"find":"原价","replace":"参考价"}]}`。按序唯一匹配，支持 #id、.类、标签、[data-action=值]。text 只改纯文本，attrs 和 style 用键值对象，null 删除。混合内容用精确 find/replace。保留无关内容，更新绑定时同传 flow。
- 新增画板用 `page_add` 传 id、name，可选 html、flow。若客户端未列出该工具，按文末路径直接运行 `node "<根目录>/packages/cli/meldiko.mjs" page add "<设计目录>" --id detail --name 详情 --json`，按需加 `--html -` 从标准输入传 HTML，或加 `--clone home`。不要重新初始化已有项目。
- 相似页面用 `page_add` 传新 id 和源画板 `clone`，同目录复用源码和交互，再改差异。共享修改先用 `component` 或 `theme:true` 加 `compact:true,limit:3` 查 total 和 affected 样例，确认范围后用 `shared_update` 传 component 和 patches，或 `theme:{"--accent":"#5544db"}`。单页修改不影响共享源。

## 从零设计与改版

新稿或明显改版按[设计规划](references/direction.md)用 `project_inspect` 传 `guide`（产品、任务和一项约束）、`compact:true,style:true`，已有画板加 `page`。优先沿用项目里的素材、组件和主题，从业务内容中选一处能辨认产品的细节。用户提供界面截图时按[参考图分析](references/reference-image.md)用 `reference`，只借鉴指定特征。按风格选样稿或分析照片时读[视觉方向](references/art-direction.md)。结合[视觉设计](references/visual-design.md)，按目标选读[移动端](references/mobile-design.md)、[桌面应用](references/desktop-design.md)或[网站](references/web-design.md)。复用组件变体、同页状态或跨页流程时读[交互状态](references/interaction-design.md)。局部修改沿用现有风格。用户要多版对比或记住偏好时读[方案比较](references/alternatives.md)。

项目有稳定约定时按[项目记忆](references/memory.md)继承和记录，优先复用已确认的决定。中文混排、配色或构图需要深入调整时读[排版与布局](references/craft.md)。已有设计用 `project_inspect` 传 `system:true`，按需加 `query` 搜变量名、类别或组件。先用真实长度的脱敏内容完成一两张代表画板，检查构图、文字层级和主要操作，再提取主题和组件扩展其他页面。起始页仅为示例，按产品调整。

- `project_init` 用稳定英文短 ID、目标 width/height（默认 390×844）和首屏 html。用返回目录定位源码。每页完整 UTF-8 HTML，唯一 `<main data-page="画板ID">`，资源用本地路径。用 `shared_update` 的 component 和 create 新建片段，多页用 `<template data-component="组件ID"></template>` 引用。用 data-* 传组件参数，复用 tokens/theme.css。
- 先建目标页再添加入口。每个 data-action 对应一个触发器，如 `flow:{"triggers":[{"element":"open","action":"go","target":"detail"}]}`。back 的 target 是直接打开时的回退页。triggers 和 related 数组整体替换。表单传值等细节按需查[规范](../../docs/HTML设计稿规范.md)。

## 设计稿交付

写入已校验结构。只渲染可信项目。调用 `preview_open` 指定首屏 page，已自动检查视觉与规范，复用缓存。需要重拍动态内容用 refresh:true，要求打开时用 open:true。仅打包用 `project_export`，交付整个 dist。

先看返回的 `audit`，复核本次改动的提示，修复后更新预览。跨页样式差异用 `project_validate` 加 `crossPage:true` 单独看。需对照页面、定位问题、比较原稿或检查窄屏时读[验收方法](references/design-review.md)。按需用 `screenshot_capture` 看代表页和异常，避免重复全量检查。流程用 project_validate 加 journeys:true，实际试走关键路径。新设计、改版或要求评审时按[审稿与打磨](references/critique.md)检查代表页。视觉审稿用 `aesthetic:true`。局部改动难取舍时用 `project_validate` 传 `page,trial` 只读试排，能看图时按需加 `thumbnail:true`。优先修正影响任务的具体问题。预览、视觉检查和截图可指定 page、state、width、height。交付可点击的 url、entry 绝对路径、试用建议和未验证项。

跨模型或版本评测才读[评测流程](references/benchmark.md)。工作区错误或缺少某项 MCP 工具时，从本文件真实路径向上三级定位插件根目录，运行 `node "<根目录>/packages/cli/meldiko.mjs" --help`，命令加 `--json`，使用设计目录绝对路径。
