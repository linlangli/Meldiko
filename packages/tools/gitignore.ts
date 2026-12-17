import { appendFileSync, existsSync, lstatSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'

// MCP supplies the trusted workspace boundary. CLI paths may be absolute or nested.
export function protectDesign(directory: string, workspace?: string) {
  let root = workspace
  if (root) {
    if (relative(root, directory).split(sep)[0] !== 'meldiko') return
  } else {
    for (let dir = resolve(directory); dir !== dirname(dir); dir = dirname(dir)) {
      if (existsSync(join(dir, '.git'))) break
      if (basename(dir) === 'meldiko') {
        root = dirname(dir)
        break
      }
    }
  }
  if (!root || root === homedir() || root === dirname(root)) return
  if (lstatSync(join(root, 'meldiko'), { throwIfNoEntry: false })?.isSymbolicLink())
    throw new Error('设计目录不能是符号链接')
  const file = join(root, '.gitignore')
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (stat && (!stat.isFile() || stat.nlink !== 1))
    throw new Error('无法安全更新 .gitignore，请检查文件类型和链接')
  const source = stat ? readFileSync(file, 'utf8') : ''
  if (source.includes('\0')) throw new Error('请使用 UTF-8 编码的 .gitignore')
  // A later negation may undo an earlier ignore. Put the protective rule last in that case.
  for (const line of source
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .reverse()) {
    if (line.startsWith('!')) break
    if (/^\/?meldiko\/? *$/.test(line)) return
  }
  const eol = source.includes('\r\n') ? '\r\n' : '\n'
  const prefix = source && !source.endsWith('\n') ? eol : ''
  appendFileSync(file, prefix + '/meldiko/' + eol, { flag: stat ? 'a' : 'ax' })
}
