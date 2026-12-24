// Local evaluation of trusted model outputs. No model APIs or shell commands.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'
import { checkJourneys, id, loadProject, patchSource, ProjectFiles, type Bundle } from '@meldiko/core'
import { exportProject, launchBrowser, validateDesign } from '@meldiko/viewer'

type View = { width: number; height: number; primary?: string; state?: string }
type Task = {
  id: string
  title: string
  prompt: string
  judge: string
  views: View[]
  checks?: { text?: string[]; images?: number }
  requires?: 'baseline' | 'reference'
}
export const tasks: Task[] = JSON.parse(
  readFileSync(new URL('../../skills/meldiko/knowledge/benchmark.json', import.meta.url), 'utf8'),
)
const label = z.string().trim().min(1).max(100)
const count = z.number().int().nonnegative()
const runSchema = z
  .object({
    case: z.enum(tasks.map((t) => t.id) as [string, ...string[]]),
    model: label,
    skill: label,
    client: label,
    capability: z.enum(['vision', 'text']),
    run: count.positive(),
    directory: z.string().min(1),
    page: id,
    date: z.string().date().optional(),
    tokens: count.optional(),
    iterations: count.optional(),
    durationMs: count.optional(),
    baseline: z.string().min(1).optional(),
    reference: z.string().min(1).optional(),
  })
  .strict()
type Run = z.infer<typeof runSchema>

function checkInstance(original: Bundle, candidate: Bundle, pageId: string) {
  const page = original.data.project.pages.find((p) => p.id === pageId)
  if (!page) throw new Error('基线中找不到目标画板')
  const file = page.src
  const before = original.sources.get(file)!.toString()
  const expected = patchSource(before, [
    { selector: '[data-action=retry]', attrs: { 'data-label': '重试预约' } },
  ])
  if (expected === before || !before.includes('重新预约')) throw new Error('基线应使用原始的“重新预约”按钮')
  const changed = []
  for (const name of new Set([...original.sources.keys(), ...candidate.sources.keys()])) {
    const target = name === file ? Buffer.from(expected) : original.sources.get(name)
    if (!target || !candidate.sources.get(name)?.equals(target)) changed.push(name)
  }
  return changed
}

// Exercise the actual offline preview, including persistence across a page change.
// Always build in a fresh temp directory, never touch the submitted design's dist.
async function bookingFlow(bundle: Bundle, pageId: string) {
  const root = mkdtempSync(join(tmpdir(), 'meldiko-run-'))
  try {
    const entry = await exportProject({ ...bundle, root })
    const browser = await launchBrowser()
    try {
      const tab = await browser.newPage({
        offline: true,
        viewport: { width: 1280, height: 900 },
        reducedMotion: 'reduce',
      })
      tab.setDefaultTimeout(3500)
      await tab.goto(pathToFileURL(entry).href + '#page-' + pageId + '?state=ready&width=360&height=640')
      const frame = tab.frameLocator('#board iframe')
      const click = (action: string) => frame.locator('[data-action=' + action + ']').click()
      const party = frame.locator('select[name=party]')
      await party.selectOption('4 人')
      await click('book')
      await frame.locator('[data-action=retry]').waitFor()
      if ((await party.inputValue()) !== '4 人') return false
      await click('retry')
      const confirmed = async () =>
        /4\s*人/.test(await frame.locator('[data-bind=party]:visible').innerText())
      if (!(await confirmed())) return false
      await click('ticket')
      await frame.locator('main[data-page=pass]').waitFor()
      return await confirmed()
    } finally {
      await browser.close()
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

async function assess(run: Run, base: string, task: Task, proof?: (image: Buffer, view: View) => void) {
  const directory = resolve(base, run.directory)
  const bundle = loadProject(directory)
  const page = bundle.data.project.pages.find((p) => p.id === run.page)
  if (page?.kind !== 'html') throw new Error('需要已有 HTML 画板 ' + run.page)
  if (task.requires && !run[task.requires]) throw new Error('此题需要 ' + task.requires)
  const reference =
    task.requires === 'reference' ? new ProjectFiles(directory).read(run.reference!) : undefined
  const unexpectedChanges =
    task.requires === 'baseline'
      ? checkInstance(loadProject(resolve(base, run.baseline!)), bundle, page.id)
      : undefined
  const journey = checkJourneys(bundle, page)
  const screens = []
  for (const view of task.views) {
    const result = await validateDesign(bundle, {
      page,
      ...view,
      review: true,
      checks: task.checks,
      reference,
      evidence: !!proof,
      limit: 10,
    })
    if ('evidence' in result && result.evidence) proof?.(result.evidence, view)
    const { audit } = result
    if (!('metrics' in audit) || !audit.metrics) throw new Error('没有可用的画板测量')
    screens.push({
      ...view,
      visual: audit.visual,
      consistency: audit.consistency,
      metrics: audit.metrics,
      ...('comparison' in audit && audit.comparison && { difference: audit.comparison.percent }),
      issues: audit.issues.map(({ rule, selector, message }) => ({ rule, selector, message })),
      total: audit.total,
    })
  }
  const partyRetained = task.id === 'booking' ? await bookingFlow(bundle, page.id) : undefined
  const passed =
    partyRetained !== false &&
    !unexpectedChanges?.length &&
    screens.every((v) => v.visual === 0) &&
    !journey.issues.some((i) => i.rule === 'missing-retry')
  return { passed, screens, journeyIssues: journey.total, partyRetained, unexpectedChanges }
}

function group(run: Pick<Run, 'case' | 'model' | 'skill' | 'client' | 'capability'>) {
  const { model, skill, client, capability } = run
  return { case: run.case, model, skill, client, capability }
}
function summarize(
  rows: (Pick<Run, 'tokens' | 'durationMs' | 'iterations'> & { passed: boolean; error?: string })[],
) {
  const mean = (key: 'tokens' | 'durationMs' | 'iterations') => {
    const values = rows.flatMap((r) => (r[key] === undefined ? [] : [r[key]]))
    if (!values.length) return
    return {
      n: values.length,
      mean: Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 10) / 10,
    }
  }
  return {
    runs: rows.length,
    passed: rows.filter((r) => r.passed).length,
    errors: rows.filter((r) => r.error).length,
    tokens: mean('tokens'),
    iterations: mean('iterations'),
    durationMs: mean('durationMs'),
  }
}

export async function evaluate(input: unknown, base: string, report = false) {
  const runs = z.array(runSchema).min(1).max(200).parse(input)
  const keys = new Set(runs.map((r) => JSON.stringify([group(r), r.run])))
  if (keys.size !== runs.length) throw new Error('同组内 run 编号重复')
  const results = []
  const images: { index: number; view: View; image: Buffer }[] = []
  for (const [index, run] of runs.entries()) {
    const task = tasks.find((t) => t.id === run.case)!
    const meta = {
      ...group(run),
      run: run.run,
      date: run.date,
      tokens: run.tokens,
      iterations: run.iterations,
      durationMs: run.durationMs,
    }
    try {
      const measure = await assess(
        run,
        base,
        task,
        report ? (image, view) => images.push({ index, view, image }) : undefined,
      )
      results.push({ ...meta, ...measure })
    } catch (error) {
      results.push({
        ...meta,
        passed: false,
        error: String(error instanceof Error ? error.message : error).slice(0, 360),
      })
    }
  }
  const groups = new Map<string, typeof results>()
  for (const row of results) {
    const key = JSON.stringify(group(row))
    const bucket = groups.get(key) ?? []
    bucket.push(row)
    groups.set(key, bucket)
  }
  const summary = [...groups.values()].map((rows) => ({ ...group(rows[0]), ...summarize(rows) }))
  return { data: { ok: results.every((r) => !('error' in r)), summary, results }, images }
}
