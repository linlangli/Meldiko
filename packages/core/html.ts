import { bindParameters } from './parameters.ts'
import { randomUUID } from 'node:crypto'
import { posix } from 'node:path'
import { parse, parseFragment, serialize, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import postcss from 'postcss'
import values from 'postcss-value-parser'
import { check, ProjectFiles, resolveRef, unique } from './files.ts'
import { attr, indexElements, selectable, type ElementRef } from './elements.ts'
import { id, type Flow, type Page } from './schema.ts'

export const mime = new Map(
  Object.entries({
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.mp3': 'audio/mpeg',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
  }),
)

export function rewriteCss(
  text: string,
  owner: string,
  resolve: (url: string, requiredType?: string) => string,
) {
  const sheet = postcss.parse(text, { from: owner })
  function rewrite(input: string, isImport = false) {
    const parsed = values(input)
    parsed.walk((node) => {
      if (node.type === 'function' && node.value.toLowerCase() === 'url') {
        const ref = node.nodes.find((n) => n.type === 'word' || n.type === 'string')
        check(ref, owner, '无效的 CSS url()')
        ref.value = resolve(ref.value, isImport ? 'text/css' : undefined)
        return false
      }
      if (isImport && node.type === 'string') node.value = resolve(node.value, 'text/css')
    })
    return parsed.toString()
  }
  sheet.walkDecls((d) => {
    d.value = rewrite(d.value)
  })
  sheet.walkAtRules(/^import$/i, (r) => {
    r.params = rewrite(r.params, true)
  })
  return sheet.toString()
}

// Pack only referenced resources. A sandboxed file: iframe has an opaque origin;
// relative URLs, local fonts and fetch() cannot be relied on in that context.
export function compilePage(
  files: ProjectFiles,
  page: Page,
  flow: Flow,
  motions: Set<string>,
  tokens?: string,
) {
  const dependencies = new Set<string>()
  const actions: string[] = []
  const stateIds = flow.states?.map((s) => s.id) ?? []
  const visibleActions: Record<string, string[]> = Object.create(null)
  const elementIds: string[] = []
  const labels = new Map(flow.triggers.map(({ element, label }) => [element, label]))
  const motionIds = new Set<string>()
  const cache = new Map<string, string>()
  const mains: DOM.Element[] = []
  const refs: ElementRef[] = []
  const instances = new Map<string, number>()
  let hasTheme = false

  const usages = new WeakMap<DOM.Element, ElementRef['usage']>()
  function annotate(root: DOM.ParentNode, source: string, component?: string, usage?: ElementRef['usage']) {
    const instance = component ? (instances.get(component) ?? 0) + 1 : undefined
    if (component && instance) instances.set(component, instance)
    for (const { node, ref } of indexElements(root, source)) {
      check(attr(node, 'data-meldiko-ref') === undefined, page.src, 'data-meldiko-ref 是预览保留属性')
      if (node.tagName === 'template')
        usages.set(node, usage ?? { selector: ref.selector, revision: ref.revision })
      if (!selectable(node)) continue
      node.attrs.push({ name: 'data-meldiko-ref', value: String(refs.length) })
      refs.push(component ? { ...ref, component, instance, usage } : ref)
    }
  }

  function read(file: string) {
    dependencies.add(file)
    return files.read(file)
  }

  function resource(owner: string, ref: string, stack: string[], requiredType?: string): string {
    ref = ref.trim()
    if (!requiredType && (ref.startsWith('#') || /^data:(image|font|audio|video)\//i.test(ref))) return ref
    const [path, fragment] = ref.split('#', 2)
    const file = resolveRef(owner, decodeURIComponent(path.split('?')[0]))
    const ext = posix.extname(file).toLowerCase()
    const type = mime.get(ext)
    check(type && (!requiredType || type === requiredType), owner, `不支持的资源类型 ${ref}`)
    if (tokens === file) hasTheme = true
    check(!stack.includes(file), owner, '循环引用 ' + [...stack, file].join(' → '))
    if (!cache.has(file)) {
      const raw = read(file)
      const body = ext === '.css' ? Buffer.from(css(raw.toString(), file, [...stack, file])) : raw
      cache.set(file, `data:${type};base64,${body.toString('base64')}`)
    }
    return cache.get(file)! + (fragment ? '#' + fragment : '')
  }

  function css(text: string, owner: string, stack: string[]) {
    return rewriteCss(text, owner, (url, type) => resource(owner, url, stack, type))
  }

  function visit(parent: DOM.ParentNode, owner: string, stack: string[], visible = stateIds, hidden = false) {
    for (const node of [...parent.childNodes]) {
      if (!('tagName' in node)) continue
      const tag = node.tagName
      let states = visible
      const when = attr(node, 'data-when')
      if (when !== undefined && stateIds.length) {
        const names = when.trim().split(/\s+/)
        for (const name of names) check(stateIds.includes(name), owner, '未定义画板状态 ' + name)
        states = visible.filter((name) => names.includes(name))
        check(states.length, owner, '嵌套状态没有交集')
      }
      const component = attr(node, 'data-component')
      if (tag === 'template' && component !== undefined) {
        check(id.safeParse(component).success, owner, `无效组件 ID ${component}`)
        const file = `components/${component}.html`
        check(!stack.includes(file), owner, '组件循环引用 ' + [...stack, file].join(' → '))
        const source = read(file).toString()
        const fragment = parseFragment(source, { sourceCodeLocationInfo: true })
        annotate(fragment, source, component, usages.get(node))
        if (source.includes('{{')) bindParameters(fragment, node, file)
        visit(fragment, file, [...stack, file], states, hidden)
        // A template disappears when expanded. Keep its state restriction on
        // each rendered root without adding a wrapper that changes CSS layout.
        if (when !== undefined && stateIds.length)
          for (const child of fragment.childNodes) {
            if (!('tagName' in child)) {
              check(!('value' in child) || !child.value.trim(), file, '带 data-when 的组件需要用元素包裹文本')
              continue
            }
            const condition = child.attrs.find((a) => a.name === 'data-when')
            if (condition)
              condition.value = condition.value
                .split(/\s+/)
                .filter((s) => states.includes(s))
                .join(' ')
            else child.attrs.push({ name: 'data-when', value: states.join(' ') })
          }
        for (const child of fragment.childNodes) child.parentNode = parent
        parent.childNodes.splice(parent.childNodes.indexOf(node), 1, ...fragment.childNodes)
        continue
      }
      if (tag === 'main') mains.push(node)
      const elementId = attr(node, 'id')
      if (elementId) elementIds.push(elementId)
      if (tag === 'template') continue
      check(!['base', 'iframe', 'frame', 'object', 'embed'].includes(tag), owner, `画板不支持 <${tag}>`)
      check(
        !(tag === 'meta' && attr(node, 'http-equiv')?.toLowerCase() === 'refresh'),
        owner,
        '禁止自动重定向',
      )
      const unavailable =
        hidden ||
        attr(node, 'hidden') !== undefined ||
        attr(node, 'inert') !== undefined ||
        (tag === 'fieldset' && attr(node, 'disabled') !== undefined)
      const action = attr(node, 'data-action')
      if (action !== undefined) {
        actions.push(action)
        visibleActions[action] =
          unavailable || attr(node, 'disabled') !== undefined || attr(node, 'aria-disabled') === 'true'
            ? []
            : stateIds.length
              ? states
              : ['']
        const label = labels.get(action)
        if (label && attr(node, 'title') === undefined) node.attrs.push({ name: 'title', value: label })
      }
      const motion = attr(node, 'data-motion')
      if (motion !== undefined) {
        check(motions.has(motion), owner, `动效不存在 ${motion}`)
        motionIds.add(motion)
      }
      if (tag === 'style')
        for (const text of node.childNodes) {
          if ('value' in text) text.value = css(text.value, owner, stack)
        }
      if (tag === 'script') check(attr(node, 'type') !== 'module', owner, '离线画板需要普通脚本')
      for (const a of node.attrs) {
        if (a.name === 'style') a.value = css(a.value, owner, stack)
        if (a.name === 'srcset') throw new Error(`${owner} · 请使用本地 src 代替 srcset`)
        if (!['href', 'src', 'poster'].includes(a.name)) continue
        if (tag === 'a' || tag === 'area') {
          check(a.value.startsWith('#'), owner, '跨画板跳转请使用 data-action')
          continue
        }
        const type =
          tag === 'script'
            ? 'text/javascript'
            : tag === 'link' && attr(node, 'rel') === 'stylesheet'
              ? 'text/css'
              : undefined
        a.value = resource(owner, a.value, stack, type)
      }
      visit(node, owner, stack, states, unavailable)
    }
  }

  const source = read(page.src).toString()
  const doc = parse(source, { sourceCodeLocationInfo: true })
  annotate(doc, source)
  visit(doc, page.src, [page.src])
  check(
    mains.length === 1 && attr(mains[0], 'data-page') === page.id,
    page.src,
    `需要唯一的 main[data-page="${page.id}"]`,
  )
  // Keep a patchable main in the imported source. Only unwrap a pristine
  // synthetic boundary when rendering, so body > .app still matches.
  const main = mains[0]
  const body = main.parentNode
  if (
    body &&
    'tagName' in body &&
    body.tagName === 'body' &&
    attr(main, 'data-meldiko-wrapper') !== undefined &&
    attr(main, 'style') === 'display:contents' &&
    main.attrs.every((a) =>
      ['style', 'data-meldiko-wrapper', 'data-meldiko-ref', 'data-page'].includes(a.name),
    )
  ) {
    for (const child of main.childNodes) child.parentNode = body
    body.childNodes.splice(body.childNodes.indexOf(main), 1, ...main.childNodes)
    body.attrs = body.attrs.filter((a) => a.name !== 'data-page')
    body.attrs.push({ name: 'data-page', value: page.id })
  }
  unique(actions, page.src + ' data-action')
  unique(elementIds, page.src + ' HTML id')
  const triggers = flow.triggers.map((t) => t.element)
  unique(triggers, page.id + ' triggers')
  for (const name of triggers) check(actions.includes(name), page.src, `找不到 data-action="${name}"`)
  for (const name of actions)
    check(triggers.includes(name), page.src, `未绑定 data-action="${name}"，请检查交互清单`)
  if (tokens && !hasTheme) {
    const theme = resource(page.src, posix.relative(posix.dirname(page.src), tokens), [], 'text/css')
    prependHead(doc, `<link rel="stylesheet" href="${theme}">`)
  }
  // Record the insertion point while we still have the DOM. Re-parsing after
  // serialization would tokenize every embedded font, video and image again.
  const slot = `<!--${randomUUID()}-->`
  prependHead(doc, slot)
  const packed = serialize(doc)
  const headOffset = packed.indexOf(slot)
  const html = packed.slice(0, headOffset) + packed.slice(headOffset + slot.length)
  return {
    html,
    headOffset,
    refs,
    visibleActions,
    dependencies: [...dependencies],
    motionIds: [...motionIds],
  }
}

function prependHead(doc: DOM.Document, markup: string) {
  const root = doc.childNodes.find((n) => 'tagName' in n && n.tagName === 'html') as DOM.Element
  const head = root.childNodes.find((n) => 'tagName' in n && n.tagName === 'head') as DOM.Element
  head.childNodes.unshift(...parseFragment(head, markup, {}).childNodes)
}

// Insert the viewer bootstrap before any project script or stylesheet.
export function injectHead(html: string, markup: string, offset?: number) {
  if (offset !== undefined) return html.slice(0, offset) + markup + html.slice(offset)
  const doc = parse(html)
  prependHead(doc, markup)
  return serialize(doc)
}
