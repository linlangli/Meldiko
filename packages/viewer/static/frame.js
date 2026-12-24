// Runs inside the sandbox. Only the focused frame can activate a parent action.
;(() => {
  const send = (type, value) => parent.postMessage({ meldiko: type, value }, '*')
  let picking = false,
    highlighted
  function setView(value) {
    const root = document.documentElement
    if (!window.meldikoViews?.ids.includes(value) || root.dataset.meldikoState === value) return
    root.dataset.meldikoState = value
    for (const el of document.querySelectorAll('[data-when]')) {
      el.toggleAttribute('data-meldiko-hidden', !el.dataset.when.trim().split(/\s+/).includes(value))
    }
    window.dispatchEvent(new CustomEvent('meldiko:state', { detail: value }))
  }
  function highlight(el) {
    if (highlighted === el) return
    highlighted?.removeAttribute('data-meldiko-highlight')
    highlighted = el
    highlighted?.setAttribute('data-meldiko-highlight', '')
  }
  function candidate(event) {
    const el = event.target
    const control = !event.altKey && el.closest('button,a,[data-action],[role=button]')
    return (control || el).closest('[data-meldiko-ref]')
  }
  function pick(event) {
    const el = candidate(event)
    if (el) send('pick', Number(el.dataset.meldikoRef))
  }
  addEventListener(
    'pointermove',
    (event) => {
      if (picking) highlight(candidate(event))
    },
    true,
  )
  addEventListener(
    'pointerout',
    (event) => {
      if (picking && !event.relatedTarget) highlight(null)
    },
    true,
  )
  // Touch browsers may not dispatch click on a heading or other static text.
  // Let the browser scroll, but consume a tap before it activates a control.
  let touch
  addEventListener(
    'touchstart',
    (event) => {
      touch = picking && event.touches.length === 1 ? event.touches[0] : null
      if (picking) event.stopImmediatePropagation()
    },
    { capture: true, passive: true },
  )
  addEventListener(
    'touchend',
    (event) => {
      if (!picking) return
      event.stopImmediatePropagation()
      const end = event.changedTouches[0]
      if (
        !touch ||
        touch.identifier !== end.identifier ||
        Math.hypot(touch.clientX - end.clientX, touch.clientY - end.clientY) > 8
      )
        return
      event.preventDefault()
      pick(event)
    },
    { capture: true, passive: false },
  )
  // Install before project scripts and intercept activation during selection.
  for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'submit', 'keydown']) {
    addEventListener(
      type,
      (event) => {
        if (!picking) return
        if (event.pointerType !== 'touch') event.preventDefault()
        event.stopImmediatePropagation()
        if (type === 'keydown' && event.key === 'Escape') send('key', 'Escape')
        // Disabled controls receive pointer events but suppress click.
        if (
          type === 'click' ||
          (type === 'pointerup' &&
            event.pointerType !== 'touch' &&
            event.button === 0 &&
            event.target.closest(':disabled'))
        )
          pick(event)
      },
      true,
    )
  }
  const fields = () =>
    [...document.querySelectorAll('input,select,textarea')].filter(
      (el) => !['password', 'file'].includes(el.type),
    )
  const scrollers = () =>
    [document.scrollingElement, ...document.body.querySelectorAll('*')].filter(
      (el) =>
        el === document.scrollingElement ||
        el.scrollHeight > el.clientHeight ||
        el.scrollWidth > el.clientWidth,
    )
  const snapshot = () =>
    send('state', {
      fields: fields().map((el) => [el.value, el.checked]),
      scroll: scrollers().map((el) => [el.scrollLeft, el.scrollTop]),
    })
  let scheduled = false
  function save() {
    if (!scheduled)
      requestAnimationFrame(() => {
        scheduled = false
        snapshot()
      })
    scheduled = true
  }
  function activate(el) {
    snapshot()
    const params = Object.create(null)
    // A form explicitly opts individual fields in. Never forward the whole snapshot.
    if (el.form && el.dataset.pass) {
      for (const name of el.dataset.pass.trim().split(/\s+/)) {
        const field = el.form.elements.namedItem(name)
        if (!field || ['file', 'password'].includes(field.type)) continue
        if (typeof field.value === 'string') params[name] = field.value
      }
    }
    parent.postMessage({ meldiko: 'action', value: el.dataset.action, params }, '*')
  }
  addEventListener('submit', (event) => event.preventDefault())
  addEventListener('click', (event) => {
    const el = event.target.closest('[data-action]')
    if (el && !event.defaultPrevented && !el.matches(':disabled,[aria-disabled=true]')) {
      event.preventDefault()
      activate(el)
    }
    if (event.target.closest('a')) event.preventDefault()
  })
  addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return
    const el = event.target
    if (el.closest('dialog[open]')) return
    if (event.key !== 'Escape' && el.closest('input,textarea,select,[contenteditable]')) return
    if (['Escape', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      event.preventDefault()
      snapshot()
      send('key', event.key)
    } else if (
      ['Enter', ' '].includes(event.key) &&
      el.hasAttribute('data-action') &&
      !el.matches('button,input,a[href]')
    ) {
      event.preventDefault()
      el.click()
    }
  })
  addEventListener('DOMContentLoaded', () => {
    const style = document.createElement('style')
    style.textContent =
      'html[data-hints] [data-action]{outline:2px dashed #6559fc!important; outline-offset:-2px;box-shadow:inset 0 0 0 100vmax #7161ff20!important}html{scrollbar-width:none}::-webkit-scrollbar{display:none}'
    if (window.meldikoViews) style.textContent += '[data-meldiko-hidden]{display:none!important}'
    document.head.append(style)
    setView(window.meldikoViews?.initial)
    const pickerStyle = document.createElement('style')
    pickerStyle.textContent =
      'html[data-meldiko-picking] *{cursor:crosshair!important}html[data-meldiko-picking] [data-meldiko-highlight]{outline:2px solid #6559fc!important;outline-offset:-2px!important;box-shadow:inset 0 0 0 100vmax #7161ff22!important}'
    document.head.append(pickerStyle)
    for (const el of document.querySelectorAll('[data-action]')) {
      if (el.tabIndex < 0 && !el.hasAttribute('tabindex')) el.tabIndex = 0
      if (!el.matches('button,input,a[href]') && !el.hasAttribute('role')) el.setAttribute('role', 'button')
    }
    const animations = window.meldikoMotions
    for (const el of document.querySelectorAll('[data-motion]')) {
      const { clip, loop, cover } = animations[el.dataset.motion]
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
      const player = lottie.loadAnimation({
        container: el,
        renderer: 'svg',
        loop,
        autoplay: !reduce,
        animationData: structuredClone(clip),
      })
      const finish = () => el.setAttribute('data-finished', '')
      player.addEventListener('complete', finish)
      if (reduce) {
        player.goToAndStop(cover, true)
        finish()
      }
      if (el.matches('button:not([data-action])')) {
        el.addEventListener('click', () => {
          el.removeAttribute('data-finished')
          player.goToAndPlay(0, true)
        })
      }
    }
  })
  addEventListener('message', (event) => {
    if (event.source !== parent || event.data?.meldiko !== 'init') return
    const { state, hints, params } = event.data
    picking = !!event.data.picking
    document.documentElement.toggleAttribute('data-meldiko-picking', picking)
    if (!picking) highlight(null)
    document.documentElement.toggleAttribute('data-hints', hints)
    if (params) {
      for (const el of document.querySelectorAll('output[data-bind]')) {
        const name = el.dataset.bind
        if (Object.hasOwn(params, name) && typeof params[name] === 'string') el.value = params[name]
      }
    }
    setView(event.data.view)
    if (!state) return
    fields().forEach((el, i) => {
      if (!state.fields[i]) return
      const [value, checked] = state.fields[i]
      if (el.value === value && el.checked === checked) return
      el.value = value
      if (checked !== undefined) el.checked = checked
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
    scrollers().forEach((el, i) => {
      const pair = state.scroll[i]
      if (pair) el.scrollTo({ left: pair[0], top: pair[1], behavior: 'instant' })
    })
  })
  addEventListener('load', async () => {
    await document.fonts.ready
    send('ready')
    addEventListener('scroll', save, true)
    addEventListener('input', save)
    addEventListener('change', save)
  })
})()
