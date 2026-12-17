# Meldiko

**Meldiko 是面向 AI Agent 的本地 UI 设计工具。** 用户用自然语言提出需求，在浏览器里查看设计稿、试用交互并给出反馈。Agent 负责生成和修改 HTML、CSS、组件与交互清单。

例如，用户提出“把记账按钮改成紫色”。Agent 先确认修改范围，再修改单页样式或共享组件，检查受影响的画板，交付更新后的浏览入口。用户无需安装设计软件、操作图层或编辑代码。

## 安装 MCP 和 Skill

准备好 Node.js 22.18 或更高版本和 npm。在仓库根目录运行安装向导，macOS 也可以双击 [install.command](install.command)。

```sh
npm run setup
```

选择 Codex、Claude Code 或 Gemini CLI，可多选。默认同时安装 MCP 和 Skill，将设计工作区设为 `~/Meldiko`。确认后，向导会补齐仓库依赖、检查截图浏览器、验证 MCP 工具并写入用户配置。只想先看安装计划，可以运行 `npm run setup -- --dry-run --client all`。

安装后保留仓库目录，重启客户端，试着说「用 Meldiko 在 walk 项目里做一个旅行手记首页，给我可点击的预览」。安装位置、单独安装和移除步骤见[Agent 接入](docs/Agent接入.md)。

## 体验 HTML 设计稿

只体验样例时可以跳过安装向导。在仓库根目录运行以下命令，已通过向导安装依赖时可跳过 `npm ci`。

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

在已有项目中，先用 `inspect` 查看画板依赖。只改发现页时编辑[画板源码](examples/sound-isle/pages/listen/discover.html)，全局换色时编辑[主题](examples/sound-isle/tokens/theme.css)。也可用 `page update` 同时提交 HTML 和交互。校验后截图检查布局，再导出完整目录。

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

通用 Viewer 已支持 HTML 与图片画板混排、共享组件、主题、导航搜索、跨页传值、滚动恢复、动效和离线导出。CLI 和 MCP 共用 8 个操作。Skill 和 MCP 服务随仓库源码提供。

- [Agent 生成 HTML 设计稿的文件规范](docs/HTML设计稿规范.md) 定义项目目录、画板源码、共享样式、交互绑定和交付检查，附两张画板的完整示例。
- [系统设计](docs/系统设计.md) 说明用户、Agent、Viewer、Skill 和 MCP 的职责，以及从图片画板逐步迁移到 HTML 的计划。

## 长期规划

Meldiko 未来希望让 Agent 围绕同一个产品项目持续创作。用户可以在浏览器里对照产品需求文档和设计稿，再调用视频 Skill，复用已确认的界面、动效和品牌素材生成宣传视频。这些能力列入[长期规划](docs/系统设计.md#9-长期规划)，不影响第一版设计稿的文件结构和交付范围。
