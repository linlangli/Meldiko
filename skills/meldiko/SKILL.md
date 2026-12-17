---
name: meldiko
description: 根据当前代码项目、需求文档或已有 Meldiko 项目生成和修改 UI 设计稿、可点击原型与页面状态，校验、截图并交付可直接打开的离线 HTML 预览。用户要求根据项目做设计稿、交互原型、页面评审或用 Meldiko 预览时使用。
---

# Meldiko

用户通过对话确认设计，在浏览器里验收。把可继续修改的内容写入项目源码，导出后的 `dist/` 只用来浏览和交付。

## 从当前项目开始

1. 若用户要求根据项目设计，先用 Agent 的文件工具阅读当前项目的 README、相关需求、路由、页面组件和主题样式。确认目标设备、主要任务、品牌色、文案和关键状态。优先沿用已有设计语言，缺少真实数据时用脱敏示例，不把密钥、个人数据或业务源码打包进预览。
2. 把业务仓库当作设计依据。新设计用项目名和功能组成稳定的英文短目录（如 `travel-itinerary`），放在 MCP 设计工作区内。已有设计先用 `project_inspect` 读取后再修改，路径或用途不明确时先确认，避免覆盖同名项目。除非用户要求，不改业务代码。
3. 从主任务反推最少的页面和状态，用项目实际内容编写 HTML，连通关键路径。初始化时传入首屏 `html`，不要把默认起始页当成设计成果。按下方流程校验、截图和预览。

## 选择入口

优先使用 Meldiko MCP 工具，`directory` 相对服务工作区解析。用 `project_init` 返回的绝对目录定位设计源文件。若仅能使用 CLI，解析本文件的符号链接，从真实路径 `skills/meldiko/SKILL.md` 回到插件根目录，运行 `node "<插件根目录>/packages/cli/meldiko.mjs" <命令> <项目绝对路径> --json`。CLI 相对路径从调用目录解析。设计项目目录包含 `project.json`。

| 任务 | MCP | CLI |
| --- | --- | --- |
| 建立项目 | `project_init` | `init` |
| 查依赖或读取单页 | `project_inspect` | `inspect` |
| 新增、修改 HTML | `page_add`、`page_update` | `page add`、`page update` |
| 校验 | `project_validate` | `validate` |
| 查看交互入口 | `preview_open` | `preview` |
| 拍摄单页 | `screenshot_capture` | `screenshot` |
| 打包 | `project_export` | `export` |

## 制作与修改

1. 新项目用简短稳定的小写英文 ID。按目标设备设置 `width`、`height`，默认 390 × 844。初始化已创建第一张画板，`page` 默认 `home`。用 `html` 传入首屏，或随后替换起始页。只创建需要的页面和资源。
2. 已有项目先检查分类、分组、画板依赖和相邻状态。指定 `page` 读取单页，`boards[0].source` 是原始 HTML。修改前保留稳定 ID、已有交互和用户未涉及的内容。只改一页时优先局部调整，全局换色或修改公共结构前先查所有引用页。
3. 用完整 UTF-8 HTML 和唯一的 `<main data-page="画板ID">`。文字、布局、控件与图表用可修改的元素表达。用本地模拟数据实现临时状态，需独立评审的状态各建一页。按需复用 `tokens/theme.css` 和 `<template data-component="组件ID"></template>`。片段放在 `components/<组件ID>.html`，片段内的相对路径以片段为准，组件 CSS 由页面引入。使用普通本地脚本和静态资源引用。
4. 增改画板时 `id` 指画板 ID。MCP 的 `html` 是完整源码字符串，`flow` 是单页对象。CLI 的 `--html` 和 `--flow` 可读文件或标准输入 `-`。修改绑定时同时提交源码和交互，传入的 `triggers` 或 `related` 数组会整体替换原数组。改文案时保留原有 `data-action` 即可。共享 CSS、组件、图片和独立脚本使用工作区文件工具维护。
5. 两页互跳时先创建目标页，让它的返回按钮指向已存在的页面，再给来源页添加入口。每个 `data-action` 与一个 `triggers[].element` 一一对应。在弹窗里点击「取消」使用 `back` 恢复来路，`target` 是直接打开时的回退页。输入页按钮可用 `data-pass="amount"` 将同表单内的命名字段传给结果页的 `<output data-bind="amount">38.00</output>`。

例如，给现有 `home` 画板的 `<button data-action="open-detail">详情</button>` 绑定已创建的 `detail` 画板，单页交互对象如下。

```json
{
  "related": ["detail"],
  "triggers": [{ "element": "open-detail", "action": "go", "target": "detail" }]
}
```

## 验收和交付

- 校验后处理缺失文件、重名、循环和无效绑定。未引用文件先核对用途，不自动删除。截图按 `page` 选择画板，检查截断、错位、遮挡。MCP 返回 PNG，CLI 返回本地路径。截图仅代表初始状态。
- 调用 `preview_open` 指定首屏 `page`，用返回的 `url` 验收。用户要求直接打开时传 `open: true`（CLI 用 `--open`）。验证关键跳转、键盘输入、无效提交、长页返回和窄屏布局。预览已重新导出，之后若再修改源码则重新导出。只运行可信项目的脚本。
- 先给用户可点击的本地预览链接（保留 `url` 的画板锚点），再给出 `entry` 对应的 `dist/index.html` 绝对路径，方便客户端禁止文件链接时双击打开。简述建议试用路径、已验证项与已知限制。可移交整个 `dist/`，保留源码用于下一轮。不要将静态样例描述成真实业务提交。

详细字段和完整页面示例见[设计稿规范](../../docs/HTML设计稿规范.md)。
