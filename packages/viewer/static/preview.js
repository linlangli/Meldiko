// The board always uses real CSS pixels. Fit scales the rendered surface only.
function setupPreview() {
  const stage = $('stage'),
    device = $('device'),
    custom = $('custom-size')
  const comparison = $('compare-size'),
    layouts = $('layouts'),
    states = $('states')
  const presets = [
    ['手机', 390, 844],
    ['平板', 768, 1024],
    ['桌面', 1440, 900],
  ]
  const hasMemory = Object.values(flows).some(
    (f) => f.reads?.length || f.triggers.some((t) => t.save?.length),
  )
  let secondary,
    natural = false,
    view,
    base
  const dimensions = (w, h) => w + ' × ' + h
  const corners = (w, h) => (h / w > 1.5 ? '7% / ' + (7 * w) / h + '%' : '12px')
  const size = (value, fallback) =>
    Number.isInteger(+value) && +value > 0 && +value <= 8192 ? +value : fallback

  function resize() {
    if (!active) return
    const w = stage.clientWidth,
      h = stage.clientHeight
    const stack = secondary && w < 620
    const slotWidth = secondary && !stack ? (w - 24) / 2 : w
    const slotHeight = stack ? (h - 24) / 2 : h
    function place(node, x, y) {
      const ratio = natural
        ? 1
        : Math.max(0, Math.min(slotWidth / node.offsetWidth, slotHeight / node.offsetHeight, 1))
      node.style.left = x + Math.max(0, (slotWidth - node.offsetWidth * ratio) / 2) + 'px'
      node.style.top = y + Math.max(0, (slotHeight - node.offsetHeight * ratio) / 2) + 'px'
      node.style.transform = 'scale(' + ratio + ')'
    }
    place(board, 0, 0)
    if (secondary) place(secondary, stack ? 0 : slotWidth + 24, stack ? slotHeight + 24 : 0)
  }
  new ResizeObserver(resize).observe(stage)
  function layout() {
    const layout = document.documentElement.style
    layout.setProperty('--board-width', (secondary ? width + secondary.offsetWidth + 24 : width) + 'px')
    layout.setProperty(
      '--board-height',
      (secondary ? Math.max(height, secondary.offsetHeight) : height) + 'px',
    )
    layout.setProperty('--ratio', width / height)
    board.style.width = width + 'px'
    board.style.height = height + 'px'
    board.style.borderRadius = corners(width, height)
    document.body.classList.toggle('wide-detail', Boolean(active) && (width > 710 || !!secondary))
    stage.classList.toggle('compare', !!secondary)
    stage.classList.toggle('natural', natural)
    $('zoom').setAttribute('aria-pressed', String(natural))
    $('zoom').textContent = natural ? '适应' : '100%'
    $('zoom').disabled = !!secondary
    $('compare').setAttribute('aria-pressed', String(!!secondary))
    $('compare-options').hidden = !secondary
    resize()
  }
  function closeCompare() {
    secondary?.remove()
    secondary = undefined
  }
  function compareSize() {
    const [, w, h] = presets[comparison.value]
    secondary.style.width = w + 'px'
    secondary.style.height = h + 'px'
    secondary.style.borderRadius = corners(w, h)
    layout()
  }
  comparison.onchange = compareSize
  $('compare').onclick = () => {
    if (secondary) {
      closeCompare()
      layout()
      return
    }
    natural = false
    secondary = el('div')
    secondary.id = 'comparison'
    secondary.inert = true
    const mirror = el('iframe')
    mirror.title = active.name + ' · 只读对照'
    mirror.setAttribute('sandbox', 'allow-scripts')
    mirror.src = frame.src
    secondary.append(mirror)
    stage.append(secondary)
    comparison.value = width > 710 ? '0' : '2'
    compareSize()
  }
  $('zoom').onclick = () => {
    natural = !natural
    layout()
  }

  function focus(on) {
    $('end-fullscreen').hidden = !on
    document.body.classList.toggle('presenting', on)
  }
  function exit() {
    focus(false)
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  }
  $('end-fullscreen').onclick = exit
  $('fullscreen').onclick = () => {
    focus(true)
    // Embedded browsers without fullscreen support can still fill the tab.
    document.documentElement.requestFullscreen?.().catch(() => {})
  }
  document.addEventListener('fullscreenchange', () => focus(!!document.fullscreenElement))

  function anchor(page, state) {
    const query = new URLSearchParams()
    if (state) query.set('state', state)
    if (base && page.kind === 'html' && (width !== base.width || height !== base.height)) {
      query.set('width', width)
      query.set('height', height)
    }
    return 'page-' + page.id + (query.size ? '?' + query : '')
  }
  function update() {
    history.replaceState(history.state, '', '#' + anchor(active, view))
    states.value = view ?? ''
    sendFrame()
  }
  function select(id) {
    view = id
    update()
  }
  states.onchange = () => select(states.value)
  layouts.onchange = () => visit('page-' + layouts.value)
  $('reset-demo').onclick = () => {
    memory.clear()
    sessions.clear()
    visit(anchor(active), true)
  }
  function showSize() {
    $('view-width').value = width
    $('view-height').value = height
    const preset = presets.findIndex(([, w, h]) => w === width && h === height)
    device.value =
      width === base.width && height === base.height ? 'base' : preset < 0 ? 'custom' : String(preset)
    custom.hidden = device.value !== 'custom'
    layout()
  }
  device.onchange = () => {
    custom.hidden = device.value !== 'custom'
    if (!custom.hidden) return $('view-width').focus()
    if (device.value === 'base') ({ width, height } = base)
    else [, width, height] = presets[device.value]
    showSize()
    update()
  }
  custom.onsubmit = (e) => {
    e.preventDefault()
    width = $('view-width').valueAsNumber
    height = $('view-height').valueAsNumber
    showSize()
    update()
  }
  function open(query) {
    closeCompare()
    natural = false
    view = undefined
    base = active?.viewport ?? project.viewport
    ;({ width, height } = base)
    const html = active?.kind === 'html'
    $('preview-controls').hidden = !html
    if (!html) {
      if (!$('end-fullscreen').hidden) exit()
      layout()
      return
    }
    const list = flows[active.id].states ?? []
    view = (list.find((s) => s.id === query.get('state')) ?? list[0])?.id
    states.replaceChildren(...list.map((s) => new Option('状态 · ' + s.name, s.id)))
    states.hidden = !view
    states.value = view ?? ''
    const variants = active.layoutGroup
      ? project.pages.filter((p) => p.layoutGroup === active.layoutGroup)
      : []
    layouts.hidden = variants.length < 2
    $('reset-demo').hidden = !view && !hasMemory
    $('flow-controls').hidden = !view && !hasMemory && layouts.hidden
    layouts.replaceChildren(...variants.map((p) => new Option('布局 · ' + p.name, p.id)))
    layouts.value = active.id
    const options = () => presets.map(([name, w, h], i) => new Option(name + ' ' + dimensions(w, h), i))
    device.replaceChildren(
      new Option('设计尺寸 ' + dimensions(width, height), 'base'),
      ...options(),
      new Option('自定义尺寸', 'custom'),
    )
    comparison.replaceChildren(...options())
    width = size(query.get('width'), width)
    height = size(query.get('height'), height)
    showSize()
  }
  return {
    open,
    resize,
    select,
    anchor,
    corners,
    exit,
    get view() {
      return view
    },
    get mirror() {
      return secondary?.firstChild.contentWindow
    },
  }
}
