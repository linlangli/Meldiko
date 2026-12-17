// Image regions use design coordinates; scaling is applied once, by the outer board.
function renderImage(page, flow, board, session, key, from) {
  const detail = Object.hasOwn(page.details ?? {}, key) ? page.details[key] : null
  if (detail) $('title').textContent = detail.name + ' · ' + page.name
  const source = history.state?.from ?? legacy.get(from)?.id ?? from
  if (byId.get(source)?.download) session.sample = source
  const sample = byId.get(session.sample)
  const src = detail?.src ?? page.variants?.[session.sample] ?? page.src
  const regions = {}
  function region(name, h, offset = 0) {
    const node = el('div', undefined, 'image-region')
    node.style.height = h + 'px'
    const img = el('img')
    img.src = media(src)
    img.alt = page.name
    img.style.top = -offset + 'px'
    img.style.height = (page.scroll ? Object.values(page.scroll).reduce((n, i) => n + i) : height) + 'px'
    node.append(img)
    regions[name] = node
    return node
  }
  if (page.scroll) {
    const { top, content, bottom } = page.scroll
    const scroller = el('div', undefined, 'scroll')
    scroller.style.height = height - top - bottom + 'px'
    scroller.tabIndex = 0
    scroller.setAttribute('aria-label', page.name)
    scroller.append(region('content', content, top))
    board.append(region('top', top), scroller, region('bottom', bottom, top + content))
    scroller.scrollTop = session.scroll ?? 0
    scroller.onscroll = () => (session.scroll = scroller.scrollTop)
  } else board.append(region('full', height))

  for (const action of flow.hotspots) {
    const [x, y, w, h] = action.rect
    const hot = button(
      '',
      () => {
        session.scroll = board.querySelector('.scroll')?.scrollTop
        if (action.action === 'back' && !history.state?.from && byId.has(source))
          route({ ...action, target: source })
        else route(action)
      },
      'hot',
    )
    hot.title = action.label ?? byId.get(action.target).name
    hot.setAttribute('aria-label', hot.title)
    Object.assign(hot.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' })
    regions[action.region ?? 'full'].append(hot)
  }

  const extra = $('extras')
  const download = page.download ?? (page.variants && sample?.download)
  if (download) {
    const a = el('a', '查看原图 ↗')
    a.href = media(download)
    a.target = '_blank'
    a.rel = 'noopener'
    extra.append(a)
  }
  if (page.replay) {
    const img = board.querySelector('img')
    const replay = () => (img.src = media(page.replay) + '?play=' + Date.now())
    extra.append(
      button('重播动效', replay),
      button('查看定格', () => (img.src = media(page.src))),
    )
    if (!reduced.matches) replay()
  }
  if (page.motion) extra.append(link('clip-' + page.motion, '查看动效'))
}
