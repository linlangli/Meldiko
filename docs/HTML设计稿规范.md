# Meldiko · Agent 生成 HTML 设计稿的文件规范

草案 v1 · 2026-12-16 · [系统设计](系统设计.md)

本规范定义 Meldiko 第一版的设计稿项目格式，适用于 Agent 直接写文件、使用 Skill 或调用 MCP 的场景。**一个设计项目一份清单，一张画板一个 HTML 文件，跨画板交互按稳定 ID 连接。** 用户从统一入口浏览和试用，后续 Agent 从清单定位并修改源码。

需求文档阅读和宣传视频生成属于[长期规划](系统设计.md#9-长期规划)。生成设计稿时只创建本次设计需要的文件，项目根目录直接放置 `project.json`。

当前可以直接用浏览器查看下文 HTML 示例的单页布局。文中的组件装配、跨画板动作绑定和离线导出是通用 Viewer 与工具链的开发约定。现有[钱迹预览器](../examples/qianji/README.md)只处理图片画板，不能直接加载这套 HTML 工程。

## 1. 项目目录

以下展示一个有两张画板的账本项目。第 3 至 5 节给出对应的五个源文件。项目目录名使用项目 ID，路径大小写保持一致。

```text
pocket/
├── project.json
├── flows.json
├── tokens/
│   └── theme.css
└── pages/
    └── bills/
        ├── all-bills.html
        └── expense.html
```

其余内容按需添加。没有动效、插画或共享组件时，省略相应的文件和目录。

| 路径 | 用途 |
| --- | --- |
| `pages/<section-id>/<page-id>.html` | 画板源码。按业务分类归档，分类内的分组和顺序由清单管理。 |
| `pages/<section-id>/<page-id>.css` | 单页样式较多时拆到同名文件，由该页显式引用。 |
| `components/<component-id>.html`、`components/<component-id>.css` | 跨画板复用的结构片段和样式。只共享样式时可单独提供 CSS。 |
| `assets/icons/`、`assets/illustrations/`、`assets/images/`、`assets/fonts/` | 本地图标、插画、照片与字体，保留需要随附的许可。 |
| `motions.json`、`assets/motions/<motion-id>.json` | 动效清单与 Lottie 源文件。 |
| `assets/screens/<group-id>/`、`assets/states/<page-id>/` | 兼容已有图片画板及确实需要的差异图。 |
| `dist/` | 可再生成的离线交付目录，入口为 `dist/index.html`。 |

JSON 清单中的路径从项目根目录解析。HTML 的 `href`、`src` 和外部 CSS 的 `url()` 从引用文件所在目录解析。允许用 `../../` 回到项目根目录，解析后不得越出项目。使用相对路径和正斜杠，避免本机绝对路径、站点根路径、CDN、在线字体和远程接口。

## 2. ID 与画板边界

- 项目、分类、分组、画板、组件、动效和交互元素使用小写英文及数字，单词间用连字符，例如 `daily-spending`。界面文案和业务名称使用用户要求的语言。
- 画板 ID 在项目内唯一。分类和分组共用导航链接，二者的 ID 也不能重名。调整显示名称、编号或顺序时保留 ID。跨分类移动时更新路径和引用，保留原有链接。
- 每张画板在 `pages` 中声明一次，在一个分组中出现一次。其他入口通过交互或相关状态引用它。画板链接使用 `#page-<page-id>`，动效使用 `#clip-<motion-id>`。
- 需要独立评审、分享或回归的状态单独建画板，如首次保存成功、保存失败。输入中的金额、按钮按下、列表展开等临时变化留在当前画板。用原生控件或本地模拟数据表达，不连接真实业务服务。

## 3. 项目清单

### `project.json`

```json
{
  "schemaVersion": 1,
  "id": "pocket",
  "name": "口袋账本",
  "viewport": { "width": 402, "height": 874 },
  "tokens": "tokens/theme.css",
  "sections": [
    {
      "id": "bills",
      "name": "账单",
      "groups": [
        { "id": "ledger", "name": "日常记账", "pages": ["all-bills", "expense"] }
      ]
    }
  ],
  "pages": [
    {
      "id": "all-bills",
      "name": "全部账单",
      "kind": "html",
      "src": "pages/bills/all-bills.html"
    },
    {
      "id": "expense",
      "name": "记一笔",
      "kind": "html",
      "src": "pages/bills/expense.html"
    }
  ],
  "flows": "flows.json"
}
```

`schemaVersion` 指定清单版本，遇到不支持的版本时停止写入并说明原因。`viewport` 是设计视口，宽高以 CSS 像素计，按项目选择。`sections → groups → pages` 决定总览顺序。`pages` 记录每张画板的 ID、名称、类型和源路径，可增加 `note` 作为评审说明，或保留 `number` 兼容旧链接。无跨页交互时可省略 `flows`，有动效时增加 `"motions": "motions.json"`。

## 4. 画板与样式

每张 HTML 画板是完整的 UTF-8 文档，声明语言、标题和 viewport。用一个 `main[data-page]` 包裹画板，属性值与清单 ID 相同。画板只包含产品界面。设备外框、搜索、翻页、评审说明和热区提示由 Viewer 统一提供。

### `tokens/theme.css`

```css
:root {
  --color-bg: #f3f5fa;
  --color-text: #1b1c24;
  --color-primary: #245bea;
  --color-on-primary: #fff;
  --space-page: 24px;
  --radius-control: 12px;
  --font-body: system-ui, sans-serif;
}
```

### `pages/bills/all-bills.html`

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>全部账单</title>
  <link rel="stylesheet" href="../../tokens/theme.css">
  <style>
    body { margin: 0; background: var(--color-bg); color: var(--color-text); font-family: var(--font-body); }
    main { padding: var(--space-page); }
    button { padding: 12px 18px; border: 0; border-radius: var(--radius-control);
             background: var(--color-primary); color: var(--color-on-primary); font: inherit; }
  </style>
</head>
<body>
  <main data-page="all-bills">
    <h1>全部账单</h1>
    <p>今日支出 <strong>¥38.00</strong></p>
    <button type="button" data-action="add-expense">记一笔</button>
  </main>
</body>
</html>
```

### `pages/bills/expense.html`

```html
<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>记一笔</title>
  <link rel="stylesheet" href="../../tokens/theme.css">
  <style>
    body { margin: 0; background: var(--color-bg); color: var(--color-text); font-family: var(--font-body); }
    main { display: grid; gap: 16px; padding: var(--space-page); }
    input { min-width: 0; padding: 12px; border-radius: var(--radius-control); font: inherit; }
    button { justify-self: start; border: 0; background: transparent; color: var(--color-primary); font: inherit; }
  </style>
</head>
<body>
  <main data-page="expense">
    <button type="button" data-action="return-to-bills">返回</button>
    <h1>记一笔</h1>
    <label for="amount">支出金额（元）</label>
    <input id="amount" inputmode="decimal" placeholder="0.00">
  </main>
</body>
</html>
```

### 生成规则

- 标题、正文、金额和按钮文案保留为真实文本。使用语义化元素、带标签的输入框、可聚焦按钮及必要的图片替代文本。不要把整屏截图嵌入 HTML 后叠加透明热区。
- 用正常文档流、Flex 或 Grid 表达布局，绝对定位仅用于确需叠放的元素。长页在画板内定义滚动区域，明确固定栏和滚动内容。Viewer 负责按设计视口缩放和隔离样式，页面不操作外层文档。
- 原生控件无法表达的局部行为，如预算试算，可放在同目录的 `<page-id>.js` 中，用普通 `<script defer src="./…">` 引入。脚本只操作本页和模拟数据。单页渲染不依赖包管理器、开发服务器或运行时请求本地 JSON。
- 多页共享的颜色、字号、间距与圆角从 CSS 变量取值。样式依次加载主题、组件、单页覆盖。只改一页时优先在该页限定范围，改共享变量或组件前列出所有引用方。
- 图标优先使用 SVG，照片和复杂插画可以用位图。同一素材保留一份，按引用复用。缩略图、截图、录屏和用于评审的合辑不写入源目录。

## 5. 交互清单

### `flows.json`

```json
{
  "all-bills": {
    "related": ["expense"],
    "triggers": [
      { "element": "add-expense", "action": "go", "target": "expense" }
    ]
  },
  "expense": {
    "related": ["all-bills"],
    "triggers": [
      { "element": "return-to-bills", "action": "back", "target": "all-bills" }
    ]
  }
}
```

顶层键是来源画板 ID。`related` 用于展示相关状态。`triggers[].element` 匹配当前画板中的 `data-action` 值，组件展开后必须恰好命中一个元素。Viewer 在点击或键盘激活时执行动作。按钮文案、CSS 类名、DOM 顺序和屏幕坐标都可以变化。

| 动作 | 行为 |
| --- | --- |
| `go` | 打开 `target` 对应的画板，记录来源画板和滚动位置。 |
| `back` | 优先回到会话中的来源并恢复位置。直接打开详情、没有来源时使用 `target` 回退。 |

跨画板跳转只在清单中声明。页面不硬编码目标文件路径或改写外层地址。上例的金额输入可在单页直接体验，两个按钮的跨页行为需要 Viewer 绑定。图片画板继续使用 `hotspots[].rect`，HTML 画板使用 `triggers`，同一动作只维护一份定义。

## 6. 共享组件与动效

### 组件

多页复用按钮外观时，用普通 `<link>` 引入同一份 `components/button.css`。结构也相同时，将可复用部分提取为 HTML 片段，例如 `components/tab-bar.html`。片段只包含组件自身的元素，页面使用 `<template data-component="tab-bar"></template>` 标记插入位置。

约定由导出器按 ID 查找片段、展开内容并重写片段内的相对资源路径。页面显式引入所需的组件 CSS。禁止循环引用。组件展开前，浏览器会隐藏 `template` 内容。当前需要直接打开单页查看的设计稿优先使用原生 HTML 和共享 CSS。

### 动效

`motions.json` 沿用[钱迹动效清单](../examples/qianji/motions.json)的 `items` 和 `featured` 结构。每条记录用 `id`、`name`、`cat`、`src`、`cover` 和 `loop` 表达标识、名称、场景、源文件、封面帧与循环方式。画板用 `data-motion="<motion-id>"` 标记播放位置。播放器由 Viewer 提供，减少动态效果时展示封面帧。动效预览和下载使用同一份源数据。

## 7. Agent 修改与交付检查

1. **读清单。** 从分类和画板 ID 找到源文件，检查相邻状态、主题、组件、素材及出入链接。已有工程保留未涉及的文件和扩展字段。
2. **控制修改范围。** 例如“把记一笔改成新增支出”只改按钮文案，保留 `data-action="add-expense"` 和原有跳转。全局换色则修改主题变量并检查引用该变量的所有页面。
3. **检查引用。** 验证 ID 唯一、每张画板只有一个主归属、文件存在、路径在项目内、交互目标有效、元素绑定唯一。检查组件循环、缺失动效和未使用素材。删除旧资源前确认没有其他画板、状态或下载操作引用。
4. **预览受影响的页面。** 在设计尺寸和窄屏浏览器中检查文字、布局、滚动、焦点及返回路径。接入 Viewer 后，上例应能从“全部账单”进入“记一笔”，输入金额后返回。直接进入“记一笔”也能回到账单。
5. **交付。** 保留可继续编辑的源码。导出时将装配后的页面、普通脚本、样式、资源和许可放入 `dist/`。复制到另一目录、断网并双击 `index.html` 复测。向用户提供入口、变更范围、实际检查结果和未验证项。工具尚未支持的能力需明确标注。

## 8. 从钱迹图片画板迁移

先用 01 `all-bills`、05 `expense`、36 `first-save`、07 `daily-spending` 验证列表、表单、成功动效和长页。保留画板 ID、编号、分组和外部链接。用 HTML 重建内容后，将该页的 `kind` 从 `image` 改为 `html`，更新 `src`，并将坐标热区替换为元素绑定。逐页比对视觉和交互，验证混合画板之间的跳转。保留尚未迁移的图片和仍被引用的资源。

此迁移依赖通用 Viewer 的 HTML 加载和交互支持。现有 `scripts/sync-qianji.mjs` 仅用于钱迹图片样例，不能用来验证上面的 HTML 示例。
