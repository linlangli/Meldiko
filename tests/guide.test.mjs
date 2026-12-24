import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync, writeFileSync, symlinkSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { operations } from '@meldiko/tools'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'meldiko-guide-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const directory = join(dir, 'design')
  const call = (name, args) => operations[name].execute({ directory, ...args })
  const example = () =>
    cpSync('examples/ridge-line', directory, { recursive: true, filter: (p) => basename(p) !== 'dist' })
  return { directory, call, example }
}

test('local guidance before init, narrow domain and page mode override', async (t) => {
  const { directory, call } = fixture(t)
  const inspect = (args) => call('project_inspect', args)
  const brief = await inspect({ guide: '移动端 预约 短屏 断网重试 按钮', limit: 2 })
  assert.equal(brief.profile.id, 'booking')
  assert.equal(brief.rules[0].id, 'recovery')
  assert.equal(brief.rules.length, 2)
  assert.equal((await inspect({ guide: 'finance landing page', mode: 'persuade' })).profile.id, 'brand')
  assert.equal((await inspect({ guide: 'photo gallery' })).mode, 'experience')
  assert.ok((await inspect({ guide: 'qzz123' })).hint)
  await assert.rejects(inspect({ guide: '预约', text: 'A' }), /guide/)
  assert.equal(existsSync(directory), false)
})

test('review finds the short-screen retry and guarded polish only writes a measured improvement', async (t) => {
  const { directory, call, example } = fixture(t)
  example()
  const view = { width: 360, height: 640, state: 'offline' }
  const validate = (opts) => call('project_validate', { page: 'booking', ...view, ...opts })
  const file = join(directory, 'pages/rail/booking.html')
  const original = readFileSync(file, 'utf8')
  assert.equal((await validate({ visual: true })).audit.total, 0)
  const { audit } = await validate({ review: true })
  assert.equal(audit.metrics.primary.action, 'retry')
  assert.ok(audit.metrics.primary.overflow > 0)
  assert.equal(audit.issues[0].rule, 'primary-fold')
  assert.equal((await validate({ review: true, primary: 'book' })).audit.issues[0].rule, 'primary-missing')
  const polish = (style) =>
    call('page_update', { id: 'booking', polish: view, patches: [{ selector: '.landscape', style }] })
  assert.equal((await polish({ height: '300px' })).applied, false)
  const regressed = await call('page_update', {
    id: 'booking',
    polish: view,
    patches: [
      { selector: '.landscape', style: { height: '120px' } },
      { selector: '[data-when=ready]', style: { display: 'none' } },
    ],
  })
  assert.equal(regressed.applied, false)
  assert.match(regressed.reason, /初始状态/)
  assert.equal(readFileSync(file, 'utf8'), original)
  const applied = await polish({ height: 'clamp(108px, 100svh - 510px, 55vw)' })
  assert.equal(applied.applied, true)
  assert.equal(applied.after, 0)
  assert.equal(applied.metrics.primary.overflow, 0)
  assert.equal((await validate({ review: true })).audit.total, 0)
})

test('reference examples are opt-in and the same prompt can be scoped to craft rules', async (t) => {
  const { call } = fixture(t)
  const lookup = (args) => call('project_inspect', { guide: '摄影作品集 中文 字体 配色', ...args })
  const brief = await lookup({})
  assert.equal(brief.example, undefined)
  assert.deepEqual(new Set(brief.rules.map((i) => i.id)), new Set(['zh', 'type', 'color']))
  const detailed = await lookup({ examples: true })
  assert.ok(detailed.example.good && detailed.example.poor && detailed.example.check)
})

test('project notes preserve manual text, guard stale edits, and stay out of dist', async (t) => {
  const { directory, call, example } = fixture(t)
  example()
  const path = join(directory, 'DESIGN.md')
  const read = () => call('project_inspect', { memory: true })
  const original = '---\r\nversion: 1\r\n---\r\n# 用户的设计手册\r\n'
  writeFileSync(path, original)
  const { memory } = await read()
  assert.equal(memory.design.existing, original.trim())
  const edit = { product: '临时产品说明，不属于预览', design: '保留票面语汇' }
  const save = (revision) => call('shared_update', { memory: edit, revision })
  await assert.rejects(save(), /revision/)
  assert.equal(existsSync(join(directory, 'PRODUCT.md')), false)
  await save(memory.revision)
  assert.ok(readFileSync(path, 'utf8').startsWith(original))
  const current = await read()
  assert.equal(current.memory.product.note, edit.product)
  const guide = await call('project_inspect', { guide: '预约' })
  assert.equal(guide.memory.design.note, edit.design)
  await assert.rejects(save(memory.revision), /revision/)
  await call('shared_update', { memory: { design: '只使用本地字体' }, revision: current.memory.revision })
  assert.equal((await read()).memory.product.note, edit.product)
  assert.ok(!readFileSync(path, 'utf8').includes(edit.design))
  await call('project_export', {})
  for (const file of ['index.html', 'viewer/data.js', 'viewer/review.js', 'boards/booking.html']) {
    assert.ok(!readFileSync(join(directory, 'dist', file), 'utf8').includes(edit.product))
  }
  rmSync(path)
  symlinkSync(join(directory, 'project.json'), path)
  await assert.rejects(read(), /符号链接/)
})

test('alternatives prefer confirmed choices in this project only and can forget them', async (t) => {
  const { call, example, directory } = fixture(t)
  const guide = () => call('project_inspect', { guide: '预约', directions: 2 })
  const old = await guide()
  assert.equal(old.directions.length, 2)
  assert.equal((await call('project_inspect', { guide: '预约' })).directions, undefined)
  const candidate = (await call('project_inspect', { guide: '预约', directions: 3 })).directions[2]
  example()
  const save = (preferences, revision) => call('shared_update', { memory: { preferences }, revision })
  const pref = 'operate-direction'
  const result = await save({ [pref]: candidate.id, density: '浏览列表时使用紧凑间距' })
  const learned = await guide()
  assert.deepEqual(learned.directions[0], { ...candidate, preferred: true })
  assert.equal(learned.memory.design, undefined)
  assert.deepEqual(
    (await fixture(t).call('project_inspect', { guide: '预约', directions: 2 })).directions,
    old.directions,
  )
  const edit = await call('shared_update', { memory: { design: '清晰分组' }, revision: result.revision })
  await assert.rejects(save({ density: null }, result.revision), /revision/)
  await save({ [pref]: null }, edit.revision)
  const now = await guide()
  assert.equal(now.memory.design.note, '清晰分组')
  assert.deepEqual(now.directions, old.directions)
  assert.deepEqual(now.memory.preferences, { density: '浏览列表时使用紧凑间距' })
  assert.equal(readFileSync(join(directory, 'DESIGN.md'), 'utf8').includes(pref), false)
  await assert.rejects(save({ density: '多行\n内容' }, now.memory.revision))
  await assert.rejects(call('project_inspect', { guide: '预约', directions: 5 }))
})

test('malformed memory never permits a partial write to an unrelated note', async (t) => {
  const { directory, call, example } = fixture(t)
  example()
  await call('shared_update', { memory: { product: '保持产品说明' } })
  const file = join(directory, 'PRODUCT.md')
  const initial = readFileSync(file, 'utf8')
  for (const text of [
    '<!-- meldiko:preferences -->\nbroken\n<!-- meldiko:/preferences -->',
    '<!-- meldiko:design --><!-- meldiko:preferences --><!-- meldiko:/preferences --><!-- meldiko:/design -->',
  ]) {
    writeFileSync(join(directory, 'DESIGN.md'), text)
    await assert.rejects(call('shared_update', { memory: { product: '不应保存' } }), /偏好|嵌套/)
    assert.equal(readFileSync(file, 'utf8'), initial)
  }
})
