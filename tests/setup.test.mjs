import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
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
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import jsonc from 'jsonc-parser'
import { parse } from 'smol-toml'
import { prepare } from '../scripts/setup-profiles.mjs'

const read = (file) => readFileSync(file, 'utf8')
const skill = realpathSync('skills/meldiko')
const server = resolve('packages/mcp/meldiko-mcp.mjs')

function profile(t) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'meldiko setup ')))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const env = { ...process.env, HOME: home, USERPROFILE: home }
  for (const key of ['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'GEMINI_CLI_HOME']) delete env[key]
  function setup(args, input = '', expected = 0) {
    const r = spawnSync(process.execPath, [resolve('scripts/setup.mjs'), '--skip-browser', ...args], {
      cwd: home,
      env,
      input,
      encoding: 'utf8',
      timeout: 30000,
    })
    assert.equal(r.status, expected, r.stderr + r.stdout)
    return r.stdout + r.stderr
  }
  return { home, env, setup }
}

function write(file, data) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, data)
}

test('setup previews and cancels without writing files or assuming confirmation at EOF', (t) => {
  const { setup, home } = profile(t)
  const preview = setup(['--dry-run', '--client', 'all'])
  assert.match(preview, /仅预览/)
  assert.ok(preview.includes(join(home, 'Meldiko')))
  assert.match(setup([], '1,2\n1\n\nn\n'), /已取消/)
  assert.match(setup([], '1\n3\n', 1), /未收到确认/)
  assert.match(setup(['--client', 'unknown', '-y'], '', 1), /选择/)
  assert.deepEqual(readdirSync(home), [])
})

test('wizard connects to stdio, shares a single Skill, preserves settings and updates only the requested workspace', (t) => {
  const { setup, home } = profile(t)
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
  const log = setup([], '4\nall\n1\n~/设计 文件\nY\n')
  assert.match(log, /MCP 已连接，发现 8 个工具/)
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
  setup(['--client', 'codex,gemini', '--only', 'mcp', '--root', '新目录', '-y'])
  assert.equal(parse(read(codex)).mcp_servers.meldiko.args[2], join(home, '新目录'))
  assert.equal(jsonc.parse(read(gemini)).mcpServers.meldiko.args[2], join(home, '新目录'))
  assert.equal(JSON.parse(read(claude)).mcpServers.meldiko.args[2], root)
})

test('component selection respects custom profile locations and existing symlinks', (t) => {
  const { setup, env, home } = profile(t)
  env.CODEX_HOME = join(home, 'codex profile')
  env.CLAUDE_CONFIG_DIR = join(home, 'claude profile')
  env.GEMINI_CLI_HOME = join(home, 'gemini profile')
  setup(['--client', 'claude', '--only', 'skill', '-y'])
  assert.equal(realpathSync(join(env.CLAUDE_CONFIG_DIR, 'skills/meldiko')), skill)
  assert.equal(existsSync(join(env.CLAUDE_CONFIG_DIR, '.claude.json')), false)
  assert.equal(existsSync(join(home, 'Meldiko')), false)
  const target = join(home, 'shared.toml')
  const config = join(env.CODEX_HOME, 'config.toml')
  if (process.platform !== 'win32') {
    mkdirSync(env.CODEX_HOME)
    write(target, '# managed elsewhere\n')
    symlinkSync(target, config)
  }
  setup(['--client', 'all', '--only', 'mcp', '-y'])
  if (process.platform !== 'win32') assert.ok(lstatSync(config).isSymbolicLink())
  assert.equal(parse(read(config)).mcp_servers.meldiko.args[2], join(home, 'Meldiko'))
  assert.ok(existsSync(join(env.GEMINI_CLI_HOME, '.gemini/settings.json')))
  assert.ok(existsSync(join(env.CLAUDE_CONFIG_DIR, '.claude.json')))
  assert.equal(existsSync(join(home, '.agents')), false)
  assert.equal(existsSync(join(home, '.codex')), false)
})

test('setup checks every selected profile before touching any user configuration', (t) => {
  const { home, setup } = profile(t)
  const file = join(home, '.claude.json')
  const args = ['--client', 'all', '-y']
  const foreign = '{"mcpServers":{"meldiko":{"command":"custom"}}}'
  write(file, foreign)
  assert.match(setup(args, '', 1), /同名 MCP/)
  assert.equal(read(file), foreign)
  write(file, '{"secret": sensitive-invalid-value}')
  const diagnostic = setup(args, '', 1)
  assert.match(diagnostic, /无法解析配置/)
  assert.doesNotMatch(diagnostic, /sensitive-invalid-value/)
  write(file, '{}')
  const existing = join(home, '.claude/skills/meldiko/SKILL.md')
  write(existing, 'custom')
  assert.match(setup(args, '', 1), /同名 Skill/)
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
