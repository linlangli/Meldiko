#!/usr/bin/env node
// Keep the entry point dependency-free so the wizard works on a fresh checkout.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const repo = fileURLToPath(new URL('..', import.meta.url))
const home = homedir()
const require = createRequire(import.meta.url)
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
  if (targets.includes(undefined)) throw new Error('请选择 1、2、3 或 all，多个客户端用逗号分隔。')
  return [...new Set(targets)]
}

function dependenciesMissing() {
  try {
    for (const entry of [
      '@meldiko/tools',
      '@meldiko/viewer',
      '@modelcontextprotocol/sdk/client/index.js',
      'playwright/package.json',
      'smol-toml',
      'jsonc-parser',
    ])
      require.resolve(entry)
    return false
  } catch {
    return true
  }
}

async function plan(options) {
  const interactive = !options.yes && !options['dry-run']
  const rl = interactive && createInterface({ input: process.stdin, output: process.stdout })
  const lines = rl && rl[Symbol.asyncIterator]()
  async function ask(label, fallback, parse = (s) => s) {
    if (!interactive) return parse(fallback)
    while (true) {
      process.stdout.write(`${label} [${fallback}] › `)
      const { value, done } = await lines.next()
      if (done) throw new Error('未收到确认，已取消。自动安装请加 --yes。')
      try {
        return parse(value.trim() || fallback)
      } catch (error) {
        console.log(error.message)
      }
    }
  }
  try {
    console.log('\nMeldiko · 安装到当前用户')
    if (interactive && !options.client)
      clients.forEach((c, i) => console.log(`  ${i + 1}. ${c.name}${detected(c) ? '  已检测到' : ''}`))
    const defaultClient = String(Math.max(0, clients.findIndex(detected)) + 1)
    const targets =
      options.client !== undefined
        ? selectClients(options.client)
        : await ask('选择客户端，可输入 1,2 或 all', defaultClient, selectClients)
    let component = options.only
    if (component === undefined) {
      component = await ask('安装内容  1. MCP + Skill  2. 仅 MCP  3. 仅 Skill', '1', (s) => {
        const choice = new Map([
          ['1', 'both'],
          ['2', 'mcp'],
          ['3', 'skill'],
        ]).get(s)
        if (!choice) throw new Error('请输入 1、2 或 3。')
        return choice
      })
    }
    if (component === 'skill' && options.root !== undefined) throw new Error('仅安装 Skill 时无需 --root。')
    const skill = component !== 'mcp'
    let root
    if (component !== 'skill') {
      const path = options.root ?? (await ask('设计工作区，目录不存在时自动创建', '~/Meldiko'))
      if (!path.trim()) throw new Error('请指定设计工作区。')
      root = resolve(path.replace(/^~(?=[/\\]|$)/, () => home))
    }
    const bootstrap = dependenciesMissing()
    const browser = !options['skip-browser']
    console.log('\n即将执行')
    if (bootstrap) console.log('  安装仓库依赖')
    if (browser) console.log('  检查截图浏览器，缺少时下载 Playwright Chromium')
    if (root) console.log(`  设计工作区  ${root}`)
    if (skill && targets.some((c) => c.id !== 'claude'))
      console.log('  Codex 和 Gemini CLI 可发现同一份 .agents/skills 下的 Skill。')
    for (const c of targets) {
      console.log('  ' + c.name)
      if (root) console.log('    MCP    ' + c.config)
      if (skill) console.log('    Skill  ' + join(c.skills, 'meldiko'))
    }
    console.log('  来源  ' + repo)
    if (options['dry-run']) {
      console.log('\n仅预览安装计划，未写入文件。')
      return
    }
    if (root) console.log('  修改已有配置前会在旁边保存备份。')
    if (!/^(y|yes|是)$/i.test(await ask('确认安装？输入 n 取消', 'Y'))) {
      console.log('已取消，未写入文件。')
      return
    }
    return { targets, skill, root, bootstrap, browser }
  } finally {
    if (rl) rl.close()
  }
}

function run(command, args) {
  const child = spawnSync(command, args, { cwd: repo, stdio: 'inherit' })
  if (child.error) throw child.error
  if (child.status !== 0) throw new Error(`${command} ${args.join(' ')} 执行失败。`)
}

async function checkBrowser() {
  const { launchBrowser } = await import('@meldiko/viewer')
  const browser = await launchBrowser().catch(async () => {
    console.log('正在安装 Playwright Chromium…')
    run(process.execPath, [
      join(dirname(require.resolve('playwright/package.json')), 'cli.js'),
      'install',
      'chromium',
    ])
    return launchBrowser()
  })
  await browser.close()
  console.log('✓ 截图浏览器可用')
}

async function checkMcp(server) {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js')
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js')
  const { operations } = await import('@meldiko/tools')
  const client = new Client({ name: 'meldiko-setup', version: '1.0.0' })
  try {
    await client.connect(new StdioClientTransport(server))
    const { tools } = await client.listTools()
    for (const name of Object.keys(operations)) {
      if (!tools.some((tool) => tool.name === name)) throw new Error('MCP 缺少工具 ' + name)
    }
    console.log(`✓ MCP 已连接，发现 ${tools.length} 个工具`)
  } finally {
    await client.close()
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      client: { type: 'string' },
      only: { type: 'string' },
      root: { type: 'string' },
      yes: { type: 'boolean', short: 'y' },
      'dry-run': { type: 'boolean' },
      'skip-browser': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) {
    console.log(`用法  npm run setup -- [选项]
  --client codex,claude,gemini   可选一个、多个或 all
  --only mcp|skill               仅安装指定组件，默认两者都装
  --root <目录>                  MCP 设计工作区，默认 ~/Meldiko
  --skip-browser                 跳过截图浏览器检查与下载
  --dry-run                      只显示计划，跳过交互
  --yes, -y                      自动确认，默认选择第一个检测到的客户端，未检测到时选 Codex
  --help, -h                     显示帮助`)
    return
  }
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 18)) throw new Error('请使用 Node.js 22.18 或更高版本。')
  if (values.only !== undefined && !['skill', 'mcp'].includes(values.only))
    throw new Error('--only 需要 mcp 或 skill。')
  const selection = await plan(values)
  if (!selection) return
  const { targets, skill, root, bootstrap, browser } = selection
  if (bootstrap) {
    const args = [
      existsSync(join(repo, 'node_modules')) ? 'install' : 'ci',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
    ]
    if (process.env.npm_execpath) run(process.execPath, [process.env.npm_execpath, ...args])
    else if (process.platform === 'win32') run('cmd.exe', ['/d', '/c', 'npm', ...args])
    else run('npm', args)
  }
  const { prepare } = await import('./setup-profiles.mjs')
  const server = root && {
    command: process.execPath,
    args: [join(repo, 'packages/mcp/meldiko-mcp.mjs'), '--root', root],
  }
  const changes = prepare(targets, skill && join(repo, 'skills/meldiko'), server)
  if (browser) await checkBrowser()
  if (root) {
    mkdirSync(root, { recursive: true })
    await checkMcp(server)
  }
  changes()
  console.log('\n安装完成。请重启所选客户端或新开会话。')
  if (skill) console.log('试试告诉 Agent「用 Meldiko 创建一个旅行手记首页，给我可点击的预览。」')
}

main().catch((error) => {
  console.error('安装未完成。' + error.message)
  process.exitCode = 1
})
