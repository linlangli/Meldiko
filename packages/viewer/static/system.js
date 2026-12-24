// Use textContent and native controls. Never load a project's CSS or components into the viewer.
;(() => {
  const { system, audit } = reviewData
  const panel = $('standards-dialog')
  const content = $('standards-content')
  const tabs = $('standards-switch')
  const groups = new Map()
  for (const token of system.tokens) {
    if (!groups.has(token.group)) groups.set(token.group, [])
    groups.get(token.group).push(token)
  }
  function sample({ group, value }) {
    const mark = el('span', '', 'spec-sample')
    mark.setAttribute('aria-hidden', 'true')
    if (group === '色彩' && CSS.supports('color', value) && !value.includes('var(')) {
      mark.style.backgroundColor = value
    } else if (group === '字体') {
      mark.textContent = 'Aa'
      if (/^[1-9]00$/.test(value)) mark.style.fontWeight = value
      if (/^[\d.]+px$/.test(value)) mark.style.fontSize = Math.min(24, parseFloat(value)) + 'px'
    } else if (group === '间距' || group === '圆角') {
      const shape = el('i')
      if (/^[\d.]+px$/.test(value)) {
        if (group === '间距') shape.style.width = Math.min(32, parseFloat(value)) + 'px'
        else shape.style.borderRadius = Math.min(14, parseFloat(value)) + 'px'
      }
      mark.append(shape)
    } else if (group === '阴影') {
      const shape = el('i')
      if (/^[\d. ,%()/a-z#-]+$/i.test(value) && CSS.supports('box-shadow', value))
        shape.style.boxShadow = value
      mark.append(shape)
    } else mark.textContent = group === '动效' ? '↗' : '◇'
    return mark
  }
  function variables() {
    if (!groups.size) content.append(el('p', '暂未发现顶层 :root 设计变量。'))
    for (const [group, tokens] of groups) {
      const grid = el('div', undefined, 'spec-list')
      content.append(el('h3', group), grid)
      for (const token of tokens) {
        const row = el('div', undefined, 'spec-token')
        const label = el('div')
        label.append(el('code', token.name), el('small', token.value))
        if (token.file !== system.theme) label.append(el('small', token.file))
        row.append(sample(token), label)
        grid.append(row)
      }
    }
  }
  function components() {
    if (!system.components.length) content.append(el('p', '当前画板没有引用共享 HTML 组件。'))
    for (const item of system.components) {
      const row = link(pageLink(item.page), undefined, 'spec-row')
      const detail = el('div')
      detail.append(el('code', item.id))
      if (item.parameters) detail.append(el('small', '参数 · ' + item.parameters.join('、')))
      row.append(detail, el('small', item.count + ' 张画板 · 查看示例 →'))
      content.append(row)
    }
  }
  function checks() {
    content.append(
      el(
        'p',
        '已检查 ' +
          audit.checked +
          ' 张 HTML 画板的初始状态，跳过 ' +
          audit.skipped +
          ' 张图片。可跨页对照的样式有 ' +
          audit.comparedStyles +
          ' 组，请结合实际布局复核。',
      ),
    )
    if (!audit.total) content.append(el('h3', '未发现需要复核的项目'))
    const sections = [
      ['视觉检查', audit.issues.slice(0, audit.visual)],
      ['跨页样式差异', audit.issues.slice(audit.visual, audit.visual + audit.crossPage)],
      ['设计一致性', audit.issues.slice(audit.visual + audit.crossPage)],
    ]
    for (const [label, issues] of sections) {
      if (!issues.length) continue
      content.append(el('h3', label + ' · ' + issues.length))
      const batches = new Map()
      for (const issue of issues) {
        if (!batches.has(issue.message)) batches.set(issue.message, [])
        batches.get(issue.message).push(issue)
      }
      for (const [message, batch] of batches) {
        const group = batch.length > 1 ? el('details', undefined, 'spec-group') : content
        if (group !== content) {
          group.append(el('summary', message + ' · ' + batch.length + ' 处'))
          content.append(group)
        }
        for (const issue of batch) {
          const page = byId.get(issue.page)
          const peer = byId.get(issue.peer)
          const hash = page && pageLink(page.id) + (peer ? '?compare=' + peer.id : '')
          const row = page ? link(hash, undefined, 'spec-row') : el('div', undefined, 'spec-row')
          const detail = el('div')
          const where = [issue.file && issue.file + ':' + issue.line, issue.component, issue.selector]
          if (group === content) detail.append(el('span', issue.message))
          if (issue.clip) where.push('(' + issue.clip.x + ', ' + issue.clip.y + ')')
          detail.append(el('small', where.filter(Boolean).join(' · ')))
          row.append(detail)
          if (page) row.append(el('small', page.name + (peer ? ' ↔ ' + peer.name : '') + ' →'))
          group.append(row)
        }
      }
    }
  }
  for (const [label, count, show] of [
    ['变量', system.tokens.length, variables],
    ['组件', system.components.length, components],
    ['检查', audit.total, checks],
  ]) {
    const tab = button(label + ' ' + count, () => {
      for (const item of tabs.children) item.setAttribute('aria-pressed', String(item === tab))
      content.replaceChildren()
      show()
      panel.scrollTop = 0
    })
    tabs.append(tab)
  }
  $('standards').onclick = () => {
    if (!content.childElementCount) tabs.firstChild.click()
    panel.showModal()
  }
  $('standards-close').onclick = () => panel.close()
})()
