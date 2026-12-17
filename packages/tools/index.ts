import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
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
  type Bundle,
} from '@meldiko/core'
import { exportProject, screenshot } from '@meldiko/viewer'

const project = z
  .object({
    directory: z.string().min(1).default('.').describe('含 project.json 的项目目录，初始化时为目标目录'),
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
const add = project.extend({ ...pageInput, ...placement })
const update = project.extend(pageInput)
const inspect = project.extend({ page: page.optional().describe('指定时仅列出该页，并附 HTML 源码') })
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

function inspectProject({ directory, page }: z.output<typeof inspect>) {
  const bundle = loadProject(directory)
  const { project, flows } = bundle.data
  const pages = page ? [findPage(bundle, page)] : project.pages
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
  return { command, description, schema, execute: async (raw: unknown) => run(schema.parse(raw)) }
}
export const operations = {
  project_init: tool(
    'init',
    '创建包含一张 HTML 画板和主题的项目，默认 390 × 844。保留无关文件，拒绝覆盖已有源码。',
    init,
    (args) => {
      const bundle = initProject(args.directory, args)
      return { ...summary(bundle), directory: bundle.root, page: bundle.data.project.pages[0].id }
    },
  ),
  project_inspect: tool(
    'inspect',
    '查看分类、画板、依赖和交互。指定 page 获取该页原始 HTML。',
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
    '修改已有 HTML 画板的源码、名称、评审说明或交互。校验通过后写入。',
    update,
    (args) => ({
      ...summary(updatePage(args.directory, args)),
      page: args.id,
    }),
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
