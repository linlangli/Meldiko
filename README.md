<img src="skills/meldiko/assets/meldiko.svg" width="84" height="84" alt="Meldiko" />

# Meldiko

**Meldiko 是面向 AI Agent 的本地 UI 设计工具。** 用户用自然语言提出需求，在浏览器里查看设计稿、试用交互并给出反馈。Agent 负责生成和修改 HTML、CSS、组件与交互清单。

例如，用户提出“把记账按钮改成紫色”。Agent 先确认修改范围，再修改单页样式或共享组件，检查受影响的画板，交付更新后的浏览入口。用户无需安装设计软件、操作图层或编辑代码。

## 一条命令安装 Agent 插件

准备好 Node.js 22.18 或更高版本、npm 和一个 Agent 客户端。拿到 `meldiko-0.1.0.tgz` 后，在安装包所在目录运行以下命令。

```sh
npx -y file:./meldiko-0.1.0.tgz install
```

从 [GitHub](https://github.com/linlangli/Meldiko) 克隆仓库后，在仓库根目录运行 `npm run setup`，macOS 也可双击 [install.command](install.command)。**首次安装和以后更新用同一条命令**，安装器会先拉取官方 `main` 的最新代码，再安装插件。仅安装本地源码可用 `npm run setup -- --no-update`。

给其他人分发时，用 `npm run pack:plugin` 生成 `dist/meldiko-0.1.0.tgz`，只需发送这一个文件。独立安装包和没有 Git 记录的源码压缩包使用自带版本。

安装器按 Codex、Claude Code、Gemini CLI 的顺序选择首个检测到的客户端，未检测到时默认 Codex。可在安装命令末尾加 `--client claude` 或 `--client all` 指定目标。它会将 Skill、MCP、CLI、Viewer 和运行依赖一起装到 `~/.meldiko`，检查截图浏览器，必要时下载 Chromium。首次安装通常需要联网。配置完成后可移走安装包和源码仓库。

重启客户端，在自己的项目目录里试试这句话。

> 用 Meldiko 根据当前项目的路由、页面和主题做一份首页到详情页的可交互设计稿。校验后直接打开首页预览，并把预览链接发给我。

Agent 读取项目上下文，在业务项目根目录生成 `meldiko/`，设计稿源码和资源可随项目一起提交。插件在 `meldiko/.gitignore` 中仅添加 `/dist/`，拉取项目后可重新生成预览。后续修改复用其中的 `project.json`、画板、主题与组件。你可以继续在对话里修改，或双击 `meldiko/dist/index.html` 离线查看。自定义工作区、升级和移除方式见[Agent 接入](docs/Agent接入.md)。

## 从已有项目补建设计稿

项目已经上线、还没有设计稿时，可以直接这样告诉 Agent。

> 用 Meldiko 按当前产品补齐首页和商品详情页的设计稿。直接复用已有 HTML、样式和素材，保持现有视觉效果，补上两页间的跳转并打开预览。

同一个 Skill 会先查现有画板。静态或预渲染的 HTML 可以通过插件自带的 [import 命令](docs/Agent接入.md#从已有-html-导入)直接复用。React、Vue 等应用如果只有挂载入口，Agent 会从实际页面或组件提取界面。原生应用则复用布局、主题、图标和文案。已有设计按需补页，交互和动态数据由 Agent 适配为本地演示。

## 设计稿与业务代码同步

> 用 Meldiko 检查商品详情页与业务 HTML 的差异，列出改动的文案位置和受影响的画板。先别改文件。

导入时会把相对入口和文件摘要记在 `meldiko/sync/`。本地 CLI 的 [sync 命令](skills/meldiko/references/sync.md) 默认只读。确认方向后可将业务页面和资源更新到设计稿。双方都修改同一文件时暂停，保留本地修改。指定一个纯文本元素或 CSS 主题变量时可以双向同步，业务脚本、事件和路由保留在原处。

## 从设计方向到可比较的方案

> 用 Meldiko 给预约页做两版。第一版突出重试，第二版先核对行程。用相同的乘客信息，在 360 × 640 下并排打开断网状态，检查重试后人数是否保留。

Agent 可按任务检索随插件安装的设计建议与正反例。默认只取少量相关规则。要求多版时先比较内容顺序与取舍，再用真实画板并排预览。用户确认要长期沿用的偏好可记录在本项目的 `meldiko/DESIGN.md`，产品目标记录在 `meldiko/PRODUCT.md`。两个可选文档随设计源码维护，不进入离线预览。

需要比较模型或 Skill 版本时，用 [离线评测](skills/meldiko/references/benchmark.md) 检查各自生成的设计目录。5 道固定题覆盖失败恢复、三栏工作台、摄影作品集、已有 HTML 补稿和单实例修改。可选生成打乱顺序的盲评页。

## 视觉参考与审稿

> 用 Meldiko 改善作品集首页，沿用现有品牌和照片。参考影像档案的构图，检查宽屏与手机上标题的可读性、照片裁切和主体位置。

[离线视觉参考页](skills/meldiko/atlas/index.html) 提供 **16 套产品场景和 8 套视觉风格**。每套可切换宽屏、手机和反例。产品与风格可组合检索，例如记账页借鉴瑞士网格的对齐方式，保留原有品牌色。作品集示例使用 [NASA 与 USGS 的勒拿河三角洲假彩色影像](https://commons.wikimedia.org/wiki/File:Lena_River_Delta.jpg)。

在本机打开参考页，点「分析参考图」选择、拖入或粘贴界面截图。辅助线标出可能的边界、栏间留白和文字起点。可以复制色值或点「复制给 Agent」带走摘要。图片只在本机处理，关闭分析窗口即清除。Agent 也能[直接读取本地参考图](docs/Agent接入.md#分析界面参考图)。

> 用 Meldiko 参考这张截图的留白、标题层级和分栏方式，优化我的账单页。沿用现有配色和组件，核对手机上的长分类名和大额数字。

Agent 可结合画板的主题、组件和状态，按场景给出阅读顺序、产品细节和窄屏取舍。审稿检查标题层级、主次操作、文案、图文对比和裁切风险。局部改动可以先试排，文字模型看测量与建议，视觉模型可加看改动前后的两张小图。试排不修改源码。详见[使用方法](skills/meldiko/references/art-direction.md)和[设计能力对照](docs/设计能力对照.md)。

> 用 Meldiko 看一下订票页在 360 × 640 断网时能不能找到重试。沿用现有品牌色和按钮，试着收短配图，告诉我前后有什么区别，先不要保存。

## 设计规范和视觉验收

新项目从主题变量和一两张代表画板开始，按移动端、桌面应用或网站选择设计指导。已有项目沿用自己的样式与组件，无需迁移。

在总览右上角打开「设计规范」，可以查看色板、字体、间距等变量，查看共享组件的使用数量，并从检查结果跳回示例画板。预览与导出会自动检查 HTML 画板的初始布局，复用未变化的结果。图片画板只参与结构和资源校验。跨页检查会对照同尺寸下的共享组件、主标题和控件。点击「设计规范 → 检查」中的跨页差异，可并排查看当前页与参照页。

> 用 Meldiko 检查首页在 360 像素宽度下的文字裁切和按钮遮挡。只对异常位置截图，告诉我哪些地方需要调整。

提示供复核，交互仍需实际试用。已有产品还可用脱敏 PNG 检查还原度。参数和范围见[视觉验收](docs/Agent接入.md#设计规范和视觉验收)。

## 体验 HTML 设计稿

在源码仓库根目录运行以下命令。仓库开发依赖与插件运行目录相互独立。

```sh
npm ci
npm run demo
```

双击 `examples/sound-isle/dist/index.html` 打开「声屿」。在「发现音乐」点击「潮汐来信」，向下滚动专辑曲目，从底部播放器进入播放页。试试切歌、收藏，再返回检查列表位置。播放进度使用本地模拟数据，无实际音频。

也可以试用[山行铁路](examples/ridge-line)，体验同一份 HTML 的手机与桌面布局、按钮变体和订票流程。

```sh
npm run meldiko -- preview examples/ridge-line --page booking --open
```

换个乘车人数，点击「确认预约」，模拟断网后重试，查看电子票和手机票面。侧栏可以直接切换页面状态，选择「对照」同时看两种宽度，或用「重置演示」清除模拟数据。具体用法见[组件、流程与多尺寸预览](docs/Agent接入.md#组件流程与多尺寸预览)。

在 HTML 画板详情点击「定位元素」，选中控件，再点「复制位置」。把复制的内容和修改要求一起发给 Agent，例如「只把这一页的按钮换成深色」。按住 Alt（Mac 的 Option）可选择按钮里的子元素，Esc 取消。图片画板沿用原有热区交互。

再次预览或导出时会校验整个项目，只重拍变化或缺失的自动缩略图。时间、随机数据等动态内容需要更新时可加 `--refresh` 强制重拍。生成缩略图需要本机的 Chrome 或 Playwright Chromium。缺少浏览器时运行 `npx playwright install chromium`。交付时复制整个 `dist/` 即可，接收方只需浏览器，可以断网打开。生成目录不提交到 Git。

## 让 Agent 开始设计

[Meldiko Skill](skills/meldiko/SKILL.md) 定义生成、修改和验收流程。Agent 可以直接调用 CLI，也可以通过本地 MCP 服务操作同一个项目。参见[Agent 接入与命令示例](docs/Agent接入.md)。

完成 `npm ci` 后，可在仓库根目录创建自己的项目。下面的命令会创建一张首页、新增一张路线画板，并返回首页预览链接。

```sh
npm run --silent meldiko -- init ./walk --name 旅行手记
npm run --silent meldiko -- page add ./walk --id route --name 步行路线
npm run --silent meldiko -- preview ./walk --page home
```

在已有项目中，使用 `inspect --limit 5` 查看前五张画板，或用 `--page discover --selector h1` 仅读标题。小改动可以只传[局部补丁](docs/Agent接入.md#小改动只传差异)，相似页面可以直接克隆。只改发现页时编辑[画板源码](examples/sound-isle/pages/listen/discover.html)，全局换色时编辑[主题](examples/sound-isle/tokens/theme.css)。也可用 `page update` 同时提交 HTML 和交互。校验后截图检查布局，再导出完整目录。

```sh
npm run --silent meldiko -- inspect examples/sound-isle --page discover --role button --text 潮汐来信 --json
npm run meldiko -- validate examples/sound-isle
npm run meldiko -- screenshot examples/sound-isle --page discover
npm run meldiko -- export examples/sound-isle
npm run check
```

截图默认写入项目的 `screenshots/`。导出会替换之前生成的 `dist/`，所有设计变更都应保存在源文件中。`npm run check` 执行类型检查、CLI 和 MCP 集成测试、浏览器回归及可选的本地样例检查。

## 开发进度

通用 Viewer 已支持 HTML 与图片画板混排、共享组件、主题、导航搜索、跨页传值、滚动恢复、动效和离线导出。CLI 和 MCP 共用 9 个操作。Skill、MCP 服务和本地运行环境通过同一个插件安装。

- [Agent 生成 HTML 设计稿的文件规范](docs/HTML设计稿规范.md) 定义项目目录、画板源码、共享样式、交互绑定和交付检查，附两张画板的完整示例。
- [系统设计](docs/系统设计.md) 说明用户、Agent、Viewer、Skill 和 MCP 的职责，以及从图片画板逐步迁移到 HTML 的计划。

## 长期规划

Meldiko 未来希望让 Agent 围绕同一个产品项目持续创作。用户可以在浏览器里对照产品需求文档和设计稿，再调用视频 Skill，复用已确认的界面、动效和品牌素材生成宣传视频。这些能力列入[长期规划](docs/系统设计.md#9-长期规划)，不影响第一版设计稿的文件结构和交付范围。
