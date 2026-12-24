import type { ElementRef, Finding } from '@meldiko/core'

export type Hit = Pick<Finding, 'rule' | 'message' | 'clip'> & { index?: number }

export function validHit(item: Hit) {
  if (
    typeof item?.rule !== 'string' ||
    typeof item.message !== 'string' ||
    (item.index !== undefined && !Number.isSafeInteger(item.index))
  )
    return false
  if (item.clip === undefined) return true
  if (!item.clip) return false
  const { x, y, width, height } = item.clip
  return [x, y, width, height].every(Number.isSafeInteger) && x >= 0 && y >= 0 && width > 0 && height > 0
}

// Runs inside the offline, sandboxed board. No executing clicks or reading field values.
// Return only short diagnostics and source indices, never page text or embedded URLs.
export function inspectLayout(body: HTMLElement) {
  const hits: Hit[] = []
  const ignore = new WeakMap<Element, string[]>()
  function report(el: Element, rule: string, message: string) {
    for (
      let node = el.closest('[data-meldiko-ignore]');
      node;
      node = node.parentElement?.closest('[data-meldiko-ignore]') ?? null
    ) {
      if (!ignore.has(node)) ignore.set(node, node.getAttribute('data-meldiko-ignore')!.split(/[\s,]+/))
      const skip = ignore.get(node)!
      if (skip.includes(rule) || skip.includes('all')) return
    }
    const index = el.closest('[data-meldiko-ref]')?.getAttribute('data-meldiko-ref')
    const hit: Hit = { rule, message, ...(index != null ? { index: Number(index) } : {}) }
    // Include a little surrounding context. Keep coordinates in CSS pixels.
    const rect = el.getBoundingClientRect()
    const x = Math.max(0, Math.floor(rect.left) - 24),
      y = Math.max(0, Math.floor(rect.top) - 24)
    const width = Math.min(innerWidth, Math.ceil(rect.right) + 24) - x
    const height = Math.min(innerHeight, Math.ceil(rect.bottom) + 24) - y
    if (width > 0 && height > 0 && width * height < innerWidth * innerHeight && rect.width && rect.height)
      hit.clip = { x, y, width, height }
    hits.push(hit)
  }
  const viewport = document.documentElement
  const overflow = viewport.scrollWidth - viewport.clientWidth
  if (overflow > 2) report(body, 'overflow', '页面横向溢出 ' + overflow + 'px')
  for (const face of document.fonts)
    if (face.status === 'error') report(body, 'font', '字体加载失败 ' + face.family.slice(0, 64))

  function luminance(color: string) {
    const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(color)
    if (!rgb) return
    const [r, g, b] = rgb.slice(1).map((v) => {
      const n = Number(v) / 255
      return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4
    })
    return r * 0.2126 + g * 0.7152 + b * 0.0722
  }
  function contrast(el: HTMLElement, style: CSSStyleDeclaration, x: number, y: number) {
    const fg = luminance(style.color)
    if (fg === undefined || style.textShadow !== 'none') return
    let bg, backing
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      const s = getComputedStyle(node)
      if (s.opacity !== '1' || s.mixBlendMode !== 'normal' || s.filter !== 'none') return
      if (bg !== undefined) continue
      if (s.backgroundImage !== 'none') return
      if (s.backgroundColor === 'rgba(0, 0, 0, 0)') continue
      bg = luminance(s.backgroundColor)
      backing = node
      if (bg === undefined) return
    }
    bg ??= 1
    const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)
    const large = parseFloat(style.fontSize) >= (Number(style.fontWeight) >= 700 ? 18.67 : 24)
    const min = large ? 3 : 4.5
    if (ratio >= min) return
    // An absolutely positioned sibling may paint the background instead.
    for (const layer of document.elementsFromPoint(x, y)) {
      if (layer === backing) break
      if (layer.contains(el) || el.contains(layer)) continue
      const s = getComputedStyle(layer)
      if (
        s.backgroundImage !== 'none' ||
        s.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
        layer.matches('img,video,canvas,svg,svg *')
      )
        return
    }
    report(el, 'contrast', '文字对比度约 ' + ratio.toFixed(2) + '，建议至少 ' + min)
  }

  // A scrollable list can legitimately continue under a floating bar. Only
  // suppress a hit if there is enough travel left to reveal this whole item.
  function canReveal(el: HTMLElement, hit: Element, rect: DOMRect) {
    if (getComputedStyle(el).position === 'fixed') return false
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      const style = getComputedStyle(parent)
      if (parent.contains(hit) && !['fixed', 'sticky'].includes(getComputedStyle(hit).position)) continue
      const scroller = parent === document.scrollingElement
      if (/auto|scroll/.test(style.overflowY) || (scroller && style.overflowY === 'visible')) {
        const travel = parent.scrollHeight - parent.clientHeight - parent.scrollTop
        if (travel > 0 && rect.bottom - travel <= hit.getBoundingClientRect().top) return true
      }
      if (/auto|scroll/.test(style.overflowX) && parent.scrollWidth > parent.clientWidth) return true
    }
    return false
  }
  // An open menu deliberately intercepts background clicks. Test controls
  // inside the same menu normally, and keep ordinary fixed bars in the audit.
  function floatingLayer(hit: Element, el: HTMLElement) {
    for (let node: Element | null = hit; node && !node.contains(el); node = node.parentElement) {
      if (node.matches('dialog[open],[popover]:popover-open,[role=menu],[role=listbox],[role=dialog]'))
        return true
      if (
        /(^|[\s_-])(popover|popup|menu|dropdown|dialog|modal|drawer|sheet)([\s_-]|$)/i.test(
          node.getAttribute('class') ?? '',
        ) &&
        /absolute|fixed/.test(getComputedStyle(node).position) &&
        node.querySelector(controls)
      )
        return true
    }
    return false
  }
  const modal = [...body.querySelectorAll(':modal,[aria-modal="true"]')].find((el) => el.checkVisibility())
  const controls = 'button,a[href],input,select,textarea,[role=button],[data-action]'
  for (const el of body.querySelectorAll<HTMLElement>('*')) {
    if (!(el instanceof HTMLElement) || el.closest('[aria-hidden="true"],[inert]')) continue
    if (el instanceof HTMLImageElement && el.complete && el.src && !el.naturalWidth)
      report(el, 'image', '图片解码失败')
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
    const rect = el.getBoundingClientRect()
    if (rect.width < 1 || rect.height < 1) continue
    const style = getComputedStyle(el)
    const control = el.matches(controls) && !el.matches(':disabled,[aria-disabled=true]')
    const dialog = el.matches('dialog[open],[role=dialog],[aria-modal=true]')
    if (
      (dialog || (control && style.position === 'fixed')) &&
      (rect.x < -2 || rect.y < -2 || rect.right > innerWidth + 2 || rect.bottom > innerHeight + 2)
    )
      report(el, 'bounds', '弹层或固定控件超出画板')
    if (control && !dialog && style.position !== 'fixed') {
      let scrollX = false,
        scrollY = false
      for (let parent = el.parentElement; parent; parent = parent.parentElement) {
        const s = getComputedStyle(parent)
        scrollX ||= /auto|scroll/.test(s.overflowX) && parent.scrollWidth > parent.clientWidth
        scrollY ||= /auto|scroll/.test(s.overflowY) && parent.scrollHeight > parent.clientHeight
        if (scrollX && scrollY) break
        if (!/hidden|clip/.test(s.overflow)) continue
        const box = parent.getBoundingClientRect()
        if (
          (!scrollX &&
            /hidden|clip/.test(s.overflowX) &&
            (rect.left >= box.right || rect.right <= box.left)) ||
          (!scrollY && /hidden|clip/.test(s.overflowY) && (rect.top >= box.bottom || rect.bottom <= box.top))
        ) {
          report(el, 'bounds', '控件落在容器裁切范围外')
          break
        }
      }
    }
    if (
      el instanceof HTMLImageElement &&
      el.naturalWidth &&
      el.naturalHeight &&
      style.objectFit === 'fill' &&
      !el.src.startsWith('data:image/svg') &&
      el.clientWidth &&
      el.clientHeight
    ) {
      const factor = el.clientWidth / el.clientHeight / (el.naturalWidth / el.naturalHeight)
      if (factor < 0.92 || factor > 1.08) report(el, 'image-ratio', '图片显示比例与原图相差超过 8%')
    }
    if (el.matches('a[href="#"]') && !el.closest('[data-action]') && !el.onclick)
      report(el, 'link', '占位链接待检查或绑定')
    const text = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent?.trim())
    if (text && style.textOverflow !== 'ellipsis' && style.webkitLineClamp === 'none' && el.clientWidth) {
      const dx = /hidden|clip/.test(style.overflowX) ? el.scrollWidth - el.clientWidth : 0
      const dy = /hidden|clip/.test(style.overflowY) ? el.scrollHeight - el.clientHeight : 0
      if (Math.max(dx, dy) > 2) report(el, 'clipped', '文字可能被裁切 ' + Math.max(dx, dy) + 'px')
    }
    // Only sample visible controls. A carousel item outside its scroll window
    // or an intentionally covered control behind a modal isn't an obstruction.
    if ((!text && !control) || (modal && !modal.contains(el))) continue
    const x = rect.left + rect.width / 2,
      y = rect.top + rect.height / 2
    if (x < 0 || x >= innerWidth || y < 0 || y >= innerHeight) continue
    const hit = document.elementFromPoint(x, y)
    if (hit && !el.contains(hit) && !hit.contains(el) && style.pointerEvents !== 'none') {
      const label = el.closest('label')
      if (label?.control === hit || floatingLayer(hit, el) || canReveal(el, hit, rect)) continue
      if (!control && !hit.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
      if (control) report(el, 'blocked', '控件中心被其他元素遮挡')
      else if (
        text &&
        !el.closest(controls) &&
        (hit.matches(controls) || hit.textContent?.trim()) &&
        style.display !== 'inline' &&
        el.childElementCount === 0
      )
        report(el, 'overlap', '文字中心被其他内容覆盖')
      continue
    }
    if (control && style.pointerEvents === 'none') report(el, 'blocked', '控件不接受点击')
    if (text && !el.matches(':disabled,[aria-disabled=true]')) contrast(el, style, x, y)
  }
  return hits
}

export function locateFindings(page: string, refs: ElementRef[], hits: Hit[]): Finding[] {
  return hits.map(({ rule, message, index, clip }) => {
    const ref = index !== undefined && Number.isInteger(index) ? refs[index] : undefined
    return {
      page,
      rule,
      message,
      ...(clip && { clip }),
      ...(ref && { selector: ref.selector }),
      ...(ref?.component && { component: ref.component, instance: ref.instance }),
    }
  })
}

// Both images are PNGs, decoded by the isolated Playwright host. No page script
// can access a reference screenshot. Return a box, not the user's pixels.
export async function comparePixels({ before, after }: { before: string; after: string }) {
  async function pixels(data: string) {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = innerWidth
    canvas.height = innerHeight
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, innerWidth, innerHeight)
    ctx.drawImage(image, 0, 0)
    return ctx.getImageData(0, 0, innerWidth, innerHeight).data
  }
  const [a, b] = await Promise.all([pixels(before), pixels(after)])
  let changed = 0,
    left = innerWidth,
    top = innerHeight,
    right = -1,
    bottom = -1
  for (let i = 0; i < a.length; i += 4) {
    if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) <= 16)
      continue
    const x = (i / 4) % innerWidth,
      y = Math.floor(i / 4 / innerWidth)
    changed++
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x)
    bottom = Math.max(bottom, y)
  }
  return {
    changed,
    percent: Number(((changed * 100) / (innerWidth * innerHeight)).toFixed(3)),
    ...(changed && { bounds: { x: left, y: top, width: right - left + 1, height: bottom - top + 1 } }),
  }
}

export function auditSummary(
  visual: Finding[] | undefined,
  consistency: Finding[],
  checked: number,
  skipped: number,
  offset = 0,
  limit = 5,
) {
  // Surface a variety of actionable problems before repeated examples on large projects.
  const first = new Map<string, Finding>()
  const rest: Finding[] = []
  for (const issue of [...(visual ?? []), ...consistency]) {
    if (first.has(issue.rule)) rest.push(issue)
    else first.set(issue.rule, issue)
  }
  const all = [...first.values(), ...rest]
  return {
    ...(visual && { checked, skipped, visual: visual.length }),
    consistency: consistency.length,
    ...(visual && { crossPage: consistency.filter((i) => i.rule === 'cross-page').length }),
    total: all.length,
    issues: all.slice(offset, offset + limit),
    ...(all.length > offset + limit && { next: offset + limit }),
  }
}
