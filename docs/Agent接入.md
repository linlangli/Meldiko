# 在本地接入 Meldiko

用户通过浏览器查看设计。Agent 可以直接改工作区里的源文件，也可以通过 CLI 或 MCP 新建项目、增改画板、检查与交付。两种接口使用相同的项目格式和校验逻辑。

## 引导安装

需要 Node.js 22.18 或更高版本和 npm。进入 Meldiko 仓库，运行 `npm run setup` 或 `node scripts/setup.mjs`。macOS 用户也可以双击 [install.command](../install.command)。无需先运行 `npm ci`。

1. 选择已安装的客户端。输入 `1,2` 可同时选择 Codex 和 Claude Code，输入 `all` 可选择全部。直接回车会选第一个检测到的客户端，未检测到时默认选 Codex。
2. 选择 MCP 和 Skill、仅 MCP 或仅 Skill。Skill 提供工作流程，也可独立配合 CLI 使用。MCP 让客户端直接调用下方 8 个工具。
3. 安装 MCP 时选择设计工作区，默认 `~/Meldiko`。建议使用存放设计项目的专用目录，例如 `~/Meldiko/walk` 对应 `directory: "walk"`。缺少的目录会自动创建。
4. 核对安装计划，输入 `n` 取消或回车确认。向导会补齐 npm 依赖、检查本机 Chromium 或 Chrome，必要时下载 Playwright Chromium。安装 MCP 时会先启动临时进程，验证工具列表，再写入客户端配置。
5. 重启所选客户端并新建会话，确认能找到 `meldiko`。试着让 Agent 在 `walk` 中创建一个旅行手记首页，校验后返回预览链接。客户端要求确认工具权限时，按实际使用范围授权。

### 常用命令

```sh
# 只看安装目标和路径
npm run setup -- --client all --dry-run

# 自动安装到指定客户端和工作区
npm run setup -- --client codex,claude --root "$HOME/设计项目" --yes

# 仅安装 Skill，跳过浏览器检查与下载
npm run setup -- --client gemini --only skill --skip-browser --yes

# 仅安装 MCP
npm run setup -- --client codex --only mcp --yes
```

`--yes` 接受指定参数和其余默认值。`--dry-run` 仅显示计划，实际安装时才解析已有配置、检查冲突和验证工具。`--skip-browser` 适合已备好浏览器或稍后再安装的环境。运行 `npm run setup -- --help` 可查看全部选项。

### 安装位置和维护

| 客户端 | 用户级 MCP 配置 | Skill 目录链接 |
| --- | --- | --- |
| Codex | [`~/.codex/config.toml`](https://developers.openai.com/codex/mcp/) | [`~/.agents/skills/meldiko`](https://developers.openai.com/codex/skills/) |
| Claude Code | [`~/.claude.json`](https://code.claude.com/docs/en/mcp) | [`~/.claude/skills/meldiko`](https://code.claude.com/docs/en/skills) |
| Gemini CLI | [`~/.gemini/settings.json`](https://geminicli.com/docs/tools/mcp-server/) | [`~/.agents/skills/meldiko`](https://geminicli.com/docs/cli/skills/) |

向导遵循当前终端的 `CODEX_HOME`、`CLAUDE_CONFIG_DIR` 和 `GEMINI_CLI_HOME`，以计划里打印的路径为准。`CODEX_HOME` 仅改变 Codex 的 MCP 配置位置。默认情况下 Codex 和 Gemini CLI 共享一份 Skill，给其中一个安装后另一个也能发现。MCP 仅写入所选客户端。

- **更新**　Skill 链接到当前仓库，MCP 记录 Node 和服务入口的绝对路径。请保留仓库位置。更换 Node 或设计工作区后，带上新的 `--root` 重新运行。相同配置会跳过，遇到其他同名服务或 Skill 会停止。
- **备份**　修改已有配置前会在旁边保存 `*.meldiko-*.bak`，备份可能含私密设置，请仅留在本机。若配置写入失败，向导会尝试撤回本次配置与链接改动。已安装的依赖、浏览器和新建目录会保留。
- **移除或搬迁**　在客户端移除 `meldiko` 服务，或只删除对应的 `[mcp_servers.meldiko]` 表、`mcpServers.meldiko` 条目。确认没有其他客户端使用后，移除表中的 `meldiko` 目录链接，保留仓库中的 `skills/meldiko` 和设计项目。若要搬迁，再从新仓库位置运行向导。

## 手动接入其他客户端

在 Meldiko 仓库根目录运行 `npm ci`，使用 Node.js 22.18 或更高版本。截图和自动缩略图优先使用 Playwright Chromium，也可使用本机 Chrome。缺少时运行 `npx playwright install chromium`。导出和截图期间会执行画板脚本，只对可信设计项目运行。

- **Skill**　主文件为 [skills/meldiko/SKILL.md](../skills/meldiko/SKILL.md)。仓库中的 `.agents/skills/meldiko` 是指向它的相对符号链接。若客户端未发现 Skill，可以直接指定主文件。Skill 可单独配合 CLI 使用。
- **CLI**　在仓库内用 `npm run --silent meldiko -- <命令>`。在其他目录也可以使用 `node /绝对路径/packages/cli/meldiko.mjs <命令>`，相对路径从调用目录解析。添加 `--json` 可获得机器可读结果。`--help` 列出参数。
- **MCP**　使用标准输入输出（stdio）。将下方配置中的两个路径替换成实际的 Meldiko 源码目录和已存在的设计工作区。工作区可包含多个项目，`directory` 指向其中的一个项目。配置只需在使用 MCP 的客户端设置。

```json
{
  "mcpServers": {
    "meldiko": {
      "command": "node",
      "args": [
        "/绝对路径/Meldiko/packages/mcp/meldiko-mcp.mjs",
        "--root",
        "/绝对路径/设计工作区"
      ]
    }
  }
}
```

若客户端以独立表单配置服务，分别填写命令和参数。可以在仓库内用 `npm run --silent mcp -- --root /绝对路径/设计工作区` 启动同一进程，启动后等待客户端发送协议消息。省略 `--root` 时使用启动目录。服务不打开网络端口，不自动修改客户端配置。工作区外路径和穿过符号链接的子目录会被拒绝。

## 接口对照

所有操作都接受项目目录。CLI 将目录放在命令后，MCP 用 `directory` 字段，均默认为当前工作目录或服务工作区。CLI 参数使用连字符，MCP 使用驼峰命名，例如 `--section-name` 对应 `sectionName`。

| CLI | MCP 工具 | 输入与结果 |
| --- | --- | --- |
| `init` | `project_init` | `id`、`name` 为项目信息。可指定 `width`、`height`、`page`、`pageName` 和首屏 `html`。默认 390 × 844，首屏 ID 为 `home`。 |
| `inspect` | `project_inspect` | 列出分类、画板、依赖与交互。指定 `page` 时只列出目标画板，HTML 页另含 `boards[0].source`。 |
| `page add` | `page_add` | 必填画板 `id`。可传 `name`、`note`、`html` 和 `flow`。没有 HTML 时生成起始页。 |
| `page update` | `page_update` | 必填已有 HTML 画板 `id`。只修改给出的 `name`、`note`、`html` 或 `flow`。名称是总览标题，正文和页面标题写在 HTML 里。 |
| `validate` | `project_validate` | 检查清单、归属、引用、交互和组件，返回数量与 `warnings`。不会自动清理文件。 |
| `preview` | `preview_open` | 重新导出并返回 `entry` 和 `url`。可选 `page` 或 `section`（分类或分组 ID）。`--open` 或 `open: true` 会在服务所在机器打开浏览器。 |
| `screenshot` | `screenshot_capture` | 必填 `page`。按当前源码渲染首屏，支持 `width`、`height` 和 `scale`（1 至 3）。返回文件位置和实际像素尺寸，MCP 另附 PNG 内容。 |
| `export` | `project_export` | 生成可独立移动的 `dist/` 并返回 `entry`。重新导出会整体替换已生成目录。 |

- 初始化时默认分类为 `main`，分组为 `primary`。`init` 和 `page add` 都支持 `section`、`group`、`sectionName` 和 `groupName`。新增画板时可指定已有分组，或为新分类与分组指定 ID 及名称。省略位置时加入首个分类下的首个分组。
- `page` 在读取、预览、截图时接受稳定 ID 或字符串形式的旧编号。HTML 按指定视口重新布局，图片画板按指定尺寸显示。长图截取首屏并保留底栏。截图默认更新 `screenshots/<画板ID>.png`。`output` 可指定项目内新文件，例如 `review/home.png`，已有自定义文件不覆盖。
- `html` 是完整文档，`flow` 是一张画板的交互对象。MCP 直接传字符串和对象。CLI 接受内联内容、本地文件路径，或用 `-` 读取标准输入。`flow` 中传入的数组整体替换，省略的字段保留。更改动作时同时提交 HTML 和交互。
- 项目写入先校验候选版本，失败时保留已有设计。CLI 失败退出码为 1，操作错误通过 `ok: false` 与 `error` 说明。MCP 操作失败会标记 `isError`。项目文件与截图的写入范围限定在设计项目内。
- 共享组件、样式、素材与脚本可用 Agent 的工作区文件工具修改。MCP 提供面向画板的操作，未开放任意文件读写。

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

最后调用 `project_validate` 和 `project_export`，复制整个 `walk/dist/` 后断网打开 `index.html`。更完整的版式与交互可参考[声屿](../examples/sound-isle/project.json)和[钱迹](../examples/qianji/README.md)。
