import { bindParameters } from './parameters.ts'
import { createHash } from 'node:crypto'
import { parse, parseFragment, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import { check, type ProjectFiles } from './files.ts'
import { flowMap, id, type Page, type Project } from './schema.ts'

export const revision = (source: string) => createHash('sha256').update(source).digest('hex').slice(0, 12)
export const attr = (el: DOM.Element, name: string) => el.attrs.find((a) => a.name === name)?.value

export type ElementRef = {
  tag: string
  selector: string
  revision: string
  component?: string
  instance?: number
  usage?: { selector: string; revision: string }
}

// Selectors always address the original source, before templates are expanded.
// Duplicate, unlabelled elements use a source offset bound to this exact version.
export function indexElements(root: DOM.ParentNode, source: string) {
  const version = revision(source)
  const entries: { node: DOM.Element; candidates: string[] }[] = []
  const counts = new Map<string, number>()
  function walk(parent: DOM.ParentNode) {
    for (const node of parent.childNodes) {
      if (!('tagName' in node)) continue
      if (node.sourceCodeLocation?.startTag) {
        const candidates: string[] = []
        const key = attr(node, 'id')
        const action = attr(node, 'data-action')
        if (key && /^[\w-]{1,80}$/.test(key)) candidates.push('#' + key)
        if (action && /^[\w-]{1,80}$/.test(action)) candidates.push('[data-action=' + action + ']')
        for (const name of new Set(attr(node, 'class')?.split(/\s+/)))
          if (/^[\w-]{1,80}$/.test(name)) candidates.push('.' + name)
        if (/^[\w-]{1,80}$/.test(node.tagName)) candidates.push(node.tagName)
        for (const key of candidates) counts.set(key, (counts.get(key) ?? 0) + 1)
        entries.push({ node, candidates })
      }
      walk(node)
    }
  }
  walk(root)
  return entries.map(({ node, candidates }) => {
    const tag = node.tagName
    const selector =
      candidates.find((key) => counts.get(key) === 1) ??
      '@' + node.sourceCodeLocation!.startOffset + ':' + version
    return { node, ref: { tag, selector, revision: version } }
  })
}

export function selectable(el: DOM.Element) {
  return ![
    'html',
    'head',
    'body',
    'script',
    'style',
    'link',
    'meta',
    'title',
    'template',
    'noscript',
  ].includes(el.tagName)
}

// Follow just template references for reads. No stylesheet, media or script loading.
function sourceTree(files: ProjectFiles) {
  const cache = new Map<string, ReturnType<typeof indexElements>>()
  return function walk(page: Page, visit?: (ref: ElementRef, el: DOM.Element) => void) {
    const instances = new Map<string, number>()
    const stack = new Set<string>()
    function expand(path: string, component?: string, template?: DOM.Element, usage?: ElementRef['usage']) {
      check(!stack.has(path), path, '组件循环引用')
      stack.add(path)
      let entries = cache.get(path)
      if (!entries) {
        const source = files.read(path).toString()
        const options = { sourceCodeLocationInfo: true }
        const root = component ? parseFragment(source, options) : parse(source, options)
        entries = indexElements(root, source)
        if (template && source.includes('{{')) bindParameters(root, template, path)
        else if (component) cache.set(path, entries)
      }
      let instance
      if (component) {
        instance = (instances.get(component) ?? 0) + 1
        instances.set(component, instance)
      }
      for (const { node, ref } of entries) {
        const child = attr(node, 'data-component')
        if (node.tagName === 'template' && child !== undefined) {
          check(id.safeParse(child).success, path, '无效组件 ID')
          expand(
            'components/' + child + '.html',
            child,
            node,
            usage ?? { selector: ref.selector, revision: ref.revision },
          )
        } else if (visit && selectable(node))
          visit(component ? { ...ref, component, instance, usage } : ref, node)
      }
      stack.delete(path)
    }
    if (page.kind === 'html') expand(page.src)
    return instances
  }
}

export function affectedPages(files: ProjectFiles, pages: Page[], component?: string) {
  const walk = sourceTree(files)
  // The theme is injected into every HTML board, even if not explicitly linked.
  return pages.filter((p) => (component ? walk(p).has(component) : p.kind === 'html')).map((p) => p.id)
}

function roleOf(el: DOM.Element) {
  const role = attr(el, 'role')
  if (role) return role.toLowerCase()
  if (el.tagName === 'a' && attr(el, 'href') !== undefined) return 'link'
  if (el.tagName === 'input') {
    const type = attr(el, 'type')?.toLowerCase()
    if (type === 'hidden') return
    if (type === 'checkbox' || type === 'radio') return type
    if (type === 'submit' || type === 'button' || type === 'reset') return 'button'
    if (type === 'search') return 'searchbox'
    if (type === 'number') return 'spinbutton'
    return 'textbox'
  }
  if (el.tagName === 'button' || attr(el, 'data-action')) return 'button'
  if (/^h[1-6]$/.test(el.tagName)) return 'heading'
  if (el.tagName === 'textarea') return 'textbox'
  if (el.tagName === 'select') return 'combobox'
  if (el.tagName === 'img') return 'img'
}

function label(el: DOM.Element, nested: boolean): string {
  if (
    ['textarea', 'input', 'select', 'output'].includes(el.tagName) ||
    attr(el, 'contenteditable') !== undefined
  )
    return attr(el, 'aria-label') ?? attr(el, 'placeholder') ?? ''
  const parts = [attr(el, 'aria-label'), attr(el, 'alt'), attr(el, 'title')]
  for (const node of el.childNodes) {
    if ('value' in node) parts.push(node.value)
    else if (nested && 'tagName' in node && selectable(node)) parts.push(label(node, true))
  }
  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
}

export function searchElements(
  files: ProjectFiles,
  project: Project,
  pages: Page[],
  filter: { text?: string; role?: string; target?: string },
  offset: number,
  limit: number,
) {
  const walk = sourceTree(files)
  const term = filter.text?.toLowerCase()
  const flows = project.flows ? files.json(project.flows, flowMap) : {}
  const matches: (ElementRef & { page: string; role?: string; text: string; target?: string })[] = []
  let total = 0
  for (const page of pages) {
    if (page.kind !== 'html') continue
    const triggers = Object.hasOwn(flows, page.id) ? flows[page.id].triggers : []
    const actions = new Map(triggers.map((t) => [t.element, t]))
    if (
      filter.target &&
      ![...actions.values()].some((t) => (t.action === 'state' ? page.id : t.target) === filter.target)
    )
      continue
    walk(page, (ref, node) => {
      const action = actions.get(attr(node, 'data-action') ?? '')
      const destination = action?.action === 'state' ? page.id : action?.target
      if (filter.target && destination !== filter.target) return
      const role = roleOf(node)
      if (filter.role && role !== filter.role.toLowerCase()) return
      const content = label(node, !!role || !!action)
      const text =
        content && (!term || content.toLowerCase().includes(term)) ? content : (action?.label ?? '')
      const start = term ? text.toLowerCase().indexOf(term) : 0
      if (start === -1) return
      if (total++ < offset || matches.length >= limit) return
      const from = Math.max(0, start - 20)
      matches.push({ page: page.id, ...ref, role, text: text.slice(from, from + 80), target: destination })
    })
  }
  return { matches, total, ...(total > offset + limit ? { next: offset + limit } : {}) }
}
