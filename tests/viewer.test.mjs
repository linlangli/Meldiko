import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join, dirname, basename } from 'node:path'
import {
  existsSync,
  mkdtempSync,
  cpSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
  readdirSync,
} from 'node:fs'
import { pathToFileURL } from 'node:url'
import { loadProject } from '@meldiko/core'
import { operations } from '@meldiko/tools'
import { exportProject, exportWithStats, launchBrowser } from '@meldiko/viewer'

let browser
before(async () => {
  browser = await launchBrowser()
})
after(async () => {
  await browser?.close()
})

function fixture(t, copy) {
  const dir = mkdtempSync(join(tmpdir(), 'meldiko-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'source')
  if (copy) cpSync(copy, root, { recursive: true, filter: (path) => basename(path) !== 'dist' })
  function put(file, value) {
    const path = join(root, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value))
  }
  async function open(width = 1280, hasTouch = false) {
    const bundle = loadProject(root)
    const entry = await exportProject(bundle)
    const dest = join(dir, '离线 preview')
    cpSync(dirname(entry), dest, { recursive: true })
    rmSync(root, { recursive: true })
    const page = await browser.newPage({
      offline: true,
      reducedMotion: 'reduce',
      hasTouch,
      viewport: { width, height: 864 },
    })
    page.setDefaultTimeout(4000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push(r.url())
    })
    t.after(async () => {
      await page.close()
      assert.deepEqual(errors, [])
    })
    const url = pathToFileURL(join(dest, 'index.html')).href
    await page.goto(url)
    await page.locator('.tile').first().waitFor()
    return { page, frame: page.frameLocator('#board iframe'), url, dest }
  }
  return { root, put, open }
}

function pocket(t) {
  const f = fixture(t)
  const spec = readFileSync('docs/HTML设计稿规范.md', 'utf8')
  for (const [, rel, code] of spec.matchAll(/^### `([^`]+)`\n\n```(?:json|css|html)\n([\s\S]*?)\n```/gm))
    f.put(rel, code)
  return f
}

test('the documented project exports without image-only fields, actions and history work offline', async (t) => {
  const { page, frame, url, dest } = await pocket(t).open(390)
  assert.equal(await page.locator('.tile').count(), 2)
  assert.equal(readdirSync(join(dest, 'previews')).length, 2)
  assert.equal(await page.locator('iframe').count(), 0)
  await page.locator('#tile-all-bills').click()
  assert.equal(
    await frame.locator('button').evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgb(36, 91, 234)',
  )
  assert.equal(await page.locator('iframe').getAttribute('sandbox'), 'allow-scripts')
  await frame.locator('button').press('Enter')
  await frame.locator('input').fill('42.50')
  await frame.locator('button').click()
  await page.waitForURL(url + '#page-all-bills')
  await page.goForward()
  await frame.locator('input').waitFor()
  await page.waitForFunction(() => location.hash === '#page-expense')
  await page
    .frames()
    .at(-1)
    .waitForFunction(() => document.querySelector('input')?.value === '42.50')
  await page.goto(url)
  await page.goto(url + '#page-expense')
  await frame.locator('button').click()
  await page.waitForURL(url + '#page-all-bills')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
})

test('detail keeps the original viewport and separates the board and controls across resizes', async (t) => {
  for (const viewport of [
    { width: 1500, height: 940 },
    { width: 1024, height: 1366 },
    { width: 402, height: 874 },
  ]) {
    const { root, put, open } = pocket(t)
    const project = JSON.parse(readFileSync(join(root, 'project.json'), 'utf8'))
    put('project.json', { ...project, viewport, name: 'Design'.repeat(12) })
    const { page, frame } = await open(1904)
    await page.locator('#tile-all-bills').click()
    await frame.locator('button').waitFor()
    for (const [width, height] of [
      [1904, 1144],
      [3440, 1440],
      [1440, 1040],
      [1025, 768],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [1280, 720],
    ]) {
      await page.setViewportSize({ width, height })
      const { board, aside, scrollWidth, stage } = await page.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
        const rect = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON()
        return {
          board: rect('#board'),
          stage: rect('#stage'),
          aside: rect('aside'),
          scrollWidth: document.documentElement.scrollWidth,
        }
      })
      const context = `board ${viewport.width}×${viewport.height} at ${width}×${height}`
      assert.equal(scrollWidth, width, context)
      assert.ok(board.left >= 0 && board.right <= width && aside.left >= 0 && aside.right <= width, context)
      const stacked = width <= 710 || (viewport.width > 710 && width <= 1024)
      if (stacked) assert.ok(board.bottom + 16 <= aside.top, context)
      else assert.ok(board.right + 16 <= aside.left, context)
      const scale = Math.min(1, stage.width / viewport.width, stage.height / viewport.height)
      assert.ok(Math.abs(board.width - viewport.width * scale) < 1, context)
      assert.ok(Math.abs(board.height - viewport.height * scale) < 1, context)
      if (width === 1440 && viewport.width === 402) assert.equal(board.width, 402)
      if (width === 3440 && viewport.width === 1500) assert.equal(board.width, 1500)
    }
    assert.deepEqual(
      await frame.locator('body').evaluate(() => ({ width: innerWidth, height: innerHeight })),
      viewport,
    )
    await page.locator('#next').click()
    await frame.locator('input').waitFor()
    await page.locator('#prev').click()
    await frame.locator('button').click()
    await frame.locator('input').waitFor()
  }
})

test('reusable controls, responsive preview, local scripts and nested scroll restoration', async (t) => {
  const { page, frame, url } = await fixture(t, 'examples/sound-isle').open()
  assert.equal(await page.locator('.tile').count(), 3)
  await page.locator('#find').click()
  await page.locator('#query').fill('发现音乐')
  await page.locator('#query').press('Enter')
  await frame.locator('[data-action=open-album]').click()
  const feed = frame.locator('[data-page=record] .feed')
  await feed.evaluate((node) => (node.scrollTop = 260))
  await frame.locator('.mini').click()
  await frame.locator('#next').click()
  assert.equal(await frame.locator('h1').innerText(), '夏日尽头')
  await frame.locator('#favorite').click()
  assert.equal(await frame.locator('#favorite').getAttribute('aria-pressed'), 'true')
  await frame.locator('[data-action=back]').click()
  await feed.waitFor()
  await page
    .frames()
    .at(-1)
    .waitForFunction(() => document.querySelector('.feed').scrollTop === 260)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.locator('#hints').check()
  await page
    .frames()
    .at(-1)
    .waitForFunction(() => document.documentElement.hasAttribute('data-hints'))
  await frame.locator('[data-action=back]').click()
  await frame.locator('[data-page=discover] .mini').click()
  await frame.locator('[data-page=player] [data-action=back]').click()
  await frame.locator('[data-page=discover]').waitFor()
  await frame.locator('button').first().press('Escape')
  await page.locator('#gallery').waitFor()
  await page.goto(url + '#page-player')
  await frame.locator('[data-page=player] [data-action=back]').click()
  await frame.locator('[data-page=record] [data-action=back]').click()
  await page.waitForURL(url + '#page-discover')
})

test('mixed boards, embedded animation, numeric link and local media in a moved export', async (t) => {
  const { put, open } = fixture(t)
  put('project.json', {
    schemaVersion: 1,
    id: 'mix',
    name: '<Mix>',
    viewport: { width: 460, height: 300 },
    sections: [
      { id: 'sample', name: '样例', groups: [{ id: 'both', name: '两页', pages: ['cover', 'animated'] }] },
    ],
    pages: [
      { id: 'cover', name: '图片 <A>', kind: 'image', number: 9, src: 'assets/cover.svg' },
      { id: 'animated', name: '动效', kind: 'html', src: 'pages/sample/animated.html' },
    ],
    flows: 'flows.json',
    motions: 'motions.json',
  })
  put(
    'assets/cover.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 460 300"><rect width="460" height="300" fill="#abd"/></svg>',
  )
  put('motions.json', {
    items: [{ id: 'ok', name: '成功', src: 'assets/ok.json', cat: '反馈', cover: 20, loop: false }],
  })
  put('assets/ok.json', { v: '5.7.4', fr: 30, ip: 0, op: 60, w: 100, h: 100, layers: [] })
  put(
    'pages/sample/animated.html',
    '<!doctype html><html lang="zh"><title>动效</title><main data-page="animated"><button data-action="back">返回</button><div data-motion="ok" style="width:150px"></div></main></html>',
  )
  put('flows.json', {
    cover: { hotspots: [{ rect: [0, 0, 100, 100], target: 'animated', action: 'go' }] },
    animated: { triggers: [{ element: 'back', action: 'back', target: 'cover' }] },
  })
  const { page, frame, url } = await open()
  assert.equal(await page.title(), '<Mix> · Meldiko')
  await page.goto(url + '#9')
  assert.equal(await page.locator('#pick').isVisible(), false)
  await page.locator('.hot').click()
  await frame.locator('[data-motion] svg').waitFor()
  await frame.locator('button').click()
  await page.locator('.image-region img').evaluate((img) => img.decode())
  assert.equal(await page.locator('#title').innerText(), '图片 <A>')
})

test('shared theme and local copy edits update only the expected boards on re-export', async (t) => {
  const { root, put } = pocket(t)
  const read = (file) => readFileSync(join(root, file), 'utf8')
  const build = async () => {
    await exportProject(loadProject(root))
    return ['all-bills', 'expense'].map((id) => read('dist/boards/' + id + '.html'))
  }
  const original = await build()
  const theme = 'tokens/theme.css'
  put(theme, read(theme).replace('#245bea', '#7342ab'))
  const themed = await build()
  assert.notEqual(themed[0], original[0])
  assert.notEqual(themed[1], original[1])
  const src = 'pages/bills/all-bills.html'
  put(src, read(src).replace('记一笔', '新增支出'))
  const edited = await build()
  assert.match(edited[0], /新增支出/)
  assert.equal(edited[1], themed[1])
  assert.match(read('dist/viewer/data.js'), /add-expense/)
})

test('an unsuccessful rebuild preserves the previous offline package', async (t) => {
  const { root, put } = pocket(t)
  const entry = await exportProject(loadProject(root))
  const original = readFileSync(entry)
  const src = 'pages/bills/expense.html'
  put(
    src,
    readFileSync(join(root, src), 'utf8').replace(
      '</body>',
      '<script>throw Error("render failed")</script></body>',
    ),
  )
  await assert.rejects(exportProject(loadProject(root)), /render failed/)
  assert.deepEqual(readFileSync(entry), original)
  assert.equal(
    readdirSync(root).some((f) => f.startsWith('.meldiko-')),
    false,
  )
})

const qTest = existsSync('examples/qianji') ? test : test.skip

qTest('Qianji keeps image regions, numeric links, animated startup and 46 motion cards', async (t) => {
  const { page, url } = await fixture(t, 'examples/qianji').open()
  assert.equal(await page.locator('.tile').count(), 120)
  assert.equal(await page.locator('.motion-grid article').count(), 46)
  await page.goto(url + '#101')
  const scroll = page.locator('.scroll')
  await scroll.evaluate((el) => (el.scrollTop = 1110))
  await page.locator('[title="京东明细"]').click()
  await page.waitForURL(url + '#page-merchant-detail~m4~101')
  assert.match(await page.locator('#title').innerText(), /京东/)
  await page.locator('[title="返回"]').click()
  assert.equal(await scroll.evaluate((el) => el.scrollTop), 1110)
  await page.goto(url + '#78')
  await page.getByText('重播动效').click()
  assert.match(await page.locator('.image-region img').getAttribute('src'), /replay.webp/)
  await page.goto(url + '#clip-recorded')
  await page.locator('#animation-recorded svg').waitFor()
  await page.locator('.filters [data-group="精选"]').click()
  assert.equal(await page.locator('.motion-grid article').count(), 12)
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#animation-recorded button').last().click(),
  ])
  assert.equal(download.suggestedFilename(), 'recorded.json')
})

qTest('Qianji exposes only the four migrated HTML sources, with all original routes', () => {
  const { data, dependencies, warnings, assets } = loadProject('examples/qianji')
  assert.deepEqual(warnings, [])
  assert.equal(data.project.pages.filter((p) => p.kind === 'image').length, 116)
  const { project, flows } = data
  const legacy = JSON.parse(readFileSync('examples/qianji/viewer/baseline/boards.json'))
  const migrated = project.pages.filter((p) => p.kind === 'html')
  assert.deepEqual(
    migrated.map((p) => p.number).sort((a, b) => a - b),
    [1, 5, 7, 36],
  )
  for (const { id, src, cover, scroll } of migrated) {
    assert.equal(src, 'pages/bills/' + id + '.html')
    assert.equal(cover, undefined)
    assert.equal(scroll, undefined)
    assert(!assets.has(legacy[id].src))
    assert(!dependencies[id].some((path) => path.includes('screens/') || path.includes('baseline/')))
    assert(dependencies[id].includes('components/status.html'))
    assert(dependencies[id].includes('tokens/theme.css'))
    assert.deepEqual(flows[id].hotspots, [])
    assert.deepEqual(flows[id].triggers.map((t) => t.element).sort(), Object.keys(legacy[id].regions).sort())
  }
  assert.equal(flows['daily-spending'].triggers.length, 51)
  assert(dependencies['first-save'].includes('assets/motions/first-entry.json'))
})

qTest('Qianji 01 → 05 → 36 validates input, passes only selected text, and restores a draft', async (t) => {
  const { page, frame, url, dest } = await fixture(t, 'examples/qianji').open(390)
  assert.equal(readdirSync(join(dest, 'previews')).length, 4)
  assert.equal(readdirSync(join(dest, 'boards')).length, 4)
  await page.goto(url + '#1')
  const action = (name) => frame.locator('[data-action="' + name + '"]')
  await frame.locator('#filter').click()
  await frame.locator('#filters').getByText('交通').click()
  assert.equal(await frame.locator('.bill:visible').count(), 1)
  assert.match(await frame.locator('h3:visible').innerText(), /15\.00/)
  await action('add').click()
  await frame.locator('#clear').click()
  await action('save').click()
  await frame.getByText('请输入有效金额').waitFor()
  assert.equal(page.url(), url + '#page-expense')
  const amount = frame.getByLabel('支出金额')
  for (const key of ['6', '4', '.', '2', '8', '5'])
    await frame.getByRole('button', { name: key, exact: true }).click()
  assert.equal(await amount.inputValue(), '64.28')
  await frame.locator('#erase').click()
  await frame.getByLabel('交通').check()
  await frame.getByLabel('商户').fill('<地铁>')
  await frame.getByLabel('备注').fill('仅留在输入页')
  await frame.locator('#pick').click()
  await frame.locator('#date').fill('2026-12-08')
  await frame.locator('#confirm').click()
  await action('save').click()
  await page.waitForURL(url + '#page-first-save')
  await frame.getByText('64.20').waitFor()
  assert.deepEqual(await frame.locator('output').allTextContents(), ['64.20', '交通', '<地铁>', '12 月 8 日'])
  assert.doesNotMatch(await frame.locator('body').innerText(), /仅留在输入页/)
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(history.state)), /64\.20|地铁|仅留在输入页/)
  const motion = frame.locator('[data-motion=first-entry]')
  await motion.locator('svg').waitFor({ state: 'attached' })
  assert.equal(await motion.getAttribute('data-finished'), '')
  await motion.click()
  assert.equal(await motion.getAttribute('data-finished'), null)
  await page.goBack()
  await amount.waitFor()
  await page
    .frames()
    .at(-1)
    .waitForFunction(() => document.querySelector('#amount')?.value === '64.20')
  assert(await frame.getByLabel('交通').isChecked())
  assert.equal(await frame.locator('#pick').innerText(), '12/8')
  assert.equal(await frame.getByLabel('备注').inputValue(), '仅留在输入页')
  await page.goForward()
  await frame.getByText('64.20').waitFor()
  await action('again').click()
  assert.equal(await amount.inputValue(), '38.00')
  await action('close').click()
  await frame.locator('[data-page=all-bills]').waitFor()
  await page.goto(url + '#36')
  await frame.getByText('38.00').waitFor()
  await action('ledger').click()
  await page.waitForURL(url + '#page-all-bills')
})

qTest(
  'Qianji daily HTML charts and rows link to images with stable detail and scroll position',
  async (t) => {
    const { page, frame, url } = await fixture(t, 'examples/qianji').open()
    await page.goto(url + '#01')
    await frame.getByLabel('每日支出').click()
    const feed = frame.locator('[data-page=daily-spending] .feed')
    const top = frame.locator('header')
    const nav = frame.locator('nav')
    await page.waitForURL(url + '#page-daily-spending')
    assert.deepEqual(await feed.evaluate((el) => [el.clientHeight, el.scrollHeight]), [682, 2042])
    const bounds = async () => [await top.boundingBox(), await nav.boundingBox()]
    const original = await bounds()
    for (const [name, hash, y] of [
      ['day-11', 'day-detail~d11~7', 0],
      ['budget', 'budget', 150],
      ['shopping', 'category-detail~c1~7', 480],
      ['jd', 'merchant-detail~m4~7', 1110],
      ['bill-3', 'day-detail~d3~7', 1320],
      ['insights', 'summary', 1360],
    ]) {
      await feed.evaluate((el, offset) => (el.scrollTop = offset), y)
      assert.deepEqual(await bounds(), original)
      await frame.locator('[data-action="' + name + '"]').click()
      await page.waitForURL(url + '#page-' + hash)
      if (name === 'jd') assert.match(await page.locator('#title').innerText(), /京东/)
      await page
        .locator('.image-region img')
        .first()
        .evaluate((img) => img.decode())
      await page.locator('[title="返回"]').click()
      await feed.waitFor()
      await page
        .frames()
        .at(-1)
        .waitForFunction((offset) => document.querySelector('.feed')?.scrollTop === offset, y)
    }
    await frame.locator('[data-action=ledger]').click()
    await frame.locator('[data-action=edit]').click()
    await page.waitForURL(url + '#page-edit-expense')
    await page.locator('[title="返回"]').click()
    await frame.locator('[data-page=all-bills]').waitFor()
  },
)

qTest(
  'the original offline image viewer retains its baseline, budget trial and poster preview',
  async (t) => {
    const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' })
    t.after(() => page.close())
    page.setDefaultTimeout(4000)
    const url = pathToFileURL('examples/qianji/index.html').href
    await page.goto(url + '#7')
    const original = page.locator('.device .sheet img')
    assert.equal(await original.getAttribute('src'), 'viewer/baseline/daily-spending.webp')
    await original.evaluate((img) => img.decode())
    await page.locator('[title="预算详情"]').click()
    await page.locator('[title="预算试算"]').click()
    await page.getByLabel('本月总预算').fill('6000')
    assert.equal(await page.getByLabel('剩余预算').innerText(), '¥2,713.50')
    await page.goto(url + '#90')
    await page.locator('[title="分享图片"]').click()
    await page.waitForURL(url + '#93')
    assert.equal(
      await page.locator('.detail [download]').getAttribute('href'),
      'assets/share/poster-breakdown.png',
    )
  },
)

test('incremental export verifies previous thumbnails, handles refresh and republishes all HTML', async (t) => {
  const { root, put } = pocket(t)
  const read = (file) => readFileSync(join(root, file), 'utf8')
  const build = async (rendered, reused, refresh = false) => {
    const result = await exportWithStats(loadProject(root), refresh)
    assert.deepEqual(result.thumbnails, { rendered, reused })
    return read('dist/boards/all-bills.html')
  }
  const initial = await build(2, 0)
  const manifest = JSON.parse(read('project.json'))
  manifest.pages[0].name = '新标题'
  put('project.json', manifest)
  put('dist/boards/all-bills.html', 'old html')
  assert.equal(await build(0, 2), initial)
  assert.match(read('dist/viewer/data.js'), /新标题/)
  const page = 'pages/bills/all-bills.html'
  put(page, read(page).replace('记一笔', '新增'))
  const edited = await build(1, 1)
  assert.match(edited, /新增/)
  const index = read('dist/viewer/thumbnails.json')
  assert.equal(await build(2, 0, true), edited)
  assert.equal(read('dist/viewer/thumbnails.json'), index)
  put('dist/previews/all-bills.png', 'broken')
  await build(1, 1)
  rmSync(join(root, 'dist/previews/expense.png'))
  await build(1, 1)
  put('dist/viewer/thumbnails.json', 'invalid')
  await build(2, 0)
  const theme = 'tokens/theme.css'
  put(theme, read(theme).replace('#245bea', '#123456'))
  await build(2, 0)
  manifest.viewport.width++
  put('project.json', manifest)
  await build(2, 0)
  put('assets/fixed.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>')
  manifest.pages[0].cover = 'assets/fixed.svg'
  put('project.json', manifest)
  await build(0, 1)
  assert.equal(existsSync(join(root, 'dist/previews/all-bills.png')), false)
})

test('offline picker copies only source references, preserves navigation and supports manual copy', async (t) => {
  const { root, put, open } = pocket(t)
  const src = 'pages/bills/all-bills.html'
  const button = '<button type="button" data-action="add-expense">记一笔</button>'
  put(
    src,
    readFileSync(join(root, src), 'utf8').replace(
      button,
      '<template data-component="panel"></template><input id="amount" value="private-default">',
    ),
  )
  put('components/panel.html', '<template data-component="add"></template>')
  put('components/add.html', button.replace('记一笔', '<span>记一笔</span>'))
  const search = await operations.project_inspect.execute({
    directory: root,
    page: 'all-bills',
    role: 'button',
  })
  const { page, frame, url } = await open()
  await page.locator('#tile-all-bills').click()
  const pick = page.locator('#pick'),
    field = page.locator('#reference')
  await frame.locator('#amount').fill('private-value')
  await pick.click()
  await frame.locator('html[data-meldiko-picking]').waitFor()
  await frame.locator('span').hover()
  await frame.locator('button[data-meldiko-highlight]').waitFor()
  await frame.locator('span').click()
  await page.locator('#location').waitFor()
  assert.equal(page.url(), url + '#page-all-bills')
  const value = await field.inputValue()
  const { role, text, target, ...ref } = search.matches[0]
  assert.deepEqual(JSON.parse(value), { project: 'pocket', ...ref, viewport: [402, 874] })
  assert.equal(ref.component, 'add')
  assert.equal(ref.selector, '[data-action=add-expense]')
  assert.equal(await page.evaluate(() => document.querySelector('#board iframe').contentDocument), null)
  await page.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text) => {
          window.copied = text
        },
      },
    }),
  )
  await page.locator('#copy').click()
  assert.equal(await page.evaluate(() => window.copied), value)
  await page.locator('#reselect').click()
  await frame.locator('html[data-meldiko-picking]').waitFor()
  const input = frame.locator('#amount')
  await input.evaluate((el) => (el.disabled = true))
  await input.click({ force: true })
  await page.locator('#location').waitFor()
  assert.equal(JSON.parse(await field.inputValue()).selector, '#amount')
  await input.evaluate((el) => (el.disabled = false))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('#reselect').click()
  await frame.locator('html[data-meldiko-picking]').waitFor()
  await frame.locator('#amount').click()
  await page.locator('#location').waitFor()
  const inputRef = await field.inputValue()
  assert.equal(JSON.parse(inputRef).selector, '#amount')
  assert.doesNotMatch(inputRef, /private|file:|Users|\/pages\//)
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw Error('denied')
    }
  })
  await page.locator('#copy').click()
  await page
    .locator('#copy-status')
    .getByText(/Ctrl\+C/)
    .waitFor()
  assert.equal(await field.evaluate((el) => el.selectionEnd - el.selectionStart), inputRef.length)
  await page.keyboard.press('Escape')
  await pick.click()
  await page.keyboard.press('Escape')
  assert.equal(await pick.getAttribute('aria-pressed'), 'false')
  await frame.locator('button').click()
  await page.waitForURL(url + '#page-expense')
})

test('touch picking scrolls below the sticky toolbar and catches a tap on static text', async (t) => {
  const { page, frame } = await fixture(t, 'examples/sound-isle').open(375, true)
  await page.locator('#tile-discover').tap()
  await frame.locator('h1').waitFor()
  await page.locator('#pick').tap()
  await frame.locator('html[data-meldiko-picking]').waitFor()
  const stage = await page.locator('#stage').boundingBox()
  const bar = await page.locator('#bar').boundingBox()
  assert.ok(stage.y >= bar.height)
  await frame.locator('h1').tap()
  await page.locator('#location').waitFor()
  const ref = JSON.parse(await page.locator('#reference').inputValue())
  assert.equal(ref.selector, 'h1')
  assert.equal(ref.page, 'discover')
})
