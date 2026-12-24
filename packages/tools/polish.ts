import {
  ProjectFiles,
  loadProject,
  readProject,
  revision,
  updatePage,
  patchSource,
  type Bundle,
  type Finding,
} from '@meldiko/core'
import { validateDesign } from '@meldiko/viewer'

// Test the agent's patch against exactly the same inputs before publishing.
// Do not turn an aesthetic opinion into a numeric score.
export async function polishPage(
  directory: string,
  id: string,
  patches: Parameters<typeof patchSource>[1],
  options: { width?: number; height?: number; state?: string; primary?: string },
  expected?: string,
) {
  const original = loadProject(directory)
  const page = original.data.project.pages.find((p) => p.id === id)
  if (page?.kind !== 'html') throw new Error('polish 需要 HTML 画板')
  const source = original.sources.get(page.src)!.toString()
  const version = revision(source)
  if (expected && expected !== version) throw new Error('源码版本已变化，请重新定位元素')
  const draft = new ProjectFiles(directory)
  for (const [file, content] of original.sources) draft.sources.set(file, content)
  draft.sources.set(page.src, Buffer.from(patchSource(source, patches)))
  const candidate = readProject(draft)
  const assess = async (bundle: Bundle, view = options) => {
    const { audit } = await validateDesign(bundle, {
      ...view,
      visual: true,
      review: true,
      page,
      limit: 101,
    })
    if (!('metrics' in audit) || !audit.metrics) throw new Error('未能评审画板')
    return { ...audit, metrics: audit.metrics }
  }
  const before = await assess(original)
  const after = await assess(candidate)
  function regression(before: typeof after, current: typeof after) {
    if (before.total > 100) return '请先缩小问题范围'
    if (
      before.metrics.controls > current.metrics.controls ||
      before.metrics.controlsInView > current.metrics.controlsInView ||
      (before.metrics.primary && !current.metrics.primary)
    )
      return '可用控件减少'
    const key = (i: Finding) =>
      JSON.stringify([i.rule, i.selector, i.component, i.instance, i.file, i.message])
    const old = before.issues.map(key)
    const added = current.issues.some((i) => {
      const index = old.indexOf(key(i))
      if (index < 0) return true
      old.splice(index, 1)
      return false
    })
    if (added) return '出现新提示'
  }
  const result = { ok: true, page: id, before: before.total, after: after.total, metrics: after.metrics }
  const reason = regression(before, after) ?? (after.total >= before.total ? '提示未减少' : undefined)
  if (reason) return { ...result, applied: false, reason, issues: after.issues.slice(0, 3) }

  // A fix for a narrow screen or error state must also preserve the default board.
  const base = page.viewport ?? original.data.project.viewport
  const initial = original.data.flows[id].states?.[0]?.id
  if (
    (options.state && options.state !== initial) ||
    (options.width && options.width !== base.width) ||
    (options.height && options.height !== base.height)
  ) {
    const view = options.state && options.state !== initial ? {} : { primary: options.primary }
    const baseline = await assess(original, view)
    const next = await assess(candidate, view)
    const problem = regression(baseline, next)
    if (problem)
      return {
        ...result,
        applied: false,
        reason: '默认视口和初始状态下' + problem,
        issues: next.issues.slice(0, 3),
      }
  }
  updatePage(directory, { id, patches, revision: version })
  return { ...result, applied: true }
}
