import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { launchBrowser } from '@meldiko/viewer'
import jsonc from 'jsonc-parser'
import { parse } from 'smol-toml'
import { prepare } from '../scripts/setup-profiles.mjs'
import { payload, writePayload } from '../scripts/plugin.mjs'

const read = (file) => readFileSync(file, 'utf8')
const skill = realpathSync('skills/meldiko')
const server = resolve('packages/mcp/meldiko-mcp.mjs')

const npm = process.env.npm_execpath ? [process.execPath, process.env.npm_execpath] : ['npm']
const cache =
  process.env.npm_config_cache ||
  execFileSync(npm[0], [...npm.slice(1), 'config', 'get', 'cache'], { encoding: 'utf8' }).trim()
const browsers =
  process.env.PLAYWRIGHT_BROWSERS_PATH ||
  join(
    process.platform === 'darwin'
      ? join(homedir(), 'Library/Caches')
      : process.platform === 'win32'
        ? process.env.LOCALAPPDATA
        : process.env.XDG_CACHE_HOME || join(homedir(), '.cache'),
    'ms-playwright',
  )

function profile(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'meldiko setup ')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    npm_config_cache: cache,
    PLAYWRIGHT_BROWSERS_PATH: browsers,
  }
  for (const key of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'GEMINI_CLI_HOME']) delete env[key]
  function setup(args, expected = 0, checkout) {
    // Never fetch or update the developer's working tree from a test.
    const entry = checkout
      ? [join(checkout, 'scripts/setup.mjs')]
      : [resolve('scripts/setup.mjs'), '--no-update']
    const r = spawnSync(process.execPath, [...entry, ...args], {
      cwd: home,
      env,
      input: '',
      encoding: 'utf8',
      timeout: 30000,
    })
    assert.equal(r.status, expected, r.stderr + r.stdout)
    return r.stdout + r.stderr
  }
  return { home, env, setup, current: join(home, '.meldiko/current') }
}

function write(file, data) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, data)
}

function checkout(t) {
  const { home, env, setup, current } = profile(t)
  const upstream = join(home, 'remote')
  const repo = join(home, 'local checkout')
  // Route only the fixture's GitHub URL to a local repository, with network transports disabled.
  const url = 'https://github.com/linlangli/Meldiko.git'
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key]
  env.GIT_ALLOW_PROTOCOL = 'file'
  const git = (cwd, ...args) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', ...args], {
      cwd,
      env,
      encoding: 'utf8',
    }).trim()
  writePayload(upstream, payload())
  for (const file of ['setup.mjs', 'plugin.mjs', 'setup-output.mjs', 'update.mjs'])
    copyFileSync(join('scripts', file), join(upstream, 'scripts', file))
  write(join(upstream, '.gitignore'), '/meldiko/\n')
  git(upstream, 'init', '-q', '-b', 'main')
  git(upstream, 'add', '.')
  git(upstream, 'commit', '-qm', 'initial')
  git(home, 'clone', '-q', upstream, repo)
  git(repo, 'remote', 'set-url', 'origin', url)
  git(repo, 'config', 'url.' + upstream + '.insteadOf', url)
  const run = (args = [], status = 0) =>
    setup(['--client', 'claude', '--root', '设计 空间', ...args], status, repo)
  return { home, current, upstream, repo, git, run }
}

test('source setup fast-forwards main and runs the updated installer once without losing flags', (t) => {
  const { home, current, upstream, repo, git, run } = checkout(t)
  const local = join(repo, 'meldiko/design.html')
  write(local, 'private')
  const entry = join(upstream, 'scripts/setup.mjs')
  write(entry, read(entry) + '\nconsole.log("updated installer")\n')
  const asset = 'packages/viewer/static/app.js'
  write(join(upstream, asset), read(join(upstream, asset)) + '\n// new viewer\n')
  git(upstream, 'commit', '-qam', 'update')
  const initial = git(repo, 'rev-parse', 'HEAD')
  assert.match(run(['--dry-run']), /将先检查 GitHub/)
  assert.match(run(['--help']), /--no-update/)
  assert.equal(git(repo, 'rev-parse', 'origin/main'), initial)
  assert.ok(!existsSync(current))
  assert.doesNotMatch(run(['--no-update']), /检查 GitHub/)
  const previous = realpathSync(current)
  const draft = join(repo, 'draft.txt')
  write(draft, 'local')
  assert.match(run([], 1), /未提交/)
  assert.equal(read(draft), 'local')
  assert.equal(git(repo, 'rev-parse', 'HEAD'), initial)
  assert.equal(realpathSync(current), previous)
  rmSync(draft)
  const output = run()
  assert.match(output, /源码已更新/)
  assert.match(output, /updated installer/)
  assert.equal(output.match(/检查 GitHub/g).length, 1)
  assert.equal(git(repo, 'rev-parse', 'HEAD'), git(upstream, 'rev-parse', 'HEAD'))
  assert.notEqual(realpathSync(current), previous)
  assert.equal(read(join(current, asset)), read(join(upstream, asset)))
  assert.equal(
    JSON.parse(read(join(home, '.claude.json'))).mcpServers.meldiko.args[2],
    join(home, '设计 空间'),
  )
  assert.equal(read(local), 'private')
  const installed = realpathSync(current)
  assert.match(run(), /已是最新提交/)
  assert.equal(realpathSync(current), installed)
})

test('automatic updates reject unrelated remotes, unavailable GitHub and non-fast-forward histories', (t) => {
  const { current, upstream, repo, git, run } = checkout(t)
  git(repo, 'switch', '-qc', 'feature')
  assert.match(run([], 1), /仅在 main/)
  git(repo, 'switch', '-q', 'main')
  git(repo, 'commit', '--allow-empty', '-qm', 'local work')
  const ahead = git(repo, 'rev-parse', 'HEAD')
  assert.match(run([], 1), /无法快进/)
  git(upstream, 'commit', '--allow-empty', '-qm', 'diverged upstream')
  assert.match(run([], 1), /无法快进/)
  git(repo, 'config', '--unset', 'url.' + upstream + '.insteadOf')
  assert.match(run([], 1), /无法拉取/)
  git(repo, 'remote', 'set-url', 'origin', 'https://github.com/other/Meldiko.git')
  assert.match(run([], 1), /官方仓库/)
  assert.equal(git(repo, 'rev-parse', 'HEAD'), ahead)
  assert.ok(!existsSync(current))
})

test('a fast-forward cannot replace an ignored local design', (t) => {
  const { current, upstream, repo, git, run } = checkout(t)
  const design = 'meldiko/project.json'
  write(join(repo, design), 'local design')
  write(join(upstream, design), 'upstream file')
  git(upstream, 'add', '-f', design)
  git(upstream, 'commit', '-qm', 'conflicting path')
  const initial = git(repo, 'rev-parse', 'HEAD')
  assert.match(run([], 1), /快进更新失败/)
  assert.equal(read(join(repo, design)), 'local design')
  assert.equal(git(repo, 'rev-parse', 'HEAD'), initial)
  assert.ok(!existsSync(current))
})

test('dry-run and rejected partial installs never write files', (t) => {
  const { setup, home } = profile(t)
  const preview = setup(['--dry-run', '--client', 'all'])
  assert.match(preview, /安装预览/)
  assert.match(preview, /仅预览/)
  assert.doesNotMatch(preview, /安装完成|安装进度/)
  assert.match(preview, /当前项目根目录下的 meldiko/)
  for (const flag of ['--only', '--skip-browser']) assert.match(setup([flag], 1), /Unknown option/)
  assert.match(setup(['--client', 'unknown', '-y'], 1), /选择/)
  assert.deepEqual(readdirSync(home), [])
})

test('plugin connects to stdio, shares a single Skill, preserves settings and updates only the requested workspace', (t) => {
  const { setup, home, current } = profile(t)
  const server = join(current, 'packages/mcp/meldiko-mcp.mjs')
  const codex = join(home, '.codex/config.toml')
  const claude = join(home, '.claude.json')
  const gemini = join(home, '.gemini/settings.json')
  const toml = '# 个人设置\r\n[mcp_servers.docs]\r\ncommand = "docs"'
  const json = JSON.stringify({ theme: 'dark', mcpServers: { docs: { command: 'docs' } } })
  const jsonWithComments = '{\n  // 已有服务\n  "mcpServers": { "docs": { "command":"docs" }, },\n}\n'
  const fixtures = [
    [codex, toml],
    [claude, json],
    [gemini, jsonWithComments],
  ]
  for (const [file, data] of fixtures) write(file, data)
  const log = setup(['--client', 'all', '--root', '~/设计 文件'])
  const skill = realpathSync(join(current, 'skills/meldiko'))
  assert.match(log, /✨  Meldiko/)
  assert.match(log, /📦  安装进度/)
  assert.deepEqual(log.match(/[1-4]\/4/g), ['1/4', '2/4', '3/4', '4/4'])
  assert.match(log, /已备份 3 份原配置/)
  assert.match(log, /🎉  安装完成/)
  assert.doesNotMatch(log, /added \d+ packages|\.bak|\x1b\[|\r(?!\n)/)
  assert.match(log, /截图浏览器可用/)
  assert.equal(existsSync(join(current, 'node_modules/typescript')), false)
  assert.match(log, /MCP 已连接，发现 9 个工具/)
  const root = join(home, '设计 文件')
  assert.ok(existsSync(root))
  assert.equal(realpathSync(join(home, '.agents/skills/meldiko')), skill)
  assert.equal(realpathSync(join(home, '.claude/skills/meldiko')), skill)
  assert.equal(existsSync(join(home, '.gemini/skills/meldiko')), false)
  assert.ok(read(codex).startsWith(toml))
  assert.ok(read(gemini).includes('// 已有服务'))
  assert.equal(JSON.parse(read(claude)).theme, 'dark')
  assert.equal(JSON.parse(read(claude)).mcpServers.meldiko.type, 'stdio')
  for (const entries of [
    parse(read(codex)).mcp_servers,
    JSON.parse(read(claude)).mcpServers,
    jsonc.parse(read(gemini)).mcpServers,
  ]) {
    assert.equal(entries.docs.command, 'docs')
    assert.equal(entries.meldiko.command, process.execPath)
    assert.deepEqual(entries.meldiko.args, [server, '--root', root])
  }
  assert.match(setup(['--client', 'all', '--root', root, '--yes']), /无需更改/)
  for (const [file, data] of fixtures) {
    const backups = readdirSync(dirname(file)).filter((name) => name.endsWith('.bak'))
    assert.equal(backups.length, 1)
    assert.equal(read(join(dirname(file), backups[0])), data)
  }
  const verbose = setup(['--client', 'codex,gemini', '--root', '新目录', '--verbose'])
  assert.ok(verbose.includes(codex))
  assert.match(verbose, /config\.toml\.meldiko-.*\.bak/)
  assert.equal(parse(read(codex)).mcp_servers.meldiko.args[2], join(home, '新目录'))
  assert.equal(jsonc.parse(read(gemini)).mcpServers.meldiko.args[2], join(home, '新目录'))
  assert.equal(JSON.parse(read(claude)).mcpServers.meldiko.args[2], root)
})

test('plugin respects custom profile locations and existing symlinks', (t) => {
  const { setup, env, home } = profile(t)
  env.CODEX_HOME = join(home, 'codex profile')
  env.CLAUDE_CONFIG_DIR = join(home, 'claude profile')
  env.GEMINI_CLI_HOME = join(home, 'gemini profile')
  const target = join(home, 'shared.toml')
  const config = join(env.CODEX_HOME, 'config.toml')
  if (process.platform !== 'win32') {
    mkdirSync(env.CODEX_HOME)
    write(target, '# managed elsewhere\n')
    symlinkSync(target, config)
  }
  setup(['--client', 'all'])
  const installed = realpathSync(join(home, '.meldiko/current/skills/meldiko'))
  for (const parent of [env.CLAUDE_CONFIG_DIR, join(home, '.agents'), join(env.GEMINI_CLI_HOME, '.agents')])
    assert.equal(realpathSync(join(parent, 'skills/meldiko')), installed)
  if (process.platform !== 'win32') assert.ok(lstatSync(config).isSymbolicLink())
  assert.deepEqual(parse(read(config)).mcp_servers.meldiko.args, [
    join(home, '.meldiko/current/packages/mcp/meldiko-mcp.mjs'),
  ])
  assert.ok(!existsSync(join(home, 'Meldiko')))
  assert.ok(existsSync(join(env.GEMINI_CLI_HOME, '.gemini/settings.json')))
  assert.ok(existsSync(join(env.CLAUDE_CONFIG_DIR, '.claude.json')))
  assert.equal(existsSync(join(home, '.codex')), false)
})

test('setup checks every selected profile before touching any user configuration', (t) => {
  const { home, setup } = profile(t)
  const file = join(home, '.claude.json')
  const args = ['--client', 'all', '-y']
  const foreign = '{"mcpServers":{"meldiko":{"command":"custom"}}}'
  write(file, foreign)
  assert.match(setup(args, 1), /同名 MCP/)
  assert.equal(read(file), foreign)
  write(file, '{"secret": sensitive-invalid-value}')
  const diagnostic = setup(args, 1)
  assert.match(diagnostic, /❌  安装未完成/)
  assert.doesNotMatch(diagnostic, /🎉|4\/4/)
  assert.match(diagnostic, /无法解析配置/)
  assert.doesNotMatch(diagnostic, /sensitive-invalid-value/)
  write(file, '{}')
  const existing = join(home, '.claude/skills/meldiko/SKILL.md')
  write(existing, 'custom')
  assert.match(setup(args, 1), /同名 Skill/)
  assert.equal(read(existing), 'custom')
  assert.equal(existsSync(join(home, '.codex')), false)
  assert.equal(existsSync(join(home, '.agents')), false)
  assert.equal(existsSync(join(home, 'Meldiko')), false)
})

test('a concurrent client edit stops the install and rolls back previous changes', (t) => {
  const { home } = profile(t)
  const first = { id: 'codex', config: join(home, 'config.toml'), skills: join(home, '.agents/skills') }
  const second = { id: 'claude', config: join(home, '.claude.json'), skills: join(home, '.claude/skills') }
  write(first.config, '# original\n')
  const apply = prepare([first, second], skill, { command: process.execPath, args: [server, '--root', home] })
  write(second.config, '{"changed":true}')
  assert.throws(apply, /配置已变化/)
  assert.equal(read(first.config), '# original\n')
  assert.equal(read(second.config), '{"changed":true}')
  for (const target of [first, second]) assert.equal(existsSync(join(target.skills, 'meldiko')), false)
})

test('checkout installs migrate the old wizard links and keep a working version if an update fails', (t) => {
  const { setup, home, current } = profile(t)
  const client = { id: 'claude', skills: join(home, '.claude/skills'), config: join(home, '.claude.json') }
  prepare([client], skill, { command: process.execPath, args: [server, '--root', home] })()
  setup(['--client', 'claude'])
  const runtime = realpathSync(current)
  assert.equal(realpathSync(join(client.skills, 'meldiko')), join(runtime, 'skills/meldiko'))
  const original = read(client.config)
  assert.equal(JSON.parse(original).mcpServers.meldiko.args[0], join(current, 'packages/mcp/meldiko-mcp.mjs'))
  rmSync(join(current, 'packages/viewer/static/frame.js'))
  write(join(home, '.gemini/settings.json'), 'invalid')
  assert.match(setup(['--client', 'all'], 1), /无法解析配置/)
  assert.equal(realpathSync(current), runtime)
  assert.equal(read(client.config), original)
  assert.equal(readdirSync(join(home, '.meldiko/releases')).length, 1)
  setup(['--client', 'claude'])
  assert.notEqual(realpathSync(current), runtime)
  assert.ok(existsSync(join(current, 'packages/viewer/static/frame.js')))
  assert.equal(read(client.config), original)
  assert.equal(realpathSync(join(client.skills, 'meldiko')), realpathSync(join(current, 'skills/meldiko')))
})

test('distributed plugin works without its archive or checkout and opens the generated board offline', async (t) => {
  const { home, env, current } = profile(t)
  execFileSync(process.execPath, ['scripts/pack-plugin.mjs', home], { env })
  const archive = readdirSync(home).find((file) => file.endsWith('.tgz'))
  assert.ok(archive)
  const output = execFileSync(
    npm[0],
    [...npm.slice(1), 'exec', '-y', '--', 'file:./' + archive, 'install', '--client', 'codex'],
    { cwd: home, env, encoding: 'utf8' },
  )
  assert.match(output, /🎉  安装完成/)
  assert.ok(output.includes(join('~', '.codex/config.toml')))
  assert.doesNotMatch(output, /added \d+ packages/)
  rmSync(join(home, archive))
  assert.equal(read(join(home, '.agents/skills/meldiko/SKILL.md')), read(join(skill, 'SKILL.md')))
  for (const [, file] of read(join(skill, 'SKILL.md')).matchAll(/\((references\/[\w-]+\.md)\)/g))
    assert.equal(read(join(current, 'skills/meldiko', file)), read(join(skill, file)))
  assert.ok(existsSync(join(current, 'docs/HTML设计稿规范.md')))
  const config = parse(read(join(home, '.codex/config.toml'))).mcp_servers.meldiko
  assert.equal(config.args[0], join(current, 'packages/mcp/meldiko-mcp.mjs'))
  const repo = join(home, '业务项目')
  const cwd = join(repo, 'src', 'ui')
  mkdirSync(cwd, { recursive: true })
  mkdirSync(join(repo, '.git'))
  write(join(repo, 'src/package.json'), '{}')
  assert.ok(!existsSync(join(repo, 'meldiko')))
  const client = new Client({ name: 'plugin-test', version: '1.0.0' })
  await client.connect(
    new StdioClientTransport({
      ...config,
      cwd,
      env: { HOME: home, PLAYWRIGHT_BROWSERS_PATH: browsers },
    }),
  )
  t.after(() => client.close())
  async function call(name, args = {}) {
    const result = await client.callTool({ name, arguments: args })
    assert.equal(result.isError, undefined, result.content[0].text)
    return result.structuredContent
  }
  await call('project_init', {
    name: '旅行',
    html: '<!doctype html><main data-page="home"><button onclick="this.textContent=\'已收藏\'">收藏路线</button></main>',
  })
  assert.ok(existsSync(join(repo, 'meldiko/project.json')))
  assert.ok(!existsSync(join(cwd, 'meldiko')))
  assert.equal((await call('project_validate', { directory: 'meldiko' })).pages, 1)
  assert.equal((await call('project_validate', { directory: join(repo, 'meldiko') })).pages, 1)
  for (const directory of ['..', repo, join(home, 'other', 'meldiko')]) {
    const denied = await client.callTool({ name: 'project_init', arguments: { directory } })
    assert.ok(denied.isError)
    assert.match(denied.content[0].text, /超出/)
  }
  const { entry, url } = await call('preview_open', { page: 'home' })
  assert.equal(entry, join(repo, 'meldiko/dist/index.html'))
  assert.match(url, /#page-home$/)
  const assets = join(current, 'skills/meldiko/assets')
  assert.ok(existsSync(join(assets, 'meldiko.png')))
  assert.equal(read(join(dirname(entry), 'viewer/meldiko.svg')), read(join(assets, 'meldiko.svg')))
  if (process.platform !== 'win32') {
    // Simulate a desktop without open/xdg-open. The CLI must still deliver the offline file.
    const json = execFileSync(
      process.execPath,
      [join(current, 'packages/cli/meldiko.mjs'), 'preview', '--open', '--json'],
      { cwd, env: { ...env, PATH: home }, encoding: 'utf8' },
    )
    const fallback = JSON.parse(json)
    assert.equal(fallback.opened, false)
    assert.equal(fallback.entry, entry)
    assert.match(fallback.warnings.at(-1), /双击/)
  }
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const tab = await browser.newPage({ offline: true })
  tab.setDefaultTimeout(5000)
  await tab.goto(url)
  assert.ok(await tab.locator('.brand img').evaluate((img) => img.complete && img.naturalWidth > 0))
  assert.equal(await tab.locator('link[rel="icon"]').getAttribute('href'), 'viewer/meldiko.svg')
  const frame = tab.frameLocator('iframe')
  await frame.getByText('收藏路线').click()
  await frame.getByText('已收藏').waitFor()
})
