#!/usr/bin/env node
// Runs both from a checkout and from the dependency-free npm installer.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { installPlugin } from './plugin.mjs'
import { installerOutput } from './setup-output.mjs'

const home = homedir()
const codex = resolve(process.env.CODEX_HOME || join(home, '.codex'))
const claude = resolve(process.env.CLAUDE_CONFIG_DIR || join(home, '.claude'))
const geminiHome = resolve(process.env.GEMINI_CLI_HOME || home)
const clients = [
  { id: 'codex', name: 'Codex', config: join(codex, 'config.toml'), skills: join(home, '.agents/skills') },
  {
    id: 'claude',
    name: 'Claude Code',
    config: join(process.env.CLAUDE_CONFIG_DIR ? claude : home, '.claude.json'),
    skills: join(claude, 'skills'),
  },
  {
    id: 'gemini',
    name: 'Gemini CLI',
    config: join(geminiHome, '.gemini/settings.json'),
    skills: join(geminiHome, '.agents/skills'),
  },
]

function detected({ id, config }) {
  const command = process.platform === 'win32' ? [id + '.exe', id + '.cmd'] : [id]
  return (
    existsSync(config) ||
    (id !== 'claude' && existsSync(dirname(config))) ||
    (process.env.PATH || '').split(delimiter).some((dir) => command.some((bin) => existsSync(join(dir, bin))))
  )
}

function selectClients(input) {
  if (input === 'all') return clients
  const targets = input
    .split(/[,，\s]+/)
    .map((key) => clients.find((c, i) => key === c.id || key === String(i + 1)))
  if (targets.includes(undefined))
    throw new Error('请选择 codex、claude、gemini 或 all，多个客户端用逗号分隔。')
  return [...new Set(targets)]
}

async function main() {
  const args = process.argv.slice(2)
  if (args[0] === 'install') args.shift()
  const { values } = parseArgs({
    args,
    options: {
      client: { type: 'string' },
      root: { type: 'string' },
      yes: { type: 'boolean', short: 'y' }, // Compatibility with existing setup commands.
      verbose: { type: 'boolean', short: 'v' },
      'no-update': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) {
    console.log(`Meldiko · 一键安装 Agent 插件（Skill、MCP、CLI、Viewer 和截图依赖）
  meldiko install [选项]  或在源码目录运行 npm run setup -- [选项]
  --client codex,claude,gemini   可选一个、多个或 all，默认第一个已检测客户端，未检测到时选 Codex
  --root <目录>                  固定工作区，默认使用当前项目的 meldiko/
  --no-update                    跳过 GitHub 更新，直接安装本地源码
  --dry-run                      只显示计划，不拉取代码
  --verbose, -v                 显示完整路径、备份文件名和依赖安装日志
  --help, -h                     显示帮助`)
    return
  }
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 18)) throw new Error('请使用 Node.js 22.18 或更高版本。')
  const targets =
    values.client === undefined ? [clients.find(detected) ?? clients[0]] : selectClients(values.client)
  const path = values.root
  if (path !== undefined && !path.trim()) throw new Error('请指定设计工作区。')
  const root = path && resolve(path.replace(/^~(?=[/\\]|$)/, () => home))
  const base = join(home, '.meldiko')
  // Only a source checkout updates itself. A distributed archive installs its pinned payload.
  const repo = dirname(import.meta.dirname)
  if (!values['no-update'] && existsSync(join(repo, '.git'))) {
    if (values['dry-run']) console.log('  将先检查 GitHub 上的 Meldiko main 分支并快进更新。')
    else {
      const { updateCheckout } = await import('./update.mjs')
      if (updateCheckout(repo, values.verbose)) return
    }
  }
  const output = installerOutput(values)
  output.plan(base, root, targets)
  if (values['dry-run']) return
  try {
    output.finish(await installPlugin(base, targets, root, output))
  } finally {
    output.clear()
  }
}

main().catch((error) => {
  console.error('\n  ❌  安装未完成\n  ' + error.message + '\n')
  process.exitCode = 1
})
