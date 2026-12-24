import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import { cpSync, existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync, appendFileSync } from 'node:fs'
import { launchBrowser } from '@meldiko/viewer'
import { evaluate, tasks } from '@meldiko/tools/evaluate'
import { operations } from '@meldiko/tools'

const root = 'examples/ridge-line'
const cli = 'packages/cli/meldiko.mjs'
const sample = {
  case: 'booking',
  model: '<b>local</b>',
  client: 'test',
  skill: 'base',
  run: 1,
  capability: 'text',
  page: 'booking',
  directory: 'design',
}
function fixture(t) {
  const base = mkdtempSync(join(tmpdir(), 'meldiko-eval-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const directory = join(base, 'design')
  cpSync(root, directory, { recursive: true, filter: (p) => basename(p) !== 'dist' })
  return { base, directory }
}

test('evaluate exercises recovery offline, exposes compact JSON and renders a blind report', async (t) => {
  const { base, directory } = fixture(t)
  const manifest = join(base, 'runs.json'),
    report = join(base, 'report.html')
  const input = [
    { ...sample, tokens: 1500, iterations: 0 },
    { ...sample, directory: 'absent', run: 2 },
    { ...sample, case: 'restore', capability: 'vision' },
  ]
  writeFileSync(manifest, JSON.stringify(input))
  const { status, stdout } = spawnSync(
    process.execPath,
    [cli, 'evaluate', manifest, '--report', report, '--json'],
    { encoding: 'utf8' },
  )
  assert.equal(status, 1)
  const { ok, summary, results } = JSON.parse(stdout)
  assert.equal(ok, false)
  assert.deepEqual(summary[0].tokens, { mean: 1500, n: 1 })
  assert.equal(summary[0].iterations.mean, 0)
  assert.equal(summary[0].errors, 1)
  assert.equal(summary[0].runs, 2)
  assert.equal(summary.length, 2)
  assert.equal(results[0].partyRetained, true)
  assert.equal(results[0].passed, false)
  assert.equal(results[0].screens[0].issues[0].rule, 'primary-fold')
  assert.match(results[2].error, /reference/)
  assert.equal(existsSync(join(directory, 'dist')), false)
  assert.equal(existsSync(join(directory, 'screenshots')), false)
  assert.ok(!stdout.includes('base64'))
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const tab = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } })
  await tab.goto(pathToFileURL(report).href)
  assert.equal(await tab.locator('b:has-text("local")').count(), 0)
  assert.equal(await tab.locator('img:visible').count(), 1)
  await tab.locator('select').first().selectOption('1')
  assert.equal(await tab.locator('img:visible').getAttribute('width'), '390')
  assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth), 390)
  await tab.locator('summary').first().click()
  assert.match(await tab.locator('details').first().innerText(), /凭证保留 4 人/)
})

test('case catalog, duplicate runs, separated text/vision cohorts, instance-only edits and shared drift', async (t) => {
  const { base, directory } = fixture(t)
  const catalog = JSON.parse(
    execFileSync(process.execPath, [cli, 'evaluate', '--json'], { encoding: 'utf8' }),
  )
  assert.equal(tasks.length, 5)
  assert.deepEqual(catalog.tasks, tasks)
  await assert.rejects(evaluate([sample, sample], base), /重复/)
  const run = { ...sample, case: 'instance', baseline: join(process.cwd(), root) }
  await operations.page_update.execute({
    directory,
    id: sample.page,
    patches: [{ selector: '[data-action=retry]', attrs: { 'data-label': '重试预约' } }],
  })
  const other = join(base, 'other')
  cpSync(directory, other, { recursive: true })
  appendFileSync(join(other, 'components/button.html'), '\n')
  const { data } = await evaluate([run, { ...run, directory: other, capability: 'vision' }], base)
  assert.equal(data.summary.length, 2)
  assert.equal(data.results[0].passed, true)
  assert.deepEqual(data.results[0].unexpectedChanges, [])
  assert.equal(data.results[1].passed, false)
  assert.deepEqual(data.results[1].unexpectedChanges, ['components/button.html'])
})

test('restoration compares the fixed viewport to a project-local reference', async (t) => {
  const { base, directory } = fixture(t)
  const reference = 'review/source.png'
  await operations.screenshot_capture.execute({
    directory,
    page: sample.page,
    width: 1280,
    height: 800,
    output: reference,
  })
  const run = { ...sample, case: 'restore', reference }
  const { data } = await evaluate([run], base)
  assert.equal(data.results[0].screens[0].difference, 0)
  assert.equal(data.results[0].passed, true)
  const file = join(directory, 'pages/rail/booking.html')
  writeFileSync(file, readFileSync(file, 'utf8').replace('山谷快车</h1>', '山河之旅</h1>'))
  const changed = await evaluate([run], base)
  assert.equal(changed.data.results[0].passed, false)
  assert.ok(changed.data.results[0].screens[0].difference > 0)
})

test('a structurally valid placeholder cannot satisfy the gallery or workspace brief', async (t) => {
  const { base, directory } = fixture(t)
  await operations.page_add.execute({
    directory,
    id: 'empty',
    name: '空画板',
    html: '<!doctype html><title>Empty</title><main data-page="empty"></main>',
  })
  const { data } = await evaluate(
    ['workspace', 'portfolio'].map((task) => ({ ...sample, page: 'empty', case: task })),
    base,
  )
  assert.equal(data.ok, true)
  for (const result of data.results) {
    assert.equal(result.passed, false)
    assert.equal(result.screens.length, 2)
    for (const screen of result.screens) {
      const rules = screen.issues.map((i) => i.rule)
      assert.ok(rules.includes('required-text'))
      assert.ok(rules.includes(result.case === 'workspace' ? 'primary-missing' : 'required-images'))
    }
  }
})
