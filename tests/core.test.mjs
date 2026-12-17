import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, symlinkSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { loadProject } from '@meldiko/core'
import { exportProject } from '@meldiko/viewer'

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'meldiko-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function put(file, data) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), typeof data === 'string' ? data : JSON.stringify(data))
  }
  const project = {
    schemaVersion: 1,
    id: 'test',
    name: '示例',
    viewport: { width: 320, height: 640 },
    sections: [{ id: 'test', name: '板块', groups: [{ id: 'first', name: '分组', pages: ['one'] }] }],
    pages: [{ id: 'one', kind: 'html', name: '一', src: 'pages/test/one.html' }],
  }
  const html = (body = '') =>
    put(
      'pages/test/one.html',
      `<!doctype html><html lang="zh"><head><title>示例</title></head><body><main data-page="one">${body}</main></body></html>`,
    )
  html()
  function read() {
    put('project.json', project)
    return loadProject(root)
  }
  return { root, put, project, html, read }
}

test('minimal project with no optional manifests and no legacy number', (t) => {
  const f = fixture(t)
  const { data } = f.read()
  assert.deepEqual(data.flows.one, { related: [], triggers: [], hotspots: [] })
  assert.equal(data.motions.items.length, 0)
  assert.match(data.documents.one.html, /data-page="one"/)
  const cli = spawnSync(process.execPath, ['packages/cli/meldiko.mjs', 'inspect', f.root, '--json'])
  assert.equal(cli.status, 0)
  assert.deepEqual(JSON.parse(cli.stdout).boards[0].dependencies, ['pages/test/one.html'])
  f.put('project.json', '{malformed')
  const invalid = spawnSync(process.execPath, ['packages/cli/meldiko.mjs', 'validate', f.root, '--json'])
  assert.equal(invalid.status, 1)
  assert.match(JSON.parse(invalid.stdout).error, /project.json/)
})

test('version, duplicate IDs, group membership, dangling links and motion bounds', (t) => {
  const { read, project, put } = fixture(t)
  project.schemaVersion = 2
  assert.throws(read, /schemaVersion/)
  project.schemaVersion = 1
  project.pages.push(project.pages[0])
  assert.throws(read, /重复项 one/)
  project.pages.pop()
  const ids = project.sections[0].groups[0].pages
  ids.push('one')
  assert.throws(read, /分组.*重复项/)
  ids[1] = 'unknown'
  assert.throws(read, /未知画板 unknown/)
  ids.pop()
  project.pages.push({ ...project.pages[0], id: 'two' })
  assert.throws(read, /未归类 two/)
  project.pages.pop()
  project.motions = 'motions.json'
  put('motions.json', {
    items: [{ id: 'anim', name: '动效', cat: '测试', src: 'a.json', cover: 10, loop: true }],
  })
  put('a.json', { fr: 30, w: 10, h: 10, op: 10, layers: [] })
  assert.throws(read, /封面帧/)
})

test('images have region-aware bounds and valid targets', (t) => {
  const { read, project, put } = fixture(t)
  Object.assign(project.pages[0], {
    kind: 'image',
    src: 'one.svg',
    scroll: { top: 40, content: 1200, bottom: 50 },
  })
  put('one.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>')
  project.flows = 'flows.json'
  const set = (target) => put('flows.json', { one: { hotspots: [target] } })
  const hot = { target: 'other', action: 'go', rect: [0, 0, 40, 41], region: 'top' }
  set(hot)
  assert.throws(read, /跳转目标不存在 other/)
  set({ ...hot, target: 'one' })
  assert.throws(read, /热区越界/)
  set({ ...hot, target: 'one', region: 'content' })
  assert.doesNotThrow(read)
})

test('nested components resolve references from each owner, including CSS imports', (t) => {
  const { read, html, put, project } = fixture(t)
  project.tokens = 'tokens/theme.css'
  put('tokens/theme.css', ':root{--ink:red}')
  put('assets/a.svg', '<svg/>')
  put('assets/unused.svg', '<svg/>')
  put('components/a.html', '<template data-component="b"></template>')
  put('components/b.html', '<img src="../assets/a.svg"><link rel="stylesheet" href="b.css">')
  put('components/b.css', '@import "./font.css"; .cover{background:url(../assets/a.svg)}')
  put('components/font.css', '@font-face{font-family:demo;src:url("../assets/font.woff2")}')
  put('assets/font.woff2', 'font')
  html('<template data-component="a"></template>')
  const { data, dependencies, warnings } = read()
  assert.match(data.documents.one.html, /img src="data:image\/svg\+xml;base64/)
  assert.match(data.documents.one.html, /data:text\/css;base64/)
  assert.doesNotMatch(data.documents.one.html, /data-component/)
  assert(dependencies.one.includes('assets/font.woff2'))
  assert(dependencies.one.includes('tokens/theme.css'))
  assert.deepEqual(warnings, ['未引用文件 assets/unused.svg'])
  put('components/font.css', '@import "./b.css"')
  assert.throws(read, /循环引用/)
  put('components/b.html', '<template data-component="a"></template>')
  assert.throws(read, /组件循环引用/)
})

test('validate data-page, data-motion and a one-to-one binding after expansion', (t) => {
  const { read, html, put, project } = fixture(t)
  put('pages/test/one.html', '<main data-page="wrong"></main>')
  assert.throws(read, /data-page/)
  html('<div data-motion="missing"></div>')
  assert.throws(read, /动效不存在/)
  put('components/icons.html', '<svg><symbol id="filter"></symbol></svg>')
  html('<template data-component="icons"></template><button id="filter">筛选</button>')
  assert.throws(read, /HTML id.*重复项 filter/)
  const trigger = { element: 'open', action: 'go', target: 'one' }
  const bind = (triggers) => put('flows.json', { one: { triggers } })
  project.flows = 'flows.json'
  bind([trigger])
  html()
  assert.throws(read, /找不到 data-action/)
  put('components/nav.html', '<button data-action="open">go</button>')
  const component = '<template data-component="nav"></template>'
  html(component.repeat(2))
  assert.throws(read, /重复项 open/)
  html(component)
  bind([])
  assert.throws(read, /未绑定/)
  bind([trigger, trigger])
  assert.throws(read, /重复项 open/)
  bind([trigger])
  assert.doesNotThrow(read)
})

test('local relative paths cannot traverse the root, follow symlinks or fetch external resources', (t) => {
  const { read, html, put, root } = fixture(t)
  for (const path of [
    '../../../photo.png',
    '../../%2e%2e/secret.png',
    'https://invalid.test/a.jpg',
    '//invalid.test/a.jpg',
    '/abs/file.js',
    '../../dist/test.png',
  ]) {
    html(`<img src="${path}">`)
    assert.throws(read, /路径|禁止/)
  }
  html('<img src="not-found.jpg">')
  assert.throws(read, /not-found.jpg.*不存在/)
  put('assets/icon.svg', '<svg/>')
  symlinkSync(join(root, 'assets'), join(root, 'linked'), 'dir')
  html('<img src="../../linked/icon.svg">')
  assert.throws(read, /符号链接/)
})

test('refuse to overwrite unrelated dist or a symlink', async (t) => {
  const { read, root, put } = fixture(t)
  put('dist/index.html', 'old data')
  await assert.rejects(exportProject(read()), /dist 不是/)
  assert.equal(readFileSync(join(root, 'dist/index.html'), 'utf8'), 'old data')
  rmSync(join(root, 'dist'), { recursive: true })
  symlinkSync(root, join(root, 'dist'), 'dir')
  await assert.rejects(exportProject(read()), /dist 不是/)
})
