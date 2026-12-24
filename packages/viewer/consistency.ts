import type { ElementRef, Finding } from '@meldiko/core'

const fields = {
  color: '文字色',
  'background-color': '底色',
  'font-family': '字体',
  'font-size': '字号',
  'font-weight': '字重',
  'line-height': '行高',
  'letter-spacing': '字距',
  'border-radius': '圆角',
  padding: '内边距',
  gap: '间距',
  'border-width': '边框宽度',
}
export const properties = Object.keys(fields)
const labels = Object.values(fields)

export type StyleSample = { index: number; group: string; values: string[]; named?: boolean }

// Executed inside the board. Keep only computed CSS and source indices, never labels or field values.
export function sampleStyles(body: HTMLElement, input: { components: number[]; properties: string[] }) {
  const samples: StyleSample[] = []
  const components = new Set(input.components)
  for (const el of body.querySelectorAll<HTMLElement>('[data-meldiko-ref]')) {
    if (!(el instanceof HTMLElement)) continue
    const index = Number(el.dataset.meldikoRef)
    const shared = components.has(index)
    const key = el.dataset.meldikoStyle
    const primary = el.hasAttribute('data-meldiko-primary')
    const heading = el.matches('h1')
    if (!shared && !key && !primary && !heading && !el.matches('button,input,select,textarea,[role=button]'))
      continue
    if (
      el.closest('[hidden],[inert],[aria-hidden=true],:disabled,[aria-disabled=true]') ||
      !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
      continue
    let skip = false
    for (
      let node = el.closest('[data-meldiko-ignore]');
      node;
      node = node.parentElement?.closest('[data-meldiko-ignore]') ?? null
    ) {
      if (/(^|[\s,])(cross-page|all)([\s,]|$)/.test(node.getAttribute('data-meldiko-ignore')!)) skip = true
    }
    if (skip) continue
    // Distinguish e.g. compact and danger buttons, checked tabs and alternate color themes.
    const classes = [...el.classList].sort().join('.')
    if (!key && !shared && !primary && !heading && !classes && !el.id) continue
    const role = key
      ? ['named', key]
      : [
          shared ? 'shared' : primary ? 'primary' : el.localName,
          classes || (shared || primary ? '' : el.id),
          el.getAttribute('type'),
          // A header title and an album title, or a text row and a cover row, can share a tag/class.
          !shared &&
          !primary &&
          heading &&
          !classes &&
          !el.id &&
          el.parentElement &&
          !el.parentElement.hasAttribute('data-page')
            ? [el.parentElement.localName, ...[...el.parentElement.classList].sort()]
            : null,
          !shared && !primary ? [...el.children].map((child) => child.localName) : null,
        ]
    const state = [
      'aria-current',
      'aria-selected',
      'aria-pressed',
      'aria-checked',
      'data-variant',
      'data-size',
      'data-state',
      'data-theme',
    ].map((a) => el.closest('[' + a + ']')?.getAttribute(a))
    const style = getComputedStyle(el)
    const group = JSON.stringify([role, state, el.matches(':checked'), style.colorScheme])
    if (group.length > 512) continue
    const values = input.properties.map((prop) => style.getPropertyValue(prop).slice(0, 120))
    samples.push({ index, group, values, ...(key && { named: true }) })
  }
  return samples
}

export function validSamples(input: StyleSample[] | undefined, count: number) {
  return (
    Array.isArray(input) &&
    input.length <= count &&
    input.every(
      (s) =>
        s &&
        Number.isSafeInteger(s.index) &&
        s.index >= 0 &&
        s.index < count &&
        typeof s.group === 'string' &&
        /^[0-9a-f]{24}$/.test(s.group) &&
        (s.named === undefined || s.named === true) &&
        Array.isArray(s.values) &&
        s.values.length === properties.length &&
        s.values.every((v) => typeof v === 'string' && v.length <= 120),
    )
  )
}

type Member = { page: string; ref: ElementRef; values: string[]; signature: string }

export class StyleComparison {
  private groups = new Map<string, Map<string, Member | null>>()

  add(page: string, viewport: { width: number; height: number }, refs: ElementRef[], samples: StyleSample[]) {
    for (const sample of samples) {
      const ref = refs[sample.index]
      if (!ref) continue
      const key = JSON.stringify([
        viewport.width,
        viewport.height,
        sample.group,
        !sample.named && ref.component,
        !sample.named && ref.component && ref.selector,
      ])
      if (!this.groups.has(key)) this.groups.set(key, new Map())
      const group = this.groups.get(key)!
      const member = group.get(page)
      const signature = JSON.stringify(sample.values)
      if (member === undefined) group.set(page, { page, ref, values: sample.values, signature })
      // A repeated row gets one vote. Mixed instances on the same page are ambiguous.
      else if (member && member.signature !== signature) group.set(page, null)
    }
  }

  compare() {
    let comparedStyles = 0
    const issues: Finding[] = []
    for (const group of this.groups.values()) {
      let pages = 0
      const variants = new Map<string, Member[]>()
      for (const member of group.values()) {
        if (!member) continue
        pages++
        if (!variants.has(member.signature)) variants.set(member.signature, [])
        variants.get(member.signature)!.push(member)
      }
      if (pages > 1) comparedStyles++
      if (variants.size < 2) continue
      // Use a real page with the most common combination. A tie follows manifest order.
      const [common, ...others] = [...variants.values()].sort((a, b) => b.length - a.length)
      const peer = common[0]
      for (const members of others) {
        const changes = labels.flatMap((label, i) => {
          const value = members[0].values[i]
          return value === peer.values[i] ? [] : [label + ' ' + value + ' / ' + peer.values[i]]
        })
        const message =
          '与 ' +
          peer.page +
          ' 对照（当前 / 参照）' +
          changes.slice(0, 4).join('，') +
          (changes.length > 4 ? ' 等 ' + changes.length + ' 项' : '')
        for (const { page, ref } of members) {
          issues.push({
            rule: 'cross-page',
            page,
            peer: peer.page,
            selector: ref.selector,
            ...(ref.component && { component: ref.component, instance: ref.instance }),
            message,
          })
        }
      }
    }
    return { issues, comparedStyles }
  }
}
