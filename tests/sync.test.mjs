import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, symlinkSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { importCommand, syncCommand, operations } from '@meldiko/tools'
import { initProject, updatePage } from '@meldiko/core'

function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'meldiko-review-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const root = join(dir, 'site'),
    directory = join(dir, 'meldiko')
  mkdirSync(root)
  const input = { root, directory, id: 'home', from: 'home.html' }
  const sync = (opts = {}) => syncCommand.execute({ ...input, ...opts })
  const site = (file, text) => writeFileSync(join(root, file), text)
  const read = (file) => readFileSync(join(directory, file), 'utf8')
  const html =
    '<link rel="stylesheet" href="base.css"><main><h1 id="heading">Start</h1><button onclick="save()">Go</button><script>privateCode()</script></main>'
  site('home.html', html)
  site('base.css', 'h1 {color:black}')
  return { dir, root, directory, input, sync, site, read, html }
}

test('import records only a portable baseline, sync checks dependencies and applies a validated snapshot', async (t) => {
  const { input, directory, site, read, html, sync, dir } = setup(t)
  await importCommand.execute(input)
  const old = read('sync/home.json')
  assert.ok(!old.includes(dir))
  assert.doesNotMatch(old, /privateCode|Start|save\(/)
  site('home.html', html.replace('privateCode', 'otherScript'))
  assert.deepEqual((await sync()).differences, [])
  site('other.html', html)
  await importCommand.execute({ ...input, from: 'other.html', id: 'other' })
  site('home.html', html.replace('Start', 'Second'))
  site('base.css', 'h1 {color:red;background:url(art.svg)}')
  site('art.svg', '<svg/>')
  const planned = await sync()
  assert.deepEqual(planned.affected, ['home', 'other'])
  assert.deepEqual(planned.differences.map((d) => d.status).sort(), [
    'added',
    'source-changed',
    'source-changed',
  ])
  assert.equal(read('sync/home.json'), old)
  assert.equal(existsSync(join(directory, 'assets/imported/art.svg')), false)
  await assert.rejects(sync({ apply: 'pull' }), /revision/)
  site('art.svg', '<svg>2</svg>')
  await assert.rejects(sync({ apply: 'pull', revision: planned.revision }), /revision/)
  const { revision } = await sync()
  await sync({ apply: 'pull', revision })
  assert.match(read('pages/main/home.html'), /Second/)
  assert.doesNotMatch(read('pages/main/home.html'), /privateCode|onclick/)
  assert.equal(read('assets/imported/art.svg'), '<svg>2</svg>')
  assert.deepEqual((await sync()).differences, [])
  site('base.css', 'h1{color:navy}')
  assert.ok((await sync()).differences.some((i) => i.status === 'detached'))
  await sync({ apply: 'pull', revision: (await sync()).revision })
  assert.equal(read('assets/imported/art.svg'), '<svg>2</svg>')
  await assert.rejects(sync({ from: 'other.html' }), /入口/)
  assert.ok(!Object.values(operations).includes(syncCommand))
})

test('conflicts never partially apply, and design-only edits survive business style updates', async (t) => {
  const { directory, input, site, read, html, sync } = setup(t)
  await importCommand.execute(input)
  updatePage(directory, { id: 'home', patches: [{ selector: '#heading', text: 'Draft' }] })
  site('base.css', 'h1{color:green}')
  assert.equal((await sync()).differences[0].status, 'design-changed')
  await sync({ apply: 'pull', revision: (await sync()).revision })
  assert.match(read('pages/main/home.html'), /Draft/)
  const previous = read('sync/home.json')
  site('home.html', html.replace('Start', 'Release'))
  site('base.css', 'h1{color:orange}')
  const conflict = await sync()
  assert.equal(conflict.blocked, true)
  assert.deepEqual(conflict.textChanges, { total: 1, selectors: ['#heading'] })
  assert.doesNotMatch(JSON.stringify(conflict), /Draft|Release/)
  await assert.rejects(sync({ apply: 'pull', revision: conflict.revision }), /合并/)
  assert.equal(read('sync/home.json'), previous)
  assert.equal(read('assets/imported/base.css'), 'h1{color:green}')
  assert.match(read('pages/main/home.html'), /Draft/)
  const pick = { selector: '#heading' }
  const plan = await sync(pick)
  assert.equal(plan.source, 'Release')
  assert.equal(plan.design, 'Draft')
  await sync({ ...pick, apply: 'pull', revision: plan.revision })
  assert.match(read('pages/main/home.html'), /Release/)
  await sync({ apply: 'pull', revision: (await sync()).revision })
  assert.deepEqual((await sync()).differences, [])
})

test('explicit text push preserves scripts and attributes, rejects stale, ambiguous, unsafe or whole-page writes', async (t) => {
  const { root, directory, html, site, sync } = setup(t)
  const label = '&lt;em&gt;Next &amp; last'
  initProject(directory, {
    html: '<main data-page="home"><h1 id="heading">' + label + '</h1><button>Go</button></main>',
  })
  const plan = await sync()
  assert.equal(plan.blocked, true)
  await assert.rejects(sync({ apply: 'push', revision: plan.revision }), /整页/)
  const pick = { selector: '#heading' }
  const { revision } = await sync(pick)
  site('home.html', html + '\n')
  await assert.rejects(sync({ ...pick, apply: 'push', revision }), /revision/)
  await sync({ ...pick, apply: 'push', revision: (await sync(pick)).revision })
  assert.equal(
    readFileSync(join(root, 'home.html'), 'utf8'),
    html.replace('Start', '&lt;em>Next &amp; last') + '\n',
  )
  assert.equal((await sync(pick)).changed, false)
  site('home.html', html.replace('Start', '<i>mixed</i>'))
  await assert.rejects(sync(pick), /纯文本/)
  site('home.html', html + html)
  await assert.rejects(sync(pick), /唯一/)
  await assert.rejects(sync({ ...pick, from: '../escape.html' }), /越界/)
  symlinkSync(join(root, 'home.html'), join(root, 'alias.html'))
  await assert.rejects(sync({ ...pick, from: 'alias.html' }), /符号链接/)
})

test('CLI previews and syncs one existing CSS variable in either direction', (t) => {
  const { root, directory, read, site } = setup(t)
  initProject(directory)
  const css = ':root { --accent: #15a; --extra: 10px }\n.button {color:var(--accent)}'
  site('web.css', css)
  const cli = (...args) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          'packages/cli/meldiko.mjs',
          'sync',
          directory,
          '--root',
          root,
          '--from',
          'web.css',
          '--token=--accent',
          '--json',
          ...args,
        ],
        { encoding: 'utf8' },
      ),
    )
  const planned = cli()
  assert.equal(planned.source, '#15a')
  assert.equal(planned.design, '#ec6b46')
  cli('--apply', 'push', '--revision', planned.revision)
  assert.equal(readFileSync(join(root, 'web.css'), 'utf8'), css.replace('#15a', '#ec6b46'))
  site('web.css', css)
  cli('--apply', 'pull', '--revision', cli().revision)
  assert.ok(read('tokens/theme.css').includes('--accent: #15a'))
  assert.equal(cli().changed, false)
})

test('shared imported CSS tokens report affected pages and reject unrelated files', async (t) => {
  const { site, input, sync, read, html } = setup(t)
  site('base.css', ':root{--ink:#103;}')
  site('other.html', html)
  await importCommand.execute(input)
  await importCommand.execute({ ...input, from: 'other.html', id: 'second' })
  site('base.css', ':root{--ink:#647;}')
  const query = { token: '--ink', from: './base.css' }
  const result = await sync(query)
  assert.deepEqual(result.affected, ['home', 'second'])
  await sync({ ...query, apply: 'pull', revision: result.revision })
  assert.equal(read('assets/imported/base.css'), ':root{--ink:#647;}')
  await assert.rejects(sync({ ...query, from: 'unrelated.css' }), /未引用/)
  site('base.css', ':root{--ink:url(remote);}')
  await assert.rejects(sync(query), /简单主题值/)
})

test('a synchronized body-only import compares with a native board at the same visual level', async (t) => {
  const { input, directory, sync, site } = setup(t)
  site('home.html', '<h1>Original</h1><button id="buy">Order</button>')
  await importCommand.execute(input)
  site('home.html', '<h1>Revised</h1><button id="buy">Order</button>')
  await sync({ apply: 'pull', revision: (await sync()).revision })
  await operations.page_add.execute({
    directory,
    id: 'detail',
    html: '<main data-page="detail"><h1 style="font-size:14px">Details</h1><button id="buy">Confirm</button></main>',
  })
  const { audit } = await operations.project_validate.execute({ directory, crossPage: true })
  assert.equal(audit.comparedStyles, 2)
  assert.equal(audit.crossPage, 1)
  assert.equal(audit.issues[0].selector, 'h1')
  assert.equal(audit.issues[0].peer, 'home')
})
