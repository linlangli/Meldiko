import { parse, parseFragment, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import postcss from 'postcss'
import { z } from 'zod'
import { check } from './files.ts'
import { revision } from './elements.ts'

const values = z.record(z.string().nullable())
export const patches = z
  .array(
    z
      .object({
        find: z.string().min(1).optional(),
        replace: z.string().optional(),
        selector: z.string().min(1).optional(),
        text: z.string().optional(),
        attrs: values.optional(),
        style: values.optional(),
      })
      .strict(),
  )
  .min(1)
export type Patches = z.infer<typeof patches>

// Match in the source, never in an executing browser or expanded component tree.
export function locate(source: string, selector: string, fragment: boolean) {
  const options = { sourceCodeLocationInfo: true }
  const root = fragment ? parseFragment(source, options) : parse(source, options)
  const hits: DOM.Element[] = []
  const position = /^@(\d+):([0-9a-f]{12})$/.exec(selector)
  if (position) check(position[2] === revision(source), selector, '源码版本已变化，请重新定位元素')
  const attr = /^\[([\w-]+)=(?:"([^"]*)"|'([^']*)'|([\w-]+))\]$/.exec(selector)
  check(
    position || attr || /^[.#]?[\w-]+$/.test(selector),
    selector,
    '仅支持标签、#id、.class、[属性=值] 或定位结果',
  )
  function visit(node: DOM.ParentNode) {
    for (const el of node.childNodes) {
      if (!('tagName' in el)) continue
      const get = (name: string) => el.attrs.find((a) => a.name === name)?.value
      const match = position
        ? el.sourceCodeLocation?.startOffset === Number(position[1])
        : attr
          ? get(attr[1]) === (attr[2] ?? attr[3] ?? attr[4])
          : selector.startsWith('#')
            ? get('id') === selector.slice(1)
            : selector.startsWith('.')
              ? get('class')?.split(/\s+/).includes(selector.slice(1))
              : el.tagName === selector
      if (match && el.sourceCodeLocation?.startTag) hits.push(el)
      visit(el)
    }
  }
  visit(root)
  check(hits.length === 1, selector, `匹配 ${hits.length} 个元素，需要唯一匹配`)
  return hits[0]
}

export function inspectElement(source: string, selector: string, fragment = false) {
  const el = locate(source, selector, fragment)
  const text = el.childNodes
    .filter((n) => n.nodeName === '#text')
    .map((n) => ('value' in n ? n.value : ''))
    .join('')
    .trim()
  const clipped = text.length > 200 || el.attrs.some((a) => a.value.length > 200)
  return {
    tag: el.tagName,
    revision: revision(source),
    attrs: Object.fromEntries(el.attrs.map((a) => [a.name, a.value.slice(0, 200)])),
    text: text.slice(0, 200),
    ...(clipped ? { truncated: true } : {}),
  }
}

export function declarations(css: string, changes: Record<string, string | null>, theme = false) {
  const sheet = postcss.parse(theme ? css : 'a{' + css + '}')
  const rules = sheet.nodes.filter((n) => n.type === 'rule' && n.selector === (theme ? ':root' : 'a'))
  const rule = rules[0]
  check(rules.length === 1 && rule.type === 'rule', 'CSS', '需要唯一的顶层 ' + (theme ? ':root' : '样式规则'))
  check(Object.keys(changes).length, 'CSS', '缺少要修改的属性')
  for (const [prop, value] of Object.entries(changes)) {
    check((theme ? /^--[\w-]+$/ : /^(?:--|-?[a-zA-Z])[\w-]+$/).test(prop), prop, '无效 CSS 属性')
    const existing = rule.nodes.filter((n) => n.type === 'decl' && n.prop === prop)
    check(existing.length <= 1, prop, '属性重复')
    const decl = existing[0]
    if (value === null) {
      check(decl, prop, '属性不存在')
      decl.remove()
    } else {
      check(value.trim() && !/[;{}]/.test(value), prop, '请提供单个 CSS 值')
      if (decl?.type === 'decl') decl.value = value
      else rule.append({ prop, value })
    }
  }
  return theme ? sheet.toString() : rule.toString().slice(2, -1)
}

const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')
export function patchSource(source: string, edits: Patches, fragment = false) {
  for (const { find, replace, selector, text, attrs, style } of edits) {
    if (find !== undefined || replace !== undefined) {
      check(
        find && replace !== undefined && !selector && text === undefined && !attrs && !style,
        'patch',
        '需要独立的 find 和 replace',
      )
      const start = source.indexOf(find)
      check(start >= 0 && source.indexOf(find, start + 1) < 0, 'find', '原文不存在或不唯一')
      source = source.slice(0, start) + replace + source.slice(start + find.length)
      continue
    }
    check(selector, 'patch', '缺少 selector')
    const el = locate(source, selector, fragment)
    const loc = el.sourceCodeLocation!
    const tag = loc.startTag!
    const updates = new Map(Object.entries(attrs ?? {}))
    if (style) {
      check(!updates.has('style'), selector, 'style 重复')
      updates.set('style', declarations(el.attrs.find((a) => a.name === 'style')?.value ?? '', style))
    }
    check(text !== undefined || updates.size, selector, '没有修改内容')
    if (text !== undefined) {
      check(
        loc.endTag &&
          !['script', 'style', 'template'].includes(el.tagName) &&
          el.childNodes.every((n) => n.nodeName === '#text'),
        selector,
        '仅能替换纯文本元素，请用 find 精确修改',
      )
      source = source.slice(0, tag.endOffset) + escape(text) + source.slice(loc.endTag.startOffset)
    }
    const spans = []
    for (const [key, val] of updates) {
      check(/^[a-z][a-z0-9_-]*$/.test(key), key, '无效属性名')
      const old = loc.attrs && Object.hasOwn(loc.attrs, key) ? loc.attrs[key] : undefined
      check(old || val !== null, key, '属性不存在')
      const insert = tag.endOffset - (source[tag.endOffset - 2] === '/' ? 2 : 1)
      spans.push({
        start: old?.startOffset ?? insert,
        end: old?.endOffset ?? insert,
        value: val === null ? '' : (old ? '' : ' ') + key + '="' + escape(val) + '"',
      })
    }
    for (const { start, end, value } of spans.sort((a, b) => b.start - a.start))
      source = source.slice(0, start) + value + source.slice(end)
  }
  return source
}
