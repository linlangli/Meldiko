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

type Edits = Parameters<typeof patchSource>[1]
type View = { width?: number; height?: number; state?: string; primary?: string }

function draftPage(directory: string, original: Bundle, id: string, patches: Edits, expected?: string) {
  const page = original.data.project.pages.find((p) => p.id === id)
  if (page?.kind !== 'html') throw new Error('局部试渲染需要 HTML 画板')
  const source = original.sources.get(page.src)!.toString()
  const version = revision(source)
  if (expected && expected !== version) throw new Error('源码版本已变化，请重新定位元素')
  const draft = new ProjectFiles(directory)
  for (const [file, content] of original.sources) draft.sources.set(file, content)
  draft.sources.set(page.src, Buffer.from(patchSource(source, patches)))
  return { candidate: readProject(draft), version, page }
}

function lostControls(
  before: { controls: number; controlsInView: number; primary?: unknown },
  after: typeof before,
) {
  return (
    before.controls > after.controls ||
    before.controlsInView > after.controlsInView ||
    (!!before.primary && !after.primary)
  )
}

// Read-only comparison. Show both observations, never choose a winner by the number of hints.
export async function trialPage(
  directory: string,
  original: Bundle,
  id: string,
  edits: Edits,
  options: View & { thumbnail?: boolean },
  expected?: string,
) {
  const { candidate, version, page } = draftPage(directory, original, id, edits, expected)
  const assess = async (bundle: Bundle) => {
    const result = await validateDesign(bundle, {
      ...options,
      visual: true,
      review: true,
      aesthetic: true,
      page,
      limit: 3,
    })
    const { audit } = result
    if (!('metrics' in audit) || !audit.metrics || !audit.aesthetic) throw new Error('未能评审画板')
    const { fontSizes, fontStacks, palette, mostDetail, suggestions } = audit.aesthetic
    const summarize = ({ rule, selector, component, message }: Finding) => ({
      rule,
      selector,
      component,
      message,
    })
    return {
      thumbnail: 'thumbnail' in result ? result.thumbnail : undefined,
      report: {
        ...audit.metrics,
        fontSizes,
        fontStacks,
        palette,
        ...(mostDetail && { mostDetail }),
        total: audit.total,
        issues: audit.issues.map(summarize),
        suggestions: suggestions.map(summarize),
      },
    }
  }
  const before = await assess(original)
  const after = await assess(candidate)
  const base = page.viewport ?? original.data.project.viewport
  return {
    ok: true,
    page: id,
    revision: version,
    trial: {
      viewport: { width: options.width ?? base.width, height: options.height ?? base.height },
      ...(options.state && { state: options.state }),
      before: before.report,
      after: after.report,
      ...(lostControls(before.report, after.report) && {
        warning: '可用控件减少或主操作消失，请核对被移除、遮挡或移出首屏的操作。',
      }),
    },
    ...(before.thumbnail &&
      after.thumbnail && { beforeThumbnail: before.thumbnail, thumbnail: after.thumbnail }),
  }
}

// Test the agent's patch against exactly the same inputs before publishing.
// Do not turn an aesthetic opinion into a numeric score.
export async function polishPage(
  directory: string,
  id: string,
  patches: Edits,
  options: View,
  expected?: string,
) {
  const original = loadProject(directory)
  const { candidate, version, page } = draftPage(directory, original, id, patches, expected)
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
    if (lostControls(before.metrics, current.metrics)) return '可用控件减少'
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
