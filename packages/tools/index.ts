import { polishPage, trialPage } from './polish.ts'
import { designGuide, modeKeys } from './guide.ts'
import { execFile } from 'node:child_process'
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, parse, sep, extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { z } from 'zod'
import {
  addPage,
  readMemory,
  writeMemory,
  memoryEdit,
  checkJourneys,
  viewport,
  designSystem,
  guideContext,
  flow,
  id,
  initProject,
  loadProject,
  outputPath,
  prepareHtml,
  importAssets,
  syncSource,
  updatePage,
  updateShared,
  patches,
  inspectElement,
  inspectBoard,
  manifest,
  searchElements,
  affectedPages,
  readProject,
  type Project,
  ProjectFiles,
  type Bundle,
} from '@meldiko/core'
import { exportWithStats, screenshot, validateDesign, sampleAsset, launchBrowser } from '@meldiko/viewer'

// Without a client-supplied workspace, prefer the enclosing repository over nested packages.
export function projectRoot(cwd = process.cwd()) {
  let fallback
  for (let dir = cwd; dir !== parse(dir).root && dir !== homedir(); dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir
    if (basename(dir) === 'meldiko' && existsSync(join(dir, 'project.json'))) return dirname(dir)
    if (existsSync(join(dir, 'meldiko/project.json'))) return dir
    if (
      !fallback &&
      ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'pom.xml'].some((file) =>
        existsSync(join(dir, file)),
      )
    )
      fallback = dir
  }
  if (cwd === homedir() || cwd === parse(cwd).root)
    throw new Error('请在业务项目目录中启动 Meldiko 或显式指定工作区')
  return fallback ?? cwd
}

const project = z
  .object({
    directory: z.string().min(1).default('.').describe('默认项目根目录下的 meldiko/，可指定其中的子目录'),
  })
  .strict()
const name = z.string().trim().min(1)
const size = z.number().int().positive().max(8192).optional()
const placement = {
  section: id.optional().describe('分类 ID，省略时沿用项目首个分类'),
  sectionName: name.optional().describe('新分类的显示名称'),
  group: id.optional().describe('分组 ID，省略时沿用分类首个分组'),
  groupName: name.optional().describe('新分组的显示名称'),
}
const html = z.string().min(1).optional().describe('完整 HTML 文档，唯一的 main[data-page] 与画板 ID 一致')
const pageInput = {
  viewport: viewport.strict().nullable().optional().describe('独立画板宽高，null 恢复项目尺寸'),
  layoutGroup: id.nullable().optional().describe('同组的独立布局可在预览中互切'),
  id: id.describe('画板稳定 ID'),
  name: name.optional().describe('画板显示名称'),
  note: z.string().optional().describe('评审说明'),
  html,
  flow: flow.partial().strict().optional().describe('单页交互对象。传入的数组会替换原数组，省略的字段保留'),
}
const page = id.describe('画板 ID 或旧编号')
const init = project.extend({
  id: id.optional().describe('项目 ID，默认使用合法目录名或 design'),
  name: name.optional(),
  width: size,
  height: size,
  ...placement,
  page: id.optional().describe('初始画板 ID，默认 home'),
  pageName: name.optional(),
  flow: pageInput.flow,
  layoutGroup: id.optional(),
  html,
})
const add = project.extend({
  ...pageInput,
  ...placement,
  clone: id.optional().describe('同目录复制 HTML 画板及交互，填源 ID'),
})
const edits = patches
  .optional()
  .describe('按顺序唯一匹配。find+replace 或 selector 配 text/attrs/style，null 删除属性')
const revision = z
  .string()
  .regex(/^[0-9a-f]{12}$/)
  .optional()
  .describe('补丁基于的源码版本，过期则拒绝')
const update = project.extend({
  ...pageInput,
  patches: edits,
  revision,
  polish: z
    .object({ width: size, height: size, state: id.optional(), primary: id.optional() })
    .strict()
    .optional()
    .describe('离线试渲染局部补丁，评审提示减少且无新增才应用'),
})
const shared = project.extend({
  memory: memoryEdit.optional().describe('更新项目记忆，已有文件需 revision'),
  component: id.optional(),
  create: z.string().trim().min(1).optional(),
  patches: edits,
  revision,
  theme: z.record(z.string().nullable()).optional(),
})
const thumbnail = z.boolean().optional().describe('按需附缩略图供视觉模型查看')
const inspect = project.extend({
  style: z.boolean().optional().describe('按 guide 选一个场景或风格样稿，如“记账 瑞士网格”'),
  reference: name
    .optional()
    .describe('本地界面图片相对路径，估计配色、版式、文字层级与间距。可加 guide、page'),
  asset: name.optional().describe('单独分析设计目录内的本地图片，返回取色与放字建议'),
  thumbnail,
  memory: z.boolean().optional().describe('读取产品、设计记忆与 revision'),
  directions: z.number().int().min(2).max(3).optional().describe('配合 guide 给出 2–3 种构图方案'),
  examples: z.boolean().optional(),
  guide: name.max(400).optional().describe('产品与任务关键词。compact 取设计建议，page 引用已有画板'),
  mode: z.enum(modeKeys).optional(),
  system: z.boolean().optional().describe('按页列出设计变量和共享组件，支持 query、limit、offset'),
  page: page.optional(),
  query: name.optional().describe('按画板 ID 或名称筛选简表'),
  compact: z.boolean().optional(),
  text: name.optional(),
  role: name.optional(),
  target: id.optional(),
  limit: z.number().int().positive().max(100).optional(),
  offset: z.number().int().nonnegative().optional(),
  selector: z.string().min(1).optional(),
  component: id.optional(),
  theme: z.boolean().optional(),
})
const viewOptions = { state: id.optional().describe('指定 HTML 画板状态'), width: size, height: size }
const validate = project.extend({
  trial: patches
    .optional()
    .describe('指定 page，按 page_update 的补丁试排，对照前后，不写入。thumbnail 返回原稿、试稿两张图'),
  revision,
  crossPage: z.boolean().optional().describe('仅检查同尺寸 HTML 画板间的样式差异，包含离线渲染'),
  aesthetic: z.boolean().optional().describe('截图取色并检查首屏排版和裁切，包含 review'),
  thumbnail,
  review: z.boolean().optional().describe('评审指定 HTML 画板的首屏与操作，包含视觉检查'),
  primary: id.optional().describe('首屏应可见的 data-action，配合 review'),
  journeys: z.boolean().optional().describe('从 page 或首张画板检查流程入口和出口'),
  state: viewOptions.state,
  visual: z.boolean().optional().describe('对可信 HTML 画板执行离线视觉检查，默认仅检查结构与样式'),
  page: page.optional(),
  width: size,
  height: size,
  reference: name.optional().describe('同尺寸 PNG 的项目内相对路径，需 visual 和 page'),
  limit: z.number().int().positive().max(100).optional(),
  offset: z.number().int().nonnegative().optional(),
})
const deliver = project.extend({
  refresh: z.boolean().optional().describe('强制重拍所有自动缩略图'),
})
const preview = deliver.extend({
  compare: page.optional().describe('与 page 同尺寸对照的另一张 HTML 画板 ID'),
  ...viewOptions,
  page: page.optional(),
  section: id.optional().describe('分类或分组 ID，与 page 互斥'),
  open: z.boolean().optional().describe('显式请求在本机默认浏览器中打开'),
})
const shot = project.extend({
  state: viewOptions.state,
  page,
  clip: z
    .object({
      x: z.number().int().nonnegative(),
      y: z.number().int().nonnegative(),
      width: z.number().int().positive(),
      height: z.number().int().positive(),
    })
    .strict()
    .optional()
    .describe('局部截图，可直接传 audit 提示的 clip（CSS 像素）'),
  width: size,
  height: size,
  scale: z.number().int().min(1).max(3).default(1).describe('PNG 像素倍率'),
  output: z.string().min(1).optional().describe('项目内新 PNG 的相对路径，默认更新 screenshots/<id>.png'),
})

function summary(bundle: Bundle) {
  const { project, motions } = bundle.data
  return {
    ok: true,
    id: project.id,
    name: project.name,
    viewport: project.viewport,
    pages: project.pages.length,
    html: project.pages.filter((p) => p.kind === 'html').length,
    motions: motions.items.length,
    warnings: bundle.warnings,
  }
}

function findPage({ pages }: Project, key: string) {
  const found = pages.find((p) => p.id === key) ?? pages.find((p) => p.number === Number(key))
  if (!found) throw new Error('画板不存在 ' + key)
  return found
}

// Suggest only close opaque swatches, and leave deciding their roles to the project.
function matchTheme(colors: Record<string, string>, tokens?: Record<string, string>) {
  const matches: Record<string, string> = {}
  if (!tokens) return matches
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  for (const [role, value] of Object.entries(colors)) {
    const ref = rgb(value)
    let closest = 24
    for (const [name, token] of Object.entries(tokens)) {
      const hex = token.replace(/^#([\da-f])([\da-f])([\da-f])$/i, '#$1$1$2$2$3$3')
      if (!/^#[\da-f]{6}$/i.test(hex)) continue
      const distance = Math.hypot(...rgb(hex).map((v, i) => v - ref[i]))
      if (distance >= closest) continue
      matches[role] = name
      closest = distance
    }
  }
  return matches
}

async function inspectImage(
  directory: string,
  file: string,
  thumbnail?: boolean,
  kind: 'asset' | 'reference' = 'asset',
  tokens?: Record<string, string>,
) {
  const mime = new Map([
    ['.png', 'image/png'],
    ['.jpg', 'image/jpeg'],
    ['.jpeg', 'image/jpeg'],
    ['.webp', 'image/webp'],
    ['.svg', 'image/svg+xml'],
    ['.avif', 'image/avif'],
  ]).get(extname(file).toLowerCase())
  if (!mime) throw new Error(kind + ' 支持 PNG、JPEG、WebP、SVG 或 AVIF')
  const files = new ProjectFiles(directory)
  const stat = lstatSync(outputPath(files.root, file))
  if (!stat.isFile() || stat.size > 12 * 1024 * 1024) throw new Error(kind + ' 需要不超过 12 MB 的图片文件')
  const { sample, preview } = await sampleAsset(files.read(file), mime, thumbnail, kind === 'reference')
  const closeTokens = 'colors' in sample ? matchTheme(sample.colors, tokens) : {}
  return {
    ok: true,
    [kind]: {
      ...sample,
      ...(Object.keys(closeTokens).length && { closeTokens }),
      ...(mime === 'image/svg+xml' && { vector: true }),
    },
    ...(preview && { thumbnail: preview }),
  }
}

// Only the bundled catalog URL can reach this renderer, never a project-supplied URL.
async function samplePreview(url: string) {
  const browser = await launchBrowser()
  try {
    const tab = await browser.newPage({
      offline: true,
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 0.75,
    })
    await tab.goto(url)
    return (await tab.locator('#canvas').screenshot({ timeout: 5000 })).toString('base64')
  } finally {
    await browser.close()
  }
}

async function inspectProject(args: z.output<typeof inspect>) {
  const {
    directory,
    page,
    query,
    compact,
    selector,
    component,
    theme,
    text,
    role,
    target,
    limit,
    offset = 0,
  } = args
  if (args.asset) {
    if (Object.keys(args).some((k) => !['directory', 'asset', 'thumbnail'].includes(k)))
      throw new Error('asset 仅支持 thumbnail')
    return inspectImage(directory, args.asset, args.thumbnail)
  }
  if (args.thumbnail && !args.style && !args.reference)
    throw new Error('thumbnail 需要 style、asset 或 reference')
  if (args.memory) {
    if (Object.keys(args).some((k) => !['directory', 'memory', 'compact'].includes(k)))
      throw new Error('memory 仅支持 compact')
    return { ok: true, memory: readMemory(directory, compact) }
  }
  if (args.guide || args.reference) {
    if (!args.guide && (args.mode || args.limit || args.examples || args.directions || args.style))
      throw new Error('mode、limit、examples、directions 和 style 需要 guide')
    if (
      Object.keys(args).some(
        (k) =>
          ![
            'directory',
            'guide',
            'reference',
            'mode',
            'limit',
            'examples',
            'directions',
            'style',
            'thumbnail',
            'compact',
            'page',
          ].includes(k),
      )
    )
      throw new Error(
        'guide 或 reference 仅支持 mode、limit、examples、directions、style、thumbnail、compact 和 page',
      )
    const concise = compact ?? Boolean(page || args.reference)
    const memory = existsSync(join(directory, 'project.json')) ? readMemory(directory, true) : undefined
    let context
    if (page || (concise && memory)) {
      const files = new ProjectFiles(directory)
      const project = files.json('project.json', manifest)
      context = guideContext(files, project, page ? findPage(project, page) : undefined)
    }
    const guide = args.guide
      ? designGuide(args.guide, { ...args, compact: concise }, memory?.preferences, context)
      : undefined
    return {
      ...(guide ?? (context && { reuse: context })),
      ...(args.reference
        ? await inspectImage(directory, args.reference, args.thumbnail, 'reference', context?.tokens)
        : args.thumbnail &&
          guide?.style &&
          'id' in guide.style && { thumbnail: await samplePreview(guide.style.url) }),
      ...(memory && (memory.product || memory.design || memory.preferences) && { memory }),
    }
  }
  if (args.mode || args.examples || args.directions || args.style)
    throw new Error('mode、examples、directions 和 style 需要 guide')
  const search = Boolean(text || role || target)
  const paged = limit !== undefined || args.offset !== undefined
  if ([page, component, theme].filter(Boolean).length > 1) throw new Error('page、component、theme 互斥')
  if (args.system && (page || component || theme || selector || search))
    throw new Error('system 仅支持 query、compact 和分页')
  if (query && (page || component || theme || selector || search))
    throw new Error('query 仅用于画板或规范列表')
  if (search && (component || theme || selector)) throw new Error('元素搜索可用 page 限定范围')
  if (selector && !page && !component) throw new Error('selector 需要 page 或 component')
  if (page && !search && paged) throw new Error('单页读取无需分页')
  const files = new ProjectFiles(directory)
  const project = files.json('project.json', manifest)
  const pages = page ? [findPage(project, page)] : project.pages
  const paginate = <T>(items: T[], size: number) => ({
    items: items.slice(offset, offset + size),
    meta: {
      total: items.length,
      ...(offset + size < items.length ? { next: offset + size } : {}),
    },
  })
  if (args.system) {
    const { tokens, components, theme: source } = designSystem(readProject(files))
    const term = query?.toLowerCase()
    const entries = [...tokens, ...components].filter(
      (item) =>
        !term ||
        ('name' in item ? [item.name, item.group, item.value] : [item.id, '组件']).some((v) =>
          v.toLowerCase().includes(term),
        ),
    )
    const { items, meta } = paginate(entries, limit ?? 12)
    return { ok: true, theme: source, tokens: tokens.length, components: components.length, ...meta, items }
  }
  if (search)
    return { ok: true, ...searchElements(files, project, pages, { text, role, target }, offset, limit ?? 5) }
  if (component || theme) {
    const file = component ? 'components/' + component + '.html' : project.tokens
    if (!file) throw new Error('未声明主题')
    const source = files.read(file).toString()
    const info = selector ? inspectElement(source, selector, true) : compact || paged ? {} : { source }
    const ids = affectedPages(files, pages, component)
    const { items: affected, meta } = paginate(ids, limit ?? (selector ? 3 : paged ? 20 : ids.length))
    return { ok: true, affected, ...(paged || selector ? meta : {}), ...info }
  }
  if (selector) {
    const board = pages[0]
    if (board.kind !== 'html') throw new Error('需要 HTML 画板')
    return { ok: true, ...inspectElement(files.read(board.src).toString(), selector) }
  }
  if (query || compact || paged) {
    const term = query?.toLowerCase()
    const filtered = term
      ? pages.filter((p) => p.id.includes(term) || p.name.toLowerCase().includes(term))
      : pages
    const { items, meta } = paginate(filtered, limit ?? (paged ? 20 : filtered.length))
    return {
      ok: true,
      ...(paged ? meta : {}),
      boards: items.map((p) => ({
        id: p.id,
        name: p.name,
        ...(!query ? { kind: p.kind } : {}),
        ...(page ? inspectBoard(files, project, p) : {}),
      })),
    }
  }
  // Preserve the detailed, fully validated legacy response for unfiltered clients.
  const bundle = readProject(files)
  const { flows } = bundle.data
  const boards = pages.map(({ id, name, kind, src, note, number, viewport, layoutGroup }) => ({
    ...(viewport && { viewport }),
    ...(layoutGroup && { layoutGroup }),
    id,
    name,
    kind,
    src,
    note,
    number,
    dependencies: bundle.dependencies[id],
    flow: flows[id],
    ...(page && kind === 'html' ? { source: bundle.sources.get(src)!.toString() } : {}),
  }))
  return { ...summary(bundle), sections: project.sections, boards }
}

async function openPreview({
  directory,
  page,
  section,
  compare,
  open,
  refresh,
  state,
  width,
  height,
}: z.output<typeof preview>) {
  const bundle = loadProject(directory)
  if (page && section) throw new Error('page 和 section 只能指定一个')
  const match = bundle.data.project.sections.some(
    (s) => s.id === section || s.groups.some((g) => g.id === section),
  )
  if (section && !match) throw new Error('分类或分组不存在 ' + section)
  const selected = page ? findPage(bundle.data.project, page) : undefined
  let anchor = selected ? 'page-' + selected.id : (section ?? 'all')
  if (state || width || height || compare) {
    if (selected?.kind !== 'html') throw new Error('切换状态或尺寸需要 HTML 画板')
    if (state && !bundle.data.flows[selected.id].states?.some((s) => s.id === state))
      throw new Error('未定义画板状态 ' + state)
    const query = new URLSearchParams()
    if (compare) {
      const other = findPage(bundle.data.project, compare)
      if (other.kind !== 'html' || other.id === selected.id) throw new Error('compare 请选择另一张 HTML 画板')
      query.set('compare', other.id)
    }
    if (state) query.set('state', state)
    if (width) query.set('width', String(width))
    if (height) query.set('height', String(height))
    anchor += '?' + query
  }
  ignorePreview(bundle.root)
  const { entry, thumbnails, audit } = await exportWithStats(bundle, refresh)
  const url = pathToFileURL(entry).href + '#' + anchor
  const result = { ...summary(bundle), entry, url, thumbnails, audit }
  if (!open) return result
  try {
    const launch = promisify(execFile)
    if (process.platform === 'darwin') await launch('open', [url])
    else if (process.platform === 'win32') await launch('rundll32.exe', ['url.dll,FileProtocolHandler', url])
    else await launch('xdg-open', [url])
    return { ...result, opened: true }
  } catch {
    // The export succeeded even if the host has no desktop or default browser.
    return {
      ...result,
      opened: false,
      warnings: [...result.warnings, '无法自动打开浏览器，请双击 ' + entry],
    }
  }
}

async function capture({
  directory,
  page,
  width,
  height,
  scale,
  output,
  clip,
  state,
}: z.output<typeof shot>) {
  const bundle = loadProject(directory)
  const board = findPage(bundle.data.project, page)
  const file = output ?? 'screenshots/' + board.id + (clip ? '.clip.png' : '.png')
  const target = outputPath(bundle.root, file)
  if (!/\.png$/i.test(file)) throw new Error('截图路径需要以 .png 结尾')
  if (bundle.sources.has(file) || (output && existsSync(target)))
    throw new Error('截图文件已存在或被项目引用，未覆盖 ' + file)
  const design = board.viewport ?? bundle.data.project.viewport
  const viewport = { width: width ?? design.width, height: height ?? design.height }
  const png = await screenshot(bundle, board, viewport, scale, clip, state)
  outputPath(bundle.root, file)
  const parent = dirname(target)
  mkdirSync(parent, { recursive: true })
  if (output) writeFileSync(target, png, { flag: 'wx' })
  else {
    const stage = mkdtempSync(join(parent, '.capture-'))
    try {
      writeFileSync(join(stage, 'shot.png'), png)
      renameSync(join(stage, 'shot.png'), target)
    } finally {
      rmSync(stage, { recursive: true, force: true })
    }
  }
  return {
    ...summary(bundle),
    page: board.id,
    ...(state && { state }),
    output: target,
    width: (clip ?? viewport).width * scale,
    height: (clip ?? viewport).height * scale,
    scale,
  }
}

// Keep the schema, command name and handler together so the CLI and MCP cannot drift.
function tool<S extends z.AnyZodObject>(
  command: string,
  description: string,
  schema: S,
  run: (args: z.output<S>) => Record<string, unknown> | Promise<Record<string, unknown>>,
) {
  const readOnly = command === 'inspect' || command === 'validate'
  async function execute(raw: unknown) {
    return run(schema.parse(raw))
  }
  return { command, description, schema, execute, readOnly }
}
// Keep the rule local to the design, including separate designs under meldiko/.
function ignorePreview(root: string) {
  if (!root.split(sep).includes('meldiko')) return
  const file = join(root, '.gitignore')
  const stat = lstatSync(file, { throwIfNoEntry: false })
  if (!stat) {
    writeFileSync(file, '/dist/\n', { flag: 'wx' })
    return
  }
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('无法安全更新 ' + file)
  const source = readFileSync(file, 'utf8')
  if (source.includes('\0')) throw new Error('请使用 UTF-8 编码的 ' + file)
  if (/^\/?dist\/$/m.test(source)) return
  const newline = source.includes('\r\n') ? '\r\n' : '\n'
  appendFileSync(file, (source && !source.endsWith('\n') ? newline : '') + '/dist/' + newline)
}

// Import reads business files under an explicit local source root. Do not expose
// this operation on the MCP server, which only has access to the design folder.
export const importCommand = tool(
  'import',
  '从本地已有 HTML 补建画板',
  project.extend({
    root: name.default('.'),
    from: name,
    id,
    name: name.optional(),
    width: size,
    height: size,
    ...placement,
  }),
  ({ directory, root, from, id, name, width, height, ...placement }) => {
    const existing = existsSync(join(directory, 'project.json'))
    if (existing && (width || height)) throw new Error('已有设计沿用原视口，请省略 width 和 height')
    if (lstatSync(directory, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error('禁止通过符号链接导入设计')
    const prepared = prepareHtml(root, from, id)
    const { html, assets, title, removed } = prepared
    const pageName = name ?? (title || id)
    const input = { ...placement, html, assets: importAssets(id, from, prepared) }
    const bundle = existing
      ? addPage(directory, { ...input, id, name: pageName })
      : initProject(directory, { ...input, page: id, pageName, width, height })
    ignorePreview(bundle.root)
    return { ...summary(bundle), page: id, assets: assets.size, removed, directory: bundle.root }
  },
)

// A business root must be supplied locally. Never register this command as an MCP tool.
export const syncCommand = tool(
  'sync',
  '检查代码与画板差异，按指定方向同步',
  project.extend({
    root: name,
    from: name,
    id: id.optional(),
    selector: name.optional(),
    token: name.optional(),
    apply: z.enum(['pull', 'push']).optional(),
    revision: z
      .string()
      .regex(/^[a-f0-9]{16}$/)
      .optional(),
  }),
  syncSource,
)

export const operations = {
  project_init: tool(
    'init',
    '创建包含一张 HTML 画板和主题的项目，默认 390 × 844。保留无关文件，拒绝覆盖已有源码。',
    init,
    (args) => {
      const bundle = initProject(args.directory, args)
      ignorePreview(bundle.root)
      return { ...summary(bundle), directory: bundle.root, page: bundle.data.project.pages[0].id }
    },
  ),
  project_inspect: tool(
    'inspect',
    '用 query 搜画板或 limit 取简表。text/role/target 搜元素，可加 page，默认 5 条，next 传给 offset。page 或 component 加 selector 局部读，单独 page 读整页。',
    inspect,
    inspectProject,
  ),
  page_add: tool(
    'page add',
    '添加 HTML 画板，可同时建立分类、分组和交互。省略 html 时生成起始页。',
    add,
    (args) => ({
      ...summary(addPage(args.directory, args)),
      page: args.id,
    }),
  ),
  page_update: tool(
    'page update',
    '局部修改优先 patches，勿重发整页 html。可同时更新 flow。',
    update,
    (args) => {
      if (args.polish) {
        if (
          !args.patches ||
          args.html ||
          args.flow ||
          args.name ||
          args.note !== undefined ||
          args.viewport !== undefined ||
          args.layoutGroup !== undefined
        )
          throw new Error('polish 只配合局部 patches 使用')
        return polishPage(args.directory, args.id, args.patches, args.polish, args.revision)
      }
      const bundle = updatePage(args.directory, args)
      return args.patches ? { ok: true, page: args.id } : { ...summary(bundle), page: args.id }
    },
  ),
  shared_update: tool(
    'shared',
    '用 component 新建或修改片段，用 theme 更新变量，用 memory 记录已确认的项目约定。',
    shared,
    (args) => {
      if (args.memory) {
        if (args.component || args.create || args.theme || args.patches)
          throw new Error('memory 不能与组件或主题混用')
        return writeMemory(args.directory, args.memory, args.revision)
      }
      return updateShared(args.directory, args)
    },
  ),
  project_validate: tool(
    'validate',
    '检查结构与一致性。visual 检查布局，aesthetic 审稿，trial 只读试排局部补丁。',
    validate,
    async ({ directory, page, reference, journeys, trial, revision, ...options }) => {
      if (trial) {
        if (
          !page ||
          reference ||
          journeys ||
          options.crossPage ||
          options.limit !== undefined ||
          options.offset !== undefined
        )
          throw new Error('trial 需要 page，仅支持单页、单一视口与状态的完整对照')
        const bundle = loadProject(directory)
        const { width, height, state, primary, thumbnail } = options
        return trialPage(
          directory,
          bundle,
          findPage(bundle.data.project, page).id,
          trial,
          { width, height, state, primary, thumbnail },
          revision,
        )
      }
      if (revision) throw new Error('revision 需要 trial')
      if (options.crossPage) {
        if (page || reference || options.review || options.aesthetic || options.state)
          throw new Error('crossPage 需要多页检查，请省略单页参数')
        options.visual = true
      }
      if (options.thumbnail && !options.aesthetic) throw new Error('thumbnail 需要 aesthetic')
      if (options.aesthetic) options.review = true
      if (options.primary && !options.review) throw new Error('primary 需要 review')
      if (options.review) options.visual = true
      if (options.state && (!page || !options.visual)) throw new Error('状态检查需要 page 和 visual')
      if (!options.visual && (reference || options.width || options.height))
        throw new Error('对照图和视口参数需要 visual')
      if (reference && (!page || !/\.png$/i.test(reference)))
        throw new Error('reference 需要指定画板和项目内的 PNG 文件')
      const bundle = loadProject(directory)
      const result = await validateDesign(bundle, {
        ...options,
        page: page ? findPage(bundle.data.project, page) : undefined,
        reference: reference ? new ProjectFiles(directory).read(reference) : undefined,
      })
      return {
        ...summary(bundle),
        ...result,
        ...(journeys && {
          journeys: checkJourneys(
            bundle,
            page ? findPage(bundle.data.project, page) : bundle.data.project.pages[0],
            options.limit,
            options.offset,
          ),
        }),
      }
    },
  ),
  preview_open: tool('preview', '导出本地预览，支持总览、分组、单页或双画板对照。', preview, openPreview),
  screenshot_capture: tool(
    'screenshot',
    '离线渲染指定画板并保存 PNG。省略宽高时使用设计视口。',
    shot,
    capture,
  ),
  project_export: tool(
    'export',
    '将可信项目导出到 dist 并返回入口，整体替换之前的导出。',
    deliver,
    async ({ directory, refresh }) => {
      const bundle = loadProject(directory)
      ignorePreview(bundle.root)
      return { ...summary(bundle), ...(await exportWithStats(bundle, refresh)) }
    },
  ),
}

export function failure(error: unknown) {
  const message =
    error instanceof z.ZodError
      ? error.issues.map((i) => i.path.join('.') + ' · ' + i.message).join('\n')
      : error instanceof Error
        ? error.message
        : String(error)
  return { ok: false, error: message }
}
