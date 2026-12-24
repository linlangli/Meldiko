# 在本地接入 Meldiko

用户通过浏览器查看设计。Agent 可以直接改工作区里的源文件，也可以通过 CLI 或 MCP 新建项目、增改画板、检查与交付。两种接口使用相同的项目格式和校验逻辑。

## 安装 Meldiko Agent 插件

准备 Node.js 22.18 或更高版本、npm 和一个支持的客户端。将安装包放在任意目录，在该目录执行一次命令。

```sh
npx -y file:./meldiko-0.1.0.tgz install
```

默认按 Codex、Claude Code、Gemini CLI 的顺序选择首个检测到的客户端，未检测到时使用 Codex。以下命令分别展示只查看计划和指定多个客户端的用法。

```sh
npx -y file:./meldiko-0.1.0.tgz install --client all --dry-run
npx -y file:./meldiko-0.1.0.tgz install --client codex,claude --root "$HOME/设计项目"
```

`--client` 接受 `codex`、`claude`、`gemini`、用逗号分隔的组合或 `all`。`--dry-run` 只显示路径和计划，不修改客户端和插件目录。安装时默认显示四步进度，用户目录简写为 `~`。加上 `--verbose` 或 `-v` 可查看完整路径、备份文件名和详细安装日志。

首次安装会按锁文件安装生产依赖，并实际截图验证已有 Playwright Chromium 或 Chrome。截图失败时自动下载 Chromium 并重试。请确保 npm 和浏览器下载源可访问。安装器验证 Skill 并启动临时 MCP 进程检查 9 个工具，成功后才启用插件和写入配置。

### 让 Agent 根据业务项目生成设计稿

1. 重启所选客户端，在业务项目里开启会话，允许 Agent 阅读相关源码和文档。
2. 试着说「用 Meldiko 根据当前项目的需求、路由和主题，设计首页和详情页，给我可点击的预览并直接打开首页」。
3. Agent 将可编辑的设计保存在业务项目根目录的 `meldiko/`，校验和截图后通过 `preview_open` 生成离线 Viewer。指定 `open: true` 会调用系统浏览器。若客户端限制文件链接或无法启动浏览器，双击返回的 `entry` 文件即可。
4. 继续对话修改设计。交付时复制整个 `meldiko/dist/`，接收方只需要浏览器。请保留 `dist/` 之外的设计源码以便后续修改。

### 设计稿位置

默认每个业务项目维护一套设计，首次创建时生成 `meldiko/project.json`，预览入口为 `meldiko/dist/index.html`。安装时不创建业务目录。设计稿源码和资源随项目一起提交，插件在初始化和导出时仅向设计目录的 `.gitignore` 添加 `/dist/`，保留业务项目根目录的规则。已跟踪预览文件的项目可执行 `git rm -r --cached -- meldiko/dist`，保留本地文件并停止跟踪。拉取后用 `preview_open` 重新生成预览。若旧版曾添加 `/meldiko/`，请移除该规则后再用 `git add meldiko/` 暂存设计稿。可用 `git ls-files -- meldiko/` 检查。

MCP 优先使用客户端提供的工作区根目录，多工作区请传对应的绝对设计路径。没有该能力时，MCP 从服务启动目录、CLI 从调用目录向上寻找 Git 根目录，找不到时使用已存在的设计目录、常见项目清单或当前目录。客户端未在业务项目中启动服务时，可从业务项目里运行 CLI。需要多套独立设计时，MCP 可传 `directory: "walk"` 保存到 `meldiko/walk/`。

更新插件不会搬移旧文件。要继续使用原集中式工作区，安装时传 `--root "$HOME/Meldiko"` 或原自定义位置。该参数直接指定工作区，不追加 `meldiko/`。

### 从源码安装和制作分发包

在仓库根目录运行 `npm run setup`，或在 macOS 双击 [install.command](../install.command)。无需预装仓库依赖。传参示例为 `npm run setup -- --client all --dry-run`。旧向导用户可在原仓库中运行相同的安装命令迁移原有链接和配置，使用过自定义工作区时带上原来的 `--root`。

从 GitHub 克隆的仓库每次安装都会检查 `origin` 指向的官方仓库 `linlangli/Meldiko`。在 `main` 分支上有新提交时，安装器只做快进更新，再用原来的参数启动新版安装器。已是最新提交时直接使用当前目录的源码，包括本地修改。`--dry-run` 和 `--help` 不联网、不更新。

需要快进但工作区有改动、本地提交领先或分叉、分支或远程不匹配、拉取失败时，自动更新会停止，原插件仍可使用。处理提示后可重新运行。开发调试或只想安装本地版本时，可运行 `./install.command --no-update` 或 `npm run setup -- --no-update`。跳过 Git 更新后，安装依赖和截图浏览器仍可能需要联网。

维护者运行 `npm run pack:plugin` 即可生成 `dist/meldiko-0.1.0.tgz`，版本号来自 `packages/mcp/package.json`。安装包包含插件入口、运行源码、依赖锁文件、Viewer 静态资源、Skill 和设计规范。安装后无需保留安装包、npx 缓存或仓库。该包可直接分发，使用以上命令无需发布到 npm。

### 安装位置和维护

| 客户端 | 用户级 MCP 配置 | Skill 目录链接 |
| --- | --- | --- |
| Codex | [`~/.codex/config.toml`](https://developers.openai.com/codex/mcp/) | [`~/.agents/skills/meldiko`](https://developers.openai.com/codex/skills/) |
| Claude Code | [`~/.claude.json`](https://code.claude.com/docs/en/mcp) | [`~/.claude/skills/meldiko`](https://code.claude.com/docs/en/skills) |
| Gemini CLI | [`~/.gemini/settings.json`](https://geminicli.com/docs/tools/mcp-server/) | [`~/.agents/skills/meldiko`](https://geminicli.com/docs/cli/skills/) |

安装器遵循当前终端的 `CODEX_HOME`、`CLAUDE_CONFIG_DIR` 和 `GEMINI_CLI_HOME`，以计划里打印的路径为准。`CODEX_HOME` 仅改变 Codex 的 MCP 配置位置。默认情况下 Codex 和 Gemini CLI 共享一份 Skill，给其中一个安装后另一个也能发现。MCP 仅写入所选客户端。

- **更新**　Git 仓库直接重跑安装脚本即可。独立安装包和不含 `.git` 的源码压缩包按包内版本安装，更新时需要换用新包。指定原来的客户端和工作区。配置中记录 Node 的绝对路径，更换 Node 后也需重跑。所有客户端共用 `~/.meldiko/current` 指向的运行版本。已有会话还可能使用旧版本，退出后可清理 `~/.meldiko/releases/` 里未被 `current` 指向的旧目录。
- **备份与冲突**　修改配置前在旁边保存 `*.meldiko-*.bak`，备份可能含私密设置，请仅留在本机。遇到其他同名服务或 Skill 会停止。写入失败时会尝试恢复链接和配置，浏览器缓存和新建工作区会保留。
- **移除**　在客户端移除 `meldiko` 服务，或删除对应的 `[mcp_servers.meldiko]` 表、`mcpServers.meldiko` 条目。确认没有客户端再使用后，移除表中的 Skill 链接和 `~/.meldiko` 插件目录。保留业务项目中的 `meldiko/` 和已有的设计工作区。

### 运行方式

MCP 由客户端按需以标准输入输出（stdio）启动，不监听网络端口。工作区可包含多个设计，`directory` 指向其中的一个。工作区外路径和穿过符号链接的子目录会被拒绝。导出和截图会执行画板脚本，请只处理可信项目。

插件自带 CLI，例如 `node "$HOME/.meldiko/current/packages/cli/meldiko.mjs" inspect --compact --json`。下文的 `npm run` 开发示例需在源码仓库根目录运行，先执行一次 `npm ci`。

## 接口对照

所有操作都接受项目目录。CLI 将目录放在命令后，MCP 用 `directory` 字段，省略时默认使用项目根目录下的 `meldiko/`，显式 CLI 路径仍相对调用目录解析。CLI 参数使用连字符，MCP 使用驼峰命名，例如 `--section-name` 对应 `sectionName`。

| CLI | MCP 工具 | 输入与结果 |
| --- | --- | --- |
| `init` | `project_init` | `id`、`name` 为项目信息。可指定 `width`、`height`、`page`、`pageName` 和首屏 `html`。默认 390 × 844，首屏 ID 为 `home`。 |
| `inspect` | `project_inspect` | 用 `query` 搜画板、`limit` 查简表，或用 `text`、`role`、`target` 搜元素。单独指定 `page` 时只列出目标画板，HTML 页另含 `boards[0].source`。用 `system:true` 查设计变量和组件。 |
| `page add` | `page_add` | 必填画板 `id`。可传 `name`、`note`、`html` 和 `flow`。传 `clone` 复用同目录源画板，否则未传 HTML 时生成起始页。 |
| `page update` | `page_update` | 必填已有 HTML 画板 `id`。支持增量 `patches`，也可修改 `name`、`note`、`html` 或 `flow`。名称是总览标题，正文和页面标题写在 HTML 里。 |
| `shared` | `shared_update` | 新建组件、局部修改共享片段或调整主题变量，返回受影响的画板 ID。 |
| `validate` | `project_validate` | 检查清单、归属、引用、交互和组件，返回数量、`warnings` 与样式检查 `audit`。可选 `visual:true` 渲染可信项目。 |
| `preview` | `preview_open` | 重新导出并返回 `entry` 和 `url`。可选 `page` 或 `section`（分类或分组 ID）。`--open` 或 `open: true` 会在服务所在机器请求打开浏览器。启动失败时保留链接和入口，返回 `opened: false` 和提示。 |
| `screenshot` | `screenshot_capture` | 必填 `page`。按当前源码渲染首屏，支持 `width`、`height` 和 `scale`（1 至 3）。返回文件位置和实际像素尺寸，MCP 另附 PNG 内容。 |
| `export` | `project_export` | 生成可独立移动的 `dist/` 并返回 `entry`。重新导出会整体替换已生成目录。 |

- 初始化时默认分类为 `main`，分组为 `primary`。`init` 和 `page add` 都支持 `section`、`group`、`sectionName` 和 `groupName`。新增画板时可指定已有分组，或为新分类与分组指定 ID 及名称。省略位置时加入首个分类下的首个分组。
- `page` 在读取、预览、截图时接受稳定 ID 或字符串形式的旧编号。HTML 按指定视口重新布局，图片画板按指定尺寸显示。长图截取首屏并保留底栏。截图默认更新 `screenshots/<画板ID>.png`。`output` 可指定项目内新文件，例如 `review/home.png`，已有自定义文件不覆盖。
- `html` 是完整文档，`flow` 是一张画板的交互对象。MCP 直接传字符串和对象。CLI 接受内联内容、本地文件路径，或用 `-` 读取标准输入。`flow` 中传入的数组整体替换，省略的字段保留。更改动作时同时提交 HTML 和交互。
- 项目写入先校验候选版本，失败时保留已有设计。CLI 失败退出码为 1，操作错误通过 `ok: false` 与 `error` 说明。MCP 操作失败会标记 `isError`。项目文件与截图的写入范围限定在设计项目内。
- 共享组件、样式、素材与脚本可用 Agent 的工作区文件工具修改。MCP 提供面向画板的操作，未开放任意文件读写。

## 按任务设计与检查

新功能沿用原来的 9 个 MCP 工具。下列命令在源码仓库执行。插件安装后，可从 Skill 真实路径向上三级找到插件根目录，以绝对路径调用 `packages/cli/meldiko.mjs`。

```sh
node packages/cli/meldiko.mjs inspect --guide '预约 断网 短屏' --examples --directions 2 --json
node packages/cli/meldiko.mjs inspect examples/ridge-line --memory --compact --json
node packages/cli/meldiko.mjs inspect examples/ridge-line --page booking --guide '订票 断网重试 手机' --style --compact --json
node packages/cli/meldiko.mjs validate examples/ridge-line --page booking --state offline --width 360 --height 640 --review --json
node packages/cli/meldiko.mjs preview examples/ridge-line --page pass --compare compact --width 390 --height 844
node packages/cli/meldiko.mjs evaluate --json
```

| 用途 | MCP 参数和结果 |
| --- | --- |
| 规划 | `project_inspect` 的 `guide` 支持中英文关键词，初始化前可用。按需指定 `mode` 为 operate、read、experience 或 persuade。默认最多 3 条规则，limit 上限为 5 条。加 `examples:true` 查看正反例，加 `directions:2` 或 3 查看构图方案。 |
| 项目依据 | `guide` 加 `compact:true` 取 `brief` 的信息顺序、产品细节、窄屏取舍和检查方法。指定 `page` 默认紧凑，`reuse` 附项目主题和该画板的组件、素材、状态、动作样例。加 `style:true` 按需补参考色板和字号。已有 `PRODUCT.md` 或 `DESIGN.md` 时仍带简短记忆。完整样稿参数用 `compact:false`。 |
| 记忆 | `project_inspect` 用 `memory:true` 读版本。用 `shared_update` 传 `memory` 对象，可分别指定 product、design 或 preferences。已有文档时在外层传 `revision`。参见[项目记忆](../skills/meldiko/references/memory.md)与[偏好](../skills/meldiko/references/alternatives.md)。 |
| 评审 | `project_validate` 指定 HTML 画板并传 `review:true`，含视觉检查。可选 `primary` 指定首屏关键动作。省略时用该状态的 retry 或可见的 data-meldiko-primary。检查结果位于 `audit.metrics` 与 `audit.issues`，普通检查仍允许长页滚动。 |
| 局部打磨 | `page_update` 在 patches 同级加 `polish:{"state":"offline","width":360,"height":640}`，可加 primary。以相同条件试渲染修改前后，提示减少且未发现新增问题或控件减少才写入。看 `applied` 判断是否应用。仍需验证相邻状态与任务。 |
| 多版预览 | `preview_open` 同时传 page 和 compare 两个不同 HTML 画板 ID。默认同尺寸，右侧只读。预览也可选择对照画板或对照同一画板的不同设备。 |

跨目录[评测](../skills/meldiko/references/benchmark.md)只在本地 CLI 执行。用 `evaluate runs.json --report review.html --json` 检查已有设计稿。不会启动外部模型。样式建议、可测问题、人工偏好和消耗分开统计。

## 视觉方向、素材和截图

以下命令均在源码仓库执行，支持 `--json`。

```sh
node packages/cli/meldiko.mjs inspect --guide "摄影作品集" --style
node packages/cli/meldiko.mjs inspect --guide "记账 手机 瑞士网格" --compact --style --json
node packages/cli/meldiko.mjs inspect examples/ridge-line --asset valley.svg
node packages/cli/meldiko.mjs validate examples/ridge-line --page booking --state offline --width 360 --height 640 --aesthetic
```

- `project_inspect` 用 guide 和 `style:true` 取单个样稿的构图、配色、字体和本地参考链接。可在建稿前使用。指定视觉风格时保留业务场景的规划，返回该风格的 transfer 与 avoid。场景与风格 ID 见[视觉方向](../skills/meldiko/references/art-direction.md)。
- `project_inspect` 单独传 `asset`，输入设计目录内相对路径。支持不超过 12 MB 的 PNG、JPEG、WebP、SVG、AVIF。通过离线浏览器解码，提取最多 5 个代表色，并按九宫格寻找可试排文字的区域。放字结果为 null 时需自行选位。请在实际裁切后复核。
- `project_validate` 指定 HTML 画板并传 `aesthetic:true`。包含 review，无需重复调用。截图取色和首屏审稿建议位于 `audit.aesthetic`，独立于原有问题统计与 polish 写入条件。复杂背景仅抽样部分可见文字行，跳过部分特殊混合、阴影或透明效果。动态画面和局部纹理可能影响结果。
- 以上三种 MCP 请求均可加 `thumbnail:true` 按需附一张小图，图像仅在 MCP 的图片内容中返回。CLI 输出仍为文字和结构化数据。以上操作均不写入设计文件。

### 分析界面参考图

```sh
# 只分析用户提供的文件，目录无需初始化
node packages/cli/meldiko.mjs inspect "/path/to/images" --reference "screen.png" --json
# 截图已在设计目录中时，可同时取指定画板的复用线索
node packages/cli/meldiko.mjs inspect meldiko --reference refs/screen.png --page home --guide "账单 手机" --json
```

MCP 用 `project_inspect` 传 `{"reference":"refs/screen.png","page":"home","guide":"账单 手机"}`。仅 reference 必填，图片相对设计工作区。文件格式和大小同 asset。默认只返回测量、候选色与试排建议，结合项目时会尝试匹配接近的主题色。加 thumbnail:true 附参考图的缩略图，即使同时指定 style 也只附一张。图片不会被导入或加入设计稿，工作区里已有文件的 Git 跟踪状态保持不变。命令与离线页共用同一套分析逻辑。

`reference` 字段中的边距、重复空隙和字形高度按原图像素估计，横向位置按图宽百分比表示。查看 [字段说明与适用边界](../skills/meldiko/references/reference-image.md)。用于验收的 `project_validate.reference` 仍要求同尺寸 PNG，做像素差异对照。

### 局部试排

```sh
node packages/cli/meldiko.mjs validate examples/ridge-line --page booking --state offline --width 360 --height 640 \
  --trial '[{"selector":".landscape","style":{"height":"clamp(108px, 100svh - 510px, 55vw)"}}]' --json
```

MCP 用 `project_validate` 的 `trial` 传同样的补丁数组，语法与 page_update 的 patches 相同。仅对可信 HTML 使用。必须给 page，可传 state、primary、width、height 和源码 revision。一次比较一个视口和状态，不接受分页、journeys、crossPage 或 PNG 对照图。无需另开 aesthetic。CLI 也可从 JSON 文件或标准输入读取补丁。

- 结果中的 `trial.before` 和 `trial.after` 分别列出首屏控件、主操作位置、字号、代表色、细节密集区域（若有）、检查提示总数与前 3 条明细，以及独立的审美建议。控件减少或主操作消失时另有 warning。MCP 可加 `thumbnail:true`，按原稿、试稿顺序接收两张图。
- 试排不写文件，不会自动选稿。决定采用时再用返回的原稿 revision 和同一组 patches 调 page_update。revision 只保护画板源码，若共享资源有变动请复查。可测量的修复继续使用 polish 验证默认视口与初始状态。参考[审稿流程](../skills/meldiko/references/critique.md)。

## 从已有 HTML 导入

在业务项目根目录运行插件自带的 CLI。读取站点源文件的 `import` 仅在本地 CLI 提供，MCP 仍只访问设计目录。假设站点根目录为 `web/`，可按下面的命令补建两页。

```sh
node "$HOME/.meldiko/current/packages/cli/meldiko.mjs" import ./meldiko --root web --from index.html --id home --name 首页 --width 1440 --height 900
node "$HOME/.meldiko/current/packages/cli/meldiko.mjs" import ./meldiko --root web --from shop/detail.html --id detail --name 详情
node "$HOME/.meldiko/current/packages/cli/meldiko.mjs" preview ./meldiko --page home --open
```

`--from` 为相对 `--root` 的 HTML 路径，默认根目录为当前工作目录。静态构建产物可直接将站点根设为构建目录。首次导入创建项目，未指定尺寸时为 390 × 844。后续导入沿用项目视口，支持用 `--section` 和 `--group` 分组。重复 ID 不会覆盖已有设计。

导入器保留可编辑的 HTML，按需复制本地样式及其依赖、图片、字体与媒体到 `assets/imported/`。同路径同内容的文件会复用。它会移除脚本和内联事件，清除表单提交地址与常见输入值，将跨页链接改为占位链接。导入前检查敏感数据和资源许可，导入后按原路由补交互。无静态内容的框架入口需要先取得渲染结果，详见[补稿流程](../skills/meldiko/references/from-existing.md)。

## 对照和同步业务源码

`import` 会同步生成 `sync/<画板ID>.json`，随设计源码提交。只有本地 CLI 读取指定的业务根目录。以下命令均为只读预检，查看 `revision`、差异和影响范围。具体应用命令及冲突处理见[同步说明](../skills/meldiko/references/sync.md)。

```sh
cli="$HOME/.meldiko/current/packages/cli/meldiko.mjs"
node "$cli" sync ./meldiko --root web --from index.html --id home --json
node "$cli" sync ./meldiko --root web --from index.html --id home --selector '#heading' --json
node "$cli" sync ./meldiko --root web --from theme.css --token=--accent --json
```

## 设计规范和视觉验收

在业务项目根目录使用已安装的 CLI。后两条命令按需替换截图范围和本地对照图。

```sh
cli="$HOME/.meldiko/current/packages/cli/meldiko.mjs"
node "$cli" inspect --system --query 色彩 --limit 5 --json
node "$cli" validate --visual --page home --width 360 --height 800 --json
node "$cli" screenshot --page home --width 360 --height 800 --clip '{"x":12,"y":40,"width":320,"height":96}'
node "$cli" validate --visual --page home --reference review/home.png --json
```

- `project_inspect` 的 `system:true` 返回 `tokens`、`components` 两个计数及 `items`。按变量名、类别、值或组件 ID 查询，默认每次 12 条。扫描实际引用的主题、CSS 和内嵌样式中的顶层 `:root`，列出引用过的 HTML 组件及代表页。超长值和资源 URL 不进入展示清单。
- `project_validate` 默认不执行脚本，按文件检查缺失变量和可复用的主题值。传 `visual:true` 可离线检查所有 HTML 画板。用 `page` 限定样式与视觉检查，结构校验仍覆盖全项目。传 `width`、`height` 仅改变本次真实布局视口，不保存设计改动。
- 跨页对照随全项目 `visual:true`、预览和导出自动运行。指定 `crossPage:true` 或 CLI `validate --cross-page` 可以只看跨页差异，省略单页参数。按相同视口和变体分组，对比共享组件、h1、标有 data-meldiko-primary 的主操作、同类或同 ID 的表单控件的实际文字色、底色、字体、边框、圆角和间距。显式分组用 `data-meldiko-style`。隐藏、禁用或同页内样式不唯一的组不参与比较。参见[验收方法](../skills/meldiko/references/design-review.md)。
- `preview_open` 和 `project_export` 自动执行视觉检查，含手工封面的 HTML 画板。复用缓存时会带上检查结果。总览的「设计规范」面板展示完整结果。API 的 `audit` 默认只给 5 条，`project_validate` 支持 `limit` 和 `offset` 翻页。首次渲染或 `refresh:true` 会运行画板脚本，仅对可信项目使用。
- `audit.checked` 和 `skipped` 分别统计已检查的 HTML 和跳过的图片画板。`visual`、`consistency` 是视觉提示和样式建议数。用 `issues` 中的文件、行号、组件或选择器定位。可将其中的 `clip` 原样传给 `screenshot_capture`，沿用检查的视口，以 CSS 像素裁剪。默认保存为 `screenshots/<id>.clip.png`，保留整页截图。
- `reference` 仅用于指定单张 HTML 画板的视觉校验。使用设计目录内与视口同尺寸的脱敏 PNG。RGB 任一通道相差超过 16 时计入差异，返回 `audit.comparison` 的像素数、百分比与差异包围框。仅在本机内存对比，命令不复制原图到预览。真实数据、字体和时间变化也会引起差异。

成功返回的 `ok` 表示命令完成。文字裁切、遮挡、对比度等提示需要复核，检查范围和例外标记见[设计稿规范](HTML设计稿规范.md#视觉检查范围)。

## 组件、流程与多尺寸预览

在源码仓库用 [山行铁路](../examples/ridge-line) 试用。组件参数、状态和跨页传值见 [HTML 设计稿规范](HTML设计稿规范.md#页面状态)。

```sh
npm run meldiko -- inspect examples/ridge-line --system --query button --json
npm run meldiko -- validate examples/ridge-line --journeys --page booking
npm run meldiko -- preview examples/ridge-line --page booking --state offline --width 390 --height 844
npm run meldiko -- validate examples/ridge-line --visual --page booking --state offline --width 390 --height 844
npm run meldiko -- screenshot examples/ridge-line --page booking --state booked
```

- `project_init` 可传首屏 `flow`。用 `project_validate` 传 `journeys:true`，从指定 page 或首张画板的初始状态检查。返回 `journeys` 的可达数及分页提示，包含 unreachable、no-exit 和 missing-retry。按声明的触发器和图片热区推演，back 采用回退目标。相关画板、评审翻页和手动状态切换不计入业务入口。需人工核对有意设置的终点、脚本逻辑和真实返回路径。
- `preview_open`、`screenshot_capture` 和 `project_validate` 的视觉检查可给 HTML 画板传 page、state、width、height。预览链接定位到指定状态和尺寸，自动缩略图和导出检查仍按各页设计尺寸与初始状态生成。截图和独立视觉检查从示例数据开始。
- `page_add`、`page_update` 可传 `viewport:{"width":390,"height":844}` 与 `layoutGroup:"ticket"`，CLI 用 `--viewport '{"width":390,"height":844}' --layout-group ticket`。克隆默认继承，传 null 清除。
- 设备菜单改变实际 CSS 布局宽高。「100%」按原始像素显示，「适应」将画板缩放到可用区域。「对照」在第二个只读视口显示同一页面，跟随主画板的声明状态与普通表单快照。自定义脚本内部状态由各视口独立运行。浏览器不支持全屏时填满当前标签页。

## 增量预览与反馈

`preview` 和 `export` 会验证完整项目并重新发布整个离线目录。自动缩略图按画板渲染内容、视口和截图设置复用，结果 `thumbnails` 中的 `rendered` 和 `reused` 分别是重拍和复用数。缓存随 `dist/` 一起清除，图片和手工封面不计数。更新时钟、随机数据或系统字体等外部状态后，用 `--refresh`（MCP 传 `refresh:true`）重拍全部自动缩略图。`screenshot` 始终重新渲染。

在 HTML 画板详情点击「定位元素」，再点目标和「复制位置」。按钮等控件优先选中整体，按住 Alt 或 Option 可选内部元素，Esc 取消。浏览器限制剪贴板时可手动复制。定位信息只含项目与画板 ID、视口、标签、源选择器、版本及可选的页面状态、组件、实例序号与引用位置，不带输入值和本机路径。脚本动态生成的内容会定位到最近的可定位源码祖先。图片画板不提供 HTML 定位。

- 按名称或 ID 用 `query`，传 `limit`（1 至 100）取一页简表，`next` 作为下次的 `offset`。保留无筛选的详细接口，常规操作建议明确筛选。简表只读清单，单页查询不替代全项目校验。
- 用 `text` 查静态文案，`role` 查常见 HTML 控件或显式角色，`target` 查交互目标画板 ID，可组合并用 `page` 限定范围。结果 `matches` 默认最多 5 条，`total` 为总匹配数。搜索会展开嵌套组件，不执行脚本。
- 定位后用 `selector` 搭配 `component` 或 `page` 读取元素。查询组件元素默认只列 3 个引用页并返回总数和下一页位置，完整列表可用 `component` 加 `compact:true`。实例序号 `instance` 从 1 开始，修改共享组件会作用于所有实例。只改实例时用 `usage.selector` 和 page 查最外层引用，`page_update` 传 `usage.revision` 作为 revision，用 attrs 调整引用的 data-* 参数。
- `page_update`、`shared_update` 的 `patches` 可同时传顶层 `revision`（CLI 为 `--revision`），源码变动后拒绝写入。没有唯一选择器的重复节点会返回带版本的位置选择器，以 `@` 开头。原样使用它，源文件变更后重新搜索。

## 小改动只传差异

以下示例分别展示按需查询和编辑。操作前将 `./walk` 换成自己的设计项目。

```sh
node packages/cli/meldiko.mjs inspect ./walk --query 首页 --limit 5
node packages/cli/meldiko.mjs inspect ./walk --page home --role heading
node packages/cli/meldiko.mjs inspect ./walk --page home --selector h1
node packages/cli/meldiko.mjs page update ./walk --id home --patches '[{"selector":"h1","text":"周末散步","style":{"color":"var(--accent)"}}]'
node packages/cli/meldiko.mjs page add ./walk --id weekend --clone home
node packages/cli/meldiko.mjs shared ./walk --component badge --create '<b>步行</b>'
node packages/cli/meldiko.mjs shared ./walk --component badge --patches '[{"find":"步行","replace":"慢跑"}]'
node packages/cli/meldiko.mjs shared ./walk --theme '{"--accent":"#5544db"}'
```

- MCP 使用同名参数，直接传 JSON 数组或对象。CLI 的 `--patches`、`--create` 和写入时的 `--theme` 也可读文件或标准输入。用 `inspect --theme` 或 `inspect --component badge` 查看共享源码和引用页，加 `--compact` 只看引用范围。用 `inspect --compact --page home` 查看单页依赖和交互。
- 选择器只匹配当前源文件，支持单个标签、`#id`、`.class`、`[data-action=open]`。组件内部元素用组件 ID 定位。查询返回标签、属性和直接文本，各属性值与文本最多 200 个字符，截断时标记 `truncated`。不执行脚本或计算级联样式。
- 每条补丁用 `find` 和 `replace` 精确替换唯一原文，或用 `selector` 和 `text`、`attrs`、`style` 修改纯文本、属性或内联样式。属性和样式使用键值对象，值为 `null` 时删除。可一次提交多条，依次匹配修改后的源码。缺失、歧义或最终校验失败时不写入。不要同时传 `patches` 和 `html`。改交互时同传 `flow`。
- 克隆会保留相对资源引用和原有跳转目标，自动改写 main 的 data-page。新组件用 `<template data-component="badge"></template>` 引用，引用后才随页面校验。主题只修改唯一顶层 `:root` 下的 CSS 自定义变量。

## 从空目录到可交互设计稿

下面的终端示例在仓库根目录创建 `./walk`。两页互相跳转时先添加详情页，再更新入口，这样每次写入的目标都已存在。

```sh
npm run --silent meldiko -- init ./walk --name 旅行手记
npm run --silent meldiko -- page add ./walk --id route --name 步行路线 \
  --flow '{"triggers":[{"element":"back","action":"back","target":"home"}]}' \
  --html '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>步行路线</title></head><body><main data-page="route"><h1>沿河漫步</h1><p>从东桥出发，沿河向西走 2 公里。</p><button data-action="back">返回</button></main></body></html>'
npm run --silent meldiko -- page update ./walk --id home \
  --flow '{"related":["route"],"triggers":[{"element":"open","action":"go","target":"route"}]}' \
  --html '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>旅行手记</title></head><body><main data-page="home"><h1>旅行手记</h1><button data-action="open">查看路线</button></main></body></html>'
npm run --silent meldiko -- validate ./walk --json
npm run --silent meldiko -- screenshot ./walk --page route --scale 2
npm run --silent meldiko -- preview ./walk --page home
```

在预览中点击「查看路线」，再点击「返回」。若使用 MCP 接手这份设计，将服务工作区设为包含 `walk` 的目录。先调用 `project_inspect`，传入 `{"directory":"walk","page":"route"}`，再按需要调用 `page_update`。例如只更新评审说明时可传入以下参数。

```json
{
  "directory": "walk",
  "id": "route",
  "note": "核对起点和步行距离，点击返回检查来路。"
}
```

最后调用 `project_validate` 和 `project_export`，复制整个 `meldiko/dist/` 后断网打开 `index.html`。更完整的版式与交互可参考[声屿](../examples/sound-isle/project.json)。
