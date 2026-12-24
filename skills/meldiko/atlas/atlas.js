const $ = (id) => document.getElementById(id)
const canvas = $('canvas')
const ids = Object.keys(studies)
let narrow = matchMedia('(max-width: 630px)').matches
for (const [i, id] of ids.entries()) {
  const link = document.createElement('a')
  link.href = '#' + id
  link.innerHTML = '<span>' + String(i + 1).padStart(2, '0') + '</span>' + studies[id].category
  $('categories').append(link)
  $('chooser').add(new Option(studies[id].category, id))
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
  const item = studies[id]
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
addEventListener('hashchange', display)
new ResizeObserver(fit).observe($('stage'))
display()
