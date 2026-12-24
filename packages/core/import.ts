import { posix } from 'node:path'
import { parse, parseFragment, serialize, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import { attr } from './elements.ts'
import { check, ProjectFiles, resolveRef } from './files.ts'
import { mime, rewriteCss } from './html.ts'

// CLI-only source reads. The MCP workspace stays confined to the design directory.
export function prepareHtml(root: string, from: string, page: string) {
  const files = new ProjectFiles(root)
  const entry = posix.normalize(from)
  check(/\.html?$/i.test(entry), from, '需要本地 HTML 文件')
  const source = files.read(entry).toString()
  const doc = parse(source)
  const assets = new Map<string, Buffer>()
  const visiting = new Set<string>()
  const removed = { scripts: 0, events: 0, links: 0, srcsets: 0 }
  const mains: DOM.Element[] = []
  let body: DOM.Element | undefined
  let title = ''
  let content = false

  // Keep external stylesheets editable. Their references stay relative to each
  // stylesheet, whereas inline CSS and HTML move into pages/<section>/.
  function resource(owner: string, url: string, required?: string): string {
    const ref = url.trim()
    if (!required && (ref.startsWith('#') || /^data:(image|font|audio|video)\//i.test(ref))) return ref
    const [path, fragment] = ref.split('#', 2)
    const raw = decodeURIComponent(path.split('?')[0])
    check(raw && !/^\/\/|^[a-z][\w+.-]*:/i.test(raw), owner, '请先将外部资源替换为本地文件')
    const file = raw.startsWith('/') ? resolveRef('index.html', raw.slice(1)) : resolveRef(owner, raw)
    const type = mime.get(posix.extname(file).toLowerCase())
    check(
      type && type !== 'text/javascript' && (!required || type === required),
      owner,
      '不支持的资源 ' + file,
    )
    const dest = 'assets/imported/' + file
    check(!visiting.has(file), file, 'CSS 循环引用')
    if (!assets.has(dest)) {
      const bytes = files.read(file)
      visiting.add(file)
      assets.set(dest, type === 'text/css' ? Buffer.from(css(bytes.toString(), file)) : bytes)
      visiting.delete(file)
    }
    const relative = owner === entry ? '../../' + dest : posix.relative(posix.dirname(owner), file)
    return relative.split('/').map(encodeURIComponent).join('/') + (fragment ? '#' + fragment : '')
  }
  function css(text: string, owner: string) {
    return rewriteCss(text, owner, (url, type) => resource(owner, url, type))
  }

  function visit(parent: DOM.ParentNode, inBody = false) {
    for (const node of [...parent.childNodes]) {
      if (!('tagName' in node)) {
        if (inBody && 'value' in node && node.value.trim()) content = true
        continue
      }
      const tag = node.tagName
      if (tag === 'body') body = node
      if (tag === 'main') mains.push(node)
      if (tag === 'title' && !inBody)
        title = node.childNodes
          .map((n) => ('value' in n ? n.value : ''))
          .join('')
          .trim()
      if (tag === 'script') removed.scripts++
      if (
        ['script', 'noscript', 'template'].includes(tag) ||
        (tag === 'link' && attr(node, 'rel')?.toLowerCase() !== 'stylesheet') ||
        (tag === 'meta' &&
          !node.attrs.some((a) => a.name === 'charset') &&
          attr(node, 'name') !== 'viewport') ||
        (tag === 'input' && attr(node, 'type')?.toLowerCase() === 'hidden')
      ) {
        parent.childNodes.splice(parent.childNodes.indexOf(node), 1)
        continue
      }
      check(
        !['iframe', 'frame', 'object', 'embed', 'base'].includes(tag),
        entry,
        '请先处理 <' + tag + '> 的本地替代内容',
      )
      if (
        inBody &&
        ['img', 'svg', 'video', 'audio', 'button', 'input', 'select', 'textarea', 'canvas', 'hr'].includes(
          tag,
        )
      )
        content = true
      if (tag === 'textarea') node.childNodes = []
      if (tag === 'style') {
        for (const child of node.childNodes) if ('value' in child) child.value = css(child.value, entry)
      }
      node.attrs = node.attrs.filter((a) => {
        if (a.name.startsWith('on')) {
          removed.events++
          return false
        }
        if (
          [
            'action',
            'formaction',
            'ping',
            'target',
            'integrity',
            'nonce',
            'data-meldiko-ref',
            'data-motion',
            'data-action',
          ].includes(a.name)
        )
          return false
        if (
          tag === 'input' &&
          a.name === 'value' &&
          !['submit', 'reset', 'button'].includes(attr(node, 'type')?.toLowerCase() ?? '')
        )
          return false
        if (a.name === 'srcset') {
          removed.srcsets++
          return false
        }
        if (a.name === 'style') a.value = css(a.value, entry)
        if (['href', 'src', 'poster'].includes(a.name)) {
          if (tag === 'a' || tag === 'area') {
            if (!a.value.startsWith('#')) {
              removed.links++
              a.value = '#'
            }
          } else a.value = resource(entry, a.value, tag === 'link' ? 'text/css' : undefined)
        }
        return true
      })
      if (tag !== 'style') visit(node, inBody || tag === 'body')
    }
  }
  visit(doc)
  check(body && content, entry, '未找到静态页面内容，请使用实际渲染后的 HTML 或从组件补稿')
  check(mains.length <= 1, entry, '存在多个 main，请先确定当前页面')
  let main = mains[0]
  if (!main) {
    main = parseFragment('<main data-meldiko-wrapper style="display:contents"></main>')
      .childNodes[0] as DOM.Element
    main.childNodes = body.childNodes
    for (const child of main.childNodes) child.parentNode = main
    main.parentNode = body
    body.childNodes = [main]
  }
  main.attrs = main.attrs.filter((a) => a.name !== 'data-page')
  main.attrs.push({ name: 'data-page', value: page })
  return { html: serialize(doc), assets, title, removed }
}
