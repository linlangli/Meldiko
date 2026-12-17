function setupMotion({ motions, clips }) {
  const root = $('motion'),
    grid = root.querySelector('.motion-grid')
  const filters = root.querySelector('.filters'),
    loop = $('loop'),
    play = $('play')
  const groups = new Map([['全部', motions.items]])
  if (motions.featured.length)
    groups.set(
      '精选',
      motions.featured.map((id) => motions.items.find((m) => m.id === id)),
    )
  for (const m of motions.items) {
    if (!groups.has(m.cat)) groups.set(m.cat, [])
    if (!groups.get(m.cat).includes(m)) groups.get(m.cat).push(m)
  }
  let autoplay = !reduced.matches
  loop.checked = autoplay
  const players = new Map()
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const controller = players.get(entry.target)
      controller?.visible(entry.isIntersecting)
    }
  })
  const updatePlay = () =>
    (play.textContent = [...players.values()].some((p) => p.playing) ? '全部暂停' : '全部播放')
  function cardFor(m) {
    const clip = clips[m.id]
    const card = el('article'),
      stage = el('div', undefined, 'art'),
      track = el('input')
    card.id = 'animation-' + m.id
    track.type = 'range'
    track.min = 0
    track.max = Math.ceil(clip.op - clip.ip) - 1
    track.value = autoplay ? 0 : m.cover
    track.setAttribute('aria-label', m.name + '帧')
    const actions = el('div', undefined, 'tools')
    const toggle = button('', () => controller.set(!controller.playing))
    const file = button('下载 JSON', () => {
      const a = el('a')
      const url = URL.createObjectURL(new Blob([JSON.stringify(clip)], { type: 'application/json' }))
      a.href = url
      a.download = m.id + '.json'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    })
    actions.append(toggle, file)
    const duration = ((clip.op - clip.ip) / clip.fr).toFixed(1)
    card.append(
      el('h3', m.name),
      el('small', m.cat + ' · ' + duration + ' s · ' + (m.loop ? '循环' : '单次')),
      stage,
      track,
      el('p', m.desc),
      actions,
    )
    let player,
      visible = false
    const controller = {
      playing: autoplay,
      set(on, restart = false) {
        controller.playing = on
        toggle.textContent = on ? '暂停' : '播放'
        if (restart || (on && Number(track.value) >= Number(track.max))) track.value = 0
        if (player) {
          player.setSpeed(Number($('speed').value))
          if (visible && on) player.goToAndPlay(Number(track.value), true)
          else player.goToAndStop(Number(track.value), true)
        }
        updatePlay()
      },
      visible(value) {
        visible = value
        if (!player && visible) {
          player = lottie.loadAnimation({
            container: stage,
            renderer: 'svg',
            animationData: structuredClone(clip),
            autoplay: false,
            loop: loop.checked,
          })
          player.addEventListener('enterFrame', (e) => (track.value = Math.floor(e.currentTime)))
          player.addEventListener('complete', () => controller.set(false))
        }
        controller.set(controller.playing)
      },
      sync() {
        if (player) {
          player.loop = loop.checked
          player.setSpeed(Number($('speed').value))
        }
      },
      destroy() {
        player?.destroy()
      },
    }
    track.oninput = () => controller.set(false)
    controller.set(autoplay)
    players.set(card, controller)
    grid.append(card)
    observer.observe(card)
  }
  function show(name) {
    observer.disconnect()
    for (const p of players.values()) p.destroy()
    players.clear()
    grid.replaceChildren()
    for (const b of filters.children) b.setAttribute('aria-pressed', b.dataset.group === name)
    groups.get(name).forEach(cardFor)
    updatePlay()
  }
  for (const [name, items] of groups) {
    const b = button(name + ' ' + items.length, () => {
      show(name)
      jump(root)
    })
    b.dataset.group = name
    filters.append(b)
  }
  play.onclick = () => {
    autoplay = ![...players.values()].some((p) => p.playing)
    for (const p of players.values()) p.set(autoplay)
  }
  $('restart').onclick = () => {
    autoplay = true
    for (const p of players.values()) p.set(true, true)
  }
  $('theme').onclick = () =>
    ($('theme').textContent = root.classList.toggle('dark') ? '浅色背景' : '深色背景')
  $('speed').onchange = loop.onchange = () => players.forEach((p) => p.sync())
  show('全部')
  return (id) => {
    if (!$('animation-' + id)) show('全部')
    const card = $('animation-' + id)
    if (card) jump(card, root.querySelector('.section-head'))
  }
}
