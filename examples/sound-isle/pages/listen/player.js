const tracks = [
  ['海面公路', 252],
  ['夏日尽头', 226],
  ['花火与潮汐', 271],
  ['八月的信', 319],
  ['天亮之前', 258],
  ['一座孤岛', 232],
  ['蓝色航线', 245],
  ['回声海湾', 186],
  ['旧梦', 213],
  ['等风停', 276],
]
const get = (id) => document.getElementById(id)
const slider = get('seek')
const pad = (n) => String(n).padStart(2, '0')
const format = (t) => pad(Math.floor(t / 60)) + ':' + pad(t % 60)
let index = 0
const favorites = new Set()
function draw() {
  slider.style.setProperty('--percent', (slider.value / slider.max) * 100 + '%')
  get('elapsed').textContent = format(slider.value)
  get('total').textContent = format(slider.max)
  get('favorite').setAttribute('aria-pressed', favorites.has(index))
}
function change(step) {
  index = (index + tracks.length + step) % tracks.length
  document.querySelector('h1').textContent = tracks[index][0]
  get('order').textContent = pad(index + 1) + ' / ' + tracks.length
  slider.max = tracks[index][1]
  slider.value = 0
  draw()
}
get('previous').onclick = () => change(-1)
get('next').onclick = () => change(1)
get('favorite').onclick = () => {
  if (favorites.has(index)) favorites.delete(index)
  else favorites.add(index)
  draw()
}
slider.oninput = draw
let playing = false
get('toggle').onclick = () => {
  playing = !playing
  get('toggle').setAttribute('aria-pressed', playing)
  get('toggle').setAttribute('aria-label', playing ? '暂停' : '播放')
}
setInterval(() => {
  if (!playing) return
  if (slider.value === slider.max) return change(1)
  slider.stepUp()
  draw()
}, 1000)
draw()
