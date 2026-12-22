import { posix } from 'node:path'
import { check, ProjectFiles, unique } from './files.ts'
import { compilePage } from './html.ts'
import {
  manifest,
  flowMap,
  flow,
  animation,
  catalog,
  type Animation,
  type Page,
  type Project,
  type Motion,
  type Flow,
} from './schema.ts'

function validateFlow(
  page: Page,
  links: Flow,
  pages: Map<string, Page>,
  viewport: { width: number; height: number },
  file: string,
) {
  const where = `${file} · ${page.id}`
  unique(links.related, where + ' related')
  for (const target of links.related) check(pages.has(target), where, `关联画板不存在 ${target}`)
  for (const { target, detail } of [...links.triggers, ...links.hotspots]) {
    const dest = pages.get(target)
    check(dest, where, `跳转目标不存在 ${target}`)
    if (detail) check(Object.hasOwn(dest.details ?? {}, detail), where, `缺少明细 ${target}~${detail}`)
  }
  if (page.kind === 'html') {
    check(!links.hotspots.length && !page.scroll, where, 'HTML 画板请使用 triggers 和原生滚动')
    return
  }
  check(!links.triggers.length, where, '图片画板请使用 hotspots')
  if (page.scroll) check(page.scroll.top + page.scroll.bottom < viewport.height, where, '固定栏超出视口')
  for (const [
    index,
    {
      rect: [x, y, w, h],
      region,
    },
  ] of links.hotspots.entries()) {
    const location = where + '.hotspots[' + index + ']'
    check(Boolean(page.scroll) === Boolean(region), location, '长页需指定 region，普通图片不使用 region')
    const height = page.scroll && region ? page.scroll[region] : viewport.height
    check(x + w <= viewport.width && y + h <= height, location, `热区越界 [${x},${y},${w},${h}]`)
  }
}

export function loadProject(directory: string) {
  return readProject(new ProjectFiles(directory))
}

export function readProject(files: ProjectFiles) {
  const project = files.json('project.json', manifest)
  const { pages, sections } = project
  const byId = new Map(pages.map((p) => [p.id, p]))
  unique(
    pages.map((p) => p.id),
    'project.json pages.id',
  )
  unique(
    pages.flatMap((p) => (p.number ? [p.number] : [])),
    'project.json pages.number',
  )
  const anchors = sections.flatMap((s) => [s.id, ...s.groups.map((g) => g.id)])
  unique(['all', 'motion', ...anchors], 'project.json 分类和分组')
  for (const anchor of anchors)
    check(!/^(page-|clip-|\d+$)/.test(anchor), 'project.json', `导航 ID 与链接冲突 ${anchor}`)
  const assigned = sections.flatMap((s) => s.groups.flatMap((g) => g.pages))
  unique(assigned, 'project.json 画板分组')
  for (const key of assigned) check(byId.has(key), 'project.json', `分组引用未知画板 ${key}`)
  for (const item of pages) check(assigned.includes(item.id), 'project.json', `画板未归类 ${item.id}`)

  const flows = project.flows ? files.json(project.flows, flowMap) : flowMap.parse({})
  for (const source of Object.keys(flows)) check(byId.has(source), project.flows!, `来源画板不存在 ${source}`)
  const motions = project.motions ? files.json(project.motions, catalog) : catalog.parse({ items: [] })
  const motionIds = new Set(motions.items.map((m) => m.id))
  unique(
    motions.items.map((m) => m.id),
    '动效 ID',
  )
  unique(motions.featured, '精选动效')
  for (const key of motions.featured) check(motionIds.has(key), project.motions!, `精选动效不存在 ${key}`)
  const clips: Record<string, Animation> = Object.create(null)
  for (const item of motions.items) {
    const clip = files.json(item.src, animation)
    check(item.cover < clip.op - clip.ip, item.src, '封面帧超出动效时长')
    check(!clip.assets?.some((a) => a.p && !a.p.startsWith('data:')), item.src, '动效需要内嵌图片')
    clips[item.id] = clip
  }

  const assets = new Map<string, Buffer>()
  const documents: Record<string, ReturnType<typeof compilePage>> = Object.create(null)
  const dependencies: Record<string, string[]> = Object.create(null)
  function image(path: string) {
    check(/\.(svg|gif|png|webp|jpe?g|avif|ico)$/i.test(path), path, '需要图片格式')
    assets.set(path, files.read(path))
  }
  if (project.tokens) {
    check(posix.extname(project.tokens) === '.css', project.tokens, '主题需要 CSS 文件')
    files.read(project.tokens)
  }
  if (project.icon) image(project.icon)
  const context = { files, project, byId, motionIds, motions: motions.items, image }
  for (const page of pages) {
    const key = page.id
    if (!Object.hasOwn(flows, key)) flows[key] = flow.parse({})
    const result = readBoard(context, page, flows[key])
    if (result.document) documents[key] = result.document
    dependencies[key] = result.dependencies
  }
  const warnings = files.unused()
  const licenses = new Map([...files.licenses].map((key) => [key, files.read(key)]))
  return {
    root: files.root,
    sources: files.sources,
    data: { project, flows, motions, clips, documents },
    assets,
    licenses,
    dependencies,
    warnings,
  }
}

type BoardContext = {
  files: ProjectFiles
  project: Project
  byId: Map<string, Page>
  motionIds: Set<string>
  motions: Motion[]
  image: (path: string) => void
}

function readBoard(context: BoardContext, page: Page, links: Flow) {
  const { files, project, byId, motionIds, motions, image } = context
  const key = page.id
  const { viewport } = project
  validateFlow(page, links, byId, viewport, project.flows ?? 'project.json')
  const refs = [page.cover, page.replay, page.download]
  for (const detail of Object.values(page.details ?? {})) refs.push(detail.src)
  for (const [variant, src] of Object.entries(page.variants ?? {})) {
    check(byId.has(variant), key, `来源画板不存在 ${variant}`)
    refs.push(src)
  }
  if (page.motion) check(motionIds.has(page.motion), key, `动效不存在 ${page.motion}`)
  if (page.kind === 'image') refs.push(page.src)
  const paths = refs.filter((x): x is string => Boolean(x))
  paths.forEach(image)
  let document
  if (page.kind === 'html') {
    check(/\.html$/i.test(page.src), key, 'HTML 画板需要 .html 源文件')
    document = compilePage(files, page, links, motionIds, project.tokens)
    paths.push(...document.dependencies)
  }
  for (const item of motions)
    if (page.motion === item.id || document?.motionIds.includes(item.id)) paths.push(item.src)
  return { document, dependencies: [...new Set(paths)] }
}

export function inspectBoard(files: ProjectFiles, project: Project, page: Page) {
  const flows = project.flows ? files.json(project.flows, flowMap) : {}
  const links = Object.hasOwn(flows, page.id) ? flows[page.id] : flow.parse({})
  const motions = project.motions ? files.json(project.motions, catalog).items : []
  const { dependencies } = readBoard(
    {
      files,
      project,
      motions,
      byId: new Map(project.pages.map((p) => [p.id, p])),
      motionIds: new Set(motions.map((m) => m.id)),
      image: (path) => files.read(path),
    },
    page,
    links,
  )
  return { dependencies, flow: links }
}

export type Bundle = ReturnType<typeof loadProject>

export { injectHead } from './html.ts'
