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
import {
  designSystem,
  injectHead,
  type Bundle,
  type Page,
  type ElementRef,
  type Finding,
} from '@meldiko/core'
import { properties, sampleStyles, StyleComparison, validSamples, type StyleSample } from './consistency.ts'
import { measureDesign, type ReviewChecks } from './review.ts'
import { inspectComposition, sampleImage } from './appearance.ts'
import measureReference from '../../skills/meldiko/atlas/reference.cjs'
import { inspectLayout, locateFindings, comparePixels, auditSummary, validHit, type Hit } from './audit.ts'

const staticDir = fileURLToPath(new URL('./static/', import.meta.url))
const vendor = dirname(fileURLToPath(import.meta.resolve('lottie-web/package.json')))
const marker = /<meta name="generator" content="Meldiko"\s*\/?>/
const policy =
  "default-src 'none'; img-src data:; font-src data:; media-src data:; script-src data: 'unsafe-inline'; style-src data: 'unsafe-inline'; base-uri 'none'; form-action 'none'"
const bootstrap = readFileSync(join(staticDir, 'frame.js'), 'utf8')
const script = (code: string | Buffer) =>
  `<script src="data:text/javascript;base64,${Buffer.from(code).toString('base64')}"></script>`
const asJson = (object: unknown) => `JSON.parse(${JSON.stringify(JSON.stringify(object))})`

function board(bundle: Bundle, id: string, player?: Buffer, state?: string) {
  const { documents, clips, motions } = bundle.data
  const { html, motionIds, headOffset } = documents[id]
  let head = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`
  const views = bundle.data.flows[id].states?.map((s) => s.id)
  if (state && !views?.includes(state)) throw new Error('未定义画板状态 ' + state)
  if (views?.length)
    head += script('window.meldikoViews=' + asJson({ ids: views, initial: state ?? views[0] }))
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

export async function sampleAsset(bytes: Buffer, mime: string, thumbnail = false, reference = false) {
  const browser = await launchBrowser()
  try {
    const host = await browser.newPage({ offline: true })
    const source = 'data:' + mime + ';base64,' + bytes.toString('base64')
    if (reference) return await host.evaluate(measureReference, { source, thumbnail })
    return await host.evaluate(sampleImage, { source, asset: true, thumbnail })
  } finally {
    await browser.close()
  }
}

// Execute page scripts in the same kind of sandbox as the reader, never in the host.
async function capture(
  browser: Browser,
  viewport: { width: number; height: number },
  html: string,
  scale: number,
  mode: 'screenshot' | 'audit' | 'thumbnail',
  options: {
    reference?: Buffer
    clip?: Finding['clip']
    review?: { action: string | null; checks?: ReviewChecks; aesthetic?: boolean; thumbnail?: boolean }
    refs?: ElementRef[]
    crossPage?: boolean
  },
) {
  const { reference, clip, review, refs } = options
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
    await frame.locator('main[data-page],body[data-page]').first().waitFor({ state: 'attached' })
    await frame.locator('body').evaluate(async (_, strict) => {
      if (document.readyState !== 'complete')
        await new Promise((resolve) => window.addEventListener('load', resolve, { once: true }))
      await document.fonts.ready
      const images = [...document.images].filter((img) => img.loading !== 'lazy').map((img) => img.decode())
      if (strict) await Promise.all(images)
      else await Promise.allSettled(images)
    }, mode === 'screenshot')
    const png =
      mode === 'audit' && !reference && !review?.aesthetic
        ? undefined
        : await tab.screenshot({ type: 'png', animations: 'disabled', caret: 'hide', clip })
    const hits =
      mode === 'screenshot' || options.crossPage ? [] : await frame.locator('body').evaluate(inspectLayout)
    const diff =
      reference && png
        ? await tab.evaluate(comparePixels, {
            before: reference.toString('base64'),
            after: png.toString('base64'),
          })
        : undefined
    if (errors.length) throw new Error(errors.join('\n'))
    const evaluation = review && (await frame.locator('body').evaluate(measureDesign, review))
    let appearance
    if (review?.aesthetic && png) {
      const { overlays, notes, ...type } = await frame
        .locator('body')
        .evaluate(inspectComposition, review.action)
      const background = overlays.length
        ? await tab.screenshot({
            type: 'png',
            animations: 'disabled',
            caret: 'hide',
            style: '* { -webkit-text-fill-color:transparent !important; text-shadow:none !important }',
          })
        : undefined
      const { sample, preview, overlayNote } = await tab.evaluate(sampleImage, {
        source: 'data:image/png;base64,' + png.toString('base64'),
        thumbnail: review.thumbnail,
        overlays,
        backdrop: background && 'data:image/png;base64,' + background.toString('base64'),
      })
      appearance = { sample, preview, ...type, notes: overlayNote ? [overlayNote, ...notes] : notes }
    }
    const samples = refs
      ? await frame.locator('body').evaluate(sampleStyles, {
          components: refs.flatMap((ref, i) => (ref.component ? [i] : [])),
          properties,
        })
      : []
    // Grouping needs equality only. Do not persist classes or application state in the cache.
    for (const sample of samples) sample.group = digest(sample.group).slice(0, 24)
    return { png, hits, diff, review: evaluation, appearance, samples }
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
  viewport = page.viewport ?? bundle.data.project.viewport,
  scale = 1,
  clip?: Finding['clip'],
  state?: string,
) {
  if (state && page.kind !== 'html') throw new Error('状态需要 HTML 画板')
  if (clip && (clip.x + clip.width > viewport.width || clip.y + clip.height > viewport.height))
    throw new Error('局部截图范围超出画板视口')
  if (viewport.width * viewport.height * scale * scale > 8192 ** 2)
    throw new Error('截图像素总数超出限制，请减小尺寸或倍率')
  const player =
    page.kind === 'html' && bundle.data.documents[page.id].motionIds.length
      ? readFileSync(join(vendor, 'build/player/lottie_light.min.js'))
      : undefined
  const html = page.kind === 'html' ? board(bundle, page.id, player, state) : imageBoard(bundle, page)
  const browser = await launchBrowser()
  try {
    return (await capture(browser, viewport, html, scale, 'screenshot', { clip })).png!
  } finally {
    await browser.close()
  }
}

export async function validateDesign(
  bundle: Bundle,
  options: {
    page?: Page
    state?: string
    review?: boolean
    aesthetic?: boolean
    thumbnail?: boolean
    primary?: string
    checks?: ReviewChecks
    evidence?: boolean
    visual?: boolean
    crossPage?: boolean
    width?: number
    height?: number
    reference?: Buffer
    limit?: number
    offset?: number
  },
) {
  const pages = options.page ? [options.page] : bundle.data.project.pages
  const system = options.crossPage ? { issues: [] } : designSystem(bundle, pages)
  const styles = new StyleComparison()
  const { offset, limit, reference } = options
  if (options.review && options.page?.kind !== 'html') throw new Error('评审需要指定 HTML 画板')
  if (!options.visual && !options.review)
    return { audit: auditSummary(undefined, system.issues, 0, 0, offset, limit) }
  function size(page?: Page) {
    const base = page?.viewport ?? bundle.data.project.viewport
    return { width: options.width ?? base.width, height: options.height ?? base.height }
  }
  const viewport = size(options.page ?? pages.find((p) => p.kind === 'html'))
  const mixed = pages.some((page) => {
    if (page.kind !== 'html') return false
    const { width, height } = size(page)
    return width !== viewport.width || height !== viewport.height
  })
  if (options.state && options.page?.kind !== 'html') throw new Error('状态需要指定 HTML 画板')
  if (reference) {
    if (options.page?.kind !== 'html') throw new Error('对比原稿需要指定一张 HTML 画板')
    if (
      reference.length < 24 ||
      !reference.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
      reference.readUInt32BE(16) !== viewport.width ||
      reference.readUInt32BE(20) !== viewport.height
    )
      throw new Error('对照图需为同尺寸 PNG，当前视口 ' + viewport.width + ' × ' + viewport.height)
  }
  const visual: Finding[] = []
  let browser: Browser | undefined, player: Buffer | undefined
  let metrics, aesthetic, thumbnail, evidence: Buffer | undefined
  let checked = 0,
    comparison
  try {
    for (const page of pages) {
      if (page.kind !== 'html') continue
      const doc = bundle.data.documents[page.id]
      if (doc.motionIds.length) player ??= readFileSync(join(vendor, 'build/player/lottie_light.min.js'))
      browser ??= await launchBrowser()
      const states = bundle.data.flows[page.id].states
      const initial = options.state ? states?.find((s) => s.id === options.state) : states?.[0]
      const { hits, diff, review, png, appearance, samples } = await capture(
        browser,
        size(page),
        board(bundle, page.id, player, options.state),
        1,
        options.evidence ? 'thumbnail' : 'audit',
        {
          reference,
          crossPage: options.crossPage,
          review: options.review
            ? {
                action: options.primary ?? initial?.retry ?? null,
                checks: options.checks,
                aesthetic: options.aesthetic,
                thumbnail: options.thumbnail,
              }
            : undefined,
          refs: pages.length > 1 ? doc.refs : undefined,
        },
      )
      styles.add(page.id, size(page), doc.refs, samples)
      if (options.evidence) evidence = png
      if (appearance) {
        const { sample, notes, preview, ...type } = appearance
        aesthetic = { ...sample, ...type, suggestions: locateFindings(page.id, doc.refs, notes) }
        thumbnail = preview
      }
      if (review) {
        metrics = review.metrics
        visual.push(...locateFindings(page.id, doc.refs, review.hits))
      }
      visual.push(...locateFindings(page.id, doc.refs, hits))
      if (diff) {
        comparison = diff
        if (diff.changed)
          visual.push({ page: page.id, rule: 'difference', message: '与对照图差异 ' + diff.percent + '%' })
      }
      checked++
    }
  } finally {
    await browser?.close()
  }
  const { issues: cross, comparedStyles } = styles.compare()
  return {
    ...(evidence && { evidence }),
    ...(thumbnail && { thumbnail }),
    audit: {
      ...auditSummary(visual, [...cross, ...system.issues], checked, pages.length - checked, offset, limit),
      comparedStyles,
      ...(aesthetic && { aesthetic }),
      ...(metrics && { metrics }),
      ...(mixed ? { mixedViewports: true } : { viewport }),
      ...(options.state && { state: options.state }),
      ...(comparison && { comparison }),
    },
  }
}

type Thumbnails = Record<string, { key: string; digest?: string; hits: Hit[]; samples: StyleSample[] }>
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
  const { issues: consistency, ...system } = designSystem(bundle)
  const styles = new StyleComparison()
  const visual: Finding[] = []

  // Bump the renderer version when capture settings or readiness rules change.
  const settings = JSON.stringify([
    'png-v3',
    digest(inspectLayout.toString()),
    digest(sampleStyles.toString()),
    properties,
    chromium.executablePath(),
  ])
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
      if (!page.cover) covers[page.id] = 'previews/' + page.id + '.png'
      const viewport = page.viewport ?? project.viewport
      const scale = Math.min(1, 640 / viewport.width)
      const refs = bundle.data.documents[page.id].refs
      const key = createHash('sha256')
        .update(settings)
        .update(
          JSON.stringify([
            viewport.width,
            viewport.height,
            scale,
            refs.flatMap((ref, i) => (ref.component ? [i] : [])),
          ]),
        )
        .update(html)
        .digest('hex')
      const entry = cached[page.id]
      if (
        previous &&
        entry?.key === key &&
        Array.isArray(entry.hits) &&
        entry.hits.every(validHit) &&
        validSamples(entry.samples, refs.length)
      ) {
        const png = !page.cover && previousFile(previous, 'previews', page.id + '.png')
        if (page.cover || (png && digest(png) === entry.digest)) {
          if (png) {
            put(covers[page.id], png)
            counts.reused++
          }
          thumbnails[page.id] = {
            key,
            hits: entry.hits,
            samples: entry.samples,
            ...(png && { digest: entry.digest }),
          }
          styles.add(page.id, viewport, refs, entry.samples)
          // The source revision or component may change even when its expanded HTML is identical.
          visual.push(...locateFindings(page.id, bundle.data.documents[page.id].refs, entry.hits))
          continue
        }
      }
      browser ??= await launchBrowser()
      try {
        const { png, hits, samples } = await capture(
          browser,
          viewport,
          html,
          scale,
          page.cover ? 'audit' : 'thumbnail',
          { refs },
        )
        styles.add(page.id, viewport, refs, samples)
        const issues = locateFindings(page.id, bundle.data.documents[page.id].refs, hits)
        visual.push(...issues)
        thumbnails[page.id] = { key, hits, samples }
        if (png) {
          put(covers[page.id], png)
          thumbnails[page.id].digest = digest(png)
          counts.rendered++
        }
      } catch (error) {
        throw new Error(page.src + ' · 画板渲染失败 ' + error)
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
  for (const file of ['styles.css', 'app.js', 'preview.js', 'image.js', 'system.js', 'system.css'])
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
  const checked = Object.keys(thumbnails).length
  const { issues: cross, comparedStyles } = styles.compare()
  const checks = [...cross, ...consistency]
  const audit = { ...auditSummary(visual, checks, checked, project.pages.length - checked), comparedStyles }
  put(
    'viewer/review.js',
    'const reviewData = ' + asJson({ system, audit: { ...audit, issues: [...visual, ...checks] } }) + '\n',
  )
  return { thumbnails: counts, audit }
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
    const stats = await build(bundle, out, stat && !refresh ? target : undefined)
    if (stat) renameSync(target, prev)
    try {
      renameSync(out, target)
    } catch (error) {
      if (stat) renameSync(prev, target)
      throw error
    }
    if (stat) rmSync(prev, { recursive: true })
    return { entry: join(target, 'index.html'), ...stats }
  } finally {
    // Never remove a backup if the filesystem rejected the rollback.
    if (!existsSync(prev)) rmSync(stage, { recursive: true, force: true })
  }
}

export async function exportProject(bundle: Bundle, refresh = false) {
  return (await exportWithStats(bundle, refresh)).entry
}
