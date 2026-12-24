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
  flows: Record<string, Flow>,
) {
  const where = `${file} · ${page.id}`
  unique(links.related, where + ' related')
  for (const target of links.related) check(pages.has(target), where, `关联画板不存在 ${target}`)
  const states = links.states?.map((s) => s.id) ?? []
  unique(states, where + ' states')
  unique(links.reads ?? [], where + ' reads')
  for (const t of links.triggers) {
    unique(t.save ?? [], where + ' save')
    if (t.action === 'state') {
      check(states.includes(t.target) && !t.detail && !t.state, where, '本页状态无效 ' + t.target)
    } else if (t.state) {
      check(
        t.action === 'go' && flows[t.target]?.states?.some((s) => s.id === t.state),
        where,
        '目标状态无效 ' + t.state,
      )
    }
  }
  for (const { target, detail } of [
    ...links.triggers.filter((t) => t.action !== 'state'),
    ...links.hotspots,
  ]) {
    const dest = pages.get(target)
    check(dest, where, `跳转目标不存在 ${target}`)
    if (detail) check(Object.hasOwn(dest.details ?? {}, detail), where, `缺少明细 ${target}~${detail}`)
  }
  if (page.kind === 'html') {
    check(!links.hotspots.length && !page.scroll, where, 'HTML 画板请使用 triggers 和原生滚动')
    return
  }
  check(
    !links.triggers.length && !states.length && !links.reads?.length && !page.viewport && !page.layoutGroup,
    where,
    '图片画板使用项目视口和 hotspots',
  )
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
  const context = { files, project, flows, byId, motionIds, motions: motions.items, image }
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
  flows: Record<string, Flow>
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
  validateFlow(page, links, byId, viewport, project.flows ?? 'project.json', context.flows)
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
      flows,
      byId: new Map(project.pages.map((p) => [p.id, p])),
      motionIds: new Set(motions.map((m) => m.id)),
      image: (path) => files.read(path),
    },
    page,
    links,
  )
  return {
    dependencies,
    flow: links,
    ...(page.viewport && { viewport: page.viewport }),
    ...(page.layoutGroup && { layoutGroup: page.layoutGroup }),
  }
}

export type Bundle = ReturnType<typeof loadProject>

export { injectHead } from './html.ts'

// Follow declared actions only. Related links and the reviewer's page/state
// selectors do not count as an entry in the simulated product.
export function checkJourneys(bundle: Bundle, start: Page, limit = 8, offset = 0) {
  const { project, flows, documents } = bundle.data
  const first = (id: string) => flows[id].states?.[0]?.id ?? ''
  const graph = new Map<string, string[]>()
  for (const page of project.pages) {
    const f = flows[page.id]
    const states = f.states?.map((s) => s.id) ?? []
    for (const state of states.length ? states : ['']) {
      const next: string[] = []
      for (const action of f.triggers) {
        if (!documents[page.id].visibleActions[action.element].includes(state)) continue
        if (action.action === 'state') next.push(page.id + '~' + action.target)
        else next.push(action.target + '~' + (action.state ?? first(action.target)))
      }
      for (const hot of f.hotspots) next.push(hot.target + '~' + first(hot.target))
      graph.set(page.id + '~' + state, next)
    }
  }
  const seen = new Set([start.id + '~' + first(start.id)])
  for (const key of seen) for (const dest of graph.get(key) ?? []) seen.add(dest)
  const issues = []
  for (const [key, links] of graph) {
    const [page, state] = key.split('~')
    const rule = !seen.has(key) ? 'unreachable' : links.every((link) => link === key) ? 'no-exit' : undefined
    if (rule) issues.push({ page, ...(state && { state }), rule })
    const retry = flows[page].states?.find((s) => s.id === state)?.retry
    if (retry && !documents[page].visibleActions[retry]?.includes(state))
      issues.push({ page, state, rule: 'missing-retry', element: retry })
  }
  return {
    start: start.id,
    nodes: graph.size,
    reachable: seen.size,
    total: issues.length,
    issues: issues.slice(offset, offset + limit),
    ...(offset + limit < issues.length && { next: offset + limit }),
  }
}
