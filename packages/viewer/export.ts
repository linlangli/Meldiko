import { createHash } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright'
import { injectHead, type Bundle, type Page, type ElementRef } from '@meldiko/core'

const staticDir = fileURLToPath(new URL('./static/', import.meta.url))
const vendor = dirname(fileURLToPath(import.meta.resolve('lottie-web/package.json')))
const marker = /<meta name="generator" content="Meldiko"\s*\/?>/
const policy =
  "default-src 'none'; img-src data:; font-src data:; media-src data:; script-src data: 'unsafe-inline'; style-src data: 'unsafe-inline'; base-uri 'none'; form-action 'none'"
const bootstrap = readFileSync(join(staticDir, 'frame.js'), 'utf8')
const script = (code: string | Buffer) =>
  `<script src="data:text/javascript;base64,${Buffer.from(code).toString('base64')}"></script>`
const asJson = (object: unknown) => `JSON.parse(${JSON.stringify(JSON.stringify(object))})`

function board(bundle: Bundle, id: string, player?: Buffer) {
  const { documents, clips, motions } = bundle.data
  const { html, motionIds, headOffset } = documents[id]
  let head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`
  if (motionIds.length && player) {
    const animations = Object.fromEntries(
      motions.items
        .filter((m) => motionIds.includes(m.id))
        .map((m) => [m.id, { clip: clips[m.id], cover: m.cover, loop: m.loop }]),
    )
    head += script(player) + script('window.meldikoMotions=' + asJson(animations))
  }
  return injectHead(html, head + script(bootstrap), headOffset)
}

export async function launchBrowser() {
  try {
    return await chromium.launch({ headless: true })
  } catch {
    try {
      return await chromium.launch({ channel: 'chrome', headless: true })
    } catch (error) {
      throw new Error('截图需要 Chrome 或 Chromium，请运行 npx playwright install chromium。', {
        cause: error,
      })
    }
  }
}

// Execute page scripts in the same kind of sandbox as the reader, never in the host.
async function capture(
  browser: Browser,
  viewport: { width: number; height: number },
  html: string,
  scale: number,
) {
  const tab = await browser.newPage({
    viewport,
    offline: true,
    reducedMotion: 'reduce',
    deviceScaleFactor: scale,
  })
  try {
    const errors: string[] = []
    tab.on('pageerror', (e) => errors.push(e.message))
    tab.setDefaultTimeout(12000)
    await tab.setContent(
      '<style>body{margin:0}iframe{width:100vw;height:100vh;border:0;display:block}</style><iframe sandbox="allow-scripts"></iframe>',
    )
    await tab.evaluate((source) => {
      const frame = document.querySelector('iframe')!
      frame.srcdoc = source
    }, html)
    const frame = tab.frameLocator('iframe')
    await frame.locator('main[data-page]').waitFor({ state: 'attached' })
    await frame.locator('body').evaluate(async () => {
      if (document.readyState !== 'complete')
        await new Promise((resolve) => window.addEventListener('load', resolve, { once: true }))
      await document.fonts.ready
      await Promise.all(
        [...document.images].filter((img) => img.loading !== 'lazy').map((img) => img.decode()),
      )
    })
    const png = await tab.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' })
    if (errors.length) throw new Error(errors.join('\n'))
    return png
  } finally {
    await tab.close()
  }
}

// A legacy long image contains the entire scroll region before its fixed bottom bar.
function imageBoard(bundle: Bundle, page: Page) {
  const ext = extname(page.src).slice(1).toLowerCase()
  const type = ({ svg: 'svg+xml', jpg: 'jpeg', ico: 'x-icon' } as Record<string, string>)[ext] ?? ext
  const src = 'data:image/' + type + ';base64,' + bundle.assets.get(page.src)!.toString('base64')
  const { height } = bundle.data.project.viewport
  const region = page.scroll
  const total = region ? region.top + region.content + region.bottom : height
  const img = `<img src="${src}" style="display:block;width:100%;height:${(100 * total) / height}vh">`
  const footer = region
    ? `<div style="position:absolute;inset:auto 0 0;overflow:hidden;height:${(100 * region.bottom) / height}vh">
      <div style="position:absolute;bottom:0;width:100%">${img}</div></div>`
    : ''
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy}">
    <body style="margin:0;overflow:hidden"><main data-page="${page.id}">${img}${footer}</main>`
}

export async function screenshot(
  bundle: Bundle,
  page: Page,
  viewport = bundle.data.project.viewport,
  scale = 1,
) {
  if (viewport.width * viewport.height * scale * scale > 8192 ** 2)
    throw new Error('截图像素总数超出限制，请减小尺寸或倍率')
  const player =
    page.kind === 'html' && bundle.data.documents[page.id].motionIds.length
      ? readFileSync(join(vendor, 'build/player/lottie_light.min.js'))
      : undefined
  const html = page.kind === 'html' ? board(bundle, page.id, player) : imageBoard(bundle, page)
  const browser = await launchBrowser()
  try {
    return await capture(browser, viewport, html, scale)
  } finally {
    await browser.close()
  }
}

type Thumbnails = Record<string, { key: string; digest: string }>
const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex')
// Never follow cache paths supplied by the previous export, or reuse executable HTML.
function previousFile(root: string, folder: string, file: string) {
  try {
    const dir = join(root, folder)
    if (!lstatSync(dir).isDirectory()) return
    const path = join(dir, file)
    const stat = lstatSync(path)
    if (stat.isFile() && stat.nlink === 1) return readFileSync(path)
  } catch {
    // Missing or unreadable entries are cache misses.
  }
}

function previousThumbnails(root: string): Thumbnails {
  try {
    const data = previousFile(root, 'viewer', 'thumbnails.json')
    return data ? (JSON.parse(data.toString()) ?? {}) : {}
  } catch {
    return {}
  }
}

async function build(bundle: Bundle, out: string, previous?: string) {
  const put = (name: string, content: string | Buffer) => {
    const file = join(out, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  const { project, flows, motions, clips } = bundle.data
  const covers: Record<string, string> = Object.create(null)
  let player: Buffer | undefined
  if (motions.items.length) {
    player = readFileSync(join(vendor, 'build/player/lottie_light.min.js'))
    put('viewer/lottie.js', player)
    put('viewer/lottie-LICENSE.md', readFileSync(join(vendor, 'LICENSE.md')))
    put('viewer/motion.js', readFileSync(join(staticDir, 'motion.js')))
  }
  for (const [file, content] of [...bundle.assets, ...bundle.licenses]) put('media/' + file, content)

  const cached = previous ? previousThumbnails(previous) : {}
  const thumbnails: Thumbnails = Object.create(null)
  const counts = { rendered: 0, reused: 0 }
  const scale = Math.min(1, 640 / project.viewport.width)
  // Bump the renderer version when capture settings or readiness rules change.
  const settings = JSON.stringify(['png-v1', chromium.executablePath(), project.viewport, scale])
  let browser: Browser | undefined
  try {
    for (const page of project.pages) {
      if (page.cover) covers[page.id] = 'media/' + page.cover
      if (page.kind === 'image') {
        covers[page.id] ??= 'media/' + page.src
        continue
      }
      const html = board(bundle, page.id, player)
      put(`boards/${page.id}.html`, html)
      if (!page.cover) {
        covers[page.id] = `previews/${page.id}.png`
        const key = createHash('sha256').update(settings).update(html).digest('hex')
        const entry = cached[page.id]
        if (previous && entry?.key === key) {
          const png = previousFile(previous, 'previews', page.id + '.png')
          if (png && digest(png) === entry.digest) {
            put(covers[page.id], png)
            thumbnails[page.id] = { key, digest: entry.digest }
            counts.reused++
            continue
          }
        }
        browser ??= await launchBrowser()
        try {
          const png = await capture(browser, project.viewport, html, scale)
          put(covers[page.id], png)
          thumbnails[page.id] = { key, digest: digest(png) }
          counts.rendered++
        } catch (error) {
          throw new Error(`${page.src} · 生成缩略图失败 ${error}`)
        }
      }
    }
  } finally {
    await browser?.close()
  }

  put('viewer/thumbnails.json', JSON.stringify(thumbnails))
  put('viewer/meldiko.svg', readFileSync(new URL('../../skills/meldiko/assets/meldiko.svg', import.meta.url)))
  const index = readFileSync(join(staticDir, 'index.html'), 'utf8')
  const title = project.name.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  put(
    'index.html',
    index
      .replace(
        '<!-- motion -->',
        player ? '<script src="viewer/lottie.js"></script><script src="viewer/motion.js"></script>' : '',
      )
      .replace('<title>Meldiko</title>', () => `<title>${title} · Meldiko</title>`),
  )
  for (const file of ['styles.css', 'app.js', 'image.js'])
    put('viewer/' + file, readFileSync(join(staticDir, file)))
  // The sandbox only reports a board-local integer. Keep the actual selectors
  // outside the frame and share repeated component references across boards.
  const ids = new Map<string, number>()
  const refs: ElementRef[] = []
  const locations: Record<string, number[]> = Object.create(null)
  for (const [id, document] of Object.entries(bundle.data.documents)) {
    locations[id] = document.refs.map((ref) => {
      const key = JSON.stringify(ref)
      if (!ids.has(key)) {
        ids.set(key, ids.size)
        refs.push(ref)
      }
      return ids.get(key)!
    })
  }
  put(
    'viewer/data.js',
    `const design = ${asJson({ project, flows, motions, clips, covers, locations, refs })}\n`,
  )
  return counts
}

// Build beside dist. Publish only a fully generated tree and preserve the last successful version.
export async function exportWithStats(bundle: Bundle, refresh = false) {
  const target = join(bundle.root, 'dist')
  const stat = lstatSync(target, { throwIfNoEntry: false })
  if (stat) {
    const entry = join(target, 'index.html')
    if (
      !stat.isDirectory() ||
      !lstatSync(entry, { throwIfNoEntry: false })?.isFile() ||
      !marker.test(readFileSync(entry, 'utf8'))
    )
      throw new Error('dist 不是 Meldiko 导出目录，请先移走已有文件')
  }
  const stage = mkdtempSync(join(bundle.root, '.meldiko-'))
  const out = join(stage, 'next'),
    prev = join(stage, 'previous')
  try {
    const thumbnails = await build(bundle, out, stat && !refresh ? target : undefined)
    if (stat) renameSync(target, prev)
    try {
      renameSync(out, target)
    } catch (error) {
      if (stat) renameSync(prev, target)
      throw error
    }
    if (stat) rmSync(prev, { recursive: true })
    return { entry: join(target, 'index.html'), thumbnails }
  } finally {
    // Never remove a backup if the filesystem rejected the rollback.
    if (!existsSync(prev)) rmSync(stage, { recursive: true, force: true })
  }
}

export async function exportProject(bundle: Bundle, refresh = false) {
  return (await exportWithStats(bundle, refresh)).entry
}
