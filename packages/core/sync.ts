import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, posix, sep } from 'node:path'
import { z } from 'zod'
import postcss from 'postcss'
import { parse, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import { indexElements } from './elements.ts'
import { check, outputPath, ProjectFiles } from './files.ts'
import { publish } from './edit.ts'
import { prepareHtml } from './import.ts'
import { locate, patchSource, declarations } from './patch.ts'
import { readProject } from './project.ts'
import { id } from './schema.ts'

const hash = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const snapshot = z
  .object({
    version: z.literal(1),
    from: z.string(),
    html: digest,
    assets: z.record(z.string().startsWith('assets/imported/'), digest),
  })
  .strict()
type Prepared = ReturnType<typeof prepareHtml>
type Options = {
  directory: string
  root: string
  from: string
  id?: string
  selector?: string
  token?: string
  apply?: 'pull' | 'push'
  revision?: string
}

const baseline = (page: string) => 'sync/' + page + '.json'
function snapshotBytes(from: string, page: Prepared) {
  return Buffer.from(
    JSON.stringify(
      {
        version: 1,
        from: posix.normalize(from),
        html: hash(page.html),
        assets: Object.fromEntries([...page.assets].map(([file, bytes]) => [file, hash(bytes)])),
      },
      null,
      2,
    ) + '\n',
  )
}

// Published with the page. No machine-specific root, source contents or removed scripts in Git or dist.
export function importAssets(page: string, from: string, prepared: Prepared) {
  const assets = new Map(prepared.assets)
  assets.set(baseline(page), snapshotBytes(from, prepared))
  return assets
}

function review(options: Options, ...inputs: unknown[]) {
  const revision = hash(
    JSON.stringify([options.id, options.from, options.selector, options.token, ...inputs]),
  ).slice(0, 16)
  if (options.apply)
    check(options.revision === revision, 'revision', '先检查差异，再带上最新 --revision 应用')
  return revision
}

function label(el: DOM.Element) {
  if (
    !/^(?:h[1-6]|p|a|b|strong|i|em|span|div|small|li|dt|dd|th|td|label|button|legend|summary|figcaption)$/.test(
      el.tagName,
    ) ||
    !el.sourceCodeLocation?.endTag ||
    el.childNodes.some((n) => n.nodeName !== '#text')
  )
    return
  const value = el.childNodes.map((n) => ('value' in n ? n.value : '')).join('')
  if (!/\{\{|\$\{|<%/.test(value)) return value
}

function plain(source: string, selector: string) {
  const value = label(locate(source, selector, false))
  check(value !== undefined, selector, '仅同步纯文本标签，不支持模板表达式')
  return value
}

// Report locations, not full documents or potentially sensitive business copy.
function changedLabels(source: string, design: string) {
  function labels(text: string) {
    const entries = indexElements(parse(text, { sourceCodeLocationInfo: true }), text)
    const result = new Map<string, string>()
    for (const { node, ref } of entries) {
      if (!/^[#.\w-]/.test(ref.selector)) continue
      const value = label(node)
      if (value !== undefined) result.set(ref.selector, value)
    }
    return result
  }
  const originals = labels(source)
  const changed = [...labels(design)].filter(
    ([key, value]) => originals.has(key) && originals.get(key) !== value,
  )
  return { total: changed.length, selectors: changed.slice(0, 5).map(([key]) => key) }
}

function variable(source: string, token: string) {
  check(/^--[\w-]+$/.test(token), token, '需要主题变量名，例如 --accent')
  const roots = postcss.parse(source).nodes.filter((n) => n.type === 'rule' && n.selector === ':root')
  const root = roots[0]
  check(roots.length === 1 && root.type === 'rule', token, '需要唯一的顶层 :root')
  const items = root.nodes.filter((n) => n.type === 'decl' && n.prop === token)
  const item = items[0]
  check(items.length === 1 && item.type === 'decl', token, '需要两边已有的唯一主题变量')
  check(
    item.value.length <= 200 && !/[;{}\\]|\/\*|url\s*\(|image-set\s*\(/i.test(item.value),
    token,
    '仅同步简单主题值',
  )
  return item.value
}

// The only writer outside the design is an explicitly selected value in a single user-named file.
function writeBusiness(site: ProjectFiles, from: string, before: Buffer, text: string) {
  const file = outputPath(site.root, from)
  const stat = lstatSync(file)
  check(stat.isFile() && stat.nlink === 1, from, '仅更新普通文件')
  const stage = mkdtempSync(join(dirname(file), '.meldiko-sync-'))
  try {
    const temp = join(stage, 'next')
    writeFileSync(temp, text, { mode: stat.mode })
    check(readFileSync(outputPath(site.root, from)).equals(before), from, '业务文件已改变，请重新检查')
    renameSync(temp, file)
  } finally {
    rmSync(stage, { recursive: true, force: true })
  }
}

function valueSync(
  opts: Options,
  site: ProjectFiles,
  design: ProjectFiles,
  file: string,
  affected: string[],
) {
  const { from, selector, token, apply } = opts
  const business = site.read(from),
    local = design.read(file)
  for (const bytes of [business, local])
    check(Buffer.from(bytes.toString()).equals(bytes) && !bytes.includes(0), from, '需要 UTF-8 文本文件')
  const get = (bytes: Buffer) =>
    token ? variable(bytes.toString(), token) : plain(bytes.toString(), selector!)
  const sourceValue = get(business),
    designValue = get(local)
  const revision = review(opts, site.root, design.root, file, hash(business), hash(local), affected)
  const changed = sourceValue !== designValue
  if (changed && apply) {
    const push = apply === 'push'
    const target = (push ? business : local).toString()
    const value = push ? designValue : sourceValue
    const text = token
      ? declarations(target, { [token]: value }, true)
      : patchSource(target, [{ selector, text: value }])
    check(get(Buffer.from(text)) === value, file, '无法无损更新选中的值')
    if (push) writeBusiness(site, from, business, text)
    else publish(design.root, [{ file, text, expected: local }])
  }
  const preview = (s: string) => (s.length > 160 ? s.slice(0, 159) + '…' : s)
  return {
    ok: true,
    from,
    file,
    selector,
    token,
    affected,
    revision,
    changed,
    source: preview(sourceValue),
    design: preview(designValue),
    applied: (changed && apply) || false,
  }
}

export function syncSource(options: Options) {
  const { root, directory, token, selector, apply } = options
  const from = posix.normalize(options.from)
  options = { ...options, from }
  check(
    !lstatSync(directory).isSymbolicLink() && !lstatSync(root).isSymbolicLink(),
    from,
    '禁止通过符号链接同步',
  )
  const design = new ProjectFiles(directory),
    site = new ProjectFiles(root)
  const entry = outputPath(site.root, from)
  check(!entry.startsWith(design.root + sep), from, '业务文件必须在设计目录外')
  const bundle = readProject(design)
  const project = bundle.data.project
  if (token) {
    const target = options.id ? 'assets/imported/' + from : project.tokens
    check(
      !selector && /\.css$/i.test(from) && target,
      from,
      'token 需要业务 CSS 与项目主题或导入样式，请省略 selector',
    )
    const affected = project.pages
      .filter(
        (p) => p.kind === 'html' && (target === project.tokens || bundle.dependencies[p.id].includes(target)),
      )
      .map((p) => p.id)
    if (options.id) check(affected.includes(options.id), from, '目标画板未引用这份导入样式')
    return valueSync(options, site, design, target, affected)
  }
  check(options.id, from, '请用 --id 指定画板')
  const pageId = id.parse(options.id)
  const page = project.pages.find((p) => p.id === pageId)
  check(page?.kind === 'html' && /\.html?$/i.test(from), from, '需要 HTML 画板与业务 HTML')
  check(project.pages.filter((p) => p.src === page.src).length === 1, page.src, '多个画板共享源文件')
  if (selector) return valueSync(options, site, design, page.src, [page.id])
  check(apply !== 'push', from, '禁止整页回写业务文件，请用 selector 或 token 指定单个值')

  const prepared = prepareHtml(root, from, page.id)
  const record = baseline(page.id)
  const tracked = existsSync(outputPath(design.root, record))
  const base = tracked ? design.json(record, snapshot) : undefined
  check(!base || base.from === from, from, '与记录的导入入口不符')
  const next = snapshotBytes(from, prepared)
  const previous = tracked ? design.read(record) : undefined
  const changes: Parameters<typeof publish>[1] = []
  const differences: { file: string; status: string }[] = []
  const signatures: [string, string | null][] = []
  function compare(file: string, bytes: Buffer, prior?: string) {
    const local = existsSync(outputPath(design.root, file)) ? design.read(file) : undefined
    const current = local ? hash(local) : null
    const incoming = hash(bytes)
    signatures.push([file, current])
    if (incoming === current) return
    if (prior === incoming) differences.push({ file, status: 'design-changed' })
    else if (prior ? prior === current : tracked && !local) {
      changes.push({ file, text: bytes, create: !local, expected: local })
      differences.push({ file, status: local ? 'source-changed' : 'added' })
    } else differences.push({ file, status: prior ? 'conflict' : 'untracked' })
  }
  compare(page.src, Buffer.from(prepared.html), base?.html)
  for (const [file, bytes] of prepared.assets) compare(file, bytes, base?.assets[file])
  // An asset can still be used by another page. Detached files are never deleted.
  for (const file of Object.keys(base?.assets ?? {}))
    if (!prepared.assets.has(file)) differences.push({ file, status: 'detached' })
  const blocked = differences.some((d) => d.status === 'conflict' || d.status === 'untracked')
  const writes = new Set(changes.map((c) => c.file))
  const affected = project.pages
    .filter((p) => writes.has(p.src) || bundle.dependencies[p.id].some((f) => writes.has(f)))
    .map((p) => p.id)
  const revision = review(
    options,
    site.root,
    design.root,
    hash(next),
    previous && hash(previous),
    signatures,
    affected,
  )
  const updateBaseline = !previous?.equals(next)
  if (apply) {
    check(!blocked, from, '同一文件两端有改动或没有共同基线，请先逐项合并')
    if (updateBaseline) changes.push({ file: record, text: next, create: !tracked, expected: previous })
    if (changes.length) publish(design.root, changes)
  }
  return {
    ok: true,
    page: page.id,
    from,
    revision,
    tracked,
    differences,
    ...(differences.some((d) => d.file === page.src) && {
      textChanges: changedLabels(prepared.html, design.read(page.src).toString()),
    }),
    affected,
    blocked,
    updateBaseline,
    applied: apply && changes.length ? apply : false,
  }
}
