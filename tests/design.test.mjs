import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { addPage, initProject, updatePage, updateShared } from '@meldiko/core'
import { operations, importCommand } from '@meldiko/tools'
import { launchBrowser } from '@meldiko/viewer'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'meldiko-design-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const directory = join(root, 'meldiko')
  const run = (tool, args = {}) => operations[tool].execute({ directory, ...args })
  const validate = async (args = {}) => (await run('project_validate', { limit: 100, ...args })).audit
  return { root, directory, validate, run }
}

test('system groups theme and page variables, checks scoped fallbacks and aggregates shared declarations once', async (t) => {
  const { directory, run, validate } = fixture(t)
  initProject(directory, {
    html: `<main data-page="home">
    <style>:root {--local: #dcdcdd} h1{color:var(--local);gap:14px; /* meldiko-ignore */ margin:7px}</style>
    <h1 style="padding:16px;color: var(--title, black)">Home</h1>
    <script>document.body.style.setProperty('--progress','10%')</script>
    <div style="width:var(--progress)"></div>
    </main>`,
  })
  updateShared(directory, { component: 'toolbar', create: '<div style="color:#173b35">Shared</div>' })
  updatePage(directory, {
    id: 'home',
    patches: [{ find: '</main>', replace: '<template data-component="toolbar"></template></main>' }],
  })
  addPage(directory, {
    id: 'second',
    html: `<main data-page="second"><template data-component="toolbar"></template>
    <style>p {color:var(--local)}</style></main>`,
  })
  const system = await run('project_inspect', { system: true, query: '组件' })
  assert.deepEqual(system.items, [{ id: 'toolbar', count: 2, page: 'home' }])
  const colors = await run('project_inspect', { system: true, query: '色彩' })
  assert.ok(colors.items.find((t) => t.name === '--local' && t.file === 'pages/main/home.html'))
  const result = await validate()
  assert.equal(result.visual, undefined)
  assert.equal(result.issues.filter((i) => i.file === 'components/toolbar.html').length, 1)
  assert.equal(result.issues.filter((i) => i.rule === 'off-scale').length, 1)
  assert.equal(result.issues.filter((i) => i.rule === 'literal-token').length, 2)
  assert.deepEqual(
    result.issues.filter((i) => i.rule === 'undefined-token').map((i) => i.page),
    ['second'],
  )
  assert.equal((await validate({ page: 'home' })).total, 3)
  assert.equal((await validate({ limit: 1 })).next, 1)
  assert.equal(existsSync(join(directory, 'dist')), false)
  await assert.rejects(run('project_inspect', { system: true, page: 'home' }), /system/)
  await assert.rejects(validate({ width: 320 }), /visual/)
})

test('visual review checks layout and media, locates components, and preserves intentional crop and scrolling', async (t) => {
  const { directory, run, validate } = fixture(t)
  const html = `<!doctype html><style>
    body {margin:0;background:white;color:black}
    #label {white-space:nowrap; width:20px; overflow:hidden}
    #muted {color:#eee}
    #buy, #overlay {position:fixed; left:10px; top:260px; width:100px; height:40px}
    #overlay {background:black;z-index:1}
    #drawer {position:fixed;right:-90px;top:100px;width:98px}
    #bar {position:fixed; bottom:0; height:40px; left:0; right:0;background:black}
    .scroll {position:absolute; bottom:0; overflow:auto; height:80px; width:150px}
    @media (max-width:330px) { #label {width:350px} }
  </style><main data-page="home">
    <div id="label">Design layout</div><p id="muted">private-copy</p>
    <div data-meldiko-ignore="contrast" style="color:white">intentional</div>
    <img id="broken" src="data:image/png;base64,AAAA" alt=""/>
    <a href="#">Pending</a>
    <input type="password" value="private-secret">
    <div id="drawer" role="dialog">Details</div>
    <button id="buy">Save</button><div id="overlay"></div>
    <div style="height:844px;position:absolute;top:0;left:0;width:150px;overflow:hidden;pointer-events:none">
      <div class="scroll" style="pointer-events:auto"><button id="next" style="margin-top:56px">Next</button>
        <div style="height:180px"></div><button id="last">Last</button></div>
    </div>
    <button id="behind" style="position:absolute;top:410px;left:10px">Menu</button>
    <div class="context-menu" style="position:absolute;top:405px;left:0;background:white;padding:8px">
      <button>Menu item</button>
    </div>
    <label style="position:absolute;top:520px"><span id="date" style="display:block">Date</span>
      <input type="date" style="position:absolute;inset:0;opacity:0"></label>
    <div id="bar"></div>
  </main>`
  initProject(directory, { html })
  const staticCheck = await validate()
  assert.equal(staticCheck.visual, undefined)
  const audit = await validate({ visual: true })
  const has = (rule, selector) => audit.issues.some((i) => i.rule === rule && i.selector === selector)
  assert.ok(has('blocked', '#buy'))
  assert.ok(has('bounds', '#drawer'))
  assert.ok(has('clipped', '#label'))
  assert.ok(has('contrast', '#muted'))
  assert.ok(has('image', '#broken'))
  assert.ok(has('link', 'a'))
  assert.ok(!has('blocked', '#next'))
  assert.ok(!has('bounds', '#last'))
  assert.ok(!has('blocked', '#behind'))
  assert.ok(!has('overlap', '#date'))
  assert.equal(audit.issues.filter((i) => i.rule === 'contrast').length, 1)
  assert.doesNotMatch(JSON.stringify(audit), /private-|base64/)
  assert.equal(existsSync(join(directory, 'dist')), false)
  const small = await validate({ visual: true, width: 320 })
  assert.ok(small.issues.some((i) => i.rule === 'overflow'))
  const first = await run('preview_open')
  const cached = await run('project_export')
  assert.equal(cached.thumbnails.reused, 1)
  assert.deepEqual(first.audit, cached.audit)
  assert.equal(first.audit.visual, audit.visual)
  updatePage(directory, { id: 'home', html: '<main data-page="home">Fixed</main>' })
  assert.equal((await run('preview_open')).audit.total, 0)
})

test('import preserves direct-child selectors and compares original PNG without publishing it', async (t) => {
  const { root, directory, run, validate } = fixture(t)
  const site = join(root, 'site')
  mkdirSync(site)
  writeFileSync(
    join(site, 'index.html'),
    `<!doctype html><style>
    body{margin:0}body > .app{display:grid;grid-template-columns:100px 1fr}
    .app > div {height:60px;background:#070707}
    .app > div + div {background:#fff}
  </style><div class="app"><div> </div><div>Detail</div></div>`,
  )
  await importCommand.execute({
    root: site,
    from: 'index.html',
    directory,
    id: 'home',
    width: 400,
    height: 320,
  })
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true, viewport: { width: 400, height: 320 } })
  await page.goto(pathToFileURL(join(site, 'index.html')).href)
  const reference = 'original.png'
  await page.screenshot({ path: join(directory, reference) })
  const input = { visual: true, page: 'home', reference }
  assert.equal((await validate(input)).comparison.changed, 0)
  await assert.rejects(validate({ ...input, width: 360 }), /同尺寸/)
  await assert.rejects(validate({ ...input, reference: '../original.png' }), /越界/)
  symlinkSync(join(directory, reference), join(directory, 'link.png'))
  await assert.rejects(validate({ ...input, reference: 'link.png' }), /符号链接/)
  updatePage(directory, { id: 'home', patches: [{ find: 'background:#070707', replace: 'background:#888' }] })
  const change = await validate(input)
  assert.equal(change.comparison.changed, 6000)
  assert.deepEqual(change.comparison.bounds, { x: 0, y: 0, width: 100, height: 60 })
  assert.ok(change.issues.some((i) => i.rule === 'difference'))
  const { entry } = await run('project_export')
  assert.equal(existsSync(join(directory, 'dist/original.png')), false)
  await page.goto(pathToFileURL(entry).href + '#page-home')
  assert.equal(
    await page
      .frameLocator('iframe')
      .locator('body > .app')
      .evaluate((el) => getComputedStyle(el).display),
    'grid',
  )
  assert.ok(readFileSync(join(directory, 'pages/main/home.html'), 'utf8').includes('data-page="home"'))
})

test('offline design panel lists components and findings, supports narrow screens, and navigates to the source board', async (t) => {
  const { directory, run } = fixture(t)
  initProject(directory)
  updateShared(directory, {
    component: 'save',
    create: '<button id="save" style="pointer-events:none">Save</button>',
  })
  addPage(directory, {
    id: 'detail',
    name: 'Detail',
    html: '<main data-page="detail"><template data-component="save"></template></main>',
  })
  const { entry, audit } = await run('project_export')
  const finding = audit.issues.find((i) => i.rule === 'blocked')
  assert.equal(finding.component, 'save')
  assert.equal(finding.selector, '#save')
  assert.equal(finding.instance, 1)
  const { clip } = finding
  assert.ok(clip && clip.width < 390)
  const shot = await run('screenshot_capture', { page: 'detail', clip, scale: 2 })
  const bytes = readFileSync(shot.output)
  assert.equal(bytes.readUInt32BE(16), clip.width * 2)
  assert.equal(bytes.readUInt32BE(20), clip.height * 2)
  assert.ok(shot.output.endsWith('detail.clip.png'))
  await assert.rejects(run('screenshot_capture', { page: 'detail', clip: { ...clip, x: 390 } }), /超出/)
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const page = await browser.newPage({ offline: true, viewport: { width: 320, height: 620 } })
  page.setDefaultTimeout(3500)
  await page.goto(pathToFileURL(entry).href)
  await page.locator('#standards').click()
  const panel = page.locator('#standards-dialog')
  await panel.getByText('--accent', { exact: true }).waitFor()
  assert.equal(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth), true)
  await panel.getByRole('button', { name: /组件/ }).click()
  assert.equal(await panel.locator('.spec-row').getAttribute('href'), '#page-detail')
  await panel.getByRole('button', { name: /检查/ }).click()
  await panel.getByText('控件不接受点击').click()
  await page.frameLocator('iframe').locator('#save').waitFor()
  assert.equal(await panel.isVisible(), false)
  assert.match(page.url(), /#page-detail$/)
  await page.locator('#home').click()
  await page.locator('#standards').click()
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
})

test('cross-page review uses one vote per page, compares rendered styles and reuses cached peers', async (t) => {
  const { directory, validate, run } = fixture(t)
  initProject(directory)
  updateShared(directory, {
    component: 'cta',
    create: '<button class="btn {{kind|solid}}">{{label}}</button>',
  })
  const markup = (id, odd = false) => `<style>
    .btn {padding:10px 20px;border-radius:8px;font-size:16px;background:#143c38;color:white}
    .local .btn {border-radius:14px;font-size:18px}
    .note {font-weight:${odd ? '700' : '400'}}
    </style><main data-page="${id}" class="${odd ? 'local' : 'plain'}">
    <template data-component="cta" data-label="private-copy"></template>
    ${odd ? '<template data-component="cta" data-label="again"></template>' : ''}
    <span class="note" data-meldiko-style="caption">info</span>
    <h1 data-meldiko-ignore="cross-page" style="color:${odd ? 'red' : 'black'}">Test</h1>
    </main>`
  updatePage(directory, { id: 'home', html: markup('home', true) })
  for (const id of ['details', 'receipt']) addPage(directory, { id, html: markup(id) })
  addPage(directory, { id: 'desktop', viewport: { width: 1200, height: 800 }, html: markup('desktop', true) })
  const audit = await validate({ crossPage: true })
  assert.equal(audit.crossPage, 2)
  assert.equal(audit.comparedStyles, 2)
  assert.equal(audit.total, 2)
  const drift = audit.issues.find((i) => i.component === 'cta')
  assert.equal(drift.page, 'home')
  assert.equal(drift.peer, 'details')
  assert.equal(drift.selector, '.btn')
  assert.match(drift.message, /18px.*16px.*14px.*8px/)
  assert.doesNotMatch(JSON.stringify(audit), /private-copy/)
  assert.equal((await validate({ visual: true })).crossPage, 2)
  assert.equal((await validate({ visual: true, page: 'home' })).crossPage, 0)
  await assert.rejects(validate({ crossPage: true, page: 'home' }), /多页/)
  const { entry, audit: first } = await run('project_export')
  const cached = await run('preview_open')
  assert.equal(cached.thumbnails.reused, 4)
  assert.deepEqual(first, cached.audit)
  assert.equal(first.crossPage, 2)
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const tab = await browser.newPage({ offline: true })
  tab.setDefaultTimeout(4000)
  await tab.goto(pathToFileURL(entry).href)
  await tab.click('#standards')
  await tab.locator('#standards-switch button').last().click()
  await tab.locator('#standards-content a[href="#page-home?compare=details"]').first().click()
  await tab.waitForSelector('#stage.compare')
  assert.equal(await tab.locator('#stage iframe').count(), 2)
  updatePage(directory, { id: 'home', html: markup('home') })
  const fixed = await run('project_export')
  assert.equal(fixed.thumbnails.reused, 3)
  assert.equal(fixed.audit.crossPage, 0)
})

test('different component variants, hidden nodes and ambiguous instances are not compared', async (t) => {
  const { directory, validate } = fixture(t)
  initProject(directory)
  updateShared(directory, {
    component: 'note',
    create: '<p class="{{variant}}" style="padding:5px">hello</p>',
  })
  for (const id of ['home', 'second']) {
    const a = id === 'home'
    const html = `<style>p,button{font-size:${a ? 12 : 18}px}</style>
      <main data-page="${id}">
      <template data-component="note" data-variant="${a ? 'short' : 'long'}"></template>
      ${a ? '<section class="header"><h1>Page title</h1></section>' : '<section><h1>Object title</h1></section>'}
      <button class="item-link">${a ? '<span>Detail</span>' : '<i>01</i> Detail'}</button>
      <button class="tab" aria-selected="${a}">Account</button>
      <button class="next" ${a ? 'hidden' : ''}>Next</button>
      <button class="item">One</button>${a ? '<button class="item" style="font-size:17px">Two</button>' : ''}</main>`
    ;(a ? updatePage : addPage)(directory, { id, html })
  }
  assert.equal((await validate({ crossPage: true })).total, 0)
})
