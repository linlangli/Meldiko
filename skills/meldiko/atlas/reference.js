// Keep the user's image local to this dialog. Closing it cancels pending work.
{
  const get = (id) => document.getElementById('ref-' + id)
  const dialog = document.getElementById('reference-dialog')
  const input = get('file'),
    drop = get('drop'),
    lines = get('lines')
  let objectUrl,
    brief = ''
  function reset() {
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    objectUrl = undefined
    input.value = ''
    brief = ''
    get('image').removeAttribute('src')
    get('data').hidden = get('actions').hidden = get('copy-text').hidden = true
    get('empty').hidden = false
    get('guides').checked = true
    get('copy-text').value = ''
    get('message').textContent = ''
    drop.classList.remove('dragging')
    for (const id of ['colors', 'advice', 'details', 'lines', 'dimensions']) get(id).replaceChildren()
  }
  function node(tag, content) {
    const item = document.createElement(tag)
    item.textContent = content
    return item
  }
  async function copy(value) {
    const active = objectUrl
    try {
      await navigator.clipboard.writeText(value)
      if (active === objectUrl)
        get('message').textContent = value === brief ? '已复制分析摘要和试排建议。' : '已复制 ' + value
    } catch {
      if (active !== objectUrl) return
      const field = get('copy-text')
      get('message').textContent = '请手动复制下方内容。'
      field.hidden = false
      field.value = value
      field.select()
    }
  }
  function render(sample) {
    const { width, height, colors = {}, layout, typography, repeatedGapsPx, limited } = sample
    const summary = ['参考图 ' + width + ' × ' + height + '。按相对关系试排，保留项目已有品牌、组件与文案。']
    get('frame').style.setProperty('--ratio', String(width / height))
    get('dimensions').textContent = width + ' × ' + height + ' px'
    get('guides').parentElement.hidden = !layout
    lines.hidden = !layout
    const named = { background: '底色', ink: '文字', accent: '强调' }
    const swatches = new Map(Object.entries(colors).map(([role, hex]) => [hex, named[role]]))
    for (const hex of sample.palette) {
      if (swatches.size >= 5) break
      if (!swatches.has(hex)) swatches.set(hex, '取样')
    }
    for (const [hex, label] of swatches) {
      const button = document.createElement('button')
      const block = document.createElement('i')
      block.style.background = hex
      button.title = '复制 ' + hex
      button.append(block, node('span', label), hex)
      button.onclick = () => copy(hex)
      get('colors').append(button)
    }
    if (swatches.size)
      summary.push('配色候选　' + Array.from(swatches, ([hex, name]) => name + ' ' + hex).join('，'))
    function detail(term, value) {
      get('details').append(node('dt', term), node('dd', value))
      summary.push(term + '　' + value)
    }
    if (layout) {
      const { insetsPx, gutterCentersPct = [], textStartsPct = [] } = layout
      const bounds = document.createElement('i')
      bounds.className = 'edge'
      const { left, right, top, bottom } = insetsPx
      bounds.style.inset = [top / height, right / width, bottom / height, left / width]
        .map((n) => n * 100 + '%')
        .join(' ')
      lines.append(bounds)
      for (const [label, positions, kind] of [
        ['栏间留白中心', gutterCentersPct, 'gap'],
        ['文字起点', textStartsPct, 'axis'],
      ]) {
        if (!positions.length) continue
        for (const p of positions) {
          const marker = document.createElement('i')
          marker.className = kind
          marker.style.left = p + '%'
          lines.append(marker)
        }
        detail(label, positions.map((p) => p + '%').join(' / '))
      }
      detail('边距（上右下左）', [top, right, bottom, left].join(' / ') + ' px')
      if (repeatedGapsPx) detail('重复空隙', repeatedGapsPx.join(' / ') + ' px')
      if (typography) {
        detail('字形高度', typography.inkHeightsPx.join(' / ') + ' px')
        if (typography.lineStepsPx) detail('相邻行起点距离', typography.lineStepsPx.join(' / ') + ' px')
      }
      get('advice').append(
        node(
          'p',
          '粉色标记边界与栏间留白，蓝色标记重复的文字起点。数值为原图像素估计，不能直接当作 CSS 字号。',
        ),
      )
    }
    for (const hint of limited ? [limited] : sample.apply) {
      get('advice').append(node('p', hint))
      summary.push(hint)
    }
    brief = summary.join('\n')
    get('message').textContent = ''
    get('data').hidden = get('actions').hidden = false
    get('empty').hidden = true
  }
  async function analyze(file) {
    if (!file || !dialog.open) return
    reset()
    if (!/^image\/(png|jpeg|webp|avif|svg\+xml)$/.test(file.type) || file.size > 12 * 1024 * 1024) {
      get('message').textContent = '请选择 12 MB 以内的 PNG、JPEG、WebP、AVIF 或 SVG 文件。'
      return
    }
    get('message').textContent = '正在本地分析…'
    const source = (objectUrl = URL.createObjectURL(file))
    try {
      const { sample } = await measureReference({ source, thumbnail: false })
      if (objectUrl !== source) return
      get('image').src = source
      render(sample)
    } catch {
      if (objectUrl !== source) return
      reset()
      get('message').textContent = '图片无法读取或像素过多，请换一张单屏截图。'
    }
  }
  document.getElementById('analyze').onclick = () => dialog.showModal()
  dialog.onclose = reset
  get('close').onclick = () => dialog.close()
  get('browse').onclick = get('other').onclick = () => input.click()
  get('copy').onclick = () => copy(brief)
  get('guides').onchange = (e) => (lines.hidden = !e.target.checked)
  input.onchange = () => analyze(input.files[0])
  drop.ondragover = (e) => {
    e.preventDefault()
    drop.classList.add('dragging')
  }
  drop.ondragleave = () => drop.classList.remove('dragging')
  drop.ondrop = (e) => {
    e.preventDefault()
    drop.classList.remove('dragging')
    analyze(e.dataTransfer.files[0])
  }
  dialog.onpaste = (e) => {
    const file = e.clipboardData.files[0]
    if (file) {
      e.preventDefault()
      analyze(file)
    }
  }
}
