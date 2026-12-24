# Meldiko · Agent 生成 HTML 设计稿的文件规范

v1 · 2026-12-17 · [系统设计](系统设计.md)

本规范定义 Meldiko 第一版的设计稿项目格式，适用于 Agent 直接写文件、使用 Skill 或调用 MCP 的场景。**一个设计项目一份清单，一张画板一个 HTML 文件，跨画板交互按稳定 ID 连接。** 用户从统一入口浏览和试用，后续 Agent 从清单定位并修改源码。

需求文档阅读和宣传视频生成属于[长期规划](系统设计.md#9-长期规划)。生成设计稿时只创建本次设计需要的文件，项目根目录直接放置 `project.json`。

下文账本示例的五个文件可直接交给 Meldiko 校验和导出，自动化测试也从本文提取它们验证跳转。需要共享组件、插画或本地脚本时，可参考[声屿项目](../examples/sound-isle/project.json)。完整体验请打开导出目录的 `index.html`。直接打开画板源文件只能查看未装配的单页。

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
| `pages/<section-id>/<page-id>.js` | 可选的本地交互脚本，例如模拟曲目切换。 |
| `components/<component-id>.html`、`components/<component-id>.css` | 跨画板复用的结构片段和样式。只共享样式时可单独提供 CSS。 |
| `assets/icons/`、`assets/illustrations/`、`assets/images/`、`assets/fonts/` | 本地图标、插画、照片与字体，保留需要随附的许可。 |
| `motions.json`、`assets/motions/<motion-id>.json` | 动效清单与 Lottie 源文件。 |
| `assets/screens/<group-id>/`、`assets/states/<page-id>/` | 兼容已有图片画板及确实需要的差异图。 |
| `sync/<page-id>.json` | 导入画板的同步基线，仅存相对入口与内容摘要。随设计稿维护，不进入离线包。 |
| `screenshots/` | 按需生成的单页评审截图，独立于设计源码和离线包。 |
| `dist/` | 可再生成的离线交付目录，入口为 `dist/index.html`。 |

JSON 清单中的路径从项目根目录解析，写作 `pages/bills/expense.html`。HTML 的 `href`、`src`、`poster` 和 CSS 的 `@import`、`url()` 从引用文件所在目录解析。允许用 `../../` 回到项目根目录，解析后不得越出项目。使用正斜杠，禁止引用符号链接、隐藏文件、`node_modules/`、`dist/`、绝对路径和远程资源。

## 2. ID 与画板边界

- 项目、分类、分组、画板、组件、动效和交互元素使用小写英文及数字，单词间用连字符，例如 `daily-spending`。界面文案和业务名称使用用户要求的语言。
- 画板 ID 在项目内唯一。分类和分组共用导航链接，二者的 ID 也不能重名，且需避开 `all`、`motion`、纯数字及 `page-`、`clip-` 前缀。调整显示名称、编号或顺序时保留 ID。跨分类移动时更新路径和引用，保留原有链接。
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

`schemaVersion` 指定清单版本，遇到不支持的版本时停止写入并说明原因。`viewport` 是设计视口，宽高以 CSS 像素计，按项目选择。`sections → groups → pages` 决定总览顺序。`pages` 记录每张画板的 ID、名称、类型和源路径，可增加 `note` 作为评审说明，或保留 `number` 兼容旧链接。无交互和状态时可省略 `flows`，有动效时增加 `"motions": "motions.json"`。

新画板用 `"kind": "html"`。已有图片画板用 `"kind": "image"`，`src` 指向本地图片。默认使用图片本身或自动生成的 HTML 缩略图作为总览封面。已有专用封面时，可用画板的 `cover` 指向项目内图片。项目级 `icon`、`tokens` 均可省略。

HTML 画板可用 `viewport` 覆盖项目宽高，例如 `{"width":390,"height":844}`。视口每边为 1 至 8192 的整数。优先维护一份响应式页面。独立的桌面和手机页面可设置相同的 `layoutGroup`，在「布局」菜单切换。图片画板的热区和滚动区域继续按项目视口计算。

## 4. 画板与样式

每张 HTML 画板是完整的 UTF-8 文档，声明语言、标题和 viewport。用一个 `main[data-page]` 包裹画板，属性值与清单 ID 相同。画板只包含产品界面。设备外框、搜索、翻页、评审说明和热区提示由 Viewer 统一提供。优先给需要反复修改的控件设置稳定的 `id` 或已绑定的 `data-action`，方便在预览中选中并复制位置。`data-meldiko-ref` 为导出器保留属性，设计源码中不要使用。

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
- 原生控件无法表达的局部行为，如预算试算，可放在同目录的 `<page-id>.js` 中，用普通 `<script defer src="./…">` 引入。脚本只操作本页和模拟数据。导出器收集静态资源引用，无法推断脚本动态拼接的资源路径。当前不支持 ES 模块脚本、`srcset` 或嵌套 iframe。画板渲染不依赖运行时请求本地 JSON 或访问远程接口。
- 多页共享的颜色、字号、间距与圆角从 CSS 变量取值。样式依次加载主题、组件、单页覆盖。清单声明 `tokens` 后，未引用主题的画板会在导出时自动加载主题。只改一页时优先在该页限定范围，改共享变量或组件前列出所有引用方。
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

顶层键是来源画板 ID。`related` 用于展示相关状态。`triggers[].element` 匹配当前画板中的 `data-action` 值，组件展开后必须恰好命中一个元素。可选的 `label` 会补上按钮缺少的 `title`。目标为含明细的图片画板时，`detail` 指向目标的 `details` 键。Viewer 在点击或键盘激活时执行动作。按钮文案、CSS 类名、DOM 顺序和屏幕坐标都可以变化。

| 动作 | 行为 |
| --- | --- |
| `go` | 打开 `target` 对应的画板，记录来源画板和滚动位置。 |
| `back` | 优先回到会话中的来源并恢复位置。直接打开详情、没有来源时使用 `target` 回退。 |
| `state` | 在当前 HTML 画板切到 `target` 状态，保留输入和当前页面。 |

跨画板跳转只在清单中声明。页面不硬编码目标文件路径或改写外层地址。上例的金额输入可在单页直接体验，两个按钮的跨页行为需要 Viewer 绑定。图片画板继续使用 `hotspots[].rect`，HTML 画板使用 `triggers`，同一动作只维护一份定义。

### 页面状态

HTML 画板在 flow 里按顺序声明 `states`，第一项为初始状态。例如预约页可以在填写与网络中断之间切换。

```json
{
  "states": [
    { "id": "form", "name": "填写" },
    { "id": "offline", "name": "网络中断", "retry": "retry" }
  ],
  "triggers": [
    { "element": "submit", "action": "state", "target": "offline" },
    { "element": "retry", "action": "state", "target": "form" }
  ]
}
```

```html
<button data-when="form" data-action="submit">提交</button>
<div data-when="offline">
  <p role="alert">连接中断，已保留填写内容。</p>
  <button data-action="retry">重试</button>
</div>
```

- `data-when` 用空格分隔可见状态，未标注时始终显示。嵌套时按交集显示。组件引用可直接设置此属性，片段顶层文本需用元素包裹。每个动作 ID 在整张画板内保持唯一。
- `go` 的目标页可以用 `state` 指定落地状态。状态切换更新当前历史条目，返回仍以画板为单位。脚本可监听 window 的 `meldiko:state` 事件读取 `event.detail`，CSS 可用 `html[data-meldiko-state="offline"]`。
- `retry` 可选，填写该状态应提供的重试动作 ID，供流程检查核对。Viewer 允许直接选择任一状态，方便单独评审。

### 表单与结果页

表单内的跳转按钮可用 `data-pass` 列出本次 `go` 需要传递的字段名，以空格分隔。字段使用表单控件的 `name`。在点击处理器中完成格式化，校验失败时调用 `event.preventDefault()` 阻止跳转。接收方使用 `output[data-bind]`，只展示文本。未收到值时保留标签中的示例内容。

```html
<!-- 输入页的按钮在 flows.json 中绑定到结果页 -->
<form>
  <input name="amount" aria-label="金额" value="38.00">
  <button type="button" data-action="save" data-pass="amount">保存</button>
</form>

<!-- 结果页 -->
<p>¥ <output data-bind="amount">38.00</output></p>
```

只传递评审所需的模拟数据。密码和文件输入不参与传值。参数保留在对应的浏览历史条目内存中，刷新后或分享链接时不携带输入。

同页 `state` 也能使用 `data-pass`。要让后续多张画板共享模拟值，触发器可用 `"save":["amount"]` 保存本次明确传出的字段，接收画板的 flow 用 `"reads":["amount"]` 声明读取。共享值在同名绑定上优先显示。值仅保存在当前 Viewer 内存中，「重置演示」同时清除各页输入快照和共享值。画板地址只记录页面、状态和预览尺寸。

## 6. 共享组件与动效

### 组件

多页复用按钮外观时，用普通 `<link>` 引入同一份 `components/button.css`。结构也相同时，将可复用部分提取为 HTML 片段，例如 `components/tab-bar.html`。片段只包含组件自身的元素，页面使用 `<template data-component="tab-bar"></template>` 标记插入位置。

导出器按 ID 查找 `components/<component-id>.html`，展开内容，并从片段所在目录解析资源路径。片段可以嵌套，禁止循环引用。页面显式引入所需的组件 CSS。展开后的 HTML 元素 `id` 和交互 `data-action` 各自需要唯一。可将动作写在各自的按钮上，按钮内仅复用图标片段，参考[播放图标](../examples/sound-isle/components/play.html)。内联 SVG 的 `symbol` 也应使用唯一 ID，例如 `icon-filter`。

### 参数与实例

共享按钮片段可以声明参数，页面通过引用传入。示例中 `label` 必填，`variant` 默认使用 solid。

```html
<!-- components/button.html -->
<button class="btn {{variant|solid}}" disabled="{{disabled|false}}" data-action="{{action|}}">
  {{label}} <span aria-hidden="true">{{icon|}}</span>
</button>

<!-- 页面 -->
<template data-component="button" data-action="retry" data-label="重试" data-icon="↻"></template>
<template data-component="button" data-variant="outline" data-label="提交中" data-disabled="true"></template>
```

参数在解析后作为文本或属性值填入。可用于 class、id、title、alt、aria-*、部分 data-* 等，布尔属性只接受 true 或 false。空的动作参数会移除 data-action。禁止在脚本、样式、事件处理器、资源路径和组件路径里插值。嵌套时用 `data-label="{{title}}"` 显式转传。变体外观、尺寸和加载样式由共享 CSS 定义。

### 动效

`motions.json` 使用 `items` 和可选的 `featured` 结构。每条记录用 `id`、`name`、`cat`、`src`、`cover` 和 `loop` 表达标识、名称、场景、源文件、封面帧与循环方式。此处 `cover` 为从 0 开始的整数帧号。使用自包含的 Lottie JSON，位图需内嵌。画板用 `data-motion="<motion-id>"` 标记播放位置。播放器由 Viewer 提供，减少动态效果时展示封面帧。动效预览和下载使用同一份源数据。

需要手动重播时，可使用 `<button type="button" data-motion="first-entry" aria-label="重播动效"></button>`。不同时绑定跨页动作。播放完成或启用减少动态效果后，容器具有 `data-finished` 属性，重播时移除。可用 CSS 显示静态插画。

## 7. Agent 修改与交付检查

CLI 与 MCP 的调用示例见 [Agent 接入](Agent接入.md)。使用 `init` 后项目已有首屏。新增目标画板用 `page add`，将现有入口接到目标用 `page update`。跨页动作和对应 HTML 可以在同一次操作中提交，避免校验时出现缺失绑定。传入的单页 `flow` 只含该页的字段，省略字段保持原值，提供的数组整体替换。

在 Meldiko 仓库根目录安装依赖后，运行以下命令。把 `./pocket` 换成实际设计项目路径。首次生成 HTML 缩略图时需要 Chrome 或 Playwright Chromium，安装说明见[快速体验](../README.md#体验-html-设计稿)。

```sh
npm run --silent meldiko -- inspect ./pocket --json
npm run meldiko -- validate ./pocket
npm run meldiko -- screenshot ./pocket --page expense
npm run meldiko -- preview ./pocket --page all-bills
```

1. **读清单。** 从分类和画板 ID 找到源文件，检查相邻状态、主题、组件、素材及出入链接。已有工程保留未涉及的文件和扩展字段。
2. **控制修改范围。** 例如“把记一笔改成新增支出”只改按钮文案，保留 `data-action="add-expense"` 和原有跳转。全局换色则修改主题变量并检查引用该变量的所有页面。
3. **检查引用。** 验证 ID 唯一、每张画板只有一个主归属、文件存在、路径在项目内、交互目标有效、元素绑定唯一。检查组件循环、缺失动效和未使用素材。删除旧资源前确认没有其他画板、状态或下载操作引用。
4. **预览受影响的页面。** 在设计尺寸和窄屏浏览器中检查文字、布局、滚动、焦点及返回路径。在上例的 `dist/index.html` 中从“全部账单”进入“记一笔”，输入金额后返回。再直接打开 `dist/index.html#page-expense`，点击“返回”也应回到账单。
5. **交付。** 保留可继续编辑的源码。导出器会整体替换上次生成的 `dist/`，不可在其中存放源文件。将整个目录复制到另一位置、断网并双击 `index.html` 复测，检查第三方许可是否齐全。向用户提供入口、变更范围、实际检查结果和未验证项。

### 视觉检查范围

单页 `aesthetic` 可额外提示主按钮文案含糊（`action-copy`）、同组次操作与主按钮视觉权重接近（`action-weight`）、相邻主标题和说明难区分（`title-separation`）、可见占位文案（`placeholder-copy`）。主操作由 `primary`、当前状态的 retry 或 `data-meldiko-primary` 标记确定。只比较明确标出的主操作和相邻同组按钮，不要求所有页面必须有主按钮。这些提示独立于检查总数，核实例外后可在对应子树用 `data-meldiko-ignore` 指定规则名。

总览右上角的「设计规范」按项目实际引用列出变量和组件，并将检查提示链接到代表画板。重复提示可以展开查看。新项目可调整 `tokens/theme.css` 中的起始变量。通过 import 新建的项目保留原有样式，不强加起始配色。缺少 main 时，导入会添加带 `data-meldiko-wrapper` 的源文件边界。保持这个边界的属性不变，渲染时会展开子节点，保留 `body > .app` 等原始选择器。

- 视觉检查关注 HTML 初始状态的横向溢出、文字裁切、中心点遮挡、弹层越界、无法点击的控件、占位链接、图片解码与变形、字体加载错误及纯色背景的文字对比度。带省略号的截断、可滚动区域和语义化模态框会按上下文处理。复杂叠层、动画中间帧、后续交互及脚本生成的节点仍需人工确认。
- 样式检查从实际引用的文件读取变量，提示未声明且没有回退值的变量。以主题文件顶层 `:root` 为基准，提示与已定义主题值相同的直接写值。间距、字号和圆角有足够档位时，还会提示偏离尺度的单个 px 值。重复建议按文件和提示合并。变量作用域、运行时赋值和媒体查询的最终效果以浏览器为准。
- 对已核实的例外，在对应元素上用 `data-meldiko-ignore="overlap contrast"` 等空格分隔的规则名，仅忽略该子树的指定提示。可用规则有 `overflow`、`clipped`、`blocked`、`overlap`、`bounds`、`image`、`image-ratio`、`link`、`font`、`contrast`。页面级检查在 body 上设置。CSS 的单条声明可在前面紧邻写 `/* meldiko-ignore */`。这些标记不会跳过清单、路径或交互引用校验。

## 8. 从钱迹图片画板迁移

后续迁移保留画板 ID、编号、分组、明细参数和外部链接。用 HTML 重建后将 `kind` 改为 `html`，更新 `src`，把坐标热区替换为元素绑定。长页使用原生滚动，移除图片专用的 `scroll` 和旧封面。逐页比对布局，验证双向跳转和滚动恢复。

混合项目使用 `meldiko validate` 和 `meldiko export`。
