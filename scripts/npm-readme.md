# Meldiko

Create and review interactive HTML prototypes with Codex, Claude Code or Gemini CLI.

Meldiko 将设计 Skill、MCP 服务和运行依赖一起安装到本机。需要 Node.js 22.18 或更高版本、npm 和一个受支持的 Agent 客户端。

## 安装与更新

```sh
npx -y meldiko@latest install
```

默认配置首个检测到的客户端。加 `--client all` 配置全部客户端，或加 `--dry-run` 先查看安装计划。安装器会检查本机浏览器，必要时下载 Playwright Chromium。

重启客户端或新开会话后，在项目中告诉 Agent

> 用 Meldiko 根据当前项目生成首页和详情页设计稿，沿用现有品牌和组件，打开可点击的预览。

设计源码保存在项目的 `meldiko/` 下。双击 `meldiko/dist/index.html` 即可离线预览。

[项目与使用文档](https://github.com/linlangli/Meldiko)
