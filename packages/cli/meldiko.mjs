#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { join } from 'node:path'
import { failure, importCommand, syncCommand, operations, projectRoot } from '@meldiko/tools'

const help = `Meldiko · HTML 设计稿
  meldiko import [目录] --id 画板ID --from 页面.html [--root 站点根目录] [--name 页面名称] [--width 宽 --height 高]
  meldiko sync [目录] --root 站点根目录 --from 页面.html --id 画板ID [--selector 纯文本元素] [--apply pull|push --revision 版本]
  meldiko sync [目录] --root 站点根目录 --from 主题.css --token=--变量名 [--id 导入画板ID] [--apply pull|push --revision 版本]
  meldiko init [目录] [--id 项目ID] [--name 名称] [--width 390 --height 844] [--page home --page-name 首页] [--flow JSON] [--layout-group ID]
  meldiko inspect [目录] --asset 图片相对路径
  meldiko inspect [目录] --reference 参考图相对路径 [--guide 关键词] [--page ID] [--style]
  meldiko inspect [目录] --memory [--compact]
  meldiko shared [目录] --memory JSON [--revision 版本]
  meldiko inspect [目录] --guide 关键词 [--compact] [--page ID] [--style] [--examples] [--directions 2|3] [--mode operate|read|experience|persuade] [--limit 数量]
  meldiko inspect [目录] [--compact] [--query 名称] [--page ID | --component ID | --theme] [--selector 选择器]
  meldiko inspect [目录] --system [--query 变量或组件] [--limit 数量] [--offset 偏移]
  meldiko inspect [目录] [--page ID] [--text 文案] [--role 角色] [--target 目标画板] [--limit 数量] [--offset 偏移]
  meldiko shared [目录] --component ID --create 片段.html | --component ID --patches JSON [--revision 版本] | --theme JSON
  meldiko page add [目录] --id 画板ID [--name 名称] [--html 页面.html | --clone 源ID] [--flow 交互.json] [--viewport JSON] [--layout-group ID]
  meldiko page update [目录] --id 画板ID [--name 名称] [--note 说明] [--polish JSON] [--html 页面.html | --patches JSON [--revision 版本]] [--flow 交互.json] [--viewport JSON] [--layout-group ID]
  meldiko validate [目录] [--page ID] [--journeys] [--review | --aesthetic | --cross-page | --trial JSON [--revision 版本]] [--primary 动作ID] [--visual [--state ID] [--width 宽 --height 高] [--reference 对照图.png]] [--limit 数量] [--offset 偏移]
  meldiko preview [目录] [--page 画板ID [--compare 另一画板ID] | --section 分类或分组ID] [--state ID] [--width 宽 --height 高] [--open] [--refresh]
  meldiko screenshot [目录] --page 画板ID [--output 相对路径.png] [--width 宽 --height 高] [--scale 1|2|3] [--clip JSON] [--state ID]
  meldiko export [目录] [--refresh]
  meldiko evaluate [评测清单.json] [--report 盲评.html] [--strict]

所有命令均支持 --json，目录默认为项目根目录下的 meldiko/。
import 的 --from 相对 --root（默认当前目录）。首次创建项目，后续仅新增画板，保留原视口。
sync 默认只读。pull 将业务更新带回设计，push 仅回写选中的文本或主题变量。
init 和 page add 可以用 --section、--group 选择位置，用 --section-name、--group-name 指定新名称。
init 也支持 --html。--html 和 --flow 接受文件路径、内联内容或 -（标准输入）。
preview 默认返回本地 URL，指定 --open 时用系统浏览器打开。`

const strings = [
  'from',
  'token',
  'apply',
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
  'trial',
  'revision',
  'component',
  'selector',
  'query',
  'polish',
  'primary',
  'guide',
  'asset',
  'directions',
  'compare',
  'mode',
  'text',
  'role',
  'target',
  'limit',
  'offset',
  'clone',
  'create',
  'output',
  'reference',
  'clip',
  'state',
  'layout-group',
  'viewport',
]
function parse() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(strings.map((key) => [key, { type: 'string' }])),
      compact: { type: 'boolean' },
      'cross-page': { type: 'boolean' },
      review: { type: 'boolean' },
      aesthetic: { type: 'boolean' },
      style: { type: 'boolean' },
      journeys: { type: 'boolean' },
      visual: { type: 'boolean' },
      system: { type: 'boolean' },
      refresh: { type: 'boolean' },
      examples: { type: 'boolean' },
      memory: { type: process.argv[2] === 'shared' ? 'string' : 'boolean' },
      theme: { type: process.argv[2] === 'shared' ? 'string' : 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      open: { type: 'boolean' },
    },
  })
  if (!positionals.length || values.help) return
  const command = positionals[0] === 'page' ? positionals.splice(0, 2).join(' ') : positionals.shift()
  const op = [importCommand, syncCommand, ...Object.values(operations)].find((o) => o.command === command)
  if (!op || positionals.length > 1) throw new Error(help)
  if (Object.values(values).filter((v) => v === '-').length > 1) throw new Error('标准输入只能用于一个参数')
  const input = { directory: positionals[0] ?? join(projectRoot(), 'meldiko') }
  for (const [flag, value] of Object.entries(values)) {
    if (flag === 'json') continue
    const key = flag.replace(/-([a-z])/g, (_, c) => c.toUpperCase())
    if (!Object.hasOwn(op.schema.shape, key)) throw new Error(`${command} 不支持 --${flag}`)
    if ((key === 'layoutGroup' || key === 'viewport') && value === 'null') input[key] = null
    else if (['width', 'height', 'scale', 'limit', 'offset', 'directions'].includes(key))
      input[key] = Number(value)
    else if (
      typeof value === 'string' &&
      [
        'html',
        'create',
        'flow',
        'patches',
        'trial',
        'theme',
        'clip',
        'viewport',
        'polish',
        'memory',
      ].includes(key)
    ) {
      const markup = key === 'html' || key === 'create'
      const inline = value
        .trimStart()
        .startsWith(markup ? '<' : key === 'patches' || key === 'trial' ? '[' : '{')
      const text = inline ? value : readFileSync(value === '-' ? 0 : value, 'utf8')
      input[key] = markup ? text : JSON.parse(text)
    } else input[key] = value
  }
  return { op, input, json: values.json }
}

function report(result) {
  if (result.trial) {
    const { before, after, viewport, state, warning } = result.trial
    console.log(
      [result.page, viewport.width + ' × ' + viewport.height, state, '仅试排，未写入', result.revision]
        .filter(Boolean)
        .join(' · '),
    )
    for (const [name, item] of [
      ['原稿', before],
      ['试稿', after],
    ]) {
      console.log(
        `${name} · 首屏操作 ${item.controlsInView}/${item.controls} · 字号 ${item.fontSizes.join('/') || '无'} · 检查提示 ${item.total} 项`,
      )
      if (item.primary) console.log(`  主操作 ${item.primary.action} · 超出首屏 ${item.primary.overflow}px`)
      console.log(
        '  代表色 ' + item.palette.join(' ') + (item.mostDetail ? ' · 细节密集区域 ' + item.mostDetail : ''),
      )
      for (const [label, items] of [
        ['检查', item.issues],
        ['建议', item.suggestions],
      ])
        for (const item of items)
          console.log('  ' + [label, item.rule, item.selector, item.message].filter(Boolean).join(' · '))
    }
    if (warning) console.warn(warning)
    return
  }
  if (result.revision && result.from) {
    console.log('业务 ' + result.from + ' ↔ 设计 ' + (result.file ?? result.page))
    if (result.differences) {
      const labels = {
        'source-changed': '业务更新',
        'design-changed': '保留设计修改',
        added: '新增资源',
        detached: '脱离引用，保留文件',
        conflict: '双方修改',
        untracked: '缺少共同基线',
      }
      for (const d of result.differences) console.log('  ' + labels[d.status] + ' · ' + d.file)
      if (!result.differences.length) console.log('两端内容一致')
      if (result.textChanges?.total)
        console.log(
          '可逐项对照的文案 · ' +
            result.textChanges.total +
            ' 处　' +
            result.textChanges.selectors.join('、'),
        )
    } else
      console.log(
        (result.selector ?? result.token) +
          ' · ' +
          JSON.stringify(result.source) +
          ' ↔ ' +
          JSON.stringify(result.design),
      )
    if (result.affected.length) console.log('涉及画板 · ' + result.affected.join('、'))
    if (result.applied) console.log('已同步 · ' + result.applied)
    else if (result.blocked) console.log('已暂停整页同步，请按差异逐项合并')
    else if (result.changed || result.updateBaseline)
      console.log('预检完成，应用时附带 --revision ' + result.revision)
    return
  }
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
  if (result.journeys) {
    const { start, nodes, reachable, issues, total, next } = result.journeys
    console.log(
      '流程检查 · 从 ' + start + ' 可到达 ' + reachable + ' / ' + nodes + ' 个页面状态，' + total + ' 条提示',
    )
    for (const i of issues)
      console.log(
        '  ' +
          [i.page, i.state].filter(Boolean).join(' · ') +
          (i.rule === 'unreachable'
            ? ' 缺少可达入口'
            : i.rule === 'missing-retry'
              ? ' 缺少可用的重试操作 ' + i.element
              : ' 无后续跳转'),
      )
    if (next) console.log('  更多流程提示请用 --offset ' + next + ' 查看')
  }
  if (result.audit) {
    const { checked, skipped, visual, consistency, issues, next, comparison } = result.audit
    if (checked !== undefined)
      console.log(`视觉检查 · ${checked} 张 HTML，跳过 ${skipped} 张图片，${visual} 条提示`)
    if (result.audit.metrics) console.log('首屏测量', result.audit.metrics)
    if (result.audit.aesthetic) {
      const { palette, fontSizes, mostDetail, suggestions } = result.audit.aesthetic
      console.log(
        '首屏色彩',
        palette.join(' '),
        '· 字号',
        fontSizes.join(' / '),
        '· 纹理最密处',
        mostDetail ?? '无明显差异',
      )
      for (const i of suggestions)
        console.log('  ' + [i.component, i.selector, i.message].filter(Boolean).join('  '))
    }
    if (comparison) console.log('原稿差异 · ' + comparison.percent + '%', comparison.bounds ?? '')
    console.log(
      '设计一致性 · ' +
        consistency +
        ' 条建议' +
        (result.audit.comparedStyles !== undefined
          ? '，跨页对照 ' + result.audit.comparedStyles + ' 组，差异 ' + result.audit.crossPage + ' 处'
          : ''),
    )
    for (const item of issues) {
      const where = [
        item.page,
        item.component,
        item.selector,
        item.file && item.file + ':' + item.line,
      ].filter(Boolean)
      console.log('  ' + where.join(' · ') + '  ' + item.message)
    }
    if (next) console.log('  更多提示请查看预览中的「设计规范」或使用 validate 分页检查')
  }
  const path = result.url ?? result.entry ?? result.output ?? result.directory
  if (path) console.log(path)
}
try {
  if (process.argv[2] === 'evaluate') {
    const { benchmark } = await import('./benchmark.mjs')
    await benchmark(process.argv.slice(3))
  } else {
    const request = parse()
    if (!request) console.log(help)
    else {
      const result = await request.op.execute(request.input)
      if (request.json) console.log(JSON.stringify(result))
      else report(result)
    }
  }
} catch (error) {
  const result = failure(error)
  if (process.argv.includes('--json')) console.log(JSON.stringify(result))
  else console.error('Meldiko · ' + result.error)
  process.exitCode = 1
}
