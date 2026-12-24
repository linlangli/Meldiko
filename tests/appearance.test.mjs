import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, readFileSync, existsSync, mkdtempSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launchBrowser } from '@meldiko/viewer'
import { operations } from '@meldiko/tools'
import { payload } from '../scripts/plugin.mjs'

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'meldiko-appearance-'))
  t.after(() => rmSync(directory, { force: true, recursive: true }))
  const call = (name, opts) => operations[name].execute({ directory, ...opts })
  return { call, directory }
}

test('the offline catalog matches all guide profiles and renders both sizes without clipping', async (t) => {
  const { directory, call } = fixture(t)
  const lookup = (opts) => call('project_inspect', opts)
  const profiles = JSON.parse(readFileSync('skills/meldiko/knowledge/profiles.json', 'utf8'))
  const browser = await launchBrowser()
  t.after(() => browser.close())
  const tab = await browser.newPage({ offline: true, viewport: { width: 1440, height: 940 } })
  const errors = []
  tab.on('pageerror', (err) => errors.push(err.message))
  const files = payload()
  assert.equal((await lookup({ guide: '摄影' })).style, undefined)
  const first = await lookup({ guide: '摄影', style: true })
  assert.equal(first.style.id, 'portfolio')
  tab.setDefaultTimeout(5000)
  await tab.goto(first.style.url)
  assert.equal(await tab.locator('nav a').count(), profiles.length)
  for (const { id } of profiles) {
    const { style } = await lookup({ guide: id, style: true })
    assert.equal(style.id, id)
    await tab.locator('nav a[href="#' + id + '"]').click()
    await tab.waitForFunction((name) => document.querySelector('#name').textContent === name, style.title)
    assert.equal(tab.url(), style.url)
    for (const mode of ['wide', 'narrow']) {
      await tab.click('#' + mode)
      const measured = await tab.evaluate(async () => {
        await document.fonts.ready
        const sample = document.querySelector('#canvas > div')
        await Promise.all([...sample.querySelectorAll('img')].map((img) => img.decode()))
        return {
          dx: sample.scrollWidth - sample.clientWidth,
          dy: sample.scrollHeight - sample.clientHeight,
          accent: getComputedStyle(sample).getPropertyValue('--accent').trim(),
          title: parseFloat(getComputedStyle(sample.querySelector('h3,code')).fontSize),
        }
      })
      assert.ok(measured.dx <= 1 && measured.dy <= 1, id + ' ' + mode + ' ' + JSON.stringify(measured))
      assert.equal(measured.accent, style.palette.accent)
      assert.equal(measured.title, (mode === 'narrow' && style.type.mobileTitle) || style.type.sizes[0])
    }
  }
  assert.deepEqual(errors, [])
  for (const name of await tab.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name))) {
    assert.ok(name.startsWith('file:'), name)
    assert.ok(files.has(name.slice(name.lastIndexOf('skills/meldiko/'))), name)
  }
  assert.equal(existsSync(join(directory, 'project.json')), false)
})

test('asset sampling ignores transparency, suggests ink for solid colors and rejects unsafe paths', async (t) => {
  const { directory, call } = fixture(t)
  const inspect = (asset) => call('project_inspect', { asset })
  const file = join(directory, 'art.svg')
  writeFileSync(
    file,
    '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="90"><rect width="60" height="90" fill="#192328"/><rect x="120" width="60" height="90" fill="white"/></svg>',
  )
  const { asset } = await inspect('art.svg')
  assert.equal(asset.translucent, true)
  assert.deepEqual(asset.palette, [
    { hex: '#192328', onSolid: '#ffffff' },
    { hex: '#ffffff', onSolid: '#000000' },
  ])
  assert.ok(asset.textArea)
  assert.ok(!['上中', '中央', '下中'].includes(asset.textArea.zone))
  symlinkSync(file, join(directory, 'alias.svg'))
  await assert.rejects(inspect('alias.svg'), /符号链接/)
  await assert.rejects(inspect('../art.svg'), /越界/)
  await assert.rejects(inspect('https://invalid.test/test.jpg'), /本地/)
  await assert.rejects(inspect('project.json'), /asset/)
  await assert.rejects(call('project_inspect', { asset: 'art.svg', guide: 'read' }), /asset/)
})

test('screen review finds weak gradient text and heavy cover cropping without changing issue counts', async (t) => {
  const { directory, call } = fixture(t)
  const page = 'home'
  await call('project_init', { id: 'study', page, width: 390, height: 650 })
  cpSync('skills/meldiko/atlas/delta.jpg', join(directory, 'delta.jpg'))
  const markup = (tone, fit) =>
    '<!doctype html><title>Gallery</title><style>body{margin:0}h1{color:white;background:linear-gradient(90deg,#142747,' +
    tone +
    ');padding:28px 8px;margin:0}img{display:block;width:100%;height:130px;object-fit:' +
    fit +
    '}</style><main data-page="home"><h1>影像展览第一卷</h1><img src="../../delta.jpg" alt="河口"></main>'
  const validate = (opts) => call('project_validate', { page, ...opts })
  await call('page_update', { id: page, html: markup('#fff', 'cover') })
  const ordinary = await validate({ review: true })
  assert.equal(ordinary.audit.aesthetic, undefined)
  const { audit } = await validate({ aesthetic: true })
  assert.deepEqual(audit.issues, ordinary.audit.issues)
  assert.equal(audit.total, ordinary.audit.total)
  const notes = audit.aesthetic.suggestions
  assert.ok(notes.some((n) => n.rule === 'image-crop' && n.selector === 'img'))
  assert.ok(notes.some((n) => n.rule === 'image-contrast' && n.selector === 'h1' && n.clip.width > 0))
  assert.ok(!JSON.stringify(audit).includes('影像展览第一卷'))
  await call('page_update', { id: page, html: markup('#123', 'contain') })
  const revised = await validate({ aesthetic: true, thumbnail: true })
  assert.equal(revised.audit.aesthetic.suggestions.length, 0)
  assert.ok(Buffer.from(revised.thumbnail, 'base64').readUInt32BE(20) <= 640)
  assert.equal(existsSync(join(directory, 'screenshots')), false)
  await assert.rejects(call('project_validate', { aesthetic: true }), /画板/)
  await assert.rejects(validate({ thumbnail: true }), /aesthetic/)
})
