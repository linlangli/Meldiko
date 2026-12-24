import type { DefaultTreeAdapterTypes as DOM } from 'parse5'
import { check } from './files.ts'

const parameter = /\{\{([a-z][\w-]*)(?:\|([^{}]*))?\}\}/g

export function parameterNames(source: string) {
  return [...new Set(Array.from(source.matchAll(parameter), (m) => m[1]))]
}

// Bind only after parsing and indexing the original fragment. User values stay
// text/attribute nodes, never markup, resource paths, executable code or CSS.
export function bindParameters(root: DOM.ParentNode, template: DOM.Element, file: string) {
  const args = new Map(
    template.attrs
      .filter((a) => a.name.startsWith('data-') && !['data-component', 'data-meldiko-ref'].includes(a.name))
      .map((a) => [a.name.slice(5), a.value]),
  )
  function fill(value: string, allowed: boolean) {
    return value.replace(parameter, (_, name: string, fallback?: string) => {
      check(allowed, file, '不支持在此处插入参数 ' + name)
      const v = args.get(name) ?? fallback
      check(v !== undefined, file, '缺少组件参数 data-' + name)
      return v
    })
  }
  function visit(parent: DOM.ParentNode, text = true) {
    for (const node of parent.childNodes) {
      if ('value' in node) node.value = fill(node.value, text)
      if (!('tagName' in node)) continue
      node.attrs = node.attrs.filter((a) => {
        if (!a.value.includes('{{')) return true
        const bool = /^(disabled|checked|selected|hidden|required|readonly|multiple)$/.test(a.name)
        a.value = fill(
          a.value,
          bool ||
            (/^(class|id|title|alt|role|name|placeholder|value|for|aria-[\w-]+|data-[\w-]+)$/.test(a.name) &&
              !['data-component', 'data-meldiko-ref', 'data-motion'].includes(a.name)),
        )
        if (!bool) return !(a.name === 'data-action' && a.value === '')
        check(/^(true|false)$/.test(a.value), file, a.name + ' 需要 true 或 false')
        return a.value === 'true'
      })
      visit(
        node,
        !['script', 'style', 'xmp', 'noembed', 'noframes', 'iframe', 'plaintext', 'noscript'].includes(
          node.tagName,
        ),
      )
    }
  }
  visit(root)
}
