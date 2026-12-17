import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { spawnSync } from 'node:child_process'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  readdirSync,
  rmSync,
  renameSync,
  symlinkSync,
  realpathSync,
  existsSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ListRootsRequestSchema } from '@modelcontextprotocol/sdk/types.js'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { addPage, initProject, loadProject, updatePage } from '@meldiko/core'
import { launchBrowser } from '@meldiko/viewer'
import { operations } from '@meldiko/tools'

const cliPath = resolve('packages/cli/meldiko.mjs')
const serverPath = resolve('packages/mcp/meldiko-mcp.mjs')
function workspace(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'meldiko-api-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function cli(args, input, exit = 0) {
    const proc = spawnSync(process.execPath, [cliPath, ...args, '--json'], {
      cwd: root,
      encoding: 'utf8',
      input,
    })
    assert.equal(proc.status, exit, proc.stderr + proc.stdout)
    return JSON.parse(proc.stdout)
  }
  return { root, cli }
}

async function connect(t, root) {
  const client = new Client({ name: 'meldiko-integration', version: '1.0.0' })
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [serverPath, '--root', root],
  })
  await client.connect(transport)
  t.after(() => client.close())
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map((v) => v.name).sort(), Object.keys(operations).sort())
  async function call(name, args, fail = false) {
    const res = await client.callTool({ name, arguments: args })
    assert.equal(Boolean(res.isError), fail, res.content[0].text)
    return res
  }
  return call
}
const size = (png) => [png.readUInt32BE(16), png.readUInt32BE(20)]
const text = (file) => readFileSync(file, 'utf8')
const home = '<!doctype html><main data-page="home"><button data-action="open">查看路线</button></main>'
const detail = '<!doctype html><main data-page="route"><button data-action="return">返回游记</button></main>'
const outbound = { related: ['route'], triggers: [{ action: 'go', element: 'open', target: 'route' }] }
const inbound = { triggers: [{ action: 'back', element: 'return', target: 'home' }] }

test('CLI and stdio MCP can exchange projects, update HTML and flows, and deliver offline', async (t) => {
  const { root, cli } = workspace(t)
  const call = await connect(t, root)
  const a = '手记 A',
    b = '手记 B'
  const first = cli(['init', a, '--id', 'walk', '--name', '散步', '--width', '414', '--height', '760'])
  const second = (
    await call('project_init', { directory: b, id: 'walk', name: '散步', width: 414, height: 760 })
  ).structuredContent
  assert.equal(first.pages, 1)
  assert.equal(second.id, 'walk')
  assert.deepEqual(first.viewport, second.viewport)
  const input = { id: 'route', name: '路线', section: 'explore', group: 'walks', html: detail, flow: inbound }
  await call('page_add', { directory: a, ...input })
  writeFileSync(join(root, 'flow.json'), JSON.stringify(inbound))
  cli(
    [
      'page',
      'add',
      b,
      '--id',
      'route',
      '--name',
      '路线',
      '--section',
      'explore',
      '--group',
      'walks',
      '--html',
      '-',
      '--flow',
      'flow.json',
    ],
    detail,
  )
  cli(['page', 'update', a, '--id', 'home', '--html', home, '--flow', JSON.stringify(outbound)])
  await call('page_update', { directory: b, id: 'home', html: home, flow: outbound })
  const fromCLI = cli(['inspect', a, '--page', 'home'])
  const fromMCP = (await call('project_inspect', { directory: b, page: 'home' })).structuredContent
  assert.deepEqual(fromCLI, fromMCP)
  assert.equal(fromMCP.boards[0].source, home)
  const aa = join(root, a),
    bb = join(root, b)
  for (const file of [
    'project.json',
    'flows.json',
    'tokens/theme.css',
    'pages/main/home.html',
    'pages/explore/route.html',
  ]) {
    assert.equal(text(join(aa, file)), text(join(bb, file)), file)
  }
  const before = text(join(aa, 'flows.json'))
  const bad = { triggers: [{ action: 'go', element: 'open', target: 'absent' }] }
  const cliFailure = cli(['page', 'update', a, '--id', 'home', '--flow', JSON.stringify(bad)], undefined, 1)
  const mcpFailure = await call('page_update', { directory: a, id: 'home', flow: bad }, true)
  assert.match(cliFailure.error, /跳转目标不存在/)
  assert.deepEqual(mcpFailure.structuredContent, cliFailure)
  assert.equal(text(join(aa, 'flows.json')), before)
  assert.deepEqual(
    cli(['validate', a]),
    (await call('project_validate', { directory: aa })).structuredContent,
  )

  // Render from current source without needing a prior dist. Neither the gallery nor a device shell is captured.
  const shot = await call('screenshot_capture', {
    directory: a,
    page: 'route',
    width: 320,
    height: 480,
    scale: 2,
  })
  const png = readFileSync(shot.structuredContent.output)
  assert.deepEqual(size(png), [640, 960])
  assert.deepEqual(Buffer.from(shot.content[1].data, 'base64'), png)
  assert.equal(existsSync(join(aa, 'dist')), false)
  const single = cli(['screenshot', b, '--page', 'home', '--output', 'review/start.png'])
  assert.deepEqual(size(readFileSync(single.output)), [414, 760])
  const link = (await call('preview_open', { directory: a, page: 'home' })).structuredContent
  assert.equal(link.url, pathToFileURL(join(aa, 'dist/index.html')).href + '#page-home')
  assert.match(cli(['preview', b, '--section', 'walks']).url, /#walks$/)
  const entry = (await call('project_export', { directory: b })).structuredContent.entry
  assert.equal(entry, cli(['export', b]).entry)
  const moved = join(root, '交付')
  renameSync(join(bb, 'dist'), moved)
  rmSync(bb, { recursive: true })
  const browser = await launchBrowser()
  try {
    const page = await browser.newPage({ offline: true, reducedMotion: 'reduce' })
    page.setDefaultTimeout(4000)
    await page.goto(pathToFileURL(join(moved, 'index.html')).href)
    await page.locator('#tile-home').click()
    const frame = page.frameLocator('iframe')
    await frame.getByText('查看路线').click()
    await frame.getByText('返回游记').click()
    await frame.getByText('查看路线').waitFor()
    assert.match(page.url(), /#page-home$/)
  } finally {
    await browser.close()
  }
})

test('invalid drafts, collisions and traversal do not replace user files or unrelated extensions', async (t) => {
  const { root } = workspace(t)
  const directory = join(root, 'project')
  assert.throws(() => initProject(directory, { html: '<main data-page="wrong"></main>' }), /data-page/)
  assert.equal(existsSync(directory), false)
  initProject(directory, { name: 'A & <B> "C"' })
  const entry = join(directory, 'project.json')
  const original = text(entry)
  assert.match(text(join(directory, 'pages/main/home.html')), /A &amp; &lt;B&gt;/)
  assert.throws(() => initProject(directory), /已存在/)
  assert.throws(() => addPage(directory, { id: 'home' }), /ID 已存在/)
  assert.throws(() => addPage(directory, { id: 'broken', html: detail }), /data-page/)
  assert.throws(() => addPage(directory, { id: 'other', section: 'second', group: 'primary' }), /其他分类/)
  assert.throws(
    () =>
      addPage(directory, {
        id: 'route',
        html: detail,
        flow: { triggers: [{ action: 'go', element: 'return', target: 'missing' }] },
      }),
    /跳转目标/,
  )
  assert.equal(text(entry), original)
  assert.deepEqual(readdirSync(join(directory, 'pages/main')), ['home.html'])
  assert.equal(existsSync(join(directory, 'flows.json')), false)
  const unsafe = join(directory, 'pages', 'link')
  symlinkSync(root, unsafe, 'dir')
  assert.throws(() => addPage(directory, { id: 'other', section: 'link' }), /符号链接/)
  rmSync(unsafe)
  const unused = join(directory, 'pages/main/route.html')
  writeFileSync(unused, 'custom data')
  assert.throws(() => addPage(directory, { id: 'route' }), /已存在/)
  assert.equal(text(unused), 'custom data')
  rmSync(unused)

  const raw = JSON.parse(original)
  raw.extension = { version: 42 }
  raw.pages[0].family = '封面'
  raw.pages[0].number = 20
  writeFileSync(entry, JSON.stringify(raw))
  addPage(directory, { id: 'route', html: detail, flow: inbound })
  updatePage(directory, { id: 'home', name: '游记', html: home, flow: outbound })
  const changed = JSON.parse(text(entry))
  assert.deepEqual(changed.extension, raw.extension)
  assert.equal(changed.pages[0].family, '封面')
  assert.equal(changed.pages[0].number, 20)
  assert.equal(loadProject(directory).data.flows.home.triggers[0].target, 'route')
  assert.throws(() => updatePage(directory, { id: 'home', html: '<main data-page="home"></main>' }), /找不到/)
  assert.equal(text(join(directory, 'pages/main/home.html')), home)
  assert(!readdirSync(directory).some((f) => f.startsWith('.meldiko-')))
})

test('MCP is rooted, output paths cannot follow links or overwrite custom images', async (t) => {
  const { root, cli } = workspace(t)
  const base = join(root, 'scope')
  mkdirSync(base)
  const call = await connect(t, base)
  symlinkSync(root, join(base, 'link'), 'dir')
  for (const directory of ['../outside', join(root, 'outside'), 'link/outside']) {
    const result = await call('project_init', { directory }, true)
    assert.match(result.content[0].text, /工作区|符号链接/)
  }
  assert(!existsSync(join(root, 'outside')))
  await call('project_init', { directory: 'site' })
  const dir = join(base, 'site')
  symlinkSync(root, join(dir, 'alias'), 'dir')
  writeFileSync(join(dir, 'old.png'), 'unrelated')
  for (const output of ['alias/leak.png', '../leak.png', 'dist/review.png', 'old.png', 'project.json']) {
    const res = await call('screenshot_capture', { directory: 'site', page: 'home', output }, true)
    assert.match(res.content[0].text, /链接|越界|禁止|已存在|png/)
  }
  assert.equal(text(join(dir, 'old.png')), 'unrelated')
  assert.equal(existsSync(join(root, 'leak.png')), false)
  assert.match(cli(['preview', dir, '--page', 'unknown'], undefined, 1).error, /画板不存在/)
  assert.match(cli(['preview', dir, '--section', 'unknown'], undefined, 1).error, /分类或分组不存在/)
  assert(!existsSync(join(dir, 'dist')))
})

test('a failed manifest publication restores changed sources and removes a new flow file', (t) => {
  const { root } = workspace(t)
  const dir = join(root, 'walk')
  initProject(dir)
  addPage(dir, { id: 'route' })
  const src = join(dir, 'pages/main/home.html')
  const manifest = join(dir, 'project.json')
  const flows = join(dir, 'flows.json')
  const originals = [text(src), text(manifest)]
  const rename = fs.renameSync
  let interrupted = false
  // Fail after the edited HTML and first flows.json have reached disk.
  const mock = t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === manifest && !interrupted) {
      assert.equal(text(src), home)
      assert.deepEqual(JSON.parse(text(flows)).home, outbound)
      interrupted = true
      throw new Error('simulated manifest failure')
    }
    return rename(from, to)
  })
  syncBuiltinESMExports()
  try {
    assert.throws(
      () => updatePage(dir, { id: 'home', name: '游记', html: home, flow: outbound }),
      /simulated manifest failure/,
    )
  } finally {
    mock.mock.restore()
    syncBuiltinESMExports()
  }
  assert(interrupted)
  assert.deepEqual([text(src), text(manifest)], originals)
  assert.equal(existsSync(flows), false)
  assert.deepEqual(readdirSync(dir).sort(), ['pages', 'project.json', 'tokens'])
  assert.deepEqual(loadProject(dir).warnings, [])
})

test('compact reads and scoped patches preserve source, reject ambiguity, and validate the whole batch', async (t) => {
  const { root, cli } = workspace(t)
  const call = await connect(t, root)
  const directory = 'small'
  const html =
    '<!doctype html>\n<main data-page="home"><h1 id="heading" class="title" style="color:red;padding:0">原文</h1><span>重复</span><span>重复</span></main>'
  cli(['init', directory, '--html', html])
  const inspect = (opts) =>
    call('project_inspect', { directory, page: 'home', ...opts }).then((r) => r.structuredContent)
  assert.deepEqual(cli(['inspect', directory, '--query', '首页']).boards, [{ id: 'home', name: '首页' }])
  const compact = await inspect({ compact: true })
  assert.equal(compact.boards[0].source, undefined)
  assert.equal((await inspect({ selector: '#heading' })).text, '原文')
  const patches = [
    {
      selector: '.title',
      text: 'A < B & C',
      attrs: { title: '"test"', class: null },
      style: { color: 'blue', padding: null },
    },
    { find: '</main>', replace: '<footer>费用 $&</footer></main>' },
  ]
  const result = await call('page_update', { directory, id: 'home', patches })
  assert.deepEqual(result.structuredContent, { ok: true, page: 'home' })
  const target = cli(['inspect', directory, '--page', 'home', '--selector', '[id=heading]'])
  assert.equal(target.text, 'A < B & C')
  assert.equal(target.attrs.title, '"test"')
  assert.equal(target.attrs.class, undefined)
  assert.match(target.attrs.style, /color:blue/)
  assert.doesNotMatch(target.attrs.style, /padding/)
  const before = (await inspect({})).boards[0].source
  assert.ok(before.includes('费用 $&'))
  assert.ok(before.startsWith('<!doctype html>\n'))
  for (const bad of [
    { find: '重复', replace: 'x' },
    { selector: 'span', text: 'x' },
    { selector: 'main', text: 'x' },
    { selector: 'main', attrs: { 'data-page': 'wrong' } },
    { find: 'absent', replace: '' },
  ]) {
    await call(
      'page_update',
      { directory, id: 'home', patches: [{ selector: 'h1', text: 'not saved' }, bad] },
      true,
    )
    assert.equal((await inspect({})).boards[0].source, before)
  }
})

test('local clones share components and theme and keep links, without sending the original page', async (t) => {
  const { root, cli } = workspace(t)
  const call = await connect(t, root)
  const directory = 'shared'
  cli(['init', directory])
  cli(['shared', directory, '--component', 'card', '--create', '<b>共享</b>'])
  cli([
    'page',
    'update',
    directory,
    '--id',
    'home',
    '--patches',
    JSON.stringify([{ find: '</main>', replace: '<template data-component="card"></template></main>' }]),
  ])
  const flow = { related: ['home'] }
  await call('page_update', { directory, id: 'home', flow })
  await call('page_add', { directory, id: 'copy', clone: 'home' })
  const copy = cli(['inspect', directory, '--page', 'copy']).boards[0]
  assert.match(copy.source, /data-page="copy"/)
  assert.deepEqual(copy.flow.related, ['home'])
  const shared = (args, fail = false) =>
    call('shared_update', { directory, ...args }, fail).then((r) => r.structuredContent)
  assert.deepEqual(
    (await shared({ component: 'card', patches: [{ selector: 'b', text: '更新' }] })).affected,
    ['home', 'copy'],
  )
  await shared({ component: 'card', create: '<b>不覆盖</b>' }, true)
  await shared(
    {
      component: 'card',
      patches: [{ find: '更新', replace: '<template data-component="card"></template>' }],
    },
    true,
  )
  assert.equal(cli(['inspect', directory, '--component', 'card', '--selector', 'b']).text, '更新')
  await shared({ component: '../outside', create: 'bad' }, true)
  assert.deepEqual((await shared({ theme: { '--accent': '#abcdef' } })).affected, ['home', 'copy'])
  cli(['shared', directory, '--theme', '{"--gutter":"20px"}'])
  const theme = cli(['inspect', directory, '--theme']).source
  assert.match(theme, /#abcdef/)
  assert.match(theme, /20px/)
  await shared({ theme: { '--invalid': 'red; color:blue' } }, true)
  assert.equal(cli(['inspect', directory, '--theme']).source, theme)
})

test('default MCP follows client workspace changes and confines writes to its meldiko folder', async (t) => {
  const { root } = workspace(t)
  const a = join(root, 'one'),
    b = join(root, 'two')
  mkdirSync(a)
  mkdirSync(b)
  let folders = [a]
  const client = new Client({ name: 'root-test', version: '1.0.0' }, { capabilities: { roots: {} } })
  client.setRequestHandler(ListRootsRequestSchema, async () => ({
    roots: folders.map((path) => ({ uri: pathToFileURL(path).href })),
  }))
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [serverPath], cwd: root }))
  t.after(() => client.close())
  const init = (directory) =>
    client.callTool({ name: 'project_init', arguments: directory ? { directory } : {} })
  assert.equal((await init()).structuredContent.directory, join(a, 'meldiko'))
  assert.ok(!existsSync(join(a, '.gitignore')))
  assert.equal(text(join(a, 'meldiko/.gitignore')), '/dist/\n')
  folders = [a, b]
  assert.ok((await init()).isError)
  assert.equal((await init(join(b, 'meldiko'))).structuredContent.directory, join(b, 'meldiko'))
  folders = [b]
  assert.ok((await init(join(a, 'meldiko/other'))).isError)
  assert.equal((await init('extra')).structuredContent.directory, join(b, 'meldiko/extra'))
  assert.ok(!existsSync(join(b, '.gitignore')))
  assert.ok(!existsSync(join(root, 'meldiko')))
  if (process.platform !== 'win32') {
    symlinkSync(a, join(root, 'meldiko'))
    folders = [root]
    assert.match((await init('blocked')).content[0].text, /符号链接/)
  }
})

test('git add includes design sources and CLI preserves existing ignore rules', (t) => {
  const { root, cli } = workspace(t)
  const git = (...args) => {
    const p = spawnSync('git', args, { cwd: root, encoding: 'utf8' })
    assert.equal(p.status, 0, p.stderr)
    return p.stdout.trim()
  }
  git('init', '-q')
  const file = join(root, '.gitignore')
  writeFileSync(file, '# existing\r\n.env')
  cli(['init'])
  cli(['init', 'meldiko/second'])
  cli(['page', 'update', '--id', 'home', '--name', 'Updated'])
  assert.equal(text(file), '# existing\r\n.env')
  cli(['export'])
  cli(['preview'])
  assert.equal(text(join(root, 'meldiko/.gitignore')), '/dist/\n')
  assert.equal(git('check-ignore', 'meldiko/dist/index.html'), 'meldiko/dist/index.html')
  mkdirSync(join(root, 'meldiko/screenshots'))
  writeFileSync(join(root, 'meldiko/screenshots/review.png'), 'review')
  git('add', '.')
  const tracked = git('ls-files', 'meldiko').split('\n')
  assert.ok(tracked.includes('meldiko/project.json'))
  assert.ok(tracked.includes('meldiko/screenshots/review.png'))
  assert.ok(!tracked.some((file) => file.startsWith('meldiko/dist/')))
  assert.ok(tracked.includes('meldiko/second/project.json'))
  assert.ok(tracked.some((path) => path.endsWith('/home.html')))
  writeFileSync(file, 'meldiko/\n')
  cli(['page', 'update', '--id', 'home', '--name', 'Updated again'])
  assert.equal(text(file), 'meldiko/\n')
})

test('CLI and fixed MCP workspaces leave an unrelated ignore path alone', async (t) => {
  const { root, cli } = workspace(t)
  const file = join(root, '.gitignore')
  const other = join(root, 'other')
  writeFileSync(other, 'untouched')
  if (process.platform === 'win32') mkdirSync(file)
  else symlinkSync(other, file)
  cli(['init'])
  assert.equal(text(other), 'untouched')
  const fixed = join(root, 'meldiko')
  const call = await connect(t, fixed)
  await call('project_init', { directory: 'sample' })
  assert.equal(text(other), 'untouched')
})
