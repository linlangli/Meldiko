import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { parseArgs } from 'node:util'
import { randomInt } from 'node:crypto'
import { tasks, evaluate } from '@meldiko/tools/evaluate'

const escape = (text) => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
function shuffled(list) {
  const copy = [...list]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[copy[j], copy[i]] = [copy[i], copy[j]]
  }
  return copy
}
function evidence(run) {
  const outcome = run.error ? '未能完成检查' : run.passed ? '自动检查通过' : '需要复核'
  const lines = [run.model + ' · ' + run.skill, run.client + ' · ' + run.capability, outcome]
  if (run.partyRetained !== undefined) lines.push(run.partyRetained ? '凭证保留 4 人' : '人数未保留')
  if (run.unexpectedChanges?.length) lines.push('额外差异 ' + run.unexpectedChanges.length + ' 处')
  for (const s of run.screens ?? []) {
    const focus = s.metrics.primary
    lines.push(
      s.width +
        ' × ' +
        s.height +
        ' · ' +
        s.visual +
        ' 条视觉提示' +
        (focus ? ' · 主操作' + (focus.overflow ? '超出 ' + focus.overflow + ' px' : '完整可见') : '') +
        (s.difference === undefined ? '' : ' · 差异 ' + s.difference + '%'),
    )
  }
  if (run.tokens != null) lines.push(run.tokens + ' tokens')
  return lines.map(escape).join('<br>')
}

function blindReport({ data, images }) {
  const groups = new Map()
  data.results.forEach((row, index) => {
    const key = row.case + '-' + row.run
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(index)
  })
  const sections = [...groups.entries()].map(([key, ids]) => {
    const first = data.results[ids[0]]
    const task = tasks.find((t) => t.id === first.case)
    const order = shuffled(ids)
    const prefix = (i) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1))
    const option = (text, i) =>
      '<label><input type="radio" name="' + key + '" value="' + i + '">' + text + '</label>'
    const views = task.views
      .map(
        (v, i) =>
          '<option value="' + i + '">' + v.width + ' × ' + v.height + '　' + (v.state ?? '') + '</option>',
      )
      .join('')
    const samples = order
      .map((index, i) => {
        const shots = images
          .filter((s) => s.index === index)
          .map(
            ({ image, view }, j) =>
              '<img alt="方案 ' +
              prefix(i) +
              '，' +
              view.width +
              ' 像素" width="' +
              view.width +
              '" data-view="' +
              j +
              '" ' +
              (j ? 'hidden' : '') +
              ' src="data:image/png;base64,' +
              image.toString('base64') +
              '">',
          )
          .join('')
        return (
          '<article>' +
          option('方案 ' + prefix(i), i) +
          '<div class="canvas">' +
          (shots || '未生成画面') +
          '</div></article>'
        )
      })
      .join('')
    const scores = order
      .map((index, i) => '<p><b>' + prefix(i) + '</b><br>' + evidence(data.results[index]) + '</p>')
      .join('')
    return (
      '<section><div class="bar"><h2>' +
      task.title +
      ' <small>第 ' +
      first.run +
      ' 次</small></h2><select aria-label="选择视口">' +
      views +
      '</select></div><p>' +
      task.judge +
      '</p><div class="grid">' +
      samples +
      '</div><div class="voting">' +
      option('平局', -1) +
      option('信息不足', -2) +
      '</div><details><summary>查看版本和检查结果</summary><div class="grid">' +
      scores +
      '</div></details></section>'
    )
  })
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
  <title>Meldiko · 设计盲评</title>
  <style>
  *{box-sizing:border-box}body{font:15px/1.65 system-ui,sans-serif;background:#f6f6fa;color:#202034;margin:auto;padding:32px 4vw 70px;max-width:1540px}
  header,.bar,.voting{display:flex;align-items:center;gap:12px;flex-wrap:wrap}header{padding-bottom:18px;border-bottom:1px solid #dbdae5}
  header b{font-size:21px;color:#5544d8}h1{font-size:26px;line-height:1.3;margin:26px 0 6px}
  p{color:#58586b;margin:0 0 18px}section{margin-top:36px}.bar{justify-content:space-between}h2{font-size:20px;margin:0}small{font-weight:400;font-size:13px;color:#6d6c80}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(320px,100%),1fr));gap:18px}
  article{min-width:0;background:white;border-radius:16px;overflow:hidden;border:2px solid transparent;box-shadow:0 3px 20px #20204708}
  article:has(:checked){border-color:#5844dd}label,summary,select{cursor:pointer}label{font-weight:600;padding:12px;display:block}
  input{accent-color:#5844dd;margin:0 10px 0 0}select{font:inherit;border:1px solid #dddeeb;border-radius:9px;background:#fff;padding:6px 12px;color:inherit}
  .canvas{margin:0 14px 14px;display:grid;place-items:center;background:#eeeff5;border-radius:7px;overflow:hidden}
  img{max-width:100%;height:auto}details{padding:15px 20px;border-top:1px solid #dbdae5}summary{color:#5040c8;font-weight:600}
  details p{margin:16px 0 0;overflow-wrap:anywhere}details b{color:#222}
  </style><header><b>Meldiko</b> 设计盲评　/　${data.results.length} 份本地样稿</header>
  <h1>哪一版让下一步更清楚？</h1>
  <p>同题同轮随机排列。切换尺寸后顺序不变。可先勾选偏好，再展开版本。选择只在当前页面有效，不会写入项目。自动检查只覆盖列出的项目。</p>
  ${sections.join('')}
  <script>
  for(const s of document.querySelectorAll('section')){
    const picker=s.querySelector('select')
    picker.onchange=()=>{for(const img of s.querySelectorAll('img'))img.hidden=img.dataset.view!==picker.value}
  }
  </script></html>`
}

export async function benchmark(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      report: { type: 'string' },
      json: { type: 'boolean' },
      strict: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help || (!positionals.length && !values.report)) {
    const sample = [
      {
        case: 'booking',
        model: 'local',
        skill: 'baseline',
        client: 'fixture',
        capability: 'text',
        run: 1,
        directory: 'examples/ridge-line',
        page: 'booking',
      },
    ]
    console.log(JSON.stringify({ tasks, sample }, null, values.json ? 0 : 2))
    return
  }
  if (positionals.length !== 1) throw new Error('evaluate 需要一份评测清单 JSON')
  const manifest = resolve(positionals[0])
  const output = values.report && resolve(values.report)
  if (values.report !== undefined && !/\.html$/i.test(output)) throw new Error('请指定新的 .html 盲评文件')
  const result = await evaluate(JSON.parse(readFileSync(manifest, 'utf8')), dirname(manifest), !!output)
  if (output) writeFileSync(output, blindReport(result), { flag: 'wx' })
  const { data } = result
  if (values.json) console.log(JSON.stringify({ ...data, report: output }))
  else {
    console.table(
      data.summary.map(
        ({ case: task, model, skill, client, capability, runs, passed, errors, tokens, iterations }) => ({
          task,
          model,
          skill,
          client,
          capability,
          passed: passed + '/' + runs,
          errors,
          tokens: tokens?.mean,
          iterations: iterations?.mean,
        }),
      ),
    )
    for (const run of data.results)
      if (run.error) console.error(run.model, run.skill, run.case, run.run, run.error)
    if (output) console.log(output)
  }
  if (!data.ok || (values.strict && data.results.some((r) => !r.passed))) process.exitCode = 1
}
