#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { join } from 'node:path'
import { failure, importCommand, operations, projectRoot } from '@meldiko/tools'

const help = `Meldiko · HTML 设计稿
  meldiko import [目录] --id 画板ID --from 页面.html [--root 站点根目录] [--name 页面名称] [--width 宽 --height 高]
  meldiko init [目录] [--id 项目ID] [--name 名称] [--width 390 --height 844] [--page home --page-name 首页]
  meldiko inspect [目录] [--compact] [--query 名称] [--page ID | --component ID | --theme] [--selector 选择器]
  meldiko inspect [目录] [--page ID] [--text 文案] [--role 角色] [--target 目标画板] [--limit 数量] [--offset 偏移]
  meldiko shared [目录] --component ID --create 片段.html | --component ID --patches JSON [--revision 版本] | --theme JSON
  meldiko page add [目录] --id 画板ID [--name 名称] [--html 页面.html | --clone 源ID] [--flow 交互.json]
  meldiko page update [目录] --id 画板ID [--name 名称] [--note 说明] [--html 页面.html | --patches JSON [--revision 版本]] [--flow 交互.json]
  meldiko validate [目录]
  meldiko preview [目录] [--page 画板ID | --section 分类或分组ID] [--open] [--refresh]
  meldiko screenshot [目录] --page 画板ID [--output 相对路径.png] [--width 宽 --height 高] [--scale 1|2|3]
  meldiko export [目录] [--refresh]

所有命令均支持 --json，目录默认为项目根目录下的 meldiko/。
import 的 --from 相对 --root（默认当前目录）。首次创建项目，后续仅新增画板，保留原视口。
init 和 page add 可以用 --section、--group 选择位置，用 --section-name、--group-name 指定新名称。
init 也支持 --html。--html 和 --flow 接受文件路径、内联内容或 -（标准输入）。
preview 默认返回本地 URL，指定 --open 时用系统浏览器打开。`

const strings = [
  'from',
  'root',
  'id',
  'name',
  'width',
  'height',
  'scale',
  'page',
  'page-name',
  'section',
  'section-name',
  'group',
  'group-name',
  'note',
  'html',
  'flow',
  'patches',
  'revision',
  'component',
  'selector',
  'query',
  'text',
  'role',
  'target',
  'limit',
  'offset',
  'clone',
  'create',
  'output',
]
function parse() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(strings.map((key) => [key, { type: 'string' }])),
      compact: { type: 'boolean' },
      refresh: { type: 'boolean' },
      theme: { type: process.argv[2] === 'shared' ? 'string' : 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      open: { type: 'boolean' },
    },
  })
  if (!positionals.length || values.help) return
  const command = positionals[0] === 'page' ? positionals.splice(0, 2).join(' ') : positionals.shift()
  const op = [importCommand, ...Object.values(operations)].find((o) => o.command === command)
  if (!op || positionals.length > 1) throw new Error(help)
  if (Object.values(values).filter((v) => v === '-').length > 1) throw new Error('标准输入只能用于一个参数')
  const input = { directory: positionals[0] ?? join(projectRoot(), 'meldiko') }
  for (const [flag, value] of Object.entries(values)) {
    if (flag === 'json') continue
    const key = flag.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
    if (!Object.hasOwn(op.schema.shape, key)) throw new Error(`${command} 不支持 --${flag}`)
    if (['width', 'height', 'scale', 'limit', 'offset'].includes(key)) input[key] = Number(value)
    else if (typeof value === 'string' && ['html', 'create', 'flow', 'patches', 'theme'].includes(key)) {
      const markup = key === 'html' || key === 'create'
      const inline = value.trimStart().startsWith(markup ? '<' : key === 'patches' ? '[' : '{')
      const text = inline ? value : readFileSync(value === '-' ? 0 : value, 'utf8')
      input[key] = markup ? text : JSON.parse(text)
    } else input[key] = value
  }
  return { op, input, json: values.json }
}

function report(result) {
  if (result.pages === undefined) return console.log(JSON.stringify(result))
  console.log(`${result.name} · ${result.pages} 张画板（${result.html} 张 HTML）· ${result.motions} 款动效`)
  for (const board of result.boards ?? []) {
    console.log(`${board.id} · ${board.name} [${board.kind}]\n  ${board.dependencies.join(', ')}`)
    if (board.source) console.log(board.source)
  }
  for (const message of result.warnings) console.warn(message)
  if (result.removed) {
    const { scripts, events, links, srcsets } = result.removed
    console.log(
      `引用 ${result.assets} 个本地资源，移除 ${scripts} 个脚本、${events} 个事件、${srcsets} 个 srcset，${links} 个链接待绑定`,
    )
  }
  if (result.thumbnails)
    console.log(`缩略图 · 生成 ${result.thumbnails.rendered} 张，复用 ${result.thumbnails.reused} 张`)
  const path = result.url ?? result.entry ?? result.output ?? result.directory
  if (path) console.log(path)
}
try {
  const request = parse()
  if (!request) console.log(help)
  else {
    const result = await request.op.execute(request.input)
    if (request.json) console.log(JSON.stringify(result))
    else report(result)
  }
} catch (error) {
  const result = failure(error)
  if (process.argv.includes('--json')) console.log(JSON.stringify(result))
  else console.error('Meldiko · ' + result.error)
  process.exitCode = 1
}
