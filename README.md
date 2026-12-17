<img src="skills/meldiko/assets/meldiko.svg" width="84" height="84" alt="Meldiko" />

# Meldiko

**Meldiko 是面向 AI Agent 的本地 UI 设计工具。** 用户用自然语言提出需求，在浏览器里查看设计稿、试用交互并给出反馈。Agent 负责生成和修改 HTML、CSS、组件与交互清单。

例如，用户提出“把记账按钮改成紫色”。Agent 先确认修改范围，再修改单页样式或共享组件，检查受影响的画板，交付更新后的浏览入口。用户无需安装设计软件、操作图层或编辑代码。

## 一条命令安装 Agent 插件

准备好 Node.js 22.18 或更高版本、npm 和一个 Agent 客户端。拿到 `meldiko-0.1.0.tgz` 后，在安装包所在目录运行以下命令。

```sh
npx -y file:./meldiko-0.1.0.tgz install
```

已有源码时，在仓库根目录直接运行 `npm run setup` 即可，macOS 也可双击 [install.command](install.command)。给其他人分发时，用 `npm run pack:plugin` 生成 `dist/meldiko-0.1.0.tgz`，只需发送这一个文件。

安装器按 Codex、Claude Code、Gemini CLI 的顺序选择首个检测到的客户端，未检测到时默认 Codex。可在安装命令末尾加 `--client claude` 或 `--client all` 指定目标。它会将 Skill、MCP、CLI、Viewer 和运行依赖一起装到 `~/.meldiko`，检查截图浏览器，必要时下载 Chromium。首次安装通常需要联网。配置完成后可移走安装包和源码仓库。

重启客户端，在自己的项目目录里试试这句话。

> 用 Meldiko 根据当前项目的路由、页面和主题做一份首页到详情页的可交互设计稿。校验后直接打开首页预览，并把预览链接发给我。

Agent 读取项目上下文，默认将设计源码保存在 `~/Meldiko/<设计项目>/`。你可以继续在对话里修改，或双击 `dist/index.html` 离线查看。自定义工作区、升级和移除方式见[Agent 接入](docs/Agent接入.md)。

## 体验 HTML 设计稿

在源码仓库根目录运行以下命令。仓库开发依赖与插件运行目录相互独立。

```sh
npm ci
npm run demo
```

双击 `examples/sound-isle/dist/index.html` 打开「声屿」。在「发现音乐」点击「潮汐来信」，向下滚动专辑曲目，从底部播放器进入播放页。试试切歌、收藏，再返回检查列表位置。播放进度使用本地模拟数据，无实际音频。

生成缩略图需要本机的 Chrome 或 Playwright Chromium。缺少浏览器时运行 `npx playwright install chromium`。交付时复制整个 `dist/` 即可，接收方只需浏览器，可以断网打开。生成目录不提交到 Git。

## 让 Agent 开始设计

[Meldiko Skill](skills/meldiko/SKILL.md) 定义生成、修改和验收流程。Agent 可以直接调用 CLI，也可以通过本地 MCP 服务操作同一个项目。参见[Agent 接入与命令示例](docs/Agent接入.md)。

完成 `npm ci` 后，可在仓库根目录创建自己的项目。下面的命令会创建一张首页、新增一张路线画板，并返回首页预览链接。

```sh
npm run --silent meldiko -- init ./walk --name 旅行手记
npm run --silent meldiko -- page add ./walk --id route --name 步行路线
npm run --silent meldiko -- preview ./walk --page home
```

在已有项目中，使用 `inspect --compact` 查看画板简表，或用 `--page discover --selector h1` 仅读标题。小改动可以只传[局部补丁](docs/Agent接入.md#小改动只传差异)，相似页面可以直接克隆。只改发现页时编辑[画板源码](examples/sound-isle/pages/listen/discover.html)，全局换色时编辑[主题](examples/sound-isle/tokens/theme.css)。也可用 `page update` 同时提交 HTML 和交互。校验后截图检查布局，再导出完整目录。

```sh
npm run --silent meldiko -- inspect examples/sound-isle --json
npm run meldiko -- validate examples/sound-isle
npm run meldiko -- screenshot examples/sound-isle --page discover
npm run meldiko -- export examples/sound-isle
npm run check
```

截图默认写入项目的 `screenshots/`。导出会替换之前生成的 `dist/`，所有设计变更都应保存在源文件中。`npm run check` 执行类型检查、CLI 和 MCP 集成测试、浏览器回归及钱迹资源检查。

## 钱迹混合画板

钱迹有 4 张 HTML 画板、116 张图片画板和 46 款动效。在仓库根目录执行 `npm run meldiko -- export examples/qianji`，双击 `examples/qianji/dist/index.html`，打开「记账 · 全部账单」。

- **记一笔**　输入金额，选择分类和日期，点击保存。成功页显示本次输入，点击插画可重播。数据仅用于演示，返回账本后显示原始示例。
- **每日支出**　点击账单页右上角的饼图。滚动至商户排行，选择京东，再从明细返回，查看列表是否停在原位。
- **原稿对照**　[钱迹原版总览](examples/qianji/index.html#all)保留 120 张 WebP 和预算试算等专用交互。详见[钱迹样例维护说明](examples/qianji/README.md)。

## 开发进度

通用 Viewer 已支持 HTML 与图片画板混排、共享组件、主题、导航搜索、跨页传值、滚动恢复、动效和离线导出。CLI 和 MCP 共用 9 个操作。Skill、MCP 服务和本地运行环境通过同一个插件安装。

- [Agent 生成 HTML 设计稿的文件规范](docs/HTML设计稿规范.md) 定义项目目录、画板源码、共享样式、交互绑定和交付检查，附两张画板的完整示例。
- [系统设计](docs/系统设计.md) 说明用户、Agent、Viewer、Skill 和 MCP 的职责，以及从图片画板逐步迁移到 HTML 的计划。

## 长期规划

Meldiko 未来希望让 Agent 围绕同一个产品项目持续创作。用户可以在浏览器里对照产品需求文档和设计稿，再调用视频 Skill，复用已确认的界面、动效和品牌素材生成宣传视频。这些能力列入[长期规划](docs/系统设计.md#9-长期规划)，不影响第一版设计稿的文件结构和交付范围。
