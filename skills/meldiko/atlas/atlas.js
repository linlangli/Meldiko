const $ = (id) => document.getElementById(id)
const canvas = $('canvas')
const scenes = Object.keys(studies)
const styles = looks.map((item) => item.id)
const catalog = { ...studies, ...Object.fromEntries(looks.map((item) => [item.id, item])) }
const ids = [...scenes, ...styles]
let narrow =
  new URLSearchParams(location.search).get('view') === 'mobile' || matchMedia('(max-width: 630px)').matches
let mistake = false
function showLesson(item) {
  canvas.classList.toggle('mistake', mistake)
  $('mistake').setAttribute('aria-pressed', String(mistake))
  $('mistake').textContent = mistake ? '恢复样稿' : '查看反例'
  $('lesson').textContent = mistake
    ? item.mistake
    : '切换同一界面的呈现方式，对照' + item.compare + '的变化。'
}
for (const [collection, label] of [
  [scenes, '产品场景'],
  [styles, '视觉风格'],
]) {
  const group = document.createElement('optgroup')
  group.label = label
  for (const id of collection) group.append(new Option(catalog[id].category, id))
  $('chooser').append(group)
}
let active
const last = new Map([
  [scenes, scenes[0]],
  [styles, styles[0]],
])
$('scenes').onclick = () => (location.hash = last.get(scenes))
$('styles').onclick = () => (location.hash = last.get(styles))
function list(id) {
  const collection = styles.includes(id) ? styles : scenes
  last.set(collection, id)
  if (collection === active) return
  active = collection
  $('scenes').setAttribute('aria-pressed', String(active === scenes))
  $('styles').setAttribute('aria-pressed', String(active === styles))
  $('categories').replaceChildren()
  for (const [i, key] of collection.entries()) {
    const link = document.createElement('a')
    link.href = '#' + key
    link.innerHTML = '<span>' + String(i + 1).padStart(2, '0') + '</span>' + catalog[key].category
    $('categories').append(link)
  }
  $('categories').scrollTop = 0
}
function fit() {
  const width = narrow ? 350 : 800,
    height = narrow ? 512 : 480
  const available = $('stage').clientWidth - 2 * parseFloat(getComputedStyle($('stage')).paddingLeft)
  const scale = Math.min(available / width, narrow ? 1 : 1.3)
  Object.assign(canvas.style, {
    width: width + 'px',
    height: height + 'px',
    transform: 'scale(' + scale + ')',
  })
  Object.assign($('sizer').style, { width: width * scale + 'px', height: height * scale + 'px' })
  $('dimensions').textContent = width + ' × ' + height + '　·　静态样稿'
}
function display() {
  const id = ids.find((k) => location.hash === '#' + k) ?? ids[0]
  const item = catalog[id]
  list(id)
  $('application').hidden = !item.transfer
  $('transfer').textContent = item.transfer ? item.transfer + item.avoid : ''
  showLesson(item)
  $('mistake').onclick = () => {
    mistake = !mistake
    showLesson(item)
  }
  $('chooser').value = id
  for (const link of $('categories').children) {
    if (link.hash === '#' + id) link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  $('wide').setAttribute('aria-pressed', String(!narrow))
  $('narrow').setAttribute('aria-pressed', String(narrow))
  $('name').textContent = item.title
  $('focusTitle').textContent = narrow ? '窄屏取舍' : '首屏焦点'
  $('focus').textContent = narrow ? item.mobile : item.focus
  for (const key of ['composition', 'material']) $(key).textContent = item[key]
  $('credit').innerHTML =
    id === 'portfolio'
      ? '<a href="https://commons.wikimedia.org/wiki/File:Lena_River_Delta.jpg" target="_blank" rel="noreferrer">影像来自 NASA / USGS · Earth as Art ↗</a>'
      : 'Meldiko　/　原创示例'
  $('palette').replaceChildren()
  const roles = { paper: '底色', ink: '正文', muted: '辅助', accent: '强调', onAccent: '强调底上的字' }
  $('copy-status').textContent = '点击色块复制'
  for (const [key, value] of Object.entries(item.palette)) {
    canvas.style.setProperty('--' + key, value)
    const button = document.createElement('button')
    button.innerHTML = '<i></i>' + roles[key] + '<code>' + value + '</code>'
    button.firstChild.style.background = value
    button.onclick = async () => {
      try {
        await navigator.clipboard.writeText(value)
        $('copy-status').textContent = '已复制 ' + value
      } catch {
        $('copy-status').textContent = '请手动复制 ' + value
      }
    }
    $('palette').append(button)
  }
  const { title, body, leading } = item.type
  const sizes = item.type.sizes.slice()
  if (narrow && item.type.mobileTitle) sizes[0] = item.type.mobileTitle
  for (const [key, value] of Object.entries({
    title,
    body,
    leading,
    displaySize: sizes[0] + 'px',
    textSize: sizes[1] + 'px',
    caption: sizes[2] + 'px',
  }))
    canvas.style.setProperty('--' + key, value)
  $('fonts').replaceChildren()
  for (const [i, text] of ['标题 Aa', '正文 Aa', '注释 Aa'].entries()) {
    const row = document.createElement('div')
    row.innerHTML = '<span>' + text + '</span><small>' + sizes[i] + '</small>'
    row.firstChild.style.font = Math.min(sizes[i], 27) + 'px/1.65 ' + (i ? body : title)
    $('fonts').append(row)
  }
  const info = document.createElement('small')
  info.textContent =
    '标题 ' + title.replaceAll('"', '') + '　/　正文 ' + body.replaceAll('"', '') + '　/　行高 ' + leading
  $('fonts').append(info)
  canvas.replaceChildren($(id).content.cloneNode(true))
  if (narrow)
    for (const svg of canvas.querySelectorAll('[data-mobile-viewbox]'))
      svg.setAttribute('viewBox', svg.dataset.mobileViewbox)
  fit()
}
$('wide').onclick = () => {
  narrow = false
  display()
}
$('narrow').onclick = () => {
  narrow = true
  display()
}
$('chooser').onchange = () => (location.hash = $('chooser').value)
addEventListener('hashchange', () => {
  mistake = false
  display()
})
new ResizeObserver(fit).observe($('stage'))
display()
