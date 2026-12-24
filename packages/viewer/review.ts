import type { Hit } from './audit.ts'

export type ReviewChecks = { text?: string[]; images?: number }

// Executed by Playwright inside the board. Keep form values and page copy local.
export function measureDesign(
  body: HTMLElement,
  { action, checks }: { action: string | null; checks?: ReviewChecks },
) {
  const visible = (el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    return (
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      r.width > 0 &&
      r.height > 0 &&
      !el.closest('[inert],[aria-hidden=true]')
    )
  }
  const hits: Hit[] = []
  function flag(el: HTMLElement, rule: string, message: string) {
    const ref = el.closest('[data-meldiko-ref]')?.getAttribute('data-meldiko-ref')
    hits.push({ rule, message, ...(ref != null && { index: Number(ref) }) })
  }
  const modal = Array.from(body.querySelectorAll<HTMLElement>(':modal,[aria-modal=true]')).find(visible)
  const root = modal ?? body
  if (checks?.text) {
    const text = root.innerText.replace(/\s+/g, '')
    for (const phrase of checks.text) {
      if (!text.includes(phrase.replace(/\s+/g, '')))
        flag(root, 'required-text', '缺少任务要求的可见文字「' + phrase + '」')
    }
  }
  if (checks?.images) {
    const sources = new Set(
      Array.from(root.querySelectorAll<HTMLImageElement>('img[alt]'))
        .filter((el) => visible(el) && el.alt.trim() && el.naturalWidth > 0)
        .map((el) => el.currentSrc),
    )
    if (sources.size < checks.images)
      flag(root, 'required-images', '独立且已加载的带说明图片少于 ' + checks.images + ' 张')
  }
  const controls = Array.from(
    root.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[data-action],[role=button]'),
  ).filter(visible)
  const headings = Array.from(root.querySelectorAll<HTMLElement>('h1,h2,h3,[role=heading]')).filter(visible)
  const onScreen = (e: HTMLElement) => {
    const r = e.getBoundingClientRect()
    return r.top < innerHeight && r.left < innerWidth && r.right > 0 && r.bottom > 0
  }
  const candidates = action
    ? controls.filter((el) => el.dataset.action === action)
    : Array.from(root.querySelectorAll<HTMLElement>('[data-meldiko-primary]')).filter(visible)
  if (action && !candidates.length)
    flag(root, 'primary-missing', '当前状态看不到指定操作 ' + action + '，核对动作绑定与显示条件')
  if (candidates.length > 1) flag(candidates[1], 'primary-many', '同一状态有多个主操作标记，请确认优先级')
  const primary = candidates[0]
  let focus
  if (primary) {
    const r = primary.getBoundingClientRect()
    const overflow = Math.ceil(Math.max(0, r.bottom - innerHeight, r.right - innerWidth, -r.top, -r.left))
    focus = {
      action: action ?? primary.dataset.action,
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      overflow,
    }
    if (overflow)
      flag(
        primary,
        'primary-fold',
        '主操作超出首屏约 ' + overflow + 'px，优先收起装饰和次要说明，保留操作尺寸',
      )
    if (primary.matches(':disabled,[aria-disabled=true]'))
      flag(primary, 'primary-disabled', '主操作未启用，确认页面能说明启用条件')
  }
  for (const el of controls) {
    if (!onScreen(el) || el.matches(':disabled,[aria-disabled=true]')) continue
    const r = el.getBoundingClientRect()
    if (el.matches('button,[role=button],[data-action]') && Math.min(r.width, r.height) < 24)
      flag(el, 'target-size', '操作区域小于 24px，检查相邻触控间距或扩大热区')
    if (
      el.matches('button,[role=button],a[href]') &&
      !(el.innerText ?? el.textContent ?? '').trim() &&
      !el.getAttribute('aria-label')?.trim() &&
      !el.getAttribute('aria-labelledby') &&
      !el.getAttribute('title')?.trim() &&
      !el.querySelector('img[alt]:not([alt=""]),svg title')
    )
      flag(el, 'action-label', '图标操作缺少可辨识名称，请补可见文字或无障碍名称')
  }
  return {
    hits,
    metrics: {
      headingsInView: headings.filter(onScreen).length,
      controlsInView: controls.filter(onScreen).length,
      controls: controls.length,
      ...(focus && { primary: focus }),
    },
  }
}
