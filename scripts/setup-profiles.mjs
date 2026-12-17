import { randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import jsonc from 'jsonc-parser'
import { parse, stringify } from 'smol-toml'

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function decode(id, file, source) {
  try {
    if (id === 'codex') return parse(source)
    if (!source.trim()) return {}
    if (id === 'claude') return JSON.parse(source)
    const errors = []
    const data = jsonc.parse(source, errors, { allowTrailingComma: true })
    if (!errors.length) return data
  } catch {
    // Parser errors can contain private settings. Only report the file name.
  }
  throw new Error(`无法解析配置，请检查 ${file}`)
}

function tomlBlock(server, eol) {
  const { command, args } = server
  return stringify({ mcp_servers: { meldiko: { command, args } } })
    .trimEnd()
    .replaceAll('\n', eol)
}

function configure(id, file, source, server, checkout) {
  const key = id === 'codex' ? 'mcp_servers' : 'mcpServers'
  const data = decode(id, file, source)
  if (!object(data) || (key in data && !object(data[key])))
    throw new Error(`配置格式错误，请检查 ${file} 中的 ${key}`)
  const old = data[key]?.meldiko
  if (old !== undefined) {
    if (
      !object(old) ||
      (old.type && old.type !== 'stdio') ||
      'url' in old ||
      'httpUrl' in old ||
      !Array.isArray(old.args) ||
      !(old.args.length === 1 || (old.args.length === 3 && old.args[1] === '--root')) ||
      (old.args[0] !== server.args[0] &&
        (!checkout || old.args[0] !== join(checkout, 'packages/mcp/meldiko-mcp.mjs')))
    ) {
      throw new Error(`存在其他同名 MCP 服务 meldiko，未覆盖 ${file}`)
    }
    if (old.command === server.command && isDeepStrictEqual(old.args, server.args)) return source
  }
  const entry = { ...(id === 'claude' ? { type: 'stdio' } : {}), ...old, ...server }
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  let updated
  if (id === 'codex') {
    // Only replace the exact stanza we generate. Never reserialize the rest of config.toml.
    const block = tomlBlock(server, eol)
    if (old) {
      const previous = tomlBlock(old, eol)
      if (!source.includes(previous))
        throw new Error(`meldiko 配置已经手动修改，请在 ${file} 中更新启动参数。`)
      updated = source.replace(previous, () => block)
    } else {
      updated = source + (source && !source.endsWith('\n') ? eol : '') + block + eol
    }
  } else {
    const text = source.trim() ? source : '{}' + eol
    const edits = jsonc.modify(text, [key, 'meldiko'], entry, {
      formattingOptions: { insertSpaces: true, tabSize: 2, eol },
    })
    updated = jsonc.applyEdits(text, edits)
  }
  const next = decode(id, file, updated)
  if (!object(next?.[key]?.meldiko)) throw new Error(`无法写入 meldiko，请检查 ${file}`)
  // Confirm the edit preserved every unrelated setting, including inline TOML tables.
  const actual = { ...next[key].meldiko }
  delete next[key].meldiko
  if (old) delete data[key].meldiko
  if (!(key in data)) delete next[key]
  if (!isDeepStrictEqual(actual, entry) || !isDeepStrictEqual(data, next))
    throw new Error(`无法安全合并配置 ${file}`)
  return updated
}

const stat = (file) => lstatSync(file, { throwIfNoEntry: false })

function planConfig({ id, config }, server, checkout) {
  const file = stat(config) ? realpathSync(config) : config
  if (stat(file) && !statSync(file).isFile()) throw new Error(`配置路径不是文件 ${file}`)
  const original = stat(file) ? readFileSync(file, 'utf8') : null
  const updated = configure(id, file, original ?? '', server, checkout)
  if (updated === original) return
  return (undo, backups) => {
    mkdirSync(dirname(file), { recursive: true })
    // An open client may have changed the file while Chromium was installing.
    if ((stat(file) ? readFileSync(file, 'utf8') : null) !== original)
      throw new Error(`配置已变化，请重新运行 ${file}`)
    const temp = file + '.meldiko-' + randomUUID()
    const backup = temp + '.bak'
    const options = { flag: 'wx', mode: 0o600 }
    if (original !== null) {
      writeFileSync(backup, original, options)
      backups.push(backup)
    }
    writeFileSync(temp, updated, options)
    try {
      renameSync(temp, file)
    } catch (error) {
      unlinkSync(temp)
      throw error
    }
    undo.push(() => (original === null ? unlinkSync(file) : renameSync(backup, file)))
  }
}

function planSkill({ skills, id }, source, checkout) {
  const same = (path) => existsSync(path) && existsSync(source) && realpathSync(path) === realpathSync(source)
  const dest = join(skills, 'meldiko')
  if (id !== 'claude') {
    // Gemini prioritizes .agents/skills over .gemini/skills on the same profile.
    const other = join(skills, '../../.gemini/skills/meldiko')
    if (stat(other) && !same(other)) throw new Error(`存在其他同名 Skill，请先检查 ${other}`)
  }
  let old
  if (stat(dest)) {
    if (same(dest) || (stat(dest).isSymbolicLink() && readlinkSync(dest) === source)) return
    // Only migrate the exact symlink created by the old wizard in this checkout.
    if (!checkout || !stat(dest).isSymbolicLink() || readlinkSync(dest) !== join(checkout, 'skills/meldiko'))
      throw new Error(`存在其他同名 Skill，未覆盖 ${dest}`)
    old = readlinkSync(dest)
  }
  return (undo) => {
    mkdirSync(skills, { recursive: true })
    if (same(dest)) return
    const link = (target) => symlinkSync(target, dest, process.platform === 'win32' ? 'junction' : 'dir')
    if (old) {
      if (!stat(dest)?.isSymbolicLink() || readlinkSync(dest) !== old) throw new Error('Skill 已变化 ' + dest)
      unlinkSync(dest)
      undo.push(() => link(old))
    }
    link(source)
    undo.push(() => unlinkSync(dest))
  }
}

export function prepare(targets, source, server, { runtime, checkout } = {}) {
  const skill = runtime ? join(runtime, 'skills/meldiko') : source
  if (!readFileSync(join(skill, 'SKILL.md'), 'utf8').includes('name: meldiko')) {
    throw new Error('缺少有效的 Meldiko Skill。')
  }
  const changes = []
  const linked = new Set()
  for (const client of targets) {
    if (!linked.has(client.skills)) {
      changes.push(planSkill(client, source, checkout))
      linked.add(client.skills)
    }
    changes.push(planConfig(client, server, checkout))
  }
  return () => {
    const undo = []
    const backups = []
    try {
      for (const change of changes) change?.(undo, backups)
      return { changed: undo.length > 0, backups }
    } catch (error) {
      for (const restore of undo.reverse()) {
        try {
          restore()
        } catch (rollbackError) {
          console.error('回滚失败，请检查备份。' + rollbackError.message)
        }
      }
      throw error
    }
  }
}
