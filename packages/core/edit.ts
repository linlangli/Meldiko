import { basename, dirname, join, resolve } from 'node:path'
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  linkSync,
  readFileSync,
  renameSync,
  rmSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { check, outputPath, ProjectFiles } from './files.ts'
import { readProject } from './project.ts'
import { manifest, id, type Project, type Flow, type Page } from './schema.ts'
import { starter, theme } from './starter.ts'

type Placement = { section?: string; sectionName?: string; group?: string; groupName?: string }
type Init = Placement & {
  id?: string
  name?: string
  width?: number
  height?: number
  page?: string
  pageName?: string
  html?: string
}
type Edit = {
  id: string
  name?: string
  note?: string
  html?: string
  flow?: Partial<Flow>
}
type Change = { file: string; text: string; create?: boolean }
const json = (obj: unknown) => JSON.stringify(obj, null, 2) + '\n'
const exists = (file: string) => lstatSync(file, { throwIfNoEntry: false })

// Validate the new sources together, including links to a page being added in this edit.
// Use real files for everything else, without copying large projects or rewriting unrelated files.
function publish(root: string, changes: Change[]) {
  const draft = new ProjectFiles(root)
  const pending = changes.map(({ file, text, create }) => {
    const path = outputPath(draft.root, file)
    check(!draft.sources.has(file), file, '写入路径重复')
    if (create) check(!exists(path), file, '文件已存在，未覆盖')
    const original = create ? undefined : draft.read(file)
    const bytes = Buffer.from(text)
    draft.sources.set(file, bytes)
    return { file, path, original, bytes }
  })
  const bundle = readProject(draft)
  const stage = mkdtempSync(join(draft.root, '.meldiko-edit-'))
  const rollback: Array<() => void> = []
  let restored = true
  try {
    for (const [index, { file, path, bytes, original }] of pending.entries()) {
      const temp = join(stage, String(index))
      writeFileSync(temp, bytes, { mode: exists(path)?.mode })
      const first = mkdirSync(dirname(path), { recursive: true })
      if (first) {
        rollback.push(() => {
          for (let dir = dirname(path); ; dir = dirname(dir)) {
            rmdirSync(dir)
            if (dir === first) break
          }
        })
      }
      if (original) {
        const backup = temp + '.old'
        check(readFileSync(path).equals(original), file, '文件已改变，请重新读取后再修改')
        linkSync(path, backup)
        renameSync(temp, path)
        rollback.push(() => renameSync(backup, path))
      } else {
        // Link publishes a complete file without replacing a concurrent creation.
        linkSync(temp, path)
        rollback.push(() => unlinkSync(path))
      }
    }
    return bundle
  } catch (error) {
    const errors = [error]
    for (const undo of rollback.reverse()) {
      try {
        undo()
      } catch (failure) {
        errors.push(failure)
        restored = false
      }
    }
    if (!restored) throw new AggregateError(errors, '回滚未完成，原文件备份已保留在 ' + stage)
    throw error
  } finally {
    if (restored) rmSync(stage, { recursive: true, force: true })
  }
}

export function initProject(directory: string, options: Init = {}) {
  const root = resolve(directory)
  const folder = basename(root)
  const projectId = options.id ?? (id.safeParse(folder).success ? folder : 'design')
  const section = options.section ?? 'main'
  const pageId = options.page ?? 'home'
  const page: Page = {
    id: pageId,
    name: options.pageName ?? '首页',
    kind: 'html',
    src: `pages/${section}/${pageId}.html`,
  }
  const project: Project = {
    schemaVersion: 1,
    id: projectId,
    name: options.name ?? (folder || projectId),
    viewport: { width: options.width ?? 390, height: options.height ?? 844 },
    tokens: 'tokens/theme.css',
    sections: [
      {
        id: section,
        name: options.sectionName ?? '主流程',
        groups: [{ id: options.group ?? 'primary', name: options.groupName ?? '主要页面', pages: [pageId] }],
      },
    ],
    pages: [page],
  }
  manifest.parse(project)
  check(!exists(root)?.isSymbolicLink(), root, '禁止通过符号链接初始化项目')
  const first = mkdirSync(root, { recursive: true })
  try {
    return publish(root, [
      { file: 'project.json', text: json(project), create: true },
      { file: project.tokens!, text: theme, create: true },
      { file: page.src, text: options.html ?? starter(project, page), create: true },
    ])
  } catch (error) {
    if (first) {
      for (let dir = root; ; dir = dirname(dir)) {
        try {
          rmdirSync(dir)
        } catch {
          break
        }
        if (dir === first) break
      }
    }
    throw error
  }
}

function place(project: Project, options: Placement, pageId: string) {
  const owner = options.group && project.sections.find((s) => s.groups.some((g) => g.id === options.group))
  const sectionId = options.section ?? (owner || project.sections[0]).id
  check(!owner || owner.id === sectionId, options.group!, '分组已经属于其他分类')
  const section = project.sections.find((s) => s.id === sectionId)
  const groupId = options.group ?? section?.groups[0].id ?? sectionId + '-pages'
  const group = section?.groups.find((g) => g.id === groupId)
  const newGroup = { id: groupId, name: options.groupName ?? groupId, pages: [pageId] as [string] }
  if (!section)
    project.sections.push({ id: sectionId, name: options.sectionName ?? sectionId, groups: [newGroup] })
  else if (!group) section.groups.push(newGroup)
  else group.pages.push(pageId)
  return `pages/${sectionId}/${pageId}.html`
}

function edit(directory: string, options: Edit & Placement, adding: boolean) {
  const files = new ProjectFiles(directory)
  const manifestFile = 'project.json'
  files.json(manifestFile, manifest)
  // Keep extension fields, including those not interpreted by the renderer.
  const project: Project = JSON.parse(files.read(manifestFile).toString())
  const original = JSON.stringify(project)
  const changes: Change[] = []
  let page = project.pages.find((p) => p.id === options.id)
  if (adding) {
    check(!page, options.id, '画板 ID 已存在')
    const src = place(project, options, options.id)
    page = { id: options.id, name: options.name ?? options.id, kind: 'html', src }
    project.pages.push(page)
  } else {
    check(page, options.id, '画板不存在')
    check(page.kind === 'html', options.id, '仅支持修改 HTML 画板')
    check(
      [options.html, options.name, options.note, options.flow].some((v) => v !== undefined),
      options.id,
      '请提供要修改的内容',
    )
  }
  if (options.name !== undefined) page.name = options.name
  if (options.note !== undefined) page.note = options.note
  if (adding || options.html !== undefined) {
    check(
      adding || project.pages.filter((p) => p.src === page.src).length === 1,
      page.src,
      '多个画板共享源文件',
    )
    changes.push({ file: page.src, text: options.html ?? starter(project, page), create: adding })
  }
  if (options.flow || (adding && project.flows)) {
    const file = project.flows ?? 'flows.json'
    const flows = project.flows ? JSON.parse(files.read(file).toString()) : {}
    flows[page.id] = { ...flows[page.id], ...options.flow }
    changes.push({ file, text: json(flows), create: !project.flows })
    project.flows = file
  }
  if (original !== JSON.stringify(project)) changes.push({ file: manifestFile, text: json(project) })
  return publish(files.root, changes)
}

export function addPage(directory: string, options: Edit & Placement) {
  return edit(directory, options, true)
}

export function updatePage(directory: string, options: Edit) {
  return edit(directory, options, false)
}
