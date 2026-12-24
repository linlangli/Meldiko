import { execFileSync } from 'node:child_process'
import {
  existsSync,
  globSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const repo = join(import.meta.dirname, '..')
const packed = existsSync(join(repo, 'runtime/lock.json'))

export function npm(cwd, args, verbose = true) {
  const options = { cwd, stdio: verbose ? 'inherit' : ['ignore', 'ignore', 'inherit'] }
  if (process.env.npm_execpath) execFileSync(process.execPath, [process.env.npm_execpath, ...args], options)
  else if (process.platform === 'win32') execFileSync('cmd.exe', ['/d', '/c', 'npm', ...args], options)
  else execFileSync('npm', args, options)
}

// One allowlist for both source installs and npm packages. Never copy a project's dist or node_modules.
export function payload() {
  const cwd = packed ? join(repo, 'runtime') : repo
  const files = globSync(
    [
      'package.json',
      'packages/*/package.json',
      'packages/*/*.{ts,mjs}',
      'packages/viewer/static/*.{html,js,css}',
      'skills/meldiko/SKILL.md',
      'skills/meldiko/references/*.md',
      'skills/meldiko/knowledge/*.json',
      'skills/meldiko/atlas/{index.html,atlas.js,atlas.css,samples.css,studies.cjs,looks.cjs,looks.css,reference.cjs,reference.js,reference.css,delta.jpg,valley.svg}',
      'skills/meldiko/agents/openai.yaml',
      'skills/meldiko/assets/meldiko.{svg,png}',
      'scripts/setup-runtime.mjs',
      'scripts/setup-profiles.mjs',
      'docs/HTML设计稿规范.md',
    ],
    { cwd },
  ).sort()
  const data = new Map(files.map((file) => [file, readFileSync(join(cwd, file))]))
  // npm pack excludes package-lock.json. Restore its name before npm ci.
  data.set('package-lock.json', readFileSync(join(cwd, packed ? 'lock.json' : 'package-lock.json')))
  return data
}

export function writePayload(dir, data, pack = false) {
  for (const [name, content] of data) {
    const dest = join(dir, pack && name === 'package-lock.json' ? 'lock.json' : name)
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, content)
  }
}

function activeRelease(current, releases) {
  const stat = lstatSync(current, { throwIfNoEntry: false })
  if (!stat) return
  if (stat.isSymbolicLink()) {
    const target = resolve(dirname(current), readlinkSync(current))
    if (dirname(target) === releases && basename(target).startsWith('meldiko-')) return target
  }
  throw new Error('已有其他文件或链接，未覆盖 ' + current)
}

export async function installPlugin(base, targets, root, output) {
  const current = join(base, 'current')
  const releases = join(base, 'releases')
  const previous = activeRelease(current, releases)
  const data = payload()
  // Compare the small payload itself so a missing or damaged file also gets repaired.
  const reuse =
    previous &&
    [...data].every(([file, content]) => {
      const installed = join(current, file)
      return existsSync(installed) && readFileSync(installed).equals(content)
    }) &&
    ['@meldiko/tools', '@modelcontextprotocol/sdk', 'playwright', 'smol-toml', 'jsonc-parser'].every((name) =>
      existsSync(join(current, 'node_modules', name, 'package.json')),
    )
  mkdirSync(releases, { recursive: true })
  const runtime = reuse ? previous : mkdtempSync(join(releases, 'meldiko-'))
  try {
    if (!reuse) {
      output.working('正在安装运行依赖…')
      writePayload(runtime, data)
      const args = ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline']
      if (!output.verbose) args.push('--loglevel=error', '--no-progress')
      npm(runtime, args, output.verbose)
    }
    output.done(1, reuse ? '复用已安装的运行依赖' : '运行依赖已安装')
    const { preparePlugin } = await import(pathToFileURL(join(runtime, 'scripts/setup-runtime.mjs')))
    const apply = await preparePlugin({ targets, root, current, output, checkout: packed ? undefined : repo })
    if (activeRelease(current, releases) !== previous) throw new Error('插件安装位置已变化，请重试。')
    if (reuse) return apply()
    // Keep the old runtime alive for existing MCP sessions. Roll the link back with the profiles.
    const link = (target) => symlinkSync(target, current, process.platform === 'win32' ? 'junction' : 'dir')
    if (previous) unlinkSync(current)
    try {
      link(runtime)
      return apply()
    } catch (error) {
      if (activeRelease(current, releases) === runtime) unlinkSync(current)
      if (previous) link(previous)
      throw error
    }
  } catch (error) {
    if (!reuse) rmSync(runtime, { recursive: true, force: true })
    throw error
  }
}
