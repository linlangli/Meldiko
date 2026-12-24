import type { Hit } from './audit.ts'

type Overlay = { clip: NonNullable<Hit['clip']>; index?: number; color: number[]; min: number }

// Evaluated in the offline host, never in the sandboxed project. Keep only
// aggregate observations unless a vision client explicitly requests a thumbnail.
export async function sampleImage({
  source,
  thumbnail,
  asset,
  backdrop,
  overlays,
}: {
  source: string
  thumbnail?: boolean
  asset?: boolean
  backdrop?: string
  overlays?: Overlay[]
}) {
  const image = new Image()
  image.src = source
  await image.decode()
  const width = image.naturalWidth,
    height = image.naturalHeight
  if (!width || !height || width * height > 8192 ** 2) throw new Error('图片尺寸不支持')
  const canvas = document.createElement('canvas')
  function draw(max: number) {
    const scale = Math.min(1, max / Math.max(width, height))
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return ctx
  }
  const ctx = draw(192)
  const w = canvas.width,
    h = canvas.height
  const pixels = ctx.getImageData(0, 0, w, h).data
  const bins = new Map<number, { r: number; g: number; b: number; n: number }>()
  const cells = Array.from({ length: 9 }, () => ({ luma: [] as number[], area: 0, edge: 0 }))
  const light = new Float32Array(w * h).fill(-1)
  const linear = Array.from({ length: 256 }, (_, i) =>
    i <= 10 ? i / 3294.6 : ((i / 255 + 0.055) / 1.055) ** 2.4,
  )
  let opaque = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const cell = cells[Math.floor((3 * y) / h) * 3 + Math.floor((3 * x) / w)]
      cell.area++
      const i = y * w + x,
        k = i * 4
      if (pixels[k + 3] < 240) continue
      opaque++
      const r = pixels[k],
        g = pixels[k + 1],
        b = pixels[k + 2]
      const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5)
      const bin = bins.get(key) ?? { r: 0, g: 0, b: 0, n: 0 }
      bin.r += r
      bin.g += g
      bin.b += b
      bin.n++
      bins.set(key, bin)
      const l = (light[i] = 0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b])
      cell.luma.push(l)
      if (x && light[i - 1] >= 0) cell.edge += Math.abs(l - light[i - 1])
      if (y && light[i - w] >= 0) cell.edge += Math.abs(l - light[i - w])
    }
  const palette: { rgb: number[]; hex: string; onSolid: string }[] = []
  for (const { r, g, b, n } of [...bins.values()].sort((a, b) => b.n - a.n)) {
    const rgb = [r, g, b].map((c) => Math.round(c / n))
    if (palette.some((p) => Math.hypot(...rgb.map((v, i) => v - p.rgb[i])) < 44)) continue
    const hex = '#' + rgb.map((v) => v.toString(16).padStart(2, '0')).join('')
    const l = 0.2126 * linear[rgb[0]] + 0.7152 * linear[rgb[1]] + 0.0722 * linear[rgb[2]]
    palette.push({ rgb, hex, onSolid: l > 0.179 ? '#000000' : '#ffffff' })
    if (palette.length === 5) break
  }
  const zones = ['左上', '上中', '右上', '左中', '中央', '右中', '左下', '下中', '右下']
  const ranked = cells
    .flatMap(({ luma, area, edge }, i) => {
      if (luma.length < Math.max(16, area * 0.98)) return []
      luma.sort((a, b) => a - b)
      const low = luma[Math.floor(luma.length * 0.05)],
        high = luma[Math.floor(luma.length * 0.95)]
      const dark = (low + 0.05) / 0.05,
        white = 1.05 / (high + 0.05)
      return [
        {
          zone: zones[i],
          detail: edge / area,
          spread: high - low,
          ink: dark > white ? '#000000' : '#ffffff',
          contrast: Math.max(dark, white),
        },
      ]
    })
    .sort((a, b) => b.detail - a.detail)
  const busy = ranked[0]
  const quiet = ranked.filter((c) => c.contrast >= 4.5 && c.detail < 0.06 && c.spread < 0.25).at(-1)
  let preview
  if (thumbnail) {
    draw(640)
    preview = canvas.toDataURL('image/png').split(',')[1]
  }
  // Check the actual background across a text line, not the flattened text ink.
  // Downsample large frames and report only the weakest line for manual review.
  let overlayNote: Hit | undefined
  if (overlays?.length && backdrop) {
    image.src = backdrop
    await image.decode()
    const background = draw(1280).getImageData(0, 0, canvas.width, canvas.height).data
    const luminance = (r: number, g: number, b: number) =>
      0.2126 * linear[r] + 0.7152 * linear[g] + 0.0722 * linear[b]
    let worst = 0
    for (const { clip, index, color, min } of overlays) {
      const fg = luminance(color[0], color[1], color[2])
      // A run of washed-out characters at either end can be lost in a line average.
      const columns = Math.min(96, Math.max(12, Math.ceil(clip.width / 8)))
      let poor = 0,
        consecutive = 0,
        longest = 0
      for (let i = 0; i < columns; i++) {
        let column = 0
        for (const y of [0.25, 0.5, 0.75]) {
          const sx = Math.floor(((clip.x + (clip.width * (i + 0.5)) / columns) * canvas.width) / width)
          const sy = Math.floor(((clip.y + clip.height * y) * canvas.height) / height)
          const pos = 4 * (sy * canvas.width + sx)
          const bg = luminance(background[pos], background[pos + 1], background[pos + 2])
          if ((Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05) < min) column++
        }
        poor += column
        consecutive = column === 3 ? consecutive + 1 : 0
        longest = Math.max(longest, consecutive)
      }
      const total = columns * 3
      if ((poor > total * 0.25 || longest >= 3) && poor / total > worst) {
        worst = poor / total
        overlayNote = {
          rule: 'image-contrast',
          clip,
          index,
          message:
            '图文叠放区域有 ' +
            poor +
            '/' +
            total +
            ' 个背景采样点与文字对比低于 ' +
            min +
            '，检查裁切、局部遮罩或将文字移到图外。',
        }
      }
    }
  }
  return {
    sample: {
      width,
      height,
      palette: palette.map(({ hex, onSolid }) => (asset ? { hex, onSolid } : hex)),
      ...(opaque < w * h * 0.98 && { translucent: true }),
      ...(busy && busy.detail > 0.02 && { mostDetail: busy.zone }),
      ...(asset && { textArea: quiet ? { zone: quiet.zone, ink: quiet.ink } : null }),
    },
    preview,
    overlayNote,
  }
}

// Optional composition review. These are prompts for a designer, not pass/fail rules.
export function inspectComposition(body: HTMLElement, action: string | null = null) {
  const notes: Hit[] = []
  const overlays: Overlay[] = []
  const sizes = new Map<number, number>()
  const families = new Set<string>()
  const root = Array.from(body.querySelectorAll<HTMLElement>(':modal,[aria-modal=true]')).find(shown) ?? body
  function shown(el: HTMLElement) {
    const r = el.getBoundingClientRect()
    return (
      !el.closest('[inert],[aria-hidden=true],[hidden]') &&
      r.width > 0 &&
      r.height > 0 &&
      r.bottom > 0 &&
      r.top < innerHeight &&
      r.left < innerWidth &&
      r.right > 0 &&
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
  }
  function note(el: HTMLElement, rule: string, message: string) {
    if (notes.some((n) => n.rule === rule)) return
    for (
      let node = el.closest('[data-meldiko-ignore]');
      node;
      node = node.parentElement?.closest('[data-meldiko-ignore]') ?? null
    ) {
      const skip = node.getAttribute('data-meldiko-ignore')!.split(/[\s,]+/)
      if (skip.includes(rule) || skip.includes('all')) return
    }
    const index = el.closest('[data-meldiko-ref]')?.getAttribute('data-meldiko-ref')
    const r = el.getBoundingClientRect()
    const x = Math.max(0, Math.floor(r.left) - 12),
      y = Math.max(0, Math.floor(r.top) - 12)
    const width = Math.min(innerWidth, Math.ceil(r.right) + 12) - x,
      height = Math.min(innerHeight, Math.ceil(r.bottom) + 12) - y
    notes.push({
      rule,
      message,
      ...(index != null && { index: Number(index) }),
      ...(width > 0 &&
        height > 0 &&
        width * height < innerWidth * innerHeight && { clip: { x, y, width, height } }),
    })
  }
  function checkBackdrop(el: HTMLElement, node: Node, style: CSSStyleDeclaration, size: number) {
    if (
      overlays.length >= 32 ||
      style.textShadow !== 'none' ||
      el.closest('[data-meldiko-ignore~="image-contrast"],[data-meldiko-ignore~="all"]')
    )
      return
    const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(style.webkitTextFillColor)
    if (!rgb) return
    let photo = false
    for (let ancestor: HTMLElement | null = el; ancestor; ancestor = ancestor.parentElement) {
      const css = getComputedStyle(ancestor)
      if (css.opacity !== '1' || css.mixBlendMode !== 'normal' || css.filter !== 'none') return
      if (css.backgroundImage !== 'none') {
        photo = true
        break
      }
      if (css.backgroundColor.startsWith('rgb(')) break
    }
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const r of range.getClientRects()) {
      if (overlays.length >= 32) break
      const x = Math.max(0, Math.floor(r.x)),
        y = Math.max(0, Math.floor(r.y))
      const width = Math.min(innerWidth, Math.ceil(r.right)) - x,
        height = Math.min(innerHeight, Math.ceil(r.bottom)) - y
      if (width < 12 || height < 8) continue
      const layers = document.elementsFromPoint(x + width / 2, y + height / 2)
      if (!photo && !layers.some((layer) => layer.matches('img,video,canvas,svg'))) continue
      const index = el.closest('[data-meldiko-ref]')?.getAttribute('data-meldiko-ref')
      overlays.push({
        clip: { x, y, width, height },
        ...(index != null && { index: Number(index) }),
        color: rgb.slice(1).map(Number),
        min: size >= (Number(style.fontWeight) >= 700 ? 18.67 : 24) ? 3 : 4.5,
      })
    }
  }
  // Compare only an identified primary action and adjacent peers in the same group.
  // A row of equally important filters, tabs or product cards needs no forced hierarchy.
  function standsOut(fill: string, group: HTMLElement) {
    const rgb = (color: string) => /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color)?.slice(1).map(Number)
    const ink = rgb(fill)
    if (!ink) return false
    let paper = [255, 255, 255]
    for (let el: HTMLElement | null = group; el; el = el.parentElement) {
      const css = getComputedStyle(el)
      if (css.backgroundImage !== 'none' || css.opacity !== '1') return false
      if (css.backgroundColor === 'rgba(0, 0, 0, 0)') continue
      const color = rgb(css.backgroundColor)
      if (!color) return false
      paper = color
      break
    }
    return Math.hypot(...ink.map((channel, i) => channel - paper[i])) > 60
  }
  const buttons = 'button,a[href],[role=button],[data-action],[data-meldiko-primary]'
  const usable = (e: HTMLElement) =>
    shown(e) && !e.matches(':disabled,[aria-disabled=true],[aria-pressed],[aria-selected],[aria-current]')
  const primary = Array.from(root.querySelectorAll<HTMLElement>(buttons)).find(
    (el) => (action ? el.dataset.action === action : el.hasAttribute('data-meldiko-primary')) && usable(el),
  )
  if (primary) {
    const label = primary.innerText
      .trim()
      .replace(/\s+/g, ' ')
      .replace(/[→↗›»!！。]+$/, '')
      .trim()
    if (
      /^(?:点击这里|点这里|点击查看|立即体验|马上体验|了解更多|click here|learn more|get started|try it now)$/i.test(
        label,
      ) &&
      !primary.matches('[aria-describedby],[aria-labelledby],[aria-label]')
    )
      note(
        primary,
        'action-copy',
        '主操作的文案较笼统。按点击后实际发生的事写清动作和对象，保留已确认的文案。',
      )
    const group = primary.parentElement
    if (group && !group.closest('nav,[role=toolbar],[role=tablist],[role=menu]')) {
      const peers = Array.from(group.children).filter(
        (e): e is HTMLElement => e instanceof HTMLElement && e.matches(buttons) && usable(e),
      )
      const css = getComputedStyle(primary)
      const box = primary.getBoundingClientRect()
      if (
        peers.length >= 2 &&
        peers.length <= 4 &&
        css.backgroundImage === 'none' &&
        css.opacity === '1' &&
        standsOut(css.backgroundColor, group)
      ) {
        const twin = peers.find((el) => {
          const s = getComputedStyle(el)
          const r = el.getBoundingClientRect()
          return (
            el !== primary &&
            s.backgroundColor === css.backgroundColor &&
            s.backgroundImage === 'none' &&
            s.color === css.color &&
            s.fontWeight === css.fontWeight &&
            s.fontSize === css.fontSize &&
            s.border === css.border &&
            s.opacity === css.opacity &&
            Math.abs(r.height - box.height) < 4 &&
            Math.abs(r.top - box.top) <= box.height + 24
          )
        })
        if (twin)
          note(
            twin,
            'action-weight',
            '此操作和主操作的底色、文字和高度相近。若后果有主次，试将次要项改为描边，保持原有点击范围。',
          )
      }
    }
  }
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let inspected = 0
  for (let node = walker.nextNode(); node && inspected < 3000; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue
    inspected++
    const el = node.parentElement
    if (!(el instanceof HTMLElement) || el.closest('script,style,svg,[hidden],option') || !shown(el)) continue
    const style = getComputedStyle(el)
    const size = Math.round(parseFloat(style.fontSize))
    if (!size) continue
    sizes.set(size, (sizes.get(size) ?? 0) + 1)
    families.add(style.fontFamily)
    checkBackdrop(el, node, style, size)
    if (
      !el.closest('pre,code,kbd,samp,[contenteditable]') &&
      /^(?:lorem ipsum(?:[ ,.]|$)|your (?:headline|title) here\b|这里是(?:示例|占位)文案|请在此处输入标题|\[(?:产品名称|品牌名称|插入标题)\])/i.test(
        node.textContent.trim(),
      )
    )
      note(
        el,
        'placeholder-copy',
        '首屏仍有占位内容。替换为项目中可核实、长度接近真实使用的脱敏文案，再检查换行。',
      )
    if (el.matches('p,blockquote') && el.innerText.length > 50 && parseFloat(style.lineHeight) < size * 1.3)
      note(el, 'leading', '长段落行距偏紧，可试排 1.5 倍行高并检查是否改善连续阅读。')
  }
  const fontSizes = [...sizes.keys()].sort((a, b) => b - a)
  if (fontSizes.length > 6)
    note(root, 'type-scale', '首屏出现 ' + fontSizes.length + ' 种字号，检查相邻字号是否表达了不同层级。')
  if (families.size > 3)
    note(
      root,
      'font-stacks',
      '首屏使用了 ' + families.size + ' 组字体声明，复核正文、数字和代码以外的字体用途。',
    )
  const headings = Array.from(root.querySelectorAll<HTMLElement>('h1,[role=heading][aria-level="1"]')).filter(
    shown,
  )
  if (headings.length > 1)
    note(headings[1], 'hierarchy', '首屏有多个一级标题，缩小画面核对第一眼能否确定主题。')
  for (const heading of headings) {
    const intro = heading.nextElementSibling
    if (
      !(intro instanceof HTMLParagraphElement) ||
      !shown(intro) ||
      !heading.innerText.trim() ||
      !intro.innerText.trim() ||
      heading.childElementCount ||
      intro.childElementCount
    )
      continue
    const h = getComputedStyle(heading),
      p = getComputedStyle(intro)
    const gap = intro.getBoundingClientRect().top - heading.getBoundingClientRect().bottom
    if (
      h.fontSize === p.fontSize &&
      h.fontWeight === p.fontWeight &&
      h.fontFamily === p.fontFamily &&
      h.color === p.color &&
      h.textAlign === p.textAlign &&
      h.letterSpacing === p.letterSpacing &&
      gap >= 0 &&
      gap < parseFloat(p.fontSize)
    )
      note(
        heading,
        'title-separation',
        '一级标题与紧邻的说明文字同字号、同字重、同色且间距较小。试用已有标题字重或增大段距，缩小画面检查层级。',
      )
  }
  for (const el of root.querySelectorAll<HTMLImageElement>('img')) {
    if (!el.naturalWidth || !el.naturalHeight || !shown(el)) continue
    const css = getComputedStyle(el)
    const w = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
    const h = el.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom)
    if (Math.min(w, h) < 64) continue
    const ratio = w / h / (el.naturalWidth / el.naturalHeight)
    const fraction = Math.min(ratio, 1 / ratio)
    if (css.objectFit === 'cover' && fraction < 0.6)
      note(
        el,
        'image-crop',
        'cover 预计裁掉原图约 ' + Math.round((1 - fraction) * 100) + '%，核对主体和 object-position。',
      )
  }
  return { fontSizes: fontSizes.slice(0, 12), fontStacks: families.size, notes: notes.slice(0, 4), overlays }
}
