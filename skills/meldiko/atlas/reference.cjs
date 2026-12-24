// @ts-check
// Shared by the local reference viewer and Playwright. The function is serialized
// into an offline browser and must not close over application or project state.
// Measurements are in source pixels. A screenshot cannot establish CSS pixels or font identity.
/** @param {{source:string,thumbnail:boolean}} input */
async function measureReference({ source, thumbnail }) {
  const image = new Image()
  image.src = source
  await image.decode()
  const { naturalWidth: width, naturalHeight: height } = image
  if (!width || !height || width * height > 8192 ** 2) throw new Error('图片尺寸不支持')
  const canvas = document.createElement('canvas')
  /** @param {number} max */
  function draw(max) {
    const scale = Math.min(1, max / Math.max(width, height))
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('浏览器无法读取图片')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return ctx
  }
  const ctx = draw(1440)
  const w = canvas.width,
    h = canvas.height
  const pixels = ctx.getImageData(0, 0, w, h).data
  /** @typedef {{r:number,g:number,b:number,count:number,border:number,flat:number}} Color */
  /** @type {Map<number,Color>} */
  const bins = new Map()
  /** @param {number} i */
  const key = (i) => (pixels[i] >> 3) * 1024 + (pixels[i + 1] >> 3) * 32 + (pixels[i + 2] >> 3)
  let opaque = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x)
      if (pixels[i + 3] < 240) continue
      opaque++
      const id = key(i)
      let bin = bins.get(id)
      if (!bin) {
        bin = { r: 0, g: 0, b: 0, count: 0, border: 0, flat: 0 }
        bins.set(id, bin)
      }
      bin.r += pixels[i]
      bin.g += pixels[i + 1]
      bin.b += pixels[i + 2]
      bin.count++
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) bin.border++
      if (x && y && key(i - 4) === id && key(i - 4 * w) === id) bin.flat++
    }
  }
  const ranked = [...bins.values()].sort((a, b) => b.count - a.count)
  for (const color of ranked) {
    color.r = Math.round(color.r / color.count)
    color.g = Math.round(color.g / color.count)
    color.b = Math.round(color.b / color.count)
  }
  /** @param {Color} c */
  const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => v.toString(16).padStart(2, '0')).join('')
  /** @param {Color} a @param {Color} b */
  const distance = (a, b) => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b))
  /** @param {Color} c */
  const chroma = (c) => Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)
  /** @type {Color[]} */
  const palette = []
  for (const c of ranked) {
    if (palette.every((color) => distance(color, c) > 33)) palette.push(c)
    if (palette.length === 5) break
  }
  const common = { width, height, palette: palette.map(hex) }
  /** @type {string|undefined} */
  let preview
  if (thumbnail) {
    draw(640)
    preview = canvas.toDataURL('image/png').split(',')[1]
  }
  /** @param {string} reason */
  const limited = (reason) => ({ preview, sample: { ...common, limited: reason } })
  if (opaque < w * h * 0.8) return limited('大面积透明，无法确定底色与版式。请在实际背景上截图。')
  if (Math.min(w, h) < 96) return limited('有效分辨率过低，请截取单屏原图。')
  // A card or an illustration may occupy more pixels than the surface around it.
  /** @param {Color} c */
  const score = (c) => c.flat + ((c.border * w * h) / (w + h)) * 0.45
  const paper = ranked.filter((c) => c.flat > opaque * 0.12).sort((a, b) => score(b) - score(a))[0]
  const uniform = ranked.reduce((n, c) => n + c.flat, 0) / opaque
  if (!paper || uniform < 0.42)
    return limited('缺少连续的纯色背景。仅参考取色，图像主体和文字位置需目视确认。')
  const rows = new Uint32Array(h),
    cols = new Uint32Array(w),
    center = new Uint32Array(w)
  const mask = new Uint8Array(w * h)
  let marked = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x)
      if (
        pixels[i + 3] < 240 ||
        Math.max(
          Math.abs(pixels[i] - paper.r),
          Math.abs(pixels[i + 1] - paper.g),
          Math.abs(pixels[i + 2] - paper.b),
        ) < 36
      )
        continue
      mask[y * w + x] = 1
      marked++
      rows[y]++
      cols[x]++
      if (y >= h * 0.15 && y < h * 0.85) center[x]++
    }
  }
  if (marked < opaque * 0.003) return limited('可辨识内容过少，不能据此推断布局或字体。')
  // Projection runs use half-open intervals and tolerate isolated compression noise.
  /** @typedef {{start:number,end:number}} Run */
  /** @param {Uint32Array} values @param {number} min */
  function runs(values, min, bridge = 1) {
    /** @type {Run[]} */
    const spans = []
    for (let i = 0; i < values.length; i++) {
      if (values[i] < min) continue
      const last = spans.at(-1)
      if (last && i - last.end <= bridge) last.end = i + 1
      else spans.push({ start: i, end: i + 1 })
    }
    return spans
  }
  const columns = runs(cols, Math.max(3, h * 0.006)).filter((r) => r.end - r.start >= 3)
  const bands = runs(rows, Math.max(3, w * 0.006)).filter((r) => r.end - r.start >= 3)
  if (!bands.length || !columns.length) return limited('没有稳定的内容边界。请裁去无关背景后重试。')
  /** @param {number} v */
  const px = (v) => Math.round((v * height) / h)
  /** @param {number} v */
  const pct = (v) => Math.round((1000 * v) / w) / 10
  const left = columns[0].start,
    right = columns[columns.length - 1].end
  const insets = {
    top: px(bands[0].start),
    right: Math.round(((w - right) * width) / w),
    bottom: px(h - bands[bands.length - 1].end),
    left: Math.round((left * width) / w),
  }
  /** @param {Run[]} ranges */
  const gaps = (ranges) => ranges.slice(1).map(({ start }, i) => ({ start: ranges[i].end, end: start }))
  /** @param {Run} r */
  const length = (r) => r.end - r.start
  const middle = runs(center, Math.max(2, h * 0.01))
  // Only keep a gutter when both sides carry substantial, vertically overlapping content.
  const gutters = gaps(middle)
    .filter((g) => length(g) >= w * 0.035 && g.start - left > w * 0.12 && right - g.end > w * 0.12)
    .sort((a, b) => length(b) - length(a))
    .slice(0, 3)
  const fullGaps = gaps(columns)
  const cuts = []
  for (const { start, end } of gutters) {
    let shared = 0
    for (let y = Math.floor(h * 0.15); y < h * 0.85; y++) {
      const i = y * w
      if (mask.subarray(i + left, i + start).includes(1) && mask.subarray(i + end, i + right).includes(1))
        shared++
    }
    if (shared < h * 0.08) continue
    // Prefer a shared gutter in headers and body when it exists.
    const full = fullGaps
      .filter((g) => g.start >= start && g.end <= end && length(g) >= w * 0.035)
      .sort((a, b) => length(b) - length(a))[0]
    cuts.push(full ? (full.start + full.end) >> 1 : (start + end) >> 1)
  }
  cuts.sort((a, b) => a - b)

  // A line candidate needs several short strokes separated by background. Solid bars
  // and panels count towards spacing but never count as glyphs.
  const parts = [0, ...cuts, w]
  const heights = [],
    steps = [],
    spaces = []
  /** @type {Map<Color,number>} */
  const inks = new Map()
  const starts = []
  for (let part = 1; part < parts.length; part++) {
    const x0 = parts[part - 1],
      x1 = parts[part]
    const strokes = new Uint32Array(h),
      content = new Uint32Array(h)
    for (let y = 0; y < h; y++) {
      let start = -1
      for (let x = x0; x <= x1; x++) {
        if (x < x1 && mask[y * w + x]) {
          content[y]++
          if (start < 0) start = x
        } else if (start >= 0) {
          if (x - start <= Math.max(4, w * 0.032)) {
            strokes[y]++
            mask.fill(2, y * w + start, y * w + x)
          }
          start = -1
        }
      }
      if (content[y] > (x1 - x0) * 0.7) strokes[y] = 0
    }
    const lines = runs(strokes, 3, 2).filter(
      (r) => length(r) >= 5 && length(r) < Math.min(h * 0.2, w * 0.22, 150),
    )
    for (const [i, line] of lines.entries()) {
      heights.push(px(length(line)))
      const prev = lines[i - 1]
      if (
        prev &&
        Math.abs(length(line) - length(prev)) <= length(line) * 0.25 &&
        line.start - prev.start <= length(line) * 3
      )
        steps.push(px(line.start - prev.start))
      let first = x1
      for (let y = line.start; y < line.end; y++) {
        if (strokes[y] < 3) continue
        for (let x = x0; x < x1; x++) {
          if (mask[y * w + x] !== 2) continue
          first = Math.min(first, x)
          const c = bins.get(key((y * w + x) * 4))
          if (c && distance(c, paper) > 90) inks.set(c, (inks.get(c) ?? 0) + 1)
        }
      }
      if (first < x1) starts.push(first)
    }
    const blocks = runs(content, Math.max(2, (x1 - x0) * 0.008))
    for (const gap of gaps(blocks)) {
      const size = length(gap)
      if (size >= 3 && size < h * 0.3) spaces.push(px(size))
    }
  }
  /** @param {number[]} values @param {number} minimum @param {number} max @param {number} [tolerance] */
  function typical(values, minimum, max, tolerance) {
    /** @type {{center:number,count:number}[]} */
    const groups = []
    for (const value of values.sort((a, b) => a - b)) {
      const last = groups.at(-1)
      if (last && value - last.center <= (tolerance ?? Math.max(1, last.center * 0.15))) {
        last.count++
        last.center += (value - last.center) / last.count
      } else groups.push({ center: value, count: 1 })
    }
    return groups
      .filter((g) => g.count >= minimum)
      .sort((a, b) => b.count - a.count)
      .slice(0, max)
      .map((g) => Math.round(g.center))
      .sort((a, b) => a - b)
  }
  const text = heights.length >= 2
  if (!text && marked > opaque * 0.55)
    return limited('色块覆盖了大部分画面，未发现可靠的文字行。请用单屏界面作为参考。')
  const ink = text
    ? [...inks].sort((a, b) => b[1] * distance(b[0], paper) - a[1] * distance(a[0], paper))[0]?.[0]
    : undefined
  const accent = ranked
    .filter(
      (c) =>
        c !== ink &&
        distance(c, paper) > 56 &&
        chroma(c) > 54 &&
        c.flat > opaque * 0.001 &&
        c.count < opaque * 0.26,
    )
    .sort((a, b) => chroma(b) * Math.sqrt(b.flat) - chroma(a) * Math.sqrt(a.flat))[0]
  const repeated = typical(spaces, 2, 3)
  const lineSteps = typical(steps, 2, 2)
  const glyphs = typical(heights, 1, 4)
  const axes = typical(starts, 3, 3, w * 0.012).map(pct)
  const layout = {
    insetsPx: insets,
    ...(cuts.length && { gutterCentersPct: cuts.map(pct) }),
    ...(axes.length && { textStartsPct: axes }),
    foregroundPct: Math.round((100 * marked) / opaque),
  }
  const typography = text
    ? {
        lineCandidates: heights.length,
        inkHeightsPx: glyphs,
        ...(lineSteps.length && { lineStepsPx: lineSteps }),
      }
    : undefined
  const colors = {
    background: hex(paper),
    ...(ink && { ink: hex(ink) }),
    ...(accent && { accent: hex(accent) }),
  }
  const apply = [
    cuts.length
      ? '按留白轴试排分区。窄屏先排主任务，再放辅助内容。'
      : '先对齐主要内容的左右边界，核对分组和阅读顺序。',
    ...(repeated.length ? ['用重复空隙的相对大小区分组内和组间距离，优先映射项目已有间距。'] : []),
    !text
      ? '没有足够的文字行证据，保留项目字体并目视核对。'
      : glyphs[glyphs.length - 1] >= glyphs[0] * 1.7
        ? '字形大小差异明显。试用现有标题和正文字阶拉开主次，核实大字是否为关键数值。'
        : '字形高度接近，先试字重与段距区分主次。',
  ]
  return {
    preview,
    sample: {
      ...common,
      colors,
      layout,
      ...(repeated.length && { repeatedGapsPx: repeated }),
      ...(typography && { typography }),
      apply,
    },
  }
}

if (typeof module !== 'undefined') module.exports = measureReference
