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
import { basename, dirname, join, parse, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { z } from 'zod'
import {
  addPage,
  flow,
  id,
  initProject,
  loadProject,
  outputPath,
  updatePage,
  updateShared,
  patches,
  inspectElement,
  ProjectFiles,
  type Bundle,
} from '@meldiko/core'
import { exportProject, screenshot } from '@meldiko/viewer'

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
const update = project.extend({ ...pageInput, patches: edits })
const shared = project.extend({
  component: id.optional(),
  create: z.string().trim().min(1).optional(),
  patches: edits,
  theme: z.record(z.string().nullable()).optional(),
})
const inspect = project.extend({
  page: page.optional(),
  query: name.optional().describe('按画板 ID 或名称筛选简表'),
  compact: z.boolean().optional(),
  selector: z.string().min(1).optional(),
  component: id.optional(),
  theme: z.boolean().optional(),
})
const preview = project.extend({
  page: page.optional(),
  section: id.optional().describe('分类或分组 ID，与 page 互斥'),
  open: z.boolean().optional().describe('显式请求在本机默认浏览器中打开'),
})
const shot = project.extend({
  page,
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

function findPage(bundle: Bundle, key: string) {
  const { pages } = bundle.data.project
  const found = pages.find((p) => p.id === key) ?? pages.find((p) => p.number === Number(key))
  if (!found) throw new Error('画板不存在 ' + key)
  return found
}

function inspectProject({
  directory,
  page,
  query,
  compact,
  selector,
  component,
  theme,
}: z.output<typeof inspect>) {
  const bundle = loadProject(directory)
  const { project, flows } = bundle.data
  if ([page, component, theme].filter(Boolean).length > 1) throw new Error('page、component、theme 互斥')
  if (query) {
    if (page || component || theme || selector) throw new Error('query 仅用于画板列表')
    const term = query.toLowerCase()
    return {
      ok: true,
      boards: project.pages
        .filter((p) => p.id.includes(term) || p.name.toLowerCase().includes(term))
        .map(({ id, name }) => ({ id, name })),
    }
  }
  if (selector && !page && !component) throw new Error('selector 需要 page 或 component')
  if (component || theme) {
    const file = component ? 'components/' + component + '.html' : project.tokens
    if (!file) throw new Error('未声明主题')
    const source = (bundle.sources.get(file) ?? new ProjectFiles(directory).read(file)).toString()
    const affected = project.pages.filter((p) => bundle.dependencies[p.id].includes(file)).map((p) => p.id)
    return {
      ok: true,
      affected,
      ...(selector ? inspectElement(source, selector, true) : compact ? {} : { source }),
    }
  }
  const pages = page ? [findPage(bundle, page)] : project.pages
  if (selector) {
    const target = pages[0]
    if (target.kind !== 'html') throw new Error('需要 HTML 画板')
    return { ok: true, ...inspectElement(bundle.sources.get(target.src)!.toString(), selector) }
  }
  if (compact)
    return {
      ok: true,
      boards: pages.map(({ id, name, kind }) => ({
        id,
        name,
        kind,
        ...(page ? { dependencies: bundle.dependencies[id], flow: flows[id] } : {}),
      })),
    }
  const boards = pages.map(({ id, name, kind, src, note, number }) => ({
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

async function openPreview({ directory, page, section, open }: z.output<typeof preview>) {
  const bundle = loadProject(directory)
  if (page && section) throw new Error('page 和 section 只能指定一个')
  const match = bundle.data.project.sections.some(
    (s) => s.id === section || s.groups.some((g) => g.id === section),
  )
  if (section && !match) throw new Error('分类或分组不存在 ' + section)
  const anchor = page ? 'page-' + findPage(bundle, page).id : (section ?? 'all')
  ignorePreview(bundle.root)
  const entry = await exportProject(bundle)
  const url = pathToFileURL(entry).href + '#' + anchor
  const result = { ...summary(bundle), entry, url }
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

async function capture({ directory, page, width, height, scale, output }: z.output<typeof shot>) {
  const bundle = loadProject(directory)
  const board = findPage(bundle, page)
  const file = output ?? 'screenshots/' + board.id + '.png'
  const target = outputPath(bundle.root, file)
  if (!/\.png$/i.test(file)) throw new Error('截图路径需要以 .png 结尾')
  if (bundle.sources.has(file) || (output && existsSync(target)))
    throw new Error('截图文件已存在或被项目引用，未覆盖 ' + file)
  const design = bundle.data.project.viewport
  const viewport = { width: width ?? design.width, height: height ?? design.height }
  const png = await screenshot(bundle, board, viewport, scale)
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
    output: target,
    width: viewport.width * scale,
    height: viewport.height * scale,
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
    '优先 compact:true 列画板；page 或 component 配 selector 仅读唯一 #id、.class、标签、[属性=值]。theme:true 读主题。单独 page 返回整页。',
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
      const bundle = updatePage(args.directory, args)
      return args.patches ? { ok: true, page: args.id } : { ...summary(bundle), page: args.id }
    },
  ),
  shared_update: tool(
    'shared',
    '组件用 component + create 片段或 patches；主题用 theme 传 :root 变量字典。返回受影响画板。',
    shared,
    (args) => updateShared(args.directory, args),
  ),
  project_validate: tool('validate', '检查项目清单、资源、组件、画板和交互引用。', project, ({ directory }) =>
    summary(loadProject(directory)),
  ),
  preview_open: tool(
    'preview',
    '重新导出可信项目，返回总览、分类、分组或指定画板的本地预览 URL。',
    preview,
    openPreview,
  ),
  screenshot_capture: tool(
    'screenshot',
    '离线渲染指定画板并保存 PNG。省略宽高时使用设计视口。',
    shot,
    capture,
  ),
  project_export: tool(
    'export',
    '将可信项目导出到 dist 并返回入口，整体替换之前的导出。',
    project,
    async ({ directory }) => {
      const bundle = loadProject(directory)
      ignorePreview(bundle.root)
      return { ...summary(bundle), entry: await exportProject(bundle) }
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
