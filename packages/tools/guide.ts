import { readFileSync } from 'node:fs'
import type { guideContext } from '@meldiko/core'
import { createRequire } from 'node:module'

const modes = {
  operate: '操作页先确认当前对象、状态和下一步。核对最短完成路径与失败后如何恢复。',
  read: '阅读页优先安排正文、章节和上下文，检查长标题与连续阅读节奏。',
  experience: '作品展示由主体和素材决定构图。验证缩小时的主体辨识度与放大后的细节。',
  persuade: '介绍页先说明具体价值和依据，给一条明确的行动路径。',
}
export const modeKeys = ['operate', 'read', 'experience', 'persuade'] as const
type Mode = (typeof modeKeys)[number]
type Study = {
  title: string
  category: string
  transfer?: string
  avoid?: string
  compare: string
  mistake: string
  focus: string
  composition: string
  mobile: string
  material: string
  palette: Record<'paper' | 'ink' | 'muted' | 'accent' | 'onAccent', string>
  type: {
    title: string
    body: string
    sizes: [number, number, number]
    leading: number
    mobileTitle?: number
  }
}
const require = createRequire(import.meta.url)
function study(query: string, profile?: Profile, mobile = false) {
  const url = new URL('../../skills/meldiko/atlas/index.html', import.meta.url)
  const looks: (Study & { id: string; keys: string })[] = require('../../skills/meldiko/atlas/looks.cjs')
  const look = rank(looks, query)[0]
  if (mobile) url.searchParams.set('view', 'mobile')
  if (look) {
    const { keys, ...item } = look
    url.hash = item.id
    return { url: url.href, ...item }
  }
  if (!profile) return { url: url.href, hint: '请指定产品场景或视觉风格，或打开参考页浏览。' }
  const catalog: Record<string, Study> = require('../../skills/meldiko/atlas/studies.cjs')
  url.hash = profile.id
  return { id: profile.id, url: url.href, ...catalog[profile.id] }
}
type Profile = {
  id: string
  name: string
  keys: string
  mode: Mode
  layout: string
  tone: string
  avoid: string
}
type Rule = { id: string; keys: string; advice: string; weight?: number }
const cache = new Map<string, unknown>()
function data<T>(name: string) {
  if (!cache.has(name))
    cache.set(
      name,
      JSON.parse(
        readFileSync(new URL('../../skills/meldiko/knowledge/' + name + '.json', import.meta.url), 'utf8'),
      ),
    )
  return cache.get(name) as T
}

function rank<T extends { keys: string; weight?: number }>(items: T[], query: string) {
  const normalized = query.normalize('NFKC').toLowerCase().replace(/[-_]/g, ' ')
  const words = ' ' + normalized.replace(/[^a-z0-9]+/g, ' ') + ' '
  return items
    .map((item) => {
      const hits = item.keys
        .split('|')
        .filter((k) => (/^[a-z]/.test(k) ? words.includes(' ' + k + ' ') : normalized.includes(k)))
      return {
        item,
        matches: hits.length,
        score: (item.weight ?? 1) * hits.reduce((s, k) => s + Math.min(5, k.length), 0),
      }
    })
    .filter((m) => m.score)
    .sort((a, b) => b.score - a.score || b.matches - a.matches)
    .map((m) => m.item)
}

function optionsFor(mode: Mode, count: number, preferences?: Record<string, string>) {
  type Direction = { id: string; layout: string; tradeoff: string; mobile: string }
  const choices = data<Record<Mode, Direction[]>>('directions')[mode]
  const preferred = preferences?.[mode + '-direction']
  return choices
    .map((c) => ({ ...c, ...(c.id === preferred && { preferred: true }) }))
    .sort((a, b) => Number(!!b.preferred) - Number(!!a.preferred))
    .slice(0, count)
}

type GuideContext = ReturnType<typeof guideContext>
type Composition = { order: string; detail: string; narrow: string }
type Example = { good: string; poor: string; check: string }

function briefFor(profile: Profile, rules: Rule[], context?: GuideContext) {
  const idea = data<Record<string, Composition>>('compositions')[profile.id]
  const check = data<Record<string, Example>>('examples')[profile.id].check
  const retry = context?.states?.find((state) => state.retry)
  if (rules.some((r) => r.id === 'recovery') && profile.mode === 'operate') {
    return {
      ...idea,
      order: '未完成的操作 → 已保留的内容 → 恢复入口 → 结果确认',
      narrow: '优先显示失败原因和可用下一步，保持原有输入可核对。',
      check: retry
        ? '切到 ' + retry.id + '，用 ' + retry.retry + ' 重试，核对输入、结果和重复提交。'
        : '用户能否判断操作是否完成，恢复后原来的选择是否保留？',
    }
  }
  if (rules.some((r) => r.id === 'empty') && profile.mode === 'operate')
    return {
      ...idea,
      order: '当前范围 → 空白原因 → 一个能改变结果的动作',
      check: '区分首次使用、没有匹配和无权限。撤回条件后能否回到原来的位置？',
    }
  return { ...idea, check }
}

function compactStudy(
  sample: Study & { id: string; url: string },
  mobile: boolean,
  context?: GuideContext,
  reference?: string,
) {
  const tokens = Object.entries(context?.tokens ?? {})
  const hasColor = tokens.some(
    ([key, value]) =>
      /color|accent|brand|primary|paper|ink/i.test(key) ||
      /^(?:#|(?:rgb|hsl|color|oklch|hwb|lab|lch)\w*\()/i.test(value),
  )
  const hasSize = tokens.some(
    ([key, value]) => /text|type|font|size/i.test(key) && /(?:px|rem|em)\b/i.test(value),
  )
  const { sizes, mobileTitle } = sample.type
  return {
    id: sample.id,
    url: sample.url,
    compare: sample.compare,
    ...(sample.transfer && { transfer: sample.transfer, avoid: sample.avoid }),
    ...(!reference && !hasColor && { palette: sample.palette }),
    ...(!reference &&
      !hasSize && { sizes: mobile && mobileTitle ? [mobileTitle, ...sizes.slice(1)] : sizes }),
  }
}

// Compact planning replaces catalog prose with a task and concrete project evidence.
export function designGuide(
  query: string,
  {
    mode,
    limit = 3,
    examples,
    directions,
    style,
    compact,
    reference,
  }: {
    mode?: Mode
    limit?: number
    examples?: boolean
    directions?: number
    style?: boolean
    compact?: boolean
    reference?: string
  },
  preferences?: Record<string, string>,
  context?: GuideContext,
) {
  const catalog = data<Profile[]>('profiles')
  const profiles = rank(catalog, query)
  const explicit = catalog.find((p) => p.id === query.toLowerCase())
  const profile = mode ? [explicit, ...profiles].find((p) => p?.mode === mode) : (explicit ?? profiles[0])
  const purpose = mode ?? profile?.mode
  const matched = rank(data<Rule[]>('rules'), query)
  const rules = matched.slice(0, Math.min(5, limit))
  const mobile =
    /手机|移动端|窄屏|\bmobile\b/i.test(query) ||
    (!/桌面|宽屏|\bdesktop\b/i.test(query) && !!context && context.viewport.width <= 540)
  const sample = style && study(query, profile, mobile)
  const brief = compact && profile && briefFor(profile, matched, context)
  return {
    ok: true,
    ...(sample && {
      style: compact && 'id' in sample ? compactStudy(sample, mobile, context, reference) : sample,
    }),
    ...(context && { reuse: context }),
    ...(brief && { brief }),
    ...(purpose && { mode: purpose, ...(!brief && { direction: modes[purpose] }) }),
    ...(directions &&
      (purpose
        ? { directions: optionsFor(purpose, directions, preferences) }
        : { hint: '请用 mode 指定页面任务以比较方案。' })),
    ...(profile && {
      profile: {
        id: profile.id,
        name: profile.name,
        ...(!brief && { layout: profile.layout, tone: profile.tone, avoid: profile.avoid }),
      },
    }),
    ...(examples &&
      profile && {
        example: data<Record<string, Example>>('examples')[profile.id],
      }),
    rules: rules.map(({ id, advice }) => ({ id, advice })),
    ...(!directions &&
      !profile &&
      !(sample && 'id' in sample) &&
      !rules.length &&
      !purpose && { hint: '未命中。用产品、页面任务和约束重试，或指定 mode。' }),
  }
}
