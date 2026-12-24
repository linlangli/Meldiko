import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, basename } from 'node:path'
import { operations } from '@meldiko/tools'
import { launchBrowser } from '@meldiko/viewer'
import looks from '../skills/meldiko/atlas/looks.cjs'
import { payload } from '../scripts/plugin.mjs'

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'meldiko-reference-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const inspect = (args) => operations.project_inspect.execute({ directory, ...args })
  return { directory, inspect }
}

function sample(paper = '#ffffff', ink = '#212934', accent = '#126452') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="440">
  <rect width="640" height="440" fill="${paper}"/>
  <g font-family="Arial" fill="${ink}">
  ${[40, 360]
    .map(
      (x) => `
    <rect x="${x}" y="32" width="240" height="16" fill="${accent}"/>
    <text x="${x}" y="115" font-size="42" font-weight="700">Reports</text>
    ${[175, 213, 251, 289, 327].map((y) => `<text x="${x}" y="${y}" font-size="18">Private Project</text>`).join('')}
    <rect x="${x}" y="356" width="168" height="52" fill="${accent}"/>`,
    )
    .join('')}
  </g></svg>`
}

test('style search keeps the product task, suppresses keyword lists and works before project init', async (t) => {
  const { inspect, directory } = fixture(t)
  assert.equal(looks.length, 8)
  for (const item of looks) {
    const { style } = await inspect({ guide: item.id, style: true })
    assert.equal(style.id, item.id)
    assert.equal(style.keys, undefined)
    assert.ok(style.url.endsWith('#' + item.id))
    const plan = await inspect({ guide: '记账 手机 ' + item.category, style: true, compact: true })
    assert.equal(plan.style.id, item.id)
    assert.equal(plan.profile.id, 'ledger')
    assert.ok(plan.brief.detail.includes('金额'))
    assert.ok(plan.style.transfer && plan.style.avoid)
    assert.ok(plan.style.url.includes('view=mobile'))
    assert.equal(plan.style.sizes[0], item.type.mobileTitle)
  }
  assert.equal((await inspect({ guide: 'Swiss ledger' })).style, undefined)
  assert.equal((await inspect({ guide: 'Swiss ledger', style: true })).style.id, 'swiss')
  assert.equal((await inspect({ guide: 'coffee glassware', style: true })).style.id, undefined)
  assert.equal(existsSync(join(directory, 'project.json')), false)
  const files = payload()
  for (const file of [
    'skills/meldiko/atlas/reference.cjs',
    'skills/meldiko/atlas/looks.css',
    'skills/meldiko/atlas/looks.cjs',
    'skills/meldiko/atlas/reference.js',
    'skills/meldiko/atlas/reference.css',
  ])
    assert.ok(files.has(file), file)
})

test('reference measures alignments, line steps and repeated gaps on light and dark interfaces', async (t) => {
  const { inspect, directory } = fixture(t)
  for (const [paper, ink, accent] of [
    ['#ffffff', '#212934', '#126452'],
    ['#14171f', '#f0f1f2', '#e9a358'],
  ]) {
    const name = 'design.svg'
    writeFileSync(join(directory, name), sample(paper, ink, accent))
    const result = await inspect({ reference: name })
    const { reference } = result
    assert.deepEqual(reference.colors, { background: paper, ink, accent })
    assert.deepEqual(reference.layout.insetsPx, { top: 32, right: 40, left: 40, bottom: 32 })
    assert.deepEqual(reference.layout.gutterCentersPct, [50])
    assert.equal(reference.layout.textStartsPct.length, 2)
    assert.ok(reference.typography.lineStepsPx.includes(38))
    assert.ok(reference.typography.inkHeightsPx.at(-1) > reference.typography.inkHeightsPx[0] * 1.5)
    assert.ok(reference.repeatedGapsPx.length > 0)
    assert.equal(result.thumbnail, undefined)
    assert.ok(!JSON.stringify(result).includes('Private Project'))
    assert.deepEqual(readdirSync(directory), [name])
  }
})

test('reference can be compared to project colors while retaining scene, assets and recovery actions', async (t) => {
  const { directory, inspect } = fixture(t)
  cpSync('examples/ridge-line', directory, { recursive: true, filter: (file) => basename(file) !== 'dist' })
  writeFileSync(join(directory, 'ui.svg'), sample('#f6f4eb', '#102032', '#126451'))
  const params = {
    reference: 'ui.svg',
    page: 'booking',
    guide: '手机 订票 重试 暗色终端',
    style: true,
    thumbnail: true,
  }
  const result = await inspect(params)
  assert.equal(result.reference.closeTokens.accent, '--pine')
  assert.equal(result.reference.closeTokens.background, '--paper')
  assert.equal(result.reference.closeTokens.ink, undefined)
  assert.equal(result.reuse.tokens['--pine'], '#126452')
  assert.equal(result.profile.id, 'booking')
  assert.match(result.brief.check, /offline.*retry/)
  assert.equal(result.style.id, 'terminal')
  assert.equal(result.style.palette, undefined)
  const image = Buffer.from(result.thumbnail, 'base64')
  assert.deepEqual([image.readUInt32BE(16), image.readUInt32BE(20)], [640, 440])
  assert.equal(existsSync(join(directory, 'dist')), false)
  assert.equal(readFileSync(join(directory, 'ui.svg'), 'utf8'), sample('#f6f4eb', '#102032', '#126451'))
})

test('a photo, empty surface or transparent cutout does not get invented typography or a layout', async (t) => {
  const { directory, inspect } = fixture(t)
  cpSync('skills/meldiko/atlas/delta.jpg', join(directory, 'delta.jpg'))
  for (const [id, body] of [
    ['blank', '<rect width="400" height="280" fill="#191822"/>'],
    ['transparent', '<circle cx="70" cy="70" r="60"/>'],
  ]) {
    writeFileSync(
      join(directory, id + '.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="280">' + body + '</svg>',
    )
  }
  for (const name of ['delta.jpg', 'blank.svg', 'transparent.svg']) {
    const { reference } = await inspect({ reference: name })
    assert.ok(reference.limited && reference.palette.length > 0)
    assert.equal(reference.layout, undefined)
    assert.equal(reference.typography, undefined)
  }
})

test('reference stays inside the chosen directory and cannot be mixed with unrelated operations', async (t) => {
  const { directory, inspect } = fixture(t)
  const file = join(directory, 'ui.svg')
  writeFileSync(file, sample())
  symlinkSync(file, join(directory, 'alias.svg'))
  for (const reference of [
    '../ui.svg',
    'alias.svg',
    'https://invalid.test/shot.jpg',
    'file:///ui.svg',
    'mock.html',
    file,
  ])
    await assert.rejects(inspect({ reference }))
  for (const extra of [
    { asset: 'ui.svg' },
    { system: true },
    { memory: true },
    { text: 'hello' },
    { selector: 'p' },
    { style: true },
  ]) {
    await assert.rejects(inspect({ reference: 'ui.svg', ...extra }))
  }
  writeFileSync(file, Buffer.alloc(12 * 1024 * 1024 + 1))
  await assert.rejects(inspect({ reference: 'ui.svg' }), /12 MB/)
})

test('offline reference dialog marks the same geometry, replaces the image and clears local state on close', async (t) => {
  const { inspect } = fixture(t)
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const tab = await browser.newPage({ offline: true, viewport: { width: 1280, height: 800 } })
  tab.setDefaultTimeout(5000)
  const errors = []
  tab.on('pageerror', (e) => errors.push(e.message))
  tab.on('request', (req) => {
    if (req.url().startsWith('http')) errors.push(req.url())
  })
  const { style } = await inspect({ guide: 'terminal', style: true })
  await tab.goto(style.url)
  await tab.click('#analyze')
  const file = { name: 'demo.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(sample()) }
  await tab.setInputFiles('#ref-file', file)
  await tab.waitForSelector('#ref-data:visible')
  assert.equal(await tab.locator('#ref-lines .gap').evaluate((el) => el.style.left), '50%')
  assert.equal(await tab.locator('#ref-lines .axis').count(), 2)
  await tab.uncheck('#ref-guides')
  assert.equal(await tab.locator('#ref-lines').isVisible(), false)
  await tab.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async () => {
          throw new Error('denied')
        },
      },
    }),
  )
  await tab.click('#ref-copy')
  const brief = await tab.inputValue('#ref-copy-text')
  assert.match(brief, /38 px/)
  assert.doesNotMatch(brief, /Private Project|demo.svg|blob:/)
  for (const width of [320, 375, 768, 1440]) {
    await tab.setViewportSize({ width, height: 780 })
    assert.ok(
      await tab.locator('#reference-dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      String(width),
    )
  }
  await tab.setInputFiles('#ref-file', 'skills/meldiko/atlas/delta.jpg')
  await tab.waitForFunction(() => document.querySelector('#ref-dimensions').textContent.startsWith('960'))
  assert.equal(await tab.locator('#ref-lines i').count(), 0)
  assert.ok(await tab.locator('#ref-guides').isHidden())
  await tab.keyboard.press('Escape')
  await tab.waitForFunction(() => !document.querySelector('#ref-image').hasAttribute('src'))
  assert.equal(await tab.inputValue('#ref-file'), '')
  assert.equal(await tab.inputValue('#ref-copy-text'), '')
  assert.equal(await tab.locator('#ref-colors button').count(), 0)
  assert.deepEqual(errors, [])
})
