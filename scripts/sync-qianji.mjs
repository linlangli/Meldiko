// 生成双击 index.html 所需的离线数据。浏览器无法用 fetch 读取相邻的 file: JSON。
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, relative, sep } from 'node:path'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('../examples/qianji/', import.meta.url))
if (process.argv.includes('--check') && !existsSync(root)) {
  console.log('未检测到本地钱迹样例，跳过资源检查。')
  process.exit(0)
}
const files = new Set()
function source(path) {
  const file = join(root, path)
  assert.equal(relative(root, file).split(sep).join('/'), path, `路径未规范化: ${path}`)
  assert(!path.startsWith('../'), `路径越界: ${path}`)
  files.add(path)
  return readFileSync(file)
}
const json = (path) => JSON.parse(source(path))
const project = json('project.json')
assert.equal(project.schemaVersion, 1, '不支持的清单版本')
const flows = json(project.flows)
const motions = json(project.motions)
// The standalone image viewer is the migration reference. Keep only the old
// artwork and geometry here. Destinations still come from the live flow map.
const baseline = json('viewer/baseline/boards.json')
const migrated = project.pages.filter((page) => page.kind === 'html')
assert.deepEqual(
  Object.keys(baseline).sort(),
  migrated.map((page) => page.id).sort(),
  '图片基线与 HTML 画板不匹配',
)
for (const page of migrated) {
  const { id } = page
  source(page.src)
  const { regions, ...image } = baseline[id]
  const { triggers, related } = flows[id]
  assert.deepEqual(
    Object.keys(regions).sort(),
    triggers.map((t) => t.element).sort(),
    `${id} 旧热区与新交互不匹配`,
  )
  Object.assign(page, image, { kind: 'image' })
  flows[id] = {
    related,
    hotspots: triggers.map(({ element, ...action }) => ({ ...regions[element], ...action })),
  }
}
const pages = new Map(project.pages.map((p) => [p.id, p]))
assert.equal(pages.size, project.pages.length, '画板 ID 重复')
assert.equal(new Set(project.pages.map((p) => p.number)).size, pages.size, '画板编号重复')
const anchors = ['all', 'motion', ...project.sections.flatMap((s) => [s.id, ...s.groups.map((g) => g.id)])]
assert.equal(new Set(anchors).size, anchors.length, '分类或分组链接重复')
const assigned = project.sections.flatMap((s) => s.groups.flatMap((g) => g.pages))
assert.deepEqual(assigned.sort(), [...pages.keys()].sort(), '每张画板应恰好归入一个分组')
assert.deepEqual(Object.keys(flows).sort(), [...pages.keys()].sort(), '画板与交互清单不匹配')

const clips = Object.create(null)
for (const { id, src, cover } of motions.items) {
  assert(!clips[id], `动效 ID 重复: ${id}`)
  const clip = json(src)
  assert(clip.fr > 0 && cover >= 0 && cover < clip.op, `动效帧无效: ${id}`)
  clips[id] = clip
}
for (const id of motions.featured) assert(clips[id], `精选动效不存在: ${id}`)

const entry = source('index.html').toString()
for (const path of [project.icon, project.tokens]) {
  source(path)
  assert(entry.includes(`href="${path}"`), `index.html 缺少清单引用: ${path}`)
}
for (const [id, page] of pages) {
  assert(Number.isInteger(page.number) && page.number > 0, `画板编号无效: ${id}`)
  source(page.src)
  for (const path of [page.cover, page.replay, page.download]) if (path) source(path)
  if (page.replay || page.motion) assert(clips[page.motion], `画板 ${id} 的动效不存在`)
  for (const { src } of Object.values(page.details ?? {})) if (src) source(src)
  for (const [sample, src] of Object.entries(page.variants ?? {})) {
    assert(pages.get(sample)?.download, `分享样图不存在: ${sample}`)
    source(src)
  }
  const { related, hotspots } = flows[id]
  for (const target of related) assert(pages.has(target), `${id} 关联了未知画板 ${target}`)
  for (const { target, detail, rect, region, action } of hotspots) {
    const link = `${id} → ${target}`
    assert(pages.has(target), `热区目标不存在: ${link}`)
    assert(['go', 'back'].includes(action), `未知动作: ${link}`)
    if (detail) assert(pages.get(target).details?.[detail], `未知明细: ${link} ~${detail}`)
    const [x, y, w, h] = rect
    const height = page.scroll ? page.scroll[region] : project.viewport.height
    assert(
      x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= project.viewport.width && y + h <= height,
      `热区越界: ${link} [${rect}]`,
    )
  }
}
// The core validates HTML-only resources such as SVG illustrations separately.
for (const dir of ['assets/screens', 'assets/states', 'assets/motions', 'assets/share', 'viewer/baseline']) {
  for (const entry of readdirSync(join(root, dir), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || entry.name === '.DS_Store') continue
    const path = relative(root, join(entry.parentPath, entry.name)).split(sep).join('/')
    assert(files.has(path), `未引用资源: ${path}`)
  }
}

const output = join(root, 'viewer/data.js')
const data =
  '// 由 node scripts/sync-qianji.mjs 生成，请编辑项目清单和源文件。\n' +
  'const demo = ' +
  JSON.stringify({ project, flows, motions, clips }) +
  '\n'
if (process.argv.includes('--check')) {
  assert(readFileSync(output, 'utf8') === data, '离线数据已过期，请运行 node scripts/sync-qianji.mjs')
} else {
  writeFileSync(output, data)
}
console.log(`${pages.size} 张画板，${motions.items.length} 款动效，离线数据已同步。`)
