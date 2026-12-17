---
name: meldiko
description: 使用 Meldiko 创建或修改本地 HTML 设计稿、可点击原型和画板交互，检查组件与素材依赖，截图并交付离线 Viewer。适用于用户提出界面评审、页面状态或现有 Meldiko 项目修改需求时。
---

# Meldiko

用户通过对话确认设计，在浏览器里验收。把可继续修改的内容写入项目源码，导出后的 `dist/` 只用来浏览和交付。

## 选择入口

有 Meldiko MCP 工具时，`directory` 相对服务工作区解析。只有 CLI 时，在 Meldiko 仓库用 `npm run --silent meldiko -- <命令> <项目路径> --json`，在其他目录可直接调用 `node "<仓库路径>/packages/cli/meldiko.mjs"`。通过安装向导接入时，解析当前 `SKILL.md` 的符号链接，真实路径中的 `skills/meldiko/` 上两级就是仓库根目录。CLI 路径相对调用目录解析。项目路径指向包含 `project.json` 的目录。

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
- 用预览返回的 `url` 打开实际交付入口。验证关键跳转、键盘输入、无效提交、长页返回和窄屏布局。预览已重新导出，之后若再修改源码则重新导出。只运行可信项目的脚本。
- 给用户 `dist/index.html` 的实际路径、建议试用路径、已验证项与已知限制。可移交整个 `dist/`，保留源码用于下一轮。不要将静态样例描述成真实业务提交。

有仓库访问权时，详细字段见[设计稿规范](../../docs/HTML设计稿规范.md)。组件复用参考[声屿](../../examples/sound-isle/project.json)，表单与长页参考[钱迹](../../examples/qianji/README.md)。
