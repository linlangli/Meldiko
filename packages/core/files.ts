import { lstatSync, readFileSync, realpathSync, readdirSync } from 'node:fs'
import { join, posix } from 'node:path'
import type { z } from 'zod'

export function check(ok: unknown, context: string, message: string): asserts ok {
  if (!ok) throw new Error(`${context} · ${message}`)
}

export function unique(values: Iterable<string | number>, context: string) {
  const seen = new Set<string | number>()
  for (const value of values) {
    check(!seen.has(value), context, `重复项 ${value}`)
    seen.add(value)
  }
}

// Manifest paths start at the project root. Markup and CSS references start at the owning file.
export function resolveRef(owner: string, ref: string) {
  check(ref && !/^[a-z][\w+.-]*:|^\/|[\\\0]/i.test(ref), owner, `需要本地相对路径 ${ref}`)
  const file = posix.join(posix.dirname(owner), ref)
  check(file !== '..' && !file.startsWith('../'), owner, `路径越界 ${ref}`)
  return file
}

// Check every existing path component even for files that have not been created yet.
function projectPath(root: string, file: string, writing: boolean) {
  check(resolveRef('project.json', file) === file && !/[:?#]/.test(file), file, '清单路径需为规范的相对路径')
  let path = root
  const parts = file.split('/')
  for (const [index, part] of parts.entries()) {
    check(
      part && !part.startsWith('.') && !['node_modules', 'dist'].includes(part.toLowerCase()),
      file,
      '禁止引用隐藏文件、依赖目录或导出目录',
    )
    path = join(path, part)
    const stat = lstatSync(path, { throwIfNoEntry: false })
    if (writing && !stat) continue
    check(stat, file, '文件不存在')
    check(!stat.isSymbolicLink(), file, '禁止引用符号链接')
    check(index === parts.length - 1 ? stat.isFile() : stat.isDirectory(), file, '文件或目录类型错误')
  }
  return path
}

export function outputPath(root: string, file: string) {
  return projectPath(root, file, true)
}

export class ProjectFiles {
  readonly root: string
  readonly sources = new Map<string, Buffer>()
  readonly licenses = new Set<string>()

  constructor(directory: string) {
    this.root = realpathSync(directory)
  }

  read(file: string): Buffer {
    const cached = this.sources.get(file)
    if (cached) return cached
    const bytes = readFileSync(projectPath(this.root, file, false))
    this.sources.set(file, bytes)
    return bytes
  }

  json<T extends z.ZodTypeAny>(file: string, schema: T): z.output<T> {
    const text = this.read(file).toString()
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch (error) {
      throw new Error(`${file} · JSON 格式错误 ${error}`)
    }
    const result = schema.safeParse(raw)
    if (!result.success)
      throw new Error(
        result.error.issues.map((issue) => `${file} · ${issue.path.join('.')} · ${issue.message}`).join('\n'),
      )
    return result.data
  }

  unused(): string[] {
    const warnings: string[] = []
    const visit = (dir: string) => {
      for (const item of readdirSync(join(this.root, dir), { withFileTypes: true })) {
        if (item.name.startsWith('.')) continue
        const file = dir + '/' + item.name
        if (item.isDirectory()) visit(file)
        else if (/^(license|notice|copyright)([.-]|$)/i.test(item.name)) {
          this.read(file)
          this.licenses.add(file)
        } else if (!this.sources.has(file)) warnings.push(`未引用文件 ${file}`)
      }
    }
    for (const dir of ['assets', 'components', 'pages', 'tokens']) {
      if (lstatSync(join(this.root, dir), { throwIfNoEntry: false })?.isDirectory()) visit(dir)
    }
    return warnings.sort()
  }
}
