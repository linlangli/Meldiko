import { parse, parseFragment, type DefaultTreeAdapterTypes as DOM } from 'parse5'
import postcss from 'postcss'
import values from 'postcss-value-parser'
import type { Page, Project } from './schema.ts'
import { inspectBoard, type Bundle } from './project.ts'
import type { ProjectFiles } from './files.ts'
import { theme as starterTheme } from './starter.ts'
import { parameterNames } from './parameters.ts'
import { attr } from './elements.ts'

export type Finding = {
  rule: string
  message: string
  page?: string
  peer?: string
  file?: string
  line?: number
  selector?: string
  component?: string
  instance?: number
  clip?: { x: number; y: number; width: number; height: number }
}
type Token = { name: string; value: string; group: string; file: string }
type Declaration = { prop: string; value: string; line: number; root: boolean; ignore: boolean }

function group(name: string, value: string) {
  if (/shadow/i.test(name)) return '阴影'
  if (/^#|^(?:rgb|hsl|oklch|color|lab|lch|hwb)\w*\(/i.test(value) || /color|palette/i.test(name))
    return '色彩'
  if (/radius|round|corner/i.test(name)) return '圆角'
  if (/space|spacing|gap|gutter|padding|margin/i.test(name)) return '间距'
  if (/icon/i.test(name)) return '图标'
  if (/duration|delay|timing|ease|motion|transition/i.test(name)) return '动效'
  if (/font|weight|text|leading|type|line-height/i.test(name)) return '字体'
  return '其他'
}

// Read original files once, never the compiled HTML with embedded binary data.
function declarations(file: string, source: string) {
  const rows: Declaration[] = []
  function css(text: string, start: number, inline = false) {
    const sheet = postcss.parse(inline ? 'x{' + text + '}' : text, { from: file })
    sheet.walkDecls((d) => {
      const prev = d.prev()
      rows.push({
        prop: d.prop,
        value: d.value.trim(),
        line: start + (d.source?.start?.line ?? 1) - 1,
        root: d.parent?.type === 'rule' && d.parent.selector === ':root' && d.parent.parent?.type === 'root',
        ignore: prev?.type === 'comment' && prev.text.trim() === 'meldiko-ignore',
      })
    })
  }
  function walk(parent: DOM.ParentNode) {
    for (const el of parent.childNodes) {
      if (!('tagName' in el)) continue
      const loc = el.sourceCodeLocation
      const style = attr(el, 'style')
      if (style) css(style, loc?.attrs?.style?.startLine ?? 1, true)
      if (el.tagName === 'style') {
        for (const child of el.childNodes)
          if ('value' in child) css(child.value, child.sourceCodeLocation?.startLine ?? 1)
      } else walk(el)
    }
  }
  if (/\.css$/i.test(file)) css(source, 1)
  else if (/<style\b|\sstyle\s*=/i.test(source)) {
    const options = { sourceCodeLocationInfo: true }
    walk(file.startsWith('components/') ? parseFragment(source, options) : parse(source, options))
  }
  return rows
}

function normalize(value: string) {
  return value.toLowerCase().replace(/^#([\da-f])([\da-f])([\da-f])$/, '#$1$1$2$2$3$3')
}

function property(prop: string) {
  if (/^(?:color|background(?:-color)?|border-color|fill|stroke)$/.test(prop)) return '色彩'
  if (prop === 'border-radius') return '圆角'
  if (/^(?:gap|row-gap|column-gap|padding|margin)(?:-(?:top|right|bottom|left))?$/.test(prop)) return '间距'
  if (prop === 'font-size') return '字体'
  if (prop === 'box-shadow') return '阴影'
  if (prop === 'transition-duration') return '动效'
}

// Prefer the shared theme, then the selected page's own CSS (including imported HTML).
// Keep only short design values. Starter defaults aren't a project decision.
function guideTokens(files: ProjectFiles, paths: string[]) {
  const tokens = new Map<string, string>()
  for (const path of new Set(paths)) {
    const css = files.read(path).toString()
    if (!css.includes(':root') || css.trim() === starterTheme.trim()) continue
    for (const { root, prop, value } of declarations(path, css)) {
      if (
        !root ||
        !/^--[\w-]{1,48}$/.test(prop) ||
        !value ||
        value.length > 90 ||
        /url\s*\(|data:|[{};]|[\r\n]/i.test(value)
      )
        continue
      const literal = /^(?:#|[\d.-]|(?:var|rgb|hsl|oklch|clamp|color|calc|lab|lch|hwb)\w*\()/i.test(value)
      if (literal || /font|family/i.test(prop)) tokens.set(prop, value)
    }
  }
  const priority = (name: string) =>
    Number(/accent|primary|brand|paper|ink|background|text|font|radius|space/i.test(name))
  const entries = [...tokens].sort(([a], [b]) => priority(b) - priority(a))
  return entries.length ? Object.fromEntries(entries.slice(0, 8)) : undefined
}

export function guideContext(files: ProjectFiles, project: Project, page?: Page) {
  const board = page?.kind === 'html' ? inspectBoard(files, project, page) : undefined
  const styles = project.tokens ? [project.tokens] : []
  if (page && board) styles.push(...board.dependencies.filter((f) => /\.css$/i.test(f)), page.src)
  const tokens = guideTokens(files, styles)
  const common = {
    viewport: page?.viewport ?? project.viewport,
    ...(tokens && { tokens }),
    ...(page && { page: page.id }),
  }
  const dependencies = board?.dependencies ?? []
  const states = board?.flow.states
  const components = dependencies.flatMap((f) =>
    /^components\/[\w-]+\.html$/.test(f) ? [f.slice(11, -5)] : [],
  )
  const assets = dependencies.filter((f) => /\.(png|jpe?g|avif|webp|svg)$/i.test(f) && f.length <= 100)
  const actions = [...new Set(board?.flow.triggers.map((t) => t.element))]
  return {
    ...common,
    ...(components.length && { components: components.slice(0, 5) }),
    ...(assets.length && { assets: assets.slice(0, 3) }),
    ...(states?.length && {
      states: states.slice(0, 6).map(({ id, retry }) => ({ id, ...(retry && { retry }) })),
    }),
    ...(actions.length && { actions: actions.slice(0, 6) }),
  }
}

export function designSystem(bundle: Bundle, pages: Page[] = bundle.data.project.pages) {
  const files = new Map<string, string[]>()
  const theme = bundle.data.project.tokens
  if (theme) files.set(theme, [])
  for (const page of pages) {
    if (page.kind !== 'html') continue
    for (const file of [page.src, ...bundle.dependencies[page.id]]) {
      if (!/\.(css|html)$/i.test(file)) continue
      if (!files.has(file)) files.set(file, [])
      files.get(file)!.push(page.id)
    }
  }
  const tokens: Token[] = []
  const components: { id: string; count: number; page: string; parameters?: string[] }[] = []
  const sheets = new Map<string, Declaration[]>()
  const names = new Map<string, Set<string>>()
  const scales = new Map<string, Map<string, string>>()
  // Pages may set a custom property from their local script (e.g. playback progress).
  for (const page of pages) {
    if (page.kind !== 'html') continue
    for (const file of [page.src, ...bundle.dependencies[page.id]]) {
      if (!/\.(html|js)$/i.test(file)) continue
      const text = bundle.sources.get(file)!.toString()
      for (const [, name] of text.matchAll(/\bsetProperty\s*\(\s*['"](--[\w-]+)['"]/g)) {
        if (!names.has(name)) names.set(name, new Set())
        names.get(name)!.add(page.id)
      }
    }
  }
  for (const [file, users] of files) {
    const match = /^components\/([\w-]+)\.html$/.exec(file)
    const source = bundle.sources.get(file)!.toString()
    if (match) {
      const parameters = parameterNames(source)
      components.push({
        id: match[1],
        count: users.length,
        page: users[0],
        ...(parameters.length && { parameters }),
      })
    }
    const rows = declarations(file, source)
    sheets.set(file, rows)
    const roots = new Map<string, string>()
    for (const d of rows) {
      if (!d.prop.startsWith('--')) continue
      if (!names.has(d.prop)) names.set(d.prop, new Set())
      for (const id of users) names.get(d.prop)!.add(id)
      if (d.root) roots.set(d.prop, d.value)
    }
    for (const [name, value] of roots) {
      // Do not copy embedded resources or very long custom properties into viewer metadata.
      if (!value || value.length > 160 || /url\s*\(/i.test(value)) continue
      const category = group(name, value)
      tokens.push({ name, value, group: category, file })
      if (file !== theme || value.includes('var(')) continue
      if (!scales.has(category)) scales.set(category, new Map())
      scales.get(category)!.set(normalize(value), name)
    }
  }
  const issues: Finding[] = []
  const seen = new Set<string>()
  for (const [file, rows] of sheets) {
    const users = files.get(file)!
    for (const { prop, value, line, ignore } of rows) {
      if (ignore) continue
      function warn(rule: string, message: string, page = users[0]) {
        const key = JSON.stringify([file, page, rule, message])
        if (seen.has(key)) return
        seen.add(key)
        issues.push({ rule, message, file, line, page })
      }
      if (value.includes('var('))
        values(value).walk((fn) => {
          if (fn.type !== 'function' || fn.value !== 'var') return
          if (fn.nodes.some((n) => n.type === 'div' && n.value === ',')) return
          const name = fn.nodes[0]?.value
          if (!name?.startsWith('--')) return
          const missing = users.find((id) => !names.get(name)?.has(id))
          if (missing || (!users.length && !names.has(name)))
            warn('undefined-token', '未找到变量 ' + name, missing)
        })
      const kind = property(prop)
      if (!kind) continue
      const scale = scales.get(kind)
      if (!scale || /var\(|url\(/i.test(value)) continue
      const token = scale.get(normalize(value))
      if (token) warn('literal-token', prop + ' 可复用 var(' + token + ')')
      else if (scale.size >= 3 && /^(间距|字体|圆角)$/.test(kind) && /^[1-9]\d*(?:\.\d+)?px$/.test(value))
        warn('off-scale', prop + ' 的 ' + value + ' 不在主题' + kind + '中')
    }
  }
  components.sort((a, b) => b.count - a.count)
  return { theme, tokens, components, issues }
}
