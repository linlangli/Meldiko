import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import { loadProject } from '@meldiko/core'
import { operations } from '@meldiko/tools'
import { launchBrowser } from '@meldiko/viewer'

function fixture(t, example = true) {
  const directory = mkdtempSync(join(tmpdir(), 'meldiko-rail-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  if (example)
    cpSync('examples/ridge-line', directory, { recursive: true, filter: (p) => basename(p) !== 'dist' })
  const read = (file) => readFileSync(join(directory, file), 'utf8')
  const call = (name, args) => operations[name].execute({ directory, ...args })
  return { directory, read, call }
}

test('bindings keep the source selector, escape values, and update only one instance', async (t) => {
  const { directory, read, call } = fixture(t)
  const component = read('components/button.html')
  const spec = await call('project_inspect', { system: true, query: 'button' })
  assert.ok(spec.items[0].parameters.includes('variant'))
  const {
    matches: [retry],
  } = await call('project_inspect', { text: '重新预约', role: 'button' })
  assert.equal(retry.component, 'button')
  assert.equal(retry.target, 'booking')
  const { selector, revision } = retry.usage
  const patches = [
    {
      selector,
      attrs: { 'data-label': '<img src=x> & "test"', 'data-variant': 'outline', 'data-disabled': 'true' },
    },
  ]
  await call('page_update', { id: 'booking', revision, patches })
  assert.equal(read('components/button.html'), component)
  const { html } = loadProject(directory).data.documents.booking
  assert.match(html, /btn outline normal" data-action="retry"[^>]+disabled/)
  assert.match(html, /&lt;img src=x&gt; &amp; "test"/)
  assert.doesNotMatch(html, /<img src=x/)
  assert.match(html, /btn solid normal" data-action="book"/)
  assert.match(html, /btn outline small" data-action="edit"/)
  await assert.rejects(call('page_update', { id: 'booking', revision, patches }), /版本已变化/)
  const original = read('pages/rail/booking.html')
  for (const [key, value, error] of [
    ['data-label', null, /缺少组件参数/],
    ['data-disabled', 'yes', /true 或 false/],
  ]) {
    await assert.rejects(
      call('page_update', { id: 'booking', patches: [{ selector, attrs: { [key]: value } }] }),
      error,
    )
    assert.equal(read('pages/rail/booking.html'), original)
  }
  for (const replace of [
    '<img src="{{label}}">',
    '<script>{{label}}</script>',
    '<div style="{{label}}"></div>',
  ]) {
    await assert.rejects(
      call('shared_update', { component: 'button', patches: [{ find: '{{label}}', replace }] }),
      /不支持在此处/,
    )
    assert.equal(read('components/button.html'), component)
  }
})

test('a nested component forwards parameters and the outer template owns the override', async (t) => {
  const { directory, call } = fixture(t, false)
  await call('project_init', {
    flow: {
      states: [
        { id: 'idle', name: '空闲' },
        { id: 'busy', name: '加载中' },
      ],
    },
  })
  await call('shared_update', {
    component: 'inner',
    create: '<button disabled="{{busy|false}}" data-action="{{action|}}">{{caption}}</button>',
  })
  await call('shared_update', {
    component: 'outer',
    create:
      '<template data-component="inner" data-busy="{{loading|false}}" data-caption="{{label}}" data-action="{{action|}}"></template>',
  })
  const html =
    '<main data-page="home"><template id="first" data-component="outer" data-when="idle" data-action="load" data-label="开始"></template><template id="second" data-component="outer" data-when="busy" data-label="请稍候" data-loading="true"></template></main>'
  await call('page_update', {
    id: 'home',
    html,
    flow: { triggers: [{ element: 'load', action: 'state', target: 'busy' }] },
  })
  const { matches } = await call('project_inspect', { role: 'button' })
  assert.deepEqual(
    matches.map((m) => [m.text, m.usage.selector]),
    [
      ['开始', '#first'],
      ['请稍候', '#second'],
    ],
  )
  const doc = loadProject(directory).data.documents.home
  assert.deepEqual(
    doc.refs.filter((r) => r.tag === 'button').map((r) => r.usage),
    matches.map((m) => m.usage),
  )
  assert.deepEqual(doc.visibleActions.load, ['idle'])
  assert.match(doc.html, /disabled[^>]+data-when="busy">请稍候/)
  assert.equal((await call('project_validate', { journeys: true })).journeys.issues[0].rule, 'no-exit')
  await assert.rejects(
    call('page_update', { id: 'home', html: html.replace('"busy"', '"broken"') }),
    /未定义画板状态/,
  )
})

test('flow check follows only usable entries, reports retry gaps, and rejects invalid states atomically', async (t) => {
  const { read, call } = fixture(t)
  const check = (opts) => call('project_validate', { journeys: true, ...opts })
  assert.deepEqual((await check()).journeys, {
    start: 'booking',
    nodes: 5,
    reachable: 5,
    total: 0,
    issues: [],
  })
  const flows = JSON.parse(read('flows.json'))
  const original = read('flows.json')
  for (const [id, target] of [
    ['booking', { target: 'ghost' }],
    ['pass', { state: 'ghost' }],
  ]) {
    const triggers = structuredClone(flows[id].triggers)
    Object.assign(id === 'booking' ? triggers[0] : triggers.at(-1), target)
    await assert.rejects(call('page_update', { id, flow: { triggers } }), /状态无效/)
    assert.equal(read('flows.json'), original)
  }
  await call('page_update', {
    id: 'booking',
    patches: [{ selector: '[data-action=retry]', attrs: { 'data-disabled': 'true' } }],
  })
  const { journeys } = await check({ limit: 1 })
  assert.equal(journeys.reachable, 2)
  assert.deepEqual(journeys.issues, [
    { page: 'booking', state: 'offline', rule: 'missing-retry', element: 'retry' },
  ])
  assert.equal((await check({ offset: journeys.next })).journeys.issues[0].rule, 'unreachable')
})

test('per-board sizes, clone, reset, render cache and state-specific visual checks', async (t) => {
  const { call } = fixture(t)
  const original = { width: 390, height: 844 }
  await call('page_add', { id: 'alt', clone: 'compact' })
  const inspect = async () => (await call('project_inspect', { page: 'alt', compact: true })).boards[0]
  assert.deepEqual((await inspect()).viewport, original)
  assert.equal((await inspect()).layoutGroup, 'ticket')
  await call('page_update', { id: 'alt', viewport: null, layoutGroup: null })
  assert.equal((await inspect()).viewport, undefined)
  assert.equal((await inspect()).layoutGroup, undefined)
  await call('preview_open', {})
  const size = { width: 375, height: 720 }
  await call('page_update', { id: 'compact', viewport: size })
  assert.deepEqual((await call('preview_open', {})).thumbnails, { rendered: 1, reused: 3 })
  const shot = await call('screenshot_capture', { page: 'compact' })
  assert.equal(shot.width, size.width)
  assert.equal(readFileSync(shot.output).readUInt32BE(20), size.height)
  const params = { page: 'booking', width: 390, height: 844 }
  const stateShot = await call('screenshot_capture', {
    ...params,
    state: 'offline',
    output: 'screenshots/offline.png',
  })
  const initial = await call('screenshot_capture', params)
  assert.notDeepEqual(readFileSync(stateShot.output), readFileSync(initial.output))
  const { audit } = await call('project_validate', {
    ...params,
    visual: true,
    state: 'offline',
    reference: 'screenshots/offline.png',
  })
  assert.equal(audit.state, 'offline')
  assert.equal(audit.visual, 0)
  assert.equal((await call('project_validate', { visual: true })).audit.mixedViewports, true)
  await assert.rejects(call('preview_open', { ...params, state: 'bad' }), /未定义画板状态/)
  await assert.rejects(call('screenshot_capture', { ...params, state: 'bad' }), /未定义画板状态/)
  await assert.rejects(call('project_validate', { page: 'booking', state: 'offline' }), /visual/)
})

test('offline prototype keeps a single live board, mirrors state, resizes and resets session-only data', async (t) => {
  const { call } = fixture(t)
  const { url } = await call('preview_open', { page: 'booking', state: 'offline', width: 405, height: 820 })
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  const frame = page.frameLocator('#board iframe')
  const mirror = page.frameLocator('#comparison iframe')
  const action = (name) => frame.locator('[data-action=' + name + ']')
  const size = (f) => f.locator('html').evaluate(() => [innerWidth, innerHeight])
  await action('retry').waitFor()
  assert.deepEqual(await size(frame), [405, 820])
  await page.selectOption('#states', 'ready')
  await frame.locator('select').selectOption('4 人')
  await action('book').click()
  await action('retry').waitFor()
  assert.equal(await page.inputValue('#states'), 'offline')
  await page.selectOption('#device', '2')
  assert.deepEqual(await size(frame), [1440, 900])
  assert.equal(await frame.locator('select').inputValue(), '4 人')
  await page.click('#compare')
  await mirror.locator('.warning').waitFor()
  assert.deepEqual(await size(mirror), [390, 844])
  assert.equal(await mirror.locator('select').inputValue(), '4 人')
  await page.selectOption('#compare-size', '1')
  assert.deepEqual(await size(mirror), [768, 1024])
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    const [a, b, overflow] = await page.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
      return [
        ...['board', 'comparison'].map((id) => document.getElementById(id).getBoundingClientRect().toJSON()),
        document.documentElement.scrollWidth - innerWidth,
      ]
    })
    assert.ok(a.right <= b.left || a.bottom <= b.top)
    assert.equal(overflow, 0)
  }
  await action('retry').click()
  await mirror.locator('output').waitFor()
  assert.equal(await mirror.locator('output').textContent(), '4 人')
  await page.click('#compare')
  await page.click('#zoom')
  assert.equal((await page.locator('#board').boundingBox()).width, 1440)
  await page.click('#zoom')
  await page.selectOption('#device', 'custom')
  await page.fill('#view-width', '412')
  await page.fill('#view-height', '849')
  await page.click('#custom-size button')
  assert.deepEqual(await size(frame), [412, 849])
  await page.click('#fullscreen')
  await page.locator('#end-fullscreen').waitFor()
  await page.click('#end-fullscreen')
  await action('ticket').click()
  await action('mobile').waitFor()
  await frame.locator('output').filter({ hasText: '4 人' }).waitFor()
  assert.deepEqual(await size(frame), [412, 849])
  assert.doesNotMatch(
    decodeURIComponent(page.url()) + JSON.stringify(await page.evaluate(() => history.state)),
    /party|4 人/,
  )
  await page.selectOption('#layouts', 'compact')
  await action('return').waitFor()
  assert.deepEqual(await size(frame), [390, 844])
  await frame.locator('output').filter({ hasText: '4 人' }).waitFor()
  await action('return').click()
  await action('mobile').waitFor()
  await page.click('#reset-demo')
  await frame.getByText('2 人', { exact: true }).waitFor()
  await action('restart').click()
  await action('book').waitFor()
  assert.equal(await page.inputValue('#states'), 'ready')
  await page.reload()
  await action('book').waitFor()
  assert.equal(await frame.locator('select').inputValue(), '2 人')
  assert.deepEqual(errors, [])
})

test('two design variants open side by side, follow size and keep inputs isolated', async (t) => {
  const { call } = fixture(t)
  await assert.rejects(call('preview_open', { page: 'booking', compare: 'booking' }), /compare/)
  await assert.rejects(call('preview_open', { compare: 'pass' }), /HTML/)
  await call('page_add', { id: 'alt', name: '另一种方案', clone: 'booking' })
  const { url } = await call('preview_open', {
    page: 'booking',
    compare: 'alt',
    width: 360,
    height: 640,
    state: 'offline',
  })
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(4500)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  const main = page.frameLocator('#board iframe')
  const second = page.frameLocator('#comparison iframe')
  await second.locator('main[data-page=alt] .warning').waitFor()
  assert.equal(await page.inputValue('#compare-page'), 'alt')
  assert.equal(await page.inputValue('#compare-size'), 'same')
  const width = () => second.locator('html').evaluate(() => innerWidth)
  assert.equal(await width(), 360)
  await page.selectOption('#states', 'ready')
  await main.locator('select').selectOption('4 人')
  await page.selectOption('#device', '2')
  assert.equal(await width(), 1440)
  assert.notEqual(await second.locator('select').inputValue(), '4 人')
  assert.match(page.url(), /compare=alt/)
  await page.selectOption('#compare-page', 'compact')
  await second.locator('main[data-page=compact]').waitFor()
  await page.reload()
  await second.locator('main[data-page=compact]').waitFor()
  await page.click('#compare')
  assert.doesNotMatch(page.url(), /compare=/)
  assert.equal(await page.locator('#comparison').count(), 0)
  assert.deepEqual(errors, [])
})
