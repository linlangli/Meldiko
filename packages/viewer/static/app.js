const { project, flows, motions, covers } = design
const $ = (id) => document.getElementById(id)
let { width, height } = project.viewport
const byId = new Map(project.pages.map((p) => [p.id, p]))
const legacy = new Map(project.pages.filter((p) => p.number).map((p) => [String(p.number), p]))
const sections = new Map()
const labels = new Map()
const order = []
const sessions = new Map()
const memory = new Map()
const bar = $('bar'),
  gallery = $('gallery'),
  detail = $('detail'),
  board = $('board')
const dialog = $('search'),
  query = $('query')
const hints = $('hints')
const picker = $('pick'),
  locationDialog = $('location')
let picking = false
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
let active, frame, current, lastGallery, locateClip
// History entries can survive a reload, while the in-memory page snapshots cannot.
const sessionKey = () => crypto.randomUUID?.() ?? Math.random().toString(36).slice(2)
history.scrollRestoration = 'manual'

function el(tag, text, cls) {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  if (cls) node.className = cls
  return node
}
function link(hash, text, cls) {
  const a = el('a', text, cls)
  a.href = '#' + hash
  return a
}
function button(text, action, cls) {
  const b = el('button', text, cls)
  b.onclick = action
  return b
}
function media(file) {
  return 'media/' + file.split('/').map(encodeURIComponent).join('/')
}
function num(page) {
  return String(page.number ?? order.indexOf(page.id) + 1).padStart(2, '0')
}
function pageLink(id) {
  return 'page-' + id
}

function buildGallery() {
  document.title = project.name + ' · Meldiko'
  const icon = el('link')
  icon.rel = 'icon'
  icon.href = project.icon ? media(project.icon) : 'viewer/meldiko.svg'
  document.head.append(icon)
  if (project.icon) {
    const logo = el('img')
    logo.alt = ''
    logo.src = icon.href
    $('project').append(logo)
  }
  $('project').append(el('span', project.name))
  $('find').querySelector('kbd').textContent = navigator.platform.includes('Mac') ? '⌘ K' : 'Ctrl K'
  for (const section of project.sections) {
    const node = el('section'),
      head = el('div', undefined, 'section-head')
    const nav = link(section.id, section.name)
    $('categories').append(nav)
    sections.set(section.id, { node, nav })
    const count = section.groups.reduce((n, g) => n + g.pages.length, 0)
    const sizes = new Set(
      section.groups
        .flatMap((g) => g.pages)
        .map((id) => {
          const size = byId.get(id).viewport ?? project.viewport
          return size.width + ' × ' + size.height
        }),
    )
    head.append(
      el('h2', section.name),
      el('small', count + ' 张画板'),
      el('small', sizes.size === 1 ? [...sizes][0] : '多种尺寸', 'dimensions'),
    )
    const tabs = el('nav', undefined, 'tabs')
    if (section.groups.length > 1) head.append(tabs)
    node.append(head)
    for (const group of section.groups) {
      const tab = link(group.id, group.name)
      tabs.append(tab)
      const grid = el('div', undefined, 'grid')
      grid.setAttribute('role', 'group')
      grid.setAttribute('aria-label', group.name)
      grid.style.setProperty(
        '--columns',
        group.pages.some((id) => {
          const size = byId.get(id).viewport ?? project.viewport
          return size.width > size.height
        })
          ? 2
          : group.pages.length <= 3
            ? 3
            : 4,
      )
      sections.set(group.id, { node: grid, head, nav, tab })
      for (const id of group.pages) {
        const page = byId.get(id)
        order.push(id)
        labels.set(id, { section, group })
        const card = link(pageLink(id), undefined, 'tile')
        card.id = 'tile-' + id
        const caption = el('h3')
        caption.append(el('span', num(page)), page.name)
        const img = el('img')
        img.src = covers[id].split('/').map(encodeURIComponent).join('/')
        img.alt = ''
        const size = page.viewport ?? project.viewport
        img.width = size.width
        img.height = size.height
        card.style.setProperty('--card-width', Math.max(size.width, 320) + 'px')
        card.style.setProperty('--corners', preview.corners(size.width, size.height))
        if (order.length > 4) {
          img.loading = 'lazy'
          img.decoding = 'async'
        }
        card.append(caption, img)
        grid.append(card)
      }
      node.append(grid)
    }
    $('library').append(node)
  }
  if (motions.items.length) {
    const nav = link('motion', '动效')
    $('categories').append(nav)
    $('motion').hidden = false
    sections.set('motion', { node: $('motion'), nav })
    locateClip = setupMotion(design)
  }
}

function mark(anchor) {
  if (!anchor || anchor.hasAttribute('aria-current')) return
  const nav = anchor.parentNode
  nav.querySelector('[aria-current]')?.removeAttribute('aria-current')
  anchor.setAttribute('aria-current', 'location')
  const rect = anchor.getBoundingClientRect(),
    bounds = nav.getBoundingClientRect()
  if (rect.left < bounds.left || rect.right > bounds.right)
    nav.scrollLeft += rect.left - bounds.left - (bounds.width - rect.width) / 2
}
function highlight() {
  if (active) return
  let selected = sections.values().next().value
  for (const item of sections.values()) {
    if (item.node.getBoundingClientRect().top <= bar.offsetHeight + (item.head?.offsetHeight ?? 0) + 4)
      selected = item
  }
  mark(selected.nav)
  mark(selected.tab)
}
function jump(node, head, smooth = false) {
  const y = node.getBoundingClientRect().top + scrollY - bar.offsetHeight - (head?.offsetHeight ?? 0)
  scrollTo({ top: Math.max(0, y), behavior: smooth && !reduced.matches ? 'smooth' : 'instant' })
  highlight()
}

const preview = setupPreview()
let scheduled = false
addEventListener(
  'scroll',
  () => {
    if (active) return
    current.y = scrollY
    if (!scheduled)
      requestAnimationFrame(() => {
        scheduled = false
        highlight()
      })
    scheduled = true
  },
  { passive: true },
)
addEventListener('resize', highlight)

function visit(hash, replace = false, params) {
  if (!active) current.y = scrollY
  const state = { key: sessionKey(), from: replace ? undefined : active?.id }
  history[replace ? 'replaceState' : 'pushState'](state, '', '#' + hash)
  // Only this entry sees the values. They never go into the URL or history.state.
  if (params) sessions.set(state.key, { params })
  render(true)
}
function route(action, params = {}) {
  for (const name of action.save ?? []) {
    if (Object.hasOwn(params, name) && typeof params[name] === 'string') memory.set(name, params[name])
  }
  if (action.action === 'state') {
    current.params = { ...current.params, ...params }
    preview.select(action.target)
    return
  }
  if (action.action === 'back' && history.state?.from) {
    history.back()
    return
  }
  const target =
    preview.anchor(byId.get(action.target), action.state) +
    (action.detail ? '~' + action.detail + '~' + (active.number ?? active.id) : '')
  visit(target, action.action === 'back', action.action === 'go' ? params : undefined)
}
function handleKey(key) {
  if (!active) return
  if (picking && key === 'Escape') return setPicking(false)
  if (key === 'Escape' && !$('end-fullscreen').hidden) return preview.exit()
  if (key === 'Escape') visit('all')
  if (key === 'ArrowLeft') $('prev').click()
  if (key === 'ArrowRight') $('next').click()
}
function sendFrame(restore = false, mirrorOnly = false) {
  if (!frame) return
  const shared = {}
  for (const name of flows[active.id].reads ?? []) if (memory.has(name)) shared[name] = memory.get(name)
  const message = {
    meldiko: 'init',
    hints: hints.checked,
    view: preview.view,
    params: { ...current.params, ...shared },
  }
  if (!mirrorOnly)
    frame.contentWindow?.postMessage({ ...message, picking, state: restore ? current.frame : null }, '*')
  // Another design shares the viewport and matching named state only.
  if (preview.compared) {
    const list = flows[preview.compared].states ?? []
    const view = list.find((s) => s.id === preview.view) ?? list[0]
    preview.mirror.postMessage({ meldiko: 'init', hints: hints.checked, view: view?.id, params: {} }, '*')
  } else preview.mirror?.postMessage({ ...message, state: current.frame }, '*')
}
function setPicking(enabled) {
  picking = enabled
  picker.setAttribute('aria-pressed', String(enabled))
  picker.querySelector('span').textContent = enabled ? '取消定位' : '定位元素'
  $('home').textContent = enabled ? '取消定位' : '← 返回总览'
  $('shortcuts').hidden = enabled
  $('pick-tip').textContent = enabled ? '点击画板，按住 Alt 可选子元素，Esc 取消' : '选中后可复制修改位置'
  sendFrame()
  if (enabled) $('stage').scrollIntoView({ block: 'nearest' })
}
picker.onclick = () => setPicking(!picking)
function showReference(index) {
  if (!picking || !Number.isSafeInteger(index)) return
  const ref = design.refs[design.locations[active.id]?.[index]]
  if (!ref) return
  setPicking(false)
  $('selection').textContent = [
    active.name,
    ref.component && `共享组件 ${ref.component}（第 ${ref.instance} 处）`,
    ref.selector.startsWith('@') ? `<${ref.tag}> 元素` : ref.selector,
  ]
    .filter(Boolean)
    .join(' · ')
  $('reference-details').open = false
  $('reference').value = JSON.stringify({
    project: project.id,
    page: active.id,
    ...ref,
    ...(preview.view && { state: preview.view }),
    viewport: [width, height],
  })
  $('copy-status').textContent = '复制后粘贴给 Agent，并说明希望怎样修改。'
  locationDialog.showModal()
}
$('dismiss').onclick = () => locationDialog.close()
$('reselect').onclick = () => {
  locationDialog.close()
  setPicking(true)
}
$('copy').onclick = async () => {
  const field = $('reference')
  try {
    await navigator.clipboard.writeText(field.value)
    $('copy-status').textContent = '已复制，可粘贴给 Agent。'
  } catch {
    $('reference-details').open = true
    field.focus()
    field.select()
    $('copy-status').textContent = '位置已选中，请按 ⌘C 或 Ctrl+C 复制。'
  }
}
addEventListener('message', (event) => {
  if (frame && preview.mirror && event.source === preview.mirror && event.data?.meldiko === 'ready')
    return sendFrame(false, true)
  if (!frame || event.source !== frame.contentWindow) return
  const { meldiko, value } = event.data ?? {}
  if (meldiko === 'ready') sendFrame(true)
  if (meldiko === 'pick') showReference(value)
  if (meldiko === 'key') handleKey(value)
  if (meldiko === 'state') {
    current.frame = value
    if (preview.mirror) sendFrame(false, true)
  }
  if (meldiko === 'action' && !picking && !locationDialog.open) {
    const trigger = flows[active.id].triggers.find((t) => t.element === value)
    if (trigger) route(trigger, event.data.params)
  }
})
hints.onchange = () => {
  board.classList.toggle('hints', hints.checked)
  sendFrame()
}

function showPage(page, key, from) {
  const index = order.indexOf(page.id)
  const { section, group } = labels.get(page.id)
  mark(sections.get(section.id).nav)
  $('position').textContent = [section.name, group.name, num(page) + ' / ' + order.length].join('  /  ')
  $('title').textContent = page.name
  $('note').textContent = page.note ?? ''
  $('extras').replaceChildren()
  const related = $('related')
  related.replaceChildren()
  const flow = flows[page.id]
  if (flow.related.length) {
    const links = el('div', undefined, 'tools')
    for (const id of flow.related) links.append(link(pageLink(id), byId.get(id).name))
    related.append(el('h3', '相关画板'), links)
  }
  $('prev').disabled = index === 0
  $('next').disabled = index === order.length - 1
  $('prev').onclick = () => visit(pageLink(order[index - 1]))
  $('next').onclick = () => visit(pageLink(order[index + 1]))
  if (page.kind === 'html') {
    frame = el('iframe')
    frame.title = page.name
    frame.setAttribute('sandbox', 'allow-scripts')
    frame.src = 'boards/' + page.id + '.html'
    board.append(frame)
  } else {
    renderImage(page, flow, board, current, key, from)
  }
  hints.onchange()
  preview.resize()
  scrollTo(0, 0)
}

function render(fresh = false) {
  if (!history.state?.key) history.replaceState({ key: sessionKey() }, '')
  const state = history.state
  if (!sessions.has(state.key)) sessions.set(state.key, {})
  current = sessions.get(state.key)
  const [path, options] = location.hash.slice(1).split('?')
  const [hash, key, from] = path.split('~')
  const previous = active
  active = hash.startsWith('page-') ? byId.get(hash.slice(5)) : legacy.get(String(Number(hash)))
  frame = null
  if (picking) setPicking(false)
  if (locationDialog.open) locationDialog.close()
  if ($('standards-dialog').open) $('standards-dialog').close()
  $('review').hidden = active?.kind !== 'html'
  board.replaceChildren()
  detail.hidden = !active
  preview.open(new URLSearchParams(options))
  gallery.hidden = Boolean(active)
  $('find').hidden = Boolean(active)
  $('standards').hidden = Boolean(active)
  $('home').hidden = !active
  if (dialog.open) dialog.close()
  if (active) {
    showPage(active, key, from)
    return
  }
  const section = sections.get(hash)
  if (current.y !== undefined) scrollTo(0, current.y)
  else if (section) jump(section.node, section.head, fresh && !previous)
  else if (hash.startsWith('clip-')) locateClip?.(hash.slice(5))
  else if (previous) {
    if (lastGallery) scrollTo(0, lastGallery.y ?? 0)
    else $('tile-' + previous.id).scrollIntoView({ block: 'center' })
    $('tile-' + previous.id).focus({ preventScroll: true })
  } else scrollTo(0, 0)
  lastGallery = current
  highlight()
}

function results() {
  const value = query.value.trim().toLowerCase().replace(/^#/, '')
  const list = $('results')
  list.replaceChildren()
  function row(hash, name, kind) {
    const a = link(hash, name)
    a.append(el('small', kind))
    list.append(a)
  }
  for (const id of order) {
    const page = byId.get(id),
      { section, group } = labels.get(id)
    const match = /^\d+$/.test(value)
      ? Number(num(page)) === Number(value)
      : [pageLink(id), page.name, section.name, group.name].join(' ').toLowerCase().includes(value)
    if (match) row(pageLink(id), num(page) + '　' + page.name, section.name)
  }
  for (const m of motions.items) {
    const hash = 'clip-' + m.id
    if ([hash, m.cat, m.name, '动效'].join(' ').toLowerCase().includes(value)) row(hash, m.name, '动效')
  }
  if (!list.children.length) list.append(el('p', '没有匹配的画板或动效'))
  list.scrollTop = 0
}
function find() {
  query.value = ''
  results()
  dialog.showModal()
  query.focus()
}
$('find').onclick = find
$('cancel').onclick = () => dialog.close()
$('home').onclick = () => (picking ? setPicking(false) : visit('all'))
query.oninput = results
query.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.isComposing) {
    e.preventDefault()
    $('results').querySelector('a')?.click()
  }
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]')
  if (!a || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
  e.preventDefault()
  visit(a.hash.slice(1))
})
addEventListener('keydown', (e) => {
  if (dialog.open || locationDialog.open || $('standards-dialog').open || e.isComposing) return
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    find()
  } else if (
    !e.metaKey &&
    !e.ctrlKey &&
    !e.altKey &&
    (e.key === 'Escape' || !e.target.matches('input,select,textarea'))
  )
    handleKey(e.key)
})
addEventListener('popstate', () => render())
buildGallery()
render()
