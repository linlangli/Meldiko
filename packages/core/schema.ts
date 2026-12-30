import { z } from 'zod'

export const id = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, '需要小写字母、数字或连字符')
const name = z.string().trim().min(1)
const size = z.number().int().positive()
const group = z.object({ id, name, pages: z.array(id).nonempty() })
const section = z.object({ id, name, groups: z.array(group).nonempty() })
export const viewport = z.object({ width: size.max(8192), height: size.max(8192) })
const page = z.object({
  viewport: viewport.optional(),
  layoutGroup: id.optional(),
  id,
  name,
  kind: z.enum(['image', 'html']),
  src: name,
  number: size.optional(),
  note: z.string().optional(),
  cover: name.optional(),
  scroll: z.object({ top: size, content: size, bottom: size }).optional(),
  details: z.record(id, z.object({ name, src: name.optional() })).optional(),
  replay: name.optional(),
  motion: id.optional(),
  download: name.optional(),
  variants: z.record(id, name).optional(),
})

export const manifest = z.object({
  schemaVersion: z.literal(1, { errorMap: () => ({ message: '只支持 schemaVersion 1' }) }),
  id,
  name,
  viewport,
  tokens: name.optional(),
  icon: name.optional(),
  flows: name.optional(),
  motions: name.optional(),
  sections: z.array(section).nonempty(),
  pages: z.array(page).nonempty(),
})

const action = z.object({
  action: z.enum(['go', 'back']),
  target: id,
  label: name.optional(),
  detail: id.optional(),
})
const hotspot = action.extend({
  // Some MCP clients drop an entire tool when JSON Schema items is a tuple array.
  rect: z
    .array(z.number().nonnegative())
    .length(4)
    .refine(
      (rect): rect is [number, number, number, number] => rect[2] > 0 && rect[3] > 0,
      '热点宽高必须大于 0',
    )
    .describe('[x, y, width, height]，宽高必须大于 0'),
  region: z.enum(['top', 'content', 'bottom']).optional(),
})
export const flow = z.object({
  related: z.array(id).default([]),
  states: z.array(z.object({ id, name, retry: id.optional() }).strict()).optional(),
  reads: z.array(id).optional(),
  triggers: z
    .array(
      action.extend({
        element: id,
        action: z.enum(['go', 'back', 'state']),
        state: id.optional(),
        save: z.array(id).optional(),
      }),
    )
    .default([]),
  hotspots: z.array(hotspot).default([]),
})
export const flowMap = z.record(id, flow)
const motion = z.object({
  id,
  name,
  src: name,
  cat: name,
  desc: z.string().optional(),
  cover: z.number().int().nonnegative(),
  loop: z.boolean(),
})
export const catalog = z.object({ featured: z.array(id).default([]), items: z.array(motion) })
export const animation = z
  .object({
    fr: z.number().positive(),
    ip: z.number().default(0),
    op: z.number().positive(),
    w: size,
    h: size,
    layers: z.array(z.unknown()),
    assets: z.array(z.object({ p: z.string().optional() }).passthrough()).optional(),
  })
  .passthrough()

export type Project = z.infer<typeof manifest>
export type Page = Project['pages'][number]
export type Flow = z.infer<typeof flow>
export type Motion = z.infer<typeof motion>
export type Animation = z.infer<typeof animation>
