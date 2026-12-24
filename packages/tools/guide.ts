import { readFileSync } from 'node:fs'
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
function study(profile?: Profile) {
  const url = new URL('../../skills/meldiko/atlas/index.html', import.meta.url)
  if (!profile) return { url: url.href, hint: '请指定产品场景，或打开参考页浏览。' }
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
      return { item, score: (item.weight ?? 1) * hits.reduce((s, k) => s + Math.min(5, k.length), 0) }
    })
    .filter((m) => m.score)
    .sort((a, b) => b.score - a.score)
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

// Independent of the design directory: an agent can plan before project_init.
export function designGuide(
  query: string,
  mode?: Mode,
  limit = 3,
  examples = false,
  directions?: number,
  preferences?: Record<string, string>,
  style = false,
) {
  const profiles = rank(data<Profile[]>('profiles'), query)
  const explicit = style ? data<Profile[]>('profiles').find((p) => p.id === query.toLowerCase()) : undefined
  const profile = mode ? [explicit, ...profiles].find((p) => p?.mode === mode) : (explicit ?? profiles[0])
  const purpose = mode ?? profile?.mode
  const rules = rank(data<Rule[]>('rules'), query).slice(0, Math.min(5, limit))
  return {
    ok: true,
    ...(style && { style: study(profile) }),
    ...(purpose && { mode: purpose, direction: modes[purpose] }),
    ...(directions &&
      (purpose
        ? { directions: optionsFor(purpose, directions, preferences) }
        : { hint: '请用 mode 指定页面任务以比较方案。' })),
    ...(profile && {
      profile: {
        id: profile.id,
        name: profile.name,
        layout: profile.layout,
        tone: profile.tone,
        avoid: profile.avoid,
      },
    }),
    ...(examples &&
      profile && {
        example: data<Record<string, { good: string; poor: string; check: string }>>('examples')[profile.id],
      }),
    rules: rules.map(({ id, advice }) => ({ id, advice })),
    ...(!directions &&
      !profile &&
      !rules.length &&
      !purpose && { hint: '未命中。用产品、页面任务和约束重试，或指定 mode。' }),
  }
}
