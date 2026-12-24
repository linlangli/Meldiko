import { existsSync } from 'node:fs'
import { z } from 'zod'
import { ProjectFiles, check, outputPath } from './files.ts'
import { revision } from './elements.ts'
import { publish } from './edit.ts'
import { manifest } from './schema.ts'

const note = z
  .string()
  .trim()
  .min(1)
  .max(2400)
  .refine((s) => !s.includes('<!-- meldiko:'), '请勿使用保留标记')
const preferenceKey = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/)
const preferenceValue = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((s) => !/[\r\n]|<!-- meldiko:/.test(s))
export const memoryEdit = z
  .object({
    product: note.optional(),
    design: note.optional(),
    preferences: z.record(preferenceKey, preferenceValue.nullable()).optional(),
  })
  .strict()
const docs = { product: 'PRODUCT.md', design: 'DESIGN.md' }
type Doc = keyof typeof docs

function section(source: string, key: string) {
  const open = '<!-- meldiko:' + key + ' -->',
    close = '<!-- meldiko:/' + key + ' -->'
  const start = source.indexOf(open),
    end = source.indexOf(close)
  check(
    (start < 0 && end < 0) ||
      (start >= 0 && end > start && source.lastIndexOf(open) === start && source.lastIndexOf(close) === end),
    key,
    '记忆标记不完整或重复，请检查原文',
  )
  const value = start < 0 ? '' : source.slice(start + open.length, end).trim()
  check(!value.includes('<!-- meldiko:'), key, '记忆段落不能嵌套，请检查原文')
  const rest = start < 0 ? source : source.slice(0, start) + source.slice(end + close.length)
  function replace(text: string) {
    if (start < 0 && !text) return source
    const eol = source.includes('\r\n') ? '\r\n' : '\n'
    const block = text ? open + eol + text.replace(/\r?\n/g, eol) + eol + close : ''
    return start < 0
      ? source + (source.trim() ? eol + eol : '') + block + eol
      : source.slice(0, start) + block + source.slice(end + close.length)
  }
  return { value, rest, replace }
}

function preferences(source: string) {
  const block = section(source, 'preferences')
  const values = new Map<string, string>()
  if (block.value)
    for (const line of block.value.split(/\r?\n/)) {
      const match = /^- ([^:]+): (.+)$/.exec(line)
      check(match && !values.has(match[1]), docs.design, '偏好格式应为每行一条，键不可重复')
      values.set(preferenceKey.parse(match[1]), preferenceValue.parse(match[2]))
    }
  check(values.size <= 8, docs.design, '偏好数量不能超过 8 条')
  return { rest: block.rest, values }
}

function snapshot(directory: string) {
  const files = new ProjectFiles(directory)
  files.json('project.json', manifest)
  function load(key: Doc) {
    const file = docs[key]
    const create = !existsSync(outputPath(files.root, file))
    const source = create ? '' : files.read(file).toString()
    return { file, create, source, ...section(source, key) }
  }
  const product = load('product'),
    design = load('design')
  const version = revision(JSON.stringify([product, design].map((d) => (d.create ? null : d.source))))
  // Parse every managed block before an edit, even if only PRODUCT.md will change.
  return { product, design, version, prefs: preferences(design.rest) }
}

export function readMemory(directory: string, compact = false) {
  const {
    product,
    design,
    version,
    prefs: { rest, values },
  } = snapshot(directory)
  const format = (d: typeof product) => {
    const excerpt = d.rest.trim()
    if (!d.value && !excerpt) return
    return {
      ...(d.value && { note: d.value.slice(0, compact ? 320 : 2400) }),
      ...(excerpt && { existing: excerpt.slice(0, compact ? 180 : 800) }),
      ...(d.value.length > (compact ? 320 : 2400) || excerpt.length > (compact ? 180 : 800)
        ? { truncated: true }
        : {}),
    }
  }
  return {
    revision: version,
    product: format(product),
    design: format({ ...design, rest }),
    ...(values.size && { preferences: Object.fromEntries(values) }),
  }
}

export function writeMemory(directory: string, edit: z.output<typeof memoryEdit>, expected?: string) {
  const snapshotBefore = snapshot(directory)
  const { product, design, version } = snapshotBefore
  check(
    expected === version || (!expected && product.create && design.create),
    'memory',
    '请用 inspect --memory 获取最新 revision',
  )
  const changes = []
  for (const key of ['product', 'design'] as const) {
    const doc = snapshotBefore[key]
    const note = edit[key]
    if (note !== undefined) check(doc.value.length <= 2400, doc.file, '原文超出可编辑长度，请先检查文件')
    let text = note === undefined ? doc.source : doc.replace(note)
    if (key === 'design' && edit.preferences) {
      const { values } = snapshotBefore.prefs
      for (const [k, v] of Object.entries(edit.preferences)) {
        if (v === null) values.delete(k)
        else values.set(k, v)
      }
      check(values.size <= 8, doc.file, '最多 8 条项目偏好，请合并或移除旧偏好')
      text = section(text, 'preferences').replace([...values].map(([k, v]) => '- ' + k + ': ' + v).join('\n'))
    }
    if (text === doc.source) continue
    changes.push({
      file: doc.file,
      create: doc.create,
      text,
      ...(!doc.create && { revision: revision(doc.source) }),
    })
  }
  check(
    edit.product || edit.design || Object.keys(edit.preferences ?? {}).length,
    'memory',
    '未指定要写入的内容',
  )
  if (changes.length) publish(directory, changes)
  return { ok: true, updated: changes.map((c) => c.file), revision: readMemory(directory).revision }
}
