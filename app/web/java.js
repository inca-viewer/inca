const VIEW_MIN = 8,
  VIEW_MAX = 300,
  WIDTH_MIN = 40,
  WIDTH_DEF = 792, // default page width
  ZOOM_MAX = 8 // page width floor is a fixed 40px (no defined thumb min in px); top is window-20
let wheel = 0 // wheel count
let wheelDir = 0 // wheel direction
let index = 1 // thumb index (e.g. thumb14)
let listView = 0 // list or thumb view
let filt = 0 // media list filter
let sLet = 0 // search letter (0 = A), remembers the last opened letter
let playlist // full .m3u filepath
let captions = 0 // captions enabled
let type = '' // audio, video, image, document...
let cue = 0 // cue time
let cues = '' // list of cue actions at media times
let playing = 0 // myPlayer active
let thumbSheet = 0 // 6x6 thumbsheet mode
let sheets = 0 // htm thumbs show 6x6 sheets
let mouseDown = 0 // state is cleared after mouseup
let lastClick = 0 // state is preserved after mouseup
let lastMedia = 0 // previous media
let lastSeek = 0 // previous media time
let hoverSeek = -1 // time a click on the seekbar would go to (-1 = cursor not on it)
let start = 0 // start time
let defStart = 0 // default start
let longClick = 0 // state is preserved
let gesture = 0 // click and slide event
let titleEnd = 0 // a title long click ends editing on release
let selected = '' // list of selected media in page
let overMedia = 0 // over thumb or myPlayer
let overTitle = 0 // text input fields, allow cut paste
let overEditor = 0 // over editor panel
let editing = 0 // 1 = over textarea 2 = editing
let incaBusy = 0 // messaging to server
let incaBusyAt = 0 // when it started
let Zindex = 1 // element zIndex
let rect // element dimensions
let size = 0 // file size (from inca)
let dur = 0 // duration (from inca)
let rate = 1 // myPlayer speed
let skinny = 1 // media width
let zoom = 1 // context myPic zoom
let xw = 0.5 // cursor over window ratio
let yw = 0.5
let xm = 0 // cursor over media ratio
let ym = 0
let xPos = 0 // cursor xy in pixels
let yPos = 0
let xRef = 0 // click cursor xy
let oskDown = 0 // the press started inside the on-screen keyboard: that press drags it, wherever the pointer goes
let yRef = 0
let cursor = 0 // hide cursor timer
let delay = 0 // delay timer events
let aspect = 1 // media width to height ratio
let mediaX = 0 // centre of myPlayer
let mediaY = 0
let xyz = [] // thumbSheet x,y scaleY
let folder = '' // browser tab name = media folder
let defRate = 1 // default speed
let defMute = 0 // default mute
let defPause = 0 // default pause state
const MODELS = { myChatterbox: 'chatterbox', myKitten: 'kitten', myQwen: 'qwen', myZonos: 'zonos', myElevenLabs: 'elevenlabs' }
let defModel = 'chatterbox' // default voice model (long click in the editor menu), shown red
let pitch = 0 // default pitch
let lastIndex = 0 // for lazy loading more
let end = 0
let sheetUrl = '' // thumbSheet url
let overBlock = '' // caption editor block
let progress = 0 // player progress in block
let more = 0
let clickMedia = ''
let lastId = ''
let listSize = 0
let favIndex = -1
let matchIndex = -1
let searchTerm = ''
let blocks = []
let lastBlock = 0
let openAtTime = null // Caption from the context menu while playing: open the editor at the caption showing now
let lastVoice = ''
let ccTimer = 0, ccArm = null, ccFav = null, ccPop = null // cc icon caption popup
let editingBlock = null
let ctxBlock = null // block under the last right click (context menu target)
let originalPlayerSrc = ''
let seekTimer = 0 // hide myPic
let syncPlay = 0
let userPlay = 0
let crawl = 0 // crawl to next block
let predictBuffer = ''
let predictor = { words: {} }
let currentPreviewItem = null
let server = 'http://localhost:3000/'
let projectMedia = { defaultSrc: null, ui: {} }
let scaleY = innerHeight > innerWidth ? 0.65 : 0.55 // myPlayer height (screen ratio)
let timeout = 0
let overTimer = 0
let matches = 0
let undo = [] // undo snapshots (caption JSON)
let repl = [] // find & replace: [block, old text]
let voices = []
let lastJobId = 0
let faceZoom = 1
let faceWheeled = 0 // a wheel zoom happened during this press on a face
let offset = 0
let nudgeAt = 0,
  nudgeEnd = 0 // last wheel nudge: time, end side
let crop = 0

let entry = document.createElement('div') // dummy thumb container
let thumb = document.createElement('div') // . thumb element
let title = document.createElement('div') // . title element
let favicon = document.createElement('div') // favorite or cc icon
let myVoice = document.createElement('audio')
let intervalTimer = setInterval(timerEvent, 94) // background tasks every 94mS

const ribbon = document.querySelector('#ribbon')
const viewport = document.querySelector('#viewport')
const mediaHeader = document.querySelector('#media-header > .header')
const mediaContent = document.querySelector('#media-header .dropdown-content')
const searchHeader = document.querySelector('#search-header')
const searchInput = document.querySelector('#caption-search-input')
const matchCountSpan = document.querySelector('#search-match-count')
const myPlayerWrap = document.getElementById('myPlayerWrap')
const myCentre = Object.assign(document.createElement('div'), { id: 'myCentre' }) // tight centre group: width, cancel, undo
document.getElementById('media-header').after(myCentre)
myCentre.append(myCancel)
myCancel.before(Object.assign(document.createElement('a'), { id: 'myEdWidth', innerHTML: '|&harr;|' })) // editor width control
const myUndo = Object.assign(document.createElement('div'), {
  id: 'myUndo',
  innerHTML: '<a>&#x21B6;</a><div class="undo-list"></div>'
})
myCancel.after(myUndo) // undo dropdown, rows built on hover
const myTimes = Object.assign(document.createElement('div'), { id: 'myTimes', innerHTML: '<span></span><span></span>' })
document.body.append(myTimes) // start / end under myPlayer
const searchOv = Object.assign(document.createElement('div'), { id: 'search-ov' }) // replace mode colours
searchInput.after(searchOv)
searchOv.style.font = getComputedStyle(searchInput).font

document.addEventListener('mousedown', Click)
document.addEventListener('mouseup', mouseUp)
function titleFind(el) {
  // a title being edited (long click) with a word selected: the helper's long-click search may copy it and search for it
  const f = el?.closest?.('textarea.title')
  return !!f && overTitle == 2 && f.selectionStart != f.selectionEnd
}
document.addEventListener(
  'copy',
  e => {
    // the helper's long-click search sends ^c after 300ms; block that in inputs so it doesn't start a search
    if (mouseDown && longClick && e.target.closest?.('input,textarea') && !titleFind(e.target)) e.preventDefault()
  },
  true
)
document.addEventListener('mousemove', mouseMove)
addEventListener('blur', releaseMouse)
addEventListener('pagehide', releaseMouse)
document.addEventListener('keydown', keyDown)
myContent.addEventListener('scroll', () => {
  seekTimer = cursor = 0
  if (ccPop) closeCcPop()
})
const flip = myBody.classList.contains('top') // the menu is at the top unless setup "Menu at bottom" is on
function padTop() {
  const bottom = id => document.getElementById(id)?.getBoundingClientRect().bottom || 0
  // top layout: the first row starts below the lowest of the bar, its fade and the ribbons (not the music bar, which is in the gap above); a title sits 0.9em above its entry
  const title = flip && myView.querySelector(':scope > .entry > .title')
  const over = title
    ? Math.max(0, title.parentElement.getBoundingClientRect().top - title.getBoundingClientRect().top)
    : 0
  myView.style.paddingTop = flip
    ? 4 + over + Math.max(...['z1', 'z2', 'myPanel', 'myRibbon2'].map(bottom)) + 'px'
    : Math.max(0, innerHeight - 0.46 * screen.height) + 'px'
}
padTop()
addEventListener('resize', padTop)
if (flip) addEventListener('load', padTop)
function barLine() {
  barLine.y = z1.getBoundingClientRect()[flip ? 'bottom' : 'top']
} // the bar's edge facing the thumbs: thumbs beyond it are hidden
const beyond = y => (flip ? y < barLine.y : y > barLine.y)
function underBar() {
  return !playing && beyond(yPos) && !myNav.style.display
} // pointer over the bar, not the thumbs under it
barLine()
addEventListener('resize', barLine)
document.addEventListener('dragstart', () => (gesture = 1))
for (const d of [myUndo, mediaHeader.parentElement]) {
  d.addEventListener('mouseleave', dropLeave)
  d.addEventListener('mouseenter', dropStay)
}
document.addEventListener('drop', e => {
  mouseDown = 0
  gesture = 0
  if (overEditor) activateBlock(e.target.closest('.text-block'), 0)
})
myPlayer.addEventListener('ended', playerEnded)
myPlayer.addEventListener('timeupdate', playerProgress)
myPlayer.addEventListener('timeupdate', () => {
  // hidden tab: the 94 ms timer is slowed to about once a second or less, so cues are checked here too
  if (document.hidden && playing && cues.innerHTML && !thumbSheet && type != 'image' && dur && !myNav.style.display)
    myCues(myPlayer.currentTime)
})
myPlayer.addEventListener('play', () => {
  if (editingBlock) editingBlock._atEnd = 0
})
myPlayer.addEventListener('loadedmetadata', () => {
  fitPlayer(myPlayer.videoWidth, myPlayer.videoHeight)
})
document.addEventListener('loadedmetadata', fitThumb, true)
document.addEventListener('mouseover', thumbHover)
window.addEventListener('beforeunload', e => {
  flushResume()
  if (playing && editing) e.preventDefault()
})
myNav.addEventListener('wheel', wheelEvent, { passive: false })
myNav.addEventListener('mouseleave', closeContext)

myPanel.querySelector('.panel').addEventListener('wheel', e => e.preventDefault(), { passive: false })
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState == 'visible') refreshDownloads()
  else {
    releaseMouse()
    flushResume()
  }
})
addEventListener('pageshow', e => {
  if (e.persisted) {
    releaseMouse()
    clearSelection()
    refreshDownloads()
  }
}) // back/forward cache: the page was frozen while jobs ran
searchHeader.addEventListener('wheel', nextMatch)
searchHeader.addEventListener('mouseleave', () => {
  searchInput.placeholder = '🔍︎'
  const m = repl.at(-1)?.[0] || (matchIndex > 0 && matches[matchIndex])
  if (m) activateBlock(m, 0)
})
searchHeader.addEventListener('click', e => {
  searchTerm = searchInput.value = ''
  paintSearch()
  blocks.forEach(b => {
    b.style.color = ''
    b.textContent = b.textContent
  })
})
searchHeader.addEventListener('mouseenter', e => {
  let sel = window.getSelection().toString()
  if (sel) {
    searchTerm = searchInput.value = sel
  } else searchInput.placeholder = '❤'
})
searchInput.addEventListener('input', newSearch)
searchInput.addEventListener('input', paintSearch)
searchInput.addEventListener('keydown', e => e.key == 'ArrowRight' && replArrow() && e.preventDefault()) // replace mode
viewport.addEventListener('input', () => {
  editing = 1
  userPlay = syncPlay = 0
  if (editingBlock?.querySelector('.text-block')) editingBlock.innerText = editingBlock.innerText
})
viewport.addEventListener('wheel', wheelEvent)
editor.addEventListener('wheel', wheelEvent) // face zoom
myVoice.addEventListener('ended', () => {
  const b = editingBlock
  if (b?._atEnd) {
    syncPlay = 0
    return
  }
  if (!b?.nextElementSibling) {
    if (myPlayer.currentTime >= endOf(b) - 0.05) {
      userPlay = syncPlay = 0
      myPlayer.pause()
    }
    return
  }
  ;(b && playing && dur && !b._atEnd && myPlayer.currentTime < endOf(b) - 0.05) || nextCaption()
})
myPlayer.requestVideoFrameCallback(function onFrame(now, m) {
  const b = editingBlock
  const live = captions && b && playing && !crawl && !overMedia && !myPlayer.paused
  const stop = b && (b._atEnd || overEditor || captions == 1)
  if (live && stop && m.mediaTime >= endOf(b) - 0.01) toEnd(b, 1)
  myPlayer.requestVideoFrameCallback(onFrame)
})
const endOf = b => b._end
const voiceBusy = b => b?._voice?.src && !myVoice.ended
const vLen = (b, d) => (d / (b._rate || 1) + (b._delay || 0)) * rate // media time a voice of file length d takes: voice speed, delay, player rate (not fit rate)
const voiceLen = b => (b?._voice?.src && isFinite(myVoice.duration) ? vLen(b, myVoice.duration) : 0)
const setEnd = (b, t) => {
  const n = b.nextElementSibling
  b._end = +t
  if (n && !b.dataset.end) n.dataset.start = t
  else b.dataset.end = t
}
const toEnd = (b, stay) => {
  b._atEnd = 1
  myPlayer.pause()
  if (!voiceBusy(b)) syncPlay = 0
  const e = endOf(b)
  if (!stay && isFinite(e)) myPlayer.currentTime = e
}
const caret = b => {
  const s = getSelection()
  if (!s.isCollapsed || !b?.contains(s.anchorNode)) return
  const r = new Range()
  r.selectNodeContents(b)
  r.setEnd(s.anchorNode, s.anchorOffset)
  const n = r.toString().length,
    len = b.textContent.trimEnd().length
  return { f: Math.min(n / (len || 1), 1), pos: n >= len ? 'end' : n ? 0 : 'start' }
}
const fitRate = b => {
  const v = b?._voice?.src && myVoice.duration / (b._rate || 1) + (b._delay || 0)
  const e = +b?.dataset.end || (b ? natEnd(b) : +b?.nextElementSibling?.dataset.start || b?._end)
  const r = (e - b?.dataset.start) / v
  return r > 0 ? Math.min(rate * 1.4, Math.max(rate * 0.6, r)) : rate
}
const trigger = () => {
  if (playing) return Math.min(0.95, Math.max(0.85, 0.85 + (scaleY - 0.5) * 0.2))
  return Math.min(0.9, Math.max(0.75, 0.75 + (thumb.offsetHeight / innerHeight - 0.12) * 0.8))
}
const line = () => {
  const v = viewport.getBoundingClientRect()
  return v.top + v.height / 2 - 64
} // target line, 4em above centre
const toLine = (b, smooth) => {
  // crawl, myMask, search: block onto the target line
  if (!b) return
  if (captions == 1) return b.scrollIntoView({ block: 'center' })
  viewport.scrollBy({ top: b.getBoundingClientRect().top - line(), behavior: smooth ? 'smooth' : 'instant' })
}
const mmss = (t, cs) =>
  Math.floor(t / 60) + ':' + (cs ? (t % 60).toFixed(2).padStart(5, '0') : String(Math.floor(t % 60)).padStart(2, '0'))
const myCrop = Object.assign(document.createElement('div'), {
  style: 'position:fixed;display:none;border:1px dashed red;pointer-events:none;z-index:9999'
})
const natEnd = b => {
  const n = b.nextElementSibling,
    s = +b.dataset.start,
    nx = n ? +n.dataset.start || 0 : dur || Infinity
  if (!n || nx > s) return Math.max(s, nx)
  return Math.max(s, Math.min(s + ((b === editingBlock && voiceLen(b)) || 4), dur || Infinity)) // out of sequence: voice length, else 4s
}
const fixSpan = (b, v) => {
  // own end that is zero, negative or under 60% of the voice: reset by rule 1 (starts untouched)
  if (b?.dataset.end === undefined) return
  const s = +b.dataset.start,
    e = +b.dataset.end,
    nx = +b.nextElementSibling?.dataset.start
  if (!isFinite(s) || !isFinite(e) || (e > s && !(v && e - s < v * 0.6))) return
  const t = Math.min(s + (v || (nx > s ? nx - s : 4)), dur || Infinity)
  if (!(t > s)) return
  b.dataset.end = b._end = +t.toFixed(2)
  editing = 1
}
const repairTiming = b => {
  // active block and the one before it
  fixSpan(b, b === editingBlock ? voiceLen(b) : 0)
  fixSpan(b?.previousElementSibling, 0)
}
myVoice.addEventListener('loadedmetadata', () => {
  const b = editingBlock
  if (!b) return
  if (!b.dataset.end) b._end = natEnd(b) // out of sequence: voice length now known
  repairTiming(b)
})
const join = (p, n) => {
  // boundary p|n: drop p's json end, n starts where p's voice ends
  delete p.dataset.end
  const set = d => {
    if (d) n.dataset.start = (+p.dataset.start + d).toFixed(2)
    p._end = natEnd(p)
    editing = 1
  }
  p._voice?.src
    ? Object.assign(new Audio(p._voice.src.replace(/#/g, '%23')), {
        onloadedmetadata() {
          set(vLen(p, this.duration))
        }
      })
    : set()
}

function Click(e) {
  longClick = gesture = faceWheeled = titleEnd = 0
  if (e.key == 'F22') mouseDown = lastClick = 3
  else if (e.button != 2) mouseDown = lastClick = e.button + 1
  if (mouseDown == 2) e.preventDefault() // forward and back mouse buttons
  xRef = xPos
  yRef = yPos
  oskDown = e.target.closest?.('#osk') ? 1 : 0
  if (mouseDown == 1 && overEditor && !getSelection().isCollapsed)
    fetch(server + 'generate-html', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', 'X-Inca-Folder': encodeURIComponent(folder) },
      body: '#cancelFind###'
    }).catch(() => {}) // tell inca.exe on the press, well before its 300 ms long click: no word search on selected caption text
  if (underBar()) overMedia = 0 // thumb under the bar: click as empty space
  clickMedia = overMedia
  const field = e.target.closest?.('input,textarea')
  if (field && !titleFind(field)) field.style.cursor = 'default' // the helper's long-click search keys off the text cursor: don't search on a long click in a text field
  timeout = setTimeout(() => {
    longClick = mouseDown
    clickEvent(e)
  }, 280)
} // detect long click

function mouseUp(e) {
  if (!mouseDown) return
  clearTimeout(timeout)
  if (crop && cropSend()) {
    longClick = gesture = mouseDown = 0
    return
  }
  if (!longClick) clickEvent(e)
  if (titleEnd && !gesture)
    setTimeout(() => {
      closeOsk()
      overTitle = 0
    }, 150) // after the helper's ^c (300ms) has copied any selected word for its search
  titleEnd = 0
  if (window.navHold) {
    window.navHold()
    window.navHold = null
  } // apply a short Path/Search that returned while still held
  document.querySelectorAll('input,textarea').forEach(el => {
    if (el.style.cursor == 'default') el.style.cursor = ''
  })
  longClick = wheel = gesture = mouseDown = oskDown = 0
  reloadIfHeld()
}

// batch 206 (test): Ctrl+Q asks Node to rebuild the poster of every video on the page, then reloads the posters
let repostersBusy = 0
function posterName(u) {
  const p = String(u || '')
    .split('?')[0]
    .replace(/\\/g, '/')
  return p.slice(p.lastIndexOf('/') + 1)
}
function bustPoster(u) {
  return u ? String(u).split('?')[0] + '?r=' + Date.now() : u
}
async function rebuildPosters() {
  if (repostersBusy) return
  const srcs = [],
    seen = new Set()
  for (const e of document.querySelectorAll('.entry, .entry-row, .music-row')) {
    if (!e.dataset.params?.startsWith('video')) continue
    const n = e.id.slice(5),
      vid = document.getElementById('vid' + n)
    // the src attribute as written (music rows keep it in data-src and leave vid empty)
    const raw = vid?.getAttribute('src') || e.getAttribute('data-src') || ''
    if (!raw) continue
    const thumb = document.getElementById('thumb' + n),
      img = e.querySelector('img.mr-thumb')
    const poster = thumb?.dataset.poster0 || thumb?.getAttribute('poster') || img?.getAttribute('src') || ''
    // a start-time poster is "<name> <seek>.jpg": rebuild that one (path|seek), not the plain "<name>.jpg"
    let key = raw
    const file = posterName(poster),
      base = posterName(raw),
      name = base.slice(0, base.lastIndexOf('.') > 0 ? base.lastIndexOf('.') : base.length)
    if (/\/posters\//i.test(poster.replace(/\\/g, '/')) && file.toLowerCase().startsWith((name + ' ').toLowerCase())) {
      const seek = file.slice(name.length + 1).replace(/\.jpg$/i, '')
      if (/\.jpg$/i.test(file) && /^\d+(\.\d+)?$/.test(seek)) key = raw + '|' + seek
    }
    if (seen.has(key)) continue
    seen.add(key)
    srcs.push(key)
  }
  if (!srcs.length) return toast('no video posters on page', 2000)
  repostersBusy = 1
  try {
    const r = await fetch(server + 'reposters', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ srcs })
    })
    if (!r.ok) throw new Error('reposters ' + r.status)
    await r.json()
    for (const v of document.querySelectorAll('video[id^=thumb]')) {
      const e = document.getElementById('entry' + v.id.slice(5))
      if (!e?.dataset.params?.startsWith('video') || !e.matches('.entry, .entry-row')) continue
      if (v.dataset.poster0) v.dataset.poster0 = bustPoster(v.dataset.poster0)
      const p = v.getAttribute('poster')
      if (p) v.setAttribute('poster', bustPoster(p))
      if (!v.readyState) {
        delete v.dataset.pw // fresh poster: measure it again at its own size
        v.style.width = ''
      }
    }
    for (const img of document.querySelectorAll('.music-row img.mr-thumb')) {
      if (!img.closest('.music-row')?.dataset.params?.startsWith('video')) continue
      const p = img.getAttribute('src')
      if (p) img.setAttribute('src', bustPoster(p))
    }
  } catch (err) {
    toast('poster rebuild failed', 2000)
  } finally {
    repostersBusy = 0
  }
}

function keyDown(e) {
  // keyboard events
  if (e.ctrlKey && !e.altKey && !e.metaKey && !e.repeat && e.key.toLowerCase() === 'q') {
    // batch 206 (test): rebuild every poster on the page
    const tn = e.target?.tagName,
      an = document.activeElement?.tagName
    if (overTitle == 2 || tn === 'INPUT' || tn === 'TEXTAREA' || an === 'INPUT' || an === 'TEXTAREA') return
    e.preventDefault()
    rebuildPosters()
    return
  }
  if (e.key == 'Escape' && !e.ctrlKey && !e.repeat) {
    e.preventDefault()
    mouseBack()
    return
  }
  if (captions && editingBlock && !/^F2[234]$/.test(e.key)) userPlay = syncPlay = 0
  if (e.key == 'Enter' && captions) {
    e.preventDefault()
    e.stopImmediatePropagation()
    splitIfNeeded(e)
  } else if (e.key == 'Enter' && !playing) {
    if (overTitle == 2)
      inca('Rename', title.value, lastMedia) // rename title
    else if (myInput.value.trim()) inca('SearchBox', '', '', myInput.value) // empty box: no search (it reopened the folder in list view)
  } // search for media
  else if (e.key == 'F22')
    Click(e) // R click down
  else if (e.key == 'F23')
    mouseUp(e) // R click up
  else if (e.key == 'F24' || (e.code == 'ArrowLeft' && e.shiftKey)) mouseBack()
  else if (e.key === 'Backspace') Backspace(e)
  else if (
    (e.ctrlKey || e.metaKey) &&
    !e.altKey &&
    !e.shiftKey &&
    e.key.toLowerCase() === 'z' &&
    captions == 2 &&
    editingBlock &&
    (e.target === editingBlock || editingBlock.contains(e.target))
  ) {
    e.preventDefault() // native per-caption undo first; when that has nothing left, the previous snapshot
    const block = editingBlock,
      before = block.innerText
    try {
      document.execCommand('undo')
    } catch (err) {}
    if (editingBlock === block && document.contains(block) && block.innerText !== before) editing = 1
    else captionUndo()
  } else if (e.key === 'Delete' && captions && editingBlock?.nextElementSibling && caret(editingBlock)?.pos === 'end')
    mergeNext(e)
  else if (captions && editingBlock && !e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const c = caret(editingBlock)
    let sib = e.key === 'ArrowUp' ? editingBlock.previousElementSibling : editingBlock.nextElementSibling
    if (!sib && e.key === 'ArrowUp' && c?.pos === 'start') {
      sib = createBlock(1, +editingBlock.dataset.start || 0, '', '0')
      editingBlock.before(sib)
      blocks.unshift(sib)
      renumberBlocks()
    }
    if (sib && ((e.key === 'ArrowUp' && c?.pos === 'start') || (e.key === 'ArrowDown' && c?.pos === 'end'))) {
      e.preventDefault()
      activateBlock(sib, userPlay)
      setTimeout(() => {
        sib.focus()
        const range = document.createRange()
        range.selectNodeContents(sib)
        range.collapse(e.key === 'ArrowUp')
        getSelection().removeAllRanges()
        getSelection().addRange(range)
      }, 0)
    }
  } else if (e.shiftKey && editingBlock && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    const sib = e.key === 'ArrowUp' ? editingBlock.previousElementSibling : editingBlock.nextElementSibling
    if (sib) {
      e.key === 'ArrowUp' ? sib.before(editingBlock) : sib.after(editingBlock)
      editing = 1
    }
    renumberBlocks()
  } else if (!overTitle && !captions && playing) {
    if (e.key == 'ArrowRight') myPlayer.currentTime += 10
    else if (e.key == 'ArrowLeft') myPlayer.currentTime -= 10
    else if (e.key == 'ArrowDown') {
      longClick = 0
      lastClick = 2
      clickEvent(e)
    } else if (e.key == 'ArrowUp') {
      lastClick = longClick = 2
      clickEvent(e)
    }
  }
}

async function clickEvent(e) {
  delay = 80 // 80 max
  const ccItem = e.target.closest?.('#ccPop .cc-item')
  if (ccItem && lastClick == 1) {
    const i = +ccPop.dataset.i
    closeCcPop()
    Param(i)
    Play()
    getSrt(+ccItem.dataset.n) // editor opens at this caption
    return
  }
  if (e.target.closest?.('#ccPop')) return
  let id = e.target.id // id under cursor
  let emotion = '[' + e.target.dataset.tag + '] '
  overBlock = document.elementFromPoint(xPos, yPos)?.closest('.text-block') || 0
  let block = overBlock || editingBlock || document.querySelector('.text-block.editing')
  if (document.elementFromPoint(xPos, yPos)?.closest('#voice-faces')) {
    if (longClick != 1 && !faceWheeled) newVoice(e) // not after a wheel zoom
    return
  }
  if (e.target.closest('#emotionSub')) {
    if (e.target.dataset.tag) {
      document.execCommand('insertText', false, emotion)
      myNav.style.display = null
    }
    return
  }
  if (longClick && lastClick == 1 && Object.hasOwn(MODELS, id)) {
    defModel = MODELS[id]
    savePrefs({ global: { voiceModel: defModel } })
    markModels()
    return
  }
  if (!playing && !listView && longClick && !gesture && overMedia && !overTitle) popThumb() // pop thumb out of flow
  const act = e.target.dataset.act || id
  if (['myCut', 'myCopy', 'myPaste'].includes(act)) {
    if (lastId) lastId.focus()
    const media = !playing && overMedia ? index : '' // cutcopypaste text or files
    inca('CutCopyPaste', act, media)
    return
  }
  if (longClick == 1 && !gesture && !playing && playlist && selected && overMedia) {
    inca('Move', overMedia)
    return
  }
  if (
    longClick &&
    !gesture &&
    playing &&
    !captions &&
    (id == 'myPlayer' || id == 'myMask' || e.target.closest?.('#myPlayerWrap')) &&
    overSeekbar() &&
    overMedia // only over the player itself, not below or beside it
  ) {
    const r = myPlayer.getBoundingClientRect()
    const px = r.width ? (xPos - r.left) / r.width : 1
    myPlayer.currentTime = start = px < 0.5 ? 0 : defaultStart(defStart) // left half: 0, right half: default
    return
  }
  if (['myIndex', 'myMp3', 'myMp4', 'myJoin', 'myJpg', 'mySrt'].includes(id)) {
    if (id === 'myMp4' && myMp4.classList.contains('done')) return
    Ffmpeg(id)
    cue = 0
    return
  }
  if (id == 'myBookmark') {
    if (ctxBlock?.isConnected) block = ctxBlock
    block.dataset.fav = block.dataset.fav === '1' ? '0' : '1'
    void block.offsetWidth
    activateBlock(block, 0)
    editing = 1
  }
  if (id == 'myClone') {
    newClone()
    return
  }
  if (id == 'myLoudnorm') {
    if (myLoudnorm.classList.contains('done')) return
    runJob('loudNorm', 0, index, '', 3)
    return
  }
  if (id == 'mySelect' && lastClick == 1 && !longClick) {
    if (type) sel(index)
    else {
      for (i = 1; document.getElementById('thumb' + i); i++) sel(i)
    }
    return
  }
  if (id == 'myInca') {
    location.href = server + 'setup'
    return
  } // same tab: setup has a back button
  if (id == 'myFavorite') {
    addFavorite()
    return
  }
  if (id == 'myDelete')
    if (selected || type) {
      const n = selected ? String(selected).split(',').filter(Boolean).length : 1
      const target = index
      myNav.style.display = null // close the menu at once
      if (!incaBusy) {
        if (playing) {
          await closePlayer()
          if (playing) return
        }
        toast('Deleting ' + n, 60000) // feedback until the page reloads or the reply arrives
        Promise.resolve(inca('Delete', '', target)).then(() => {
          const el = document.getElementById('incaToast')
          if (el && /^Deleting/.test(el.textContent)) toastHide(el)
        })
      }
      return
    }
  if (id == 'myMute' || id == 'myMute2' || id == 'edPause') {
    defMute ^= 1
    savePrefs({ global: { mute: defMute } })
    myVoice.muted = myPlayer.muted = defMute
    return
  }
  if (id == 'myPause' || id == 'myPause2') {
    defPause ^= 1
    inca('Pause', defPause)
    syncPlay ^= 1
    return
  }
  if (id == 'myPitch' || id == 'myPitch2') {
    setPitch((pitch ^= 1))
    return
  }
  if (id == 'mySpeed' || id == 'mySpeed2') {
    updateCue('rate', 1)
    return
  }
  if (id == 'myVol') {
    editingBlock._volume = 1
    editing = 1
    return
  }
  if (id == 'myDelay') {
    editingBlock._delay = 0
    editing = 1
    return
  }
  if (id == 'myRate') {
    editingBlock._rate = 1
    editing = captions
    return
  }
  if (id == 'mySkinny') {
    updateCue('skinny', 1)
    editing = captions
    return
  }
  if (id == 'myFlip') {
    if (type) Flip()
    return
  }
  if (id == 'myHelp') {
    location.href = server + 'help' // same tab: the help page has a back button
    return
  }
  if (id == 'myWidth' && lastClick == 1 && !longClick && !playing) {
    // far-left width icon: narrow (WIDTH_DEF) <-> wide (full window); below the midpoint go wide, else narrow
    const full = innerWidth - 20,
      narrow = Math.min(WIDTH_DEF, full),
      cur = widthTarget || parseFloat(myView.style.width) || WIDTH_DEF
    storePageWidth(cur < (narrow + full) / 2 ? full : narrow)
    return
  }
  if (id == 'myThumbs' && lastClick == 1) {
    if (longClick) return
    cycleView()
    return
  }
  if (Object.hasOwn(MODELS, id)) {
    Chatterbox(id)
    return
  }
  if (lastClick == 1 && dropClick(e.target)) return
  if (id == 'myCancel') {
    if (!editing) {
      captions = 1
      activateBlock(editingBlock, 0)
      toLine(editingBlock)
      return
    } else if (myCancel.innerHTML != 'Sure ?') myCancel.innerHTML = 'Sure ?'
    else {
      editing = 0
      closePlayer()
    }
    return
  }
  if (lastClick == 4) {
    mouseBack()
    return
  } // Back Click

  if (lastClick == 3) {
    // right click
    if (gesture) return
    ctxBlock = null
    if (overEditor) {
      lastId = editingBlock
      if (!overBlock) {
        // compact captions: the editor ignores the pointer, so look through it
        const pe = editor.style.pointerEvents
        editor.style.pointerEvents = 'auto'
        overBlock = document.elementFromPoint(xPos, yPos)?.closest('.text-block') || 0
        editor.style.pointerEvents = pe
      }
      ctxBlock = overBlock || null // the block the menu was opened on (Bookmark acts on this one)
      if (longClick && (overBlock || document.elementFromPoint(xPos, yPos) !== myMask)) Chatterbox() // over a block or the editor, never myMask
      else {
        populateVoices()
        if (overBlock) {
          const b = overBlock,
            atEnd = b === editingBlock && (b._atEnd || myPlayer.currentTime >= b._end - 0.05)
          if (!atEnd) myPlayer.currentTime = b.dataset.start
          activateBlock(b, 0)
        }
      }
      myNav.classList.add('editor-mode')
    } else myNav.classList.remove('editor-mode')
    if (overMedia && type == 'video') {
      toast('indexing', 60000)
      Promise.resolve(inca('Thumb', '', index)).then(() => {
        toast('')
      })
    }
    if (!longClick && !myNav.style.display) {
      placeContext()
      delay = 200
      return
    }
    if (longClick) return
  }

  if (lastClick == 2) {
    // Middle click
    if (editing || e.target.closest?.('#myPanel c')) return // (a panel entry opens in a new tab from its own mousedown; ribbons and panel gaps act as page background)
    blocks = []
    viewport.innerHTML = ''
    editor.style.display = null // allow new srt
    if (zoom > 1) {
      Play()
      return
    }
    if (!playing && !myNav.style.display) {
      viewClick()
      return
    } // list <-> thumbs only (sheets stay on the zoom icon)
    if (longClick) {
      index--
    } else index++ // next media
    if (!Param()) {
      index = lastMedia
      closePlayer()
      return
    }
  }

  if (lastClick == 1) {
    if (document.getElementById('osk')?.contains(document.elementFromPoint(xPos, yPos))) return
    predictBuffer = ''
    let b = editingBlock
    if (captions == 2 && editingBlock && overMedia && !gesture && ym < trigger()) {
      if (longClick) {
        offset = 0
        const p = xm > 0.5 ? b : b.previousElementSibling
        if (p?.nextElementSibling) join(p, p.nextElementSibling)
      } else {
        const t = +(myPlayer.currentTime - offset).toFixed(2)
        offset = 0
        if (xm > 0.5) {
          setEnd(b, t)
          toEnd(b)
        } else {
          b.dataset.start = Math.max(0, t)
          b._atEnd = 0
          myPlayer.currentTime = b.dataset.start
        }
      }
      editing = 1
      return
    }
    if (longClick && overTitle == 2 && title.matches(':hover')) {
      titleEnd = 1 // long click on a title being edited: end editing on release, unless it became a gesture
      return
    }
    if (longClick && !gesture && (overTitle || ['myInput', 'caption-search-input', 'inp', 'myVoiceInput'].includes(id))) osk()
    if (id.includes('search-input')) return
    if (id == 'myCap') {
      capButton()
      return
    }
    if (id == 'myCue' && playing) {
      const _t = Math.max(0.01, +myPlayer.currentTime.toFixed(2))
      myPlayer.currentTime = _t
      cue = _t
      myMp4.classList.remove('done') // cue set while the menu is open: mp4 can cut again
      syncPlay = 0
      return
    }
    if (captions && !overMedia) {
      const wasOsk = !!document.getElementById('osk')
      if (overEditor && ym < 0.1 && xm < 0.95 && !ribbon.contains(e.target)) {
        getSelection().removeAllRanges()
        viewport.scrollTo({ top: 0, behavior: 'smooth' })
        return
      } // top 10%: to top, no activate
      if (block) block._atEnd = 0
      if (id == 'viewport') window.getSelection().removeAllRanges()
      if (longClick && !gesture && overEditor && xm < 0.95) {
        syncPlay = userPlay = 0
        osk()
      }
      if (overBlock && !gesture && overBlock !== editingBlock) {
        lastBlock = block.dataset.num
        userPlay = syncPlay = 1
        activateBlock(block, !longClick)
        return
      }
      if (captions == 1) {
        editor.style.pointerEvents = 'auto'
        overBlock = document.elementFromPoint(xPos, yPos)?.closest('.text-block') || 0
        editor.style.pointerEvents = 'none'
        if (overBlock && longClick && !gesture) {
          captions = 2
          activateBlock(block)
          return
        }
      }
      if (!longClick) {
        if (overBlock && wasOsk) {
          myPlayer.currentTime = block.dataset.start
          myVoice.currentTime = userPlay = syncPlay = 0
          return
        }
        const voiceLive = editingBlock?._voice?.src && !myVoice.ended
        const paused = voiceLive ? myVoice.paused : myPlayer.paused
        if (paused) userPlay = 1
        else userPlay ^= 1
        syncPlay = userPlay
        if (
          userPlay &&
          (myPlayer.currentTime >= editingBlock._end - 0.05 || (editingBlock._voice?.src && myVoice.ended))
        ) {
          myVoice.currentTime = 0
          myPlayer.currentTime = +editingBlock.dataset.start
        }
        return
      }
    }
    if (!title.matches(':hover') && overTitle == 2) {
      closeOsk()
      overTitle = 0
      return
    }
    if (overTitle && ((!gesture && longClick) || overTitle == 2)) {
      if (overTitle != 2) {
        const v = title.value
        const c = Math.max(0, title.selectionStart - (v.length - v.trimStart().length)) // keep the caret where clicked
        title.value = title.defaultValue.trim()
        title.setSelectionRange(c, c)
      }
      overTitle = 2
      title.classList.add('editing')
      lastMedia = index
      return
    }
    if (!playing && id != title.id && !gesture) {
      if (!overTitle && longClick && myPanel.matches(':hover')) return
      if (overMedia && folder == 'History' && thumb.src.slice(-3) == 'm3u') {
        let p = decodeURIComponent(thumb.src.replace(server, ''))
        inca('Path', '', '', p.replace(/\//g, '\\'))
      }
      if (
        id == 'myCue' ||
        (overMedia && thumb.src.slice(-3) == 'm3u') ||
        (longClick && ((overMedia && type == 'document') || (favicon && favicon.matches(':hover')))) ||
        (overMedia && thumb.src.endsWith('.pdf'))
      ) {
        mouseDown = longClick = 0
        inca('Notepad', id, index, favicon.matches(':hover'))
        return
      }
    }
    if (!longClick) {
      if (!playing && !overMedia && !myNav.style.display) return
    }
    if (myNav.matches(':hover') || gesture) return
  }

  if (!getStart(id)) return
  if (lastClick == 1 && overBlock) return
  if (!playing && lastClick == 2) return
  if (lastClick) Play()
}

function mediaSrc(i) {
  const e = document.getElementById('entry' + (i || index)),
    v = document.getElementById('vid' + (i || index))
  return (e && e.dataset.src) || (v && v.src) || ''
}

function saveResume(src, t) {
  // each page remembers its last media and time, for the background right-click resume
  if (!src || !folder) return
  t = +t > 0 && !(dur && t >= dur - 0.5) ? +(+t).toFixed(1) : 0
  try {
    localStorage.setItem('incaLast:' + folder, JSON.stringify({ src, t }))
  } catch (e) {}
}

function flushResume() {
  const i = playing || lastMedia
  if (!i) return
  if (playing && dur && !thumbSheet) saveResume(mediaSrc(i), myPlayer.currentTime)
  else if (lastSeek) saveResume(mediaSrc(i), lastSeek)
}

function overSeekbar() {
  // the seekbar area: the bottom band of the player (same test as seeking), or the bottom 5% of the window
  const r = myPlayer.getBoundingClientRect()
  if (!r.height || !r.width || xPos < r.left || xPos > r.right) return false
  return yPos / innerHeight > 0.95 || (yPos - r.top) / r.height > trigger()
}

function defaultStart(t) {
  // the start getStart uses for a fresh play: clips under 200s start at 0, except playlists and favourites
  if (dur < 200 && t < defStart + 2 && !playlist && !favicon.textContent.includes('\u2764')) return 0
  return t
}

function getStart(id) {
  if (lastClick == 3) {
    if (!playing && !overMedia) {
      index = lastMedia
      start = lastSeek
      return 1
    }
    if (myNav.style.display && type == 'video') {
      thumbSheet ^= 1
      start = lastSeek
      return 1
    }
  }
  if (lastClick == 2 || !dur) start = defStart
  else if (zoom > 1) start = thumb.currentTime || start
  if (playing && !thumbSheet && lastClick != 2 && overMedia && (ym > trigger() || yw > 0.95)) {
    myPlayer.currentTime = start
    if (captions && editingBlock) {
      const b = editingBlock,
        p = b.previousElementSibling,
        s = +start.toFixed(2)
      if (p && !p.dataset.end) p.dataset.end = p._end = +b.dataset.start // seekbar pick unlinks from previous
      b.dataset.start = s
      if (voiceLen(b)) setEnd(b, +(s + voiceLen(b)).toFixed(2))
      editing = 1
      repairTiming(b)
    }
    return
  }
  if (longClick && longClick != 2 && !title.matches(':hover')) return
  start = defaultStart(start)
  if (!playing && !longClick && overMedia && !dur) return 1 // show image or text files
  if (myPlayer.currentTime > dur - 0.5) myPlayer.load() // restart media
  if (!longClick && (thumbSheet || (sheets && !playing && overMedia && type == 'video')) && id != 'myPic') {
    // clicked on 6x6 thumbsheet
    if (overMedia && yw < 0.9) start = sheetTime(xm, ym, dur, skinny)
  } else if (!longClick && lastClick == 1 && playing) {
    userPlay = syncPlay ^= 1
    return
  }
  if (lastClick && lastClick != 2) thumbSheet = 0
  if (!gesture) return 1
} // return and continue

function Play() {
  if (editing) return
  if (playing && !thumbSheet) saveResume(mediaSrc(playing), lastSeek)
  closePic()
  Param()
  thumb.pause()
  userPlay = syncPlay = 0
  editor.style.transition = null
  editor.style.opacity = 0
  if (!thumbSheet && lastClick) myPlayerWrap.style.opacity = 0 // fade in player
  if (!thumbSheet || type == 'image' || type == 'audio') myPlayer.poster = thumb.poster
  else if (!playing) lastSeek = defStart
  if (playlist.match('/inca/music/')) myPlayer.muted = 0
  else myPlayer.muted = defMute
  if (!thumbSheet) {
    if (favicon.matches(':hover')) getSrt(0)
    else if (overTitle && mouseDown) {
      getSrt(1) // no srt or json: opens with 'new caption'
    } else if (captions || type == 'document') getSrt()
  }
  document.querySelector('.current')?.classList.remove('current')
  entry.classList.add('current')
  if (playlist.match('/inca/music/') && !thumbSheet) {
    if (lastClick != 3) start = 0
    myPlayer.muted = 0
  }
  if (type == 'audio' && !captions) myPlayer.style.borderBottom = '1px solid pink'
  else myPlayer.style.border = null
  if (pitch || myPlayer.context) {
    setupContext(myPlayer)
    myPlayer.jungle.setPitchOffset(semiToneTranspose(pitch))
  }
  if ((captions && pitch) || myVoice.context) {
    setupContext(myVoice)
    myVoice.jungle.setPitchOffset(semiToneTranspose(pitch))
  }
  playing = index
  seekTimer = 0
  zoom = 1
  closeCcPop()
  lastMedia = index
  myPic.style.top = '-999px'
  let syncStart = captions ? 0 : start // because seekbar overwrites start
  if (!thumbSheet) myPlayer.src = thumb.src
  else {
    myPlayer.removeAttribute('src')
    myPlayer.poster = sheetUrl
    myPlayer.load()
  }
  setTimeout(async () => {
    if (!captions) myPlayer.currentTime = syncStart
    if (!dur || thumbSheet || captions) userPlay = syncPlay = 0
    else userPlay = syncPlay = !(defPause && !playlist.match('/inca/music/'))
    if (!more && lastIndex <= listSize && index > lastIndex - 9) inca('More', lastIndex)
    if (lastClick) {
      positionMedia(0.34)
      if (lastClick != 2) myNav.style.display = null
    }
    myPlayerWrap.style.visibility = 'visible'
    myPlayerWrap.style.opacity = 1
  }, 124)
}

function releaseMouse() {
  // a press whose release never came (tab closed, focus lost, key event lost): nothing stays held, no thumb keeps selecting
  clearTimeout(timeout)
  longClick = gesture = mouseDown = oskDown = titleEnd = 0
}

function mouseMove(e) {
  if (mouseDown && mouseDown != 3 && !e.buttons) releaseMouse() // a real button is no longer down (3 = the helper's right button)
  let id = e.target.id
  if (!myNav.style.display) overEditor = !overMedia && captions && id != 'myMask' ? 1 : 0
  if (innerHeight == outerHeight) {
    xPos = e.screenX
    yPos = e.screenY
  } else {
    xPos = e.clientX
    yPos = e.clientY
  }
  let x = Math.abs(xPos - xRef)
  let y = Math.abs(yPos - yRef)
  cursor = overMedia ? 12 : 4
  seekbar()
  if (oskDown && mouseDown && !gesture && x + y > 15) gesture = 3 // keyboard drag: decided by where the press began, not by what is under the pointer now (keys have no id, and a quick drag leaves the keyboard)
  if (pDrag && mouseDown && !pDrag.on && !pDrag.sent && x + y > 4) {
    pDrag.on = 1 // panel entry drag
    pTipHide()
    myPanel.querySelector('.innerPanel').classList.add('dragging')
    gesture = 1 // the release is no page click
    pDrag.tag = document.body.appendChild(Object.assign(document.createElement('div'), { className: 'dragTag', textContent: pDrag.c.textContent }))
  }
  if (pDrag?.on) {
    pDrag.tag.style.left = e.clientX + 'px' // the dragged name follows the cursor
    pDrag.tag.style.top = e.clientY - 6 + 'px'
    const t = document.elementFromPoint(e.clientX, e.clientY)?.closest('c')
    myPanel.querySelector('.drop')?.classList.remove('drop')
    if (t && t != pDrag.c) t.classList.add('drop')
    return
  }
  if (x + y > 4 && !gesture && mouseDown && !oskDown) {
    gesture = longClick ? 4 : 1
    if (!playing && overMedia && zoom > 1) popThumb()
    if (!playing && overMedia && !longClick && zoom == 1 && !myNav.style.display) sel(index)
  }
  if (!gesture || !mouseDown) {
    gesture = 0
    return
  }
  if (gesture == 1 && y > x + 1) gesture = 2
  if (thumb.style.pop > 1 && id.includes('thumb')) {
    // move popped thumb
    const wrap = thumb.parentElement
    wrap.style.left = parseInt(wrap.style.left || 0) + xPos - xRef + 'px'
    wrap.style.top = parseInt(wrap.style.top || 0) + yPos - yRef + 'px'
  } else if (gesture == 3) {
    // move osk
    const kb = document.getElementById('osk')
    if (kb) {
      kb.style.left = (parseFloat(kb.style.left) || kb.getBoundingClientRect().left) + xPos - xRef + 'px'
      kb.style.top = (parseFloat(kb.style.top) || kb.getBoundingClientRect().top) + yPos - yRef + 'px'
    }
  } else if (gesture == 4 && playing && myPlayer.paused && !thumbSheet && overMedia && !captions) {
    crop ||= [e.clientX, e.clientY]
    crop[2] = e.clientX
    crop[3] = e.clientY
    document.body.append(myCrop)
    myCrop.style.cssText = `position:fixed;z-index:99999;pointer-events:none;border:1px dashed red;left:${Math.min(crop[0], crop[2])}px;top:${Math.min(crop[1], crop[3])}px;width:${Math.abs(crop[2] - crop[0])}px;height:${Math.abs(crop[3] - crop[1])}px`
  } else if (playing && (mouseDown == 1 || gesture == 2 || delay == 1)) {
    // move myPlayer
    const dx = xPos - xRef,
      dy = yPos - yRef
    if (captions) {
      overBlock = document.elementFromPoint(xPos, yPos)?.closest('.text-block') || 0
      if (overBlock && overBlock != editingBlock) activateBlock(overBlock, 0)
    }
    if (thumbSheet) {
      xyz[0] += dx
      xyz[1] += dy
    } else if (!overBlock && !overEditor) {
      mediaX += dx
      mediaY += dy
      positionMedia(0)
      if (captions == 2) editing = 1
    }
  }
  if (gesture) {
    xRef = xPos
    yRef = yPos
  }
}

function wheelEvent(e) {
  const under = document.elementFromPoint(xPos, yPos)
  const id = under?.closest('#myNav') ? under.id : e.target.id
  const face = under?.closest('#voice-faces')
  if (id == 'myEdWidth') {
    // editor width
    e.preventDefault()
    wheel += Math.ceil(Math.abs(e.deltaY))
    if (wheel < delay) return
    const z = 1 + wheel / 2000,
      x = editor.offsetWidth
    editor.style.width =
      Math.max(250, Math.min(innerWidth - 20, wheelDir * e.deltaY > 0 ? x * z : x / z)).toFixed(0) + 'px'
    editing = 1
    wheel = 0
    delay = 8
    return
  }
  if (overEditor) {
    if (e.target.closest('#voiceSub, #emotionSub')) return
    const subCell = myNav.style.display && e.target.closest('.subcell')
    if (subCell) {
      const sub = subCell.querySelector('.submenu')
      if (sub) {
        e.preventDefault()
        sub.scrollTop += e.deltaY
        return
      }
    }
    if (e.target.closest('.dropdown-content')) return
    if (xm > 0.1 && !face && !myNav.style.display) return
  }
  e.preventDefault() // stop default scroll
  wheel += Math.ceil(Math.abs(e.deltaY))
  if (wheel < delay) return
  let wheelUp = wheelDir * e.deltaY > 0
  if (!mouseDown && overEditor && !myNav.style.display && xm < 0.1) {
    // scroll blocks
    scrollUntilBlock(e.deltaY)
    wheel = 0
    delay = 284
    return
  }
  if (face && !mouseDown) {
    // wheel over a face: next / previous block with that face's voice
    const name = under.closest('.voice-face-wrap')?.dataset.voice
    const hits = name ? blocks.filter(b => (b._voiceName || '').trim() === name) : []
    if (hits.length) {
      const cur = blocks.indexOf(editingBlock)
      const next =
        e.deltaY > 0
          ? hits.find(b => blocks.indexOf(b) > cur) || hits[0]
          : hits.findLast(b => blocks.indexOf(b) < cur) || hits[hits.length - 1]
      toLine(next)
      if (!Chatterbox.busy) {
        if (next !== editingBlock) activateBlock(next, userPlay)
        next._atEnd = 0
        if (Number.isFinite(+next.dataset.start)) myPlayer.currentTime = +next.dataset.start + 0.04
        if (next._voice?.src) myVoice.currentTime = 0
        syncPlay = userPlay
      }
    }
    wheel = 0
    delay = 124
    return
  }
  if (face && mouseDown == 1) {
    // face zoom, only while the left button is held
    faceWheeled = 1
    faceZoom = Math.max(1, Math.min(2.5, faceZoom * (wheelUp ? 1.03 : 0.97)))
    document.getElementById('voice-faces')?.style.setProperty('--fz', faceZoom)
    editing = 1
    wheel = 0
    delay = 12
    return
  }
  if (face) return // another button held over a face
  if (overEditor && !myNav.style.display && !overMedia) return
  let factor = 1 + (wheelUp ? wheel : -wheel) / 1500
  if (id == 'mySearch') {
    searchWheel(wheelUp)
    delay = 90
  } // next or previous search letter
  else if (['myType', 'myAlpha', 'myDate', 'mySize', 'myLength'].includes(id)) {
    if (wheelUp) filt++
    else if (filt) filt-- // filter
    if ((id == 'myAlpha' || id == 'mySearch') && filt > 26) filt = 26
    if (id == 'myType' && filt > 4) filt = 4
    filter(id)
    delay = 90
  } else if (['myMusic', 'mySub', 'myFol', 'myFav'].includes(id)) {
    // show that section of the top panel
    panelOpen(id.slice(2))
    delay = 150
  } else if (id == 'mySpeed') {
    // rate
    let val = cue ? rate : overEditor ? (editingBlock?._rate ?? rate) : rate
    if (wheelUp) {
      val -= 0.01
    } else val += 0.01
    updateCue('rate', val)
    delay = 80
  } else if (id == 'mySkinny' && type) {
    // skinny
    if (wheelUp) {
      skinny -= 0.01
    } else skinny += 0.01
    updateCue('skinny', skinny)
    delay = 80
  } else if (id.includes('thumb') && overMedia && mouseDown && zoom > 1) {
    // zoom thumb
    if (wheelUp)
      zoom = Math.min(ZOOM_MAX, zoom * factor) // clamped, so reversing at the top end answers at once
    else if (zoom > 1.04) zoom *= factor
    else {
      zoom = 1
      delay = 100
      closePic()
      delay = 4444
      return
    }
    thumb.style.pop = zoom
    thumb.parentElement.style.transform = 'scale(' + Math.abs(skinny) * zoom + ',' + zoom + ')'
    start = thumb.currentTime
    delay = 8
  } else if (id == 'myThumbs' || (!playing && mouseDown)) {
    // zoom all thumbs
    let z = wheel / 1500
    const was = +settings.view || VIEW_MIN
    const view = Math.max(VIEW_MIN, Math.min(VIEW_MAX, wheelUp ? was * (1 + z) : was / (1 + z))) // the stored size never leaves min..max, so no dead zone at either end
    if (view != was) {
      settings.view = String(view)
      const anchor = zoomAnchor()
      setThumbSize()
      savePrefs({ folder: { view } })
      Param()
      thumb.load()
      thumb.parentElement.style.opacity = thumb.style.opacity = 1
      zoomKeep(anchor)
    }
    delay = 9
  } else if (id == 'myWidth' && !playing) {
    // page width: one target, fixed even pixel steps, clamp at 40 and window-20
    const max = innerWidth - 20,
      step = Math.max(4, Math.round(wheel / 5))
    if (!widthTarget) widthTarget = parseFloat(myView.style.width) || WIDTH_DEF
    storePageWidth(Math.max(WIDTH_MIN, Math.min(max, widthTarget + (wheelUp ? step : -step))))
    delay = 8
  } else if (id == 'mySelect' && !captions) {
    mouseDown = longClick = lastClick = 0
    if (wheelUp) {
      index++
    } else if (index > 1) index--
    if (!document.getElementById('entry' + index))
      index-- // next - previous
    else if (Param() && playing) {
      start = defStart
      Play()
    }
    if (!thumbSheet) myPlayer.currentTime = start
    positionMedia(0)
    delay = 140
  } else if (id == 'myDelay' && overEditor) {
    // caption delay
    editing = 1
    delay = 140
    let pause = editingBlock._delay || 0
    if (wheelUp) pause += 0.1
    else if (pause >= 0.1) pause -= 0.1
    pause = Math.round(pause * 10) / 10
    editingBlock._delay = pause
  } else if (id == 'myRate' && overEditor) {
    // caption rate
    editing = 1
    delay = 140
    let speed = editingBlock._rate || 1
    if (!wheelUp) speed += 0.05
    else if (speed >= 0.1) speed -= 0.05
    speed = Math.round(speed * 100) / 100
    editingBlock._rate = speed
  } else if (id == 'myVol' && overEditor) {
    // caption volume
    editing = 1
    delay = 140
    let vol = editingBlock._volume || 1
    if (!wheelUp) {
      if (vol <= 0.9) vol += 0.1
    } else if (vol > 0.1) vol -= 0.1
    vol = Math.round(vol * 10) / 10
    editingBlock._volume = myVoice.volume = vol
  } else if (captions && myNav.style.display) return
  else if (captions && !mouseDown && captions == 2 && editingBlock && overMedia && ym < trigger()) {
    const b = editingBlock,
      end = xm > 0.5,
      d = wheelUp ? 0.02 : -0.02
    const t = Math.min(
      dur || Infinity,
      Math.max(end ? +b.dataset.start : 0, +((end ? b._end : +b.dataset.start) + d).toFixed(2))
    )
    b._atEnd = end ? 1 : 0
    if (end) setEnd(b, t)
    else {
      b.dataset.start = t
      myVoice.currentTime = 0
      if (t >= b._end) setEnd(b, +(t + (voiceLen(b) || 1)).toFixed(2))
    }
    offset = +(offset + d).toFixed(2)
    if (Math.abs(offset) > 1) {
      // past 1s: unlink
      const p = b.previousElementSibling,
        n = b.nextElementSibling,
        v = voiceLen(b)
      if (end) {
        if (n && v && !b.dataset.end) n.dataset.start = (+b.dataset.start + v).toFixed(2)
        b.dataset.end = b._end
      } else {
        // new start: end (= next start) at voice length
        if (p && !p.dataset.end) p.dataset.end = p._end = +(t - offset).toFixed(2)
        if (v && !b.dataset.end) setEnd(b, +(t + v).toFixed(2))
      }
    }
    nudgeAt = Date.now()
    nudgeEnd = end
    playerTimes()
    myVoice.currentTime = 0
    myPlayer.currentTime = t
    editing = 1
    delay = 74
  } else if (playing && !myNav.style.display && (mouseDown || ((thumbSheet || type == 'image') && !captions))) {
    let x = rect.left + rect.width / 2 - (clickMedia ? xPos : innerWidth / 2)
    let y = rect.top + rect.height / 2 - (clickMedia ? yPos : innerHeight / 2) // zoom myPlayer
    let z = mouseDown && clickMedia && overMedia ? wheel / 1300 : 0
    if (captions || !overMedia || !mouseDown) z = 0
    let array = thumbSheet ? [...xyz] : [mediaX, mediaY, scaleY]
    array[0] += x * z * (wheelUp ? 1 : -1)
    array[1] += y * z * (wheelUp ? 1 : -1)
    array[2] *= factor
    array[2] = Math.max(0.15, Math.min(99, array[2]))
    thumbSheet ? (xyz = array) : ([mediaX, mediaY, scaleY] = array)
    if (captions) editing = 1
    delay = 2
    positionMedia(0)
  } else if (!thumbSheet) {
    if (captions && !overMedia) {
      const n = wheelUp ? editingBlock?.nextElementSibling : editingBlock?.previousElementSibling
      if (n) {
        activateBlock(n, userPlay)
        toLine(n)
      }
      wheel = 0
      delay = 124
      return
    }
    delay = 124
    let interval = 0.06 // seek
    if (dur > 200) interval = 0.2
    if (dur > 200 && ((overMedia && ym > trigger()) || yw > 0.95)) interval = 1
    else if (!syncPlay && !(captions && id == 'myMask')) interval = 0.02
    interval = wheelUp ? interval : -interval
    if (id.includes('thumb') && zoom != 1)
      thumb.currentTime += interval // popped thumb
    else if (playing && dur) {
      const t = myPlayer.currentTime + interval
      if (t >= dur) syncPlay = 0
      myPlayer.currentTime = Math.min(t, dur - 0.05)
      myPlayer.addEventListener('seeked', () => (delay = 40), { once: true })
    } // min. 40
    if (!playing)
      seekTimer = 0 // hide seekbar in thumb popout
    else seekTimer = 5 // force seekbar while seeking
    thumb.pause()
  }
  wheel = 0
}

function timerEvent() {
  // every 94mS
  const st = document.hasFocus() ? (playing || captions ? 2 : 1) : 0
  if (st !== timerEvent.sent) {
    timerEvent.sent = st // tell inca.exe when the focused tab's player or editor opens or closes: a long back then only closes the player
    if (st)
      fetch(server + 'generate-html', {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain', 'X-Inca-Folder': encodeURIComponent(folder) },
        body: '#Playing#' + (st - 1) + '##'
      }).catch(() => {})
  }
  xw = xPos / innerWidth
  yw = yPos / innerHeight
  if (overTitle != 2) {
    overTitle = title.matches(':hover') && !underBar() ? 1 : 0
  }
  let top = 0
  let el = thumb
  if (overEditor && !overMedia && !myNav.style.display) el = editor
  else if (playing) el = myPlayer
  else if (overTitle) el = title
  rect = el.getBoundingClientRect()
  if (!more && lastIndex <= listSize && myContent.scrollTop > myContent.scrollHeight - 2 * innerHeight)
    inca('More', lastIndex)
  xm = (xPos - rect.left) / rect.width
  ym = (yPos - rect.top) / rect.height
  if (delay >= 30) delay -= 10
  if (wheel >= 10) wheel -= 10
  if (more) more-- // lazy loading holdback
  if (cursor) cursor-- // cursor hide timer
  mySelected.textContent = String(selected).includes(',') ? selected.split(',').length - 1 : ''
  viewport.style.cursor = overEditor && xm < 0.1 ? 'n-resize' : null
  if (!playing || thumbSheet || overTitle)
    myBody.style.cursor = null // show default cursor
  else if (!cursor)
    myBody.style.cursor = 'none' // hide cursor
  else myBody.style.cursor = 'crosshair' // moving cursor over player
  const overRow = document.elementFromPoint(xPos, yPos)?.closest?.('.music-row')
  if (underBar()) {
    overMedia = 0
    type = ''
  } // no thumb hover under the bar
  else if (overRow || (listView && thumb.style.opacity == 1) || favicon.matches(':hover') || myPic.matches(':hover'))
    overMedia = overRow ? +overRow.id.slice(5) : index
  else if ((overMedia && myNav.style.display) || myPlayer.matches(':hover') || thumb.matches(':hover'))
    overMedia = index
  else if (!listView && title.matches(':hover')) overMedia = index
  else if (!overMedia && !playing) type = ''
  else overMedia = 0
  if (!navPend && !playing) {
    // hovered thumb's number to the left of the list size; the total stays put
    setListSize(listSize, overMedia)
  }
  mySpeed.innerHTML = mySkinny.innerHTML = null
  let currentRate = (overEditor && editingBlock?._voice?.src ? editingBlock?._rate : rate) || 1
  if (type) {
    mySpeed.style.color = currentRate == 1 ? null : 'red'
    mySpeed.innerHTML = currentRate == 1 ? 'Speed' : `Speed ${currentRate.toFixed(2)}`
    mySkinny.innerHTML = skinny == 1 ? 'Skinny' : `Skinny ${skinny.toFixed(2)}`
    mySelect.innerHTML = 'Select ' + index
    myFlip.classList.remove('off')
  } else {
    mySpeed.style.color = defRate == 1 ? null : 'red'
    mySpeed.innerHTML = defRate === 1 ? 'Speed' : 'Speed ' + defRate
    mySelect.innerHTML = 'Select'
    mySelect.style.outline = null
    myFlip.classList.add('off')
  } // Flip needs a media: faded, not hidden
  if (favicon.innerHTML.match('\u2764')) myFavorite.innerHTML = 'fav &#x2764'
  else myFavorite.innerHTML = 'fav'
  let qty = String(selected).split(',').length - 1 || 1
  if (selected || type) {
    myDelete.innerHTML = `Delete ${qty}`
    myDelete.style.color = 'red'
    myDelete.style.visibility = null
  } else {
    myDelete.innerHTML = null
    myDelete.style.visibility = 'hidden' // keep its cell, so Select stays on the right
  }
  mySkinny.style.color = skinny == 1 ? null : 'red'
  myPitch.style.color = pitch ? 'red' : null
  myPause.style.color = defPause ? 'red' : null
  myMute.style.color = defMute ? 'red' : null
  markModels()
  mySpeed2.innerHTML = defRate != 1 ? defRate : ''
  myPause2.innerHTML = defPause ? '⏸' : ''
  myMute2.innerHTML = defMute ? '🔇︎' : ''
  myPitch2.innerHTML = pitch ? '♪' : ''
  mySelect.style.color = (',' + selected).includes(',' + index + ',') ? 'red' : ''
  seekTimer =
    (overMedia && (ym > trigger() || yw > 0.95))
      ? Math.min(seekTimer + 1, 5)
      : Math.max(seekTimer - 1, 0)
  if (playing || !overTitle) {
    title.value = title.defaultValue
    title.style.height = ''
  }
  if (playing) {
    myPic.style.maxWidth = '160px'
    myPic.style.maxHeight = 160 / aspect + 'px'
    myPlayerWrap.style.pointerEvents = myPlayer.src || myPlayer.poster || thumbSheet ? 'auto' : 'none'
    if (dur || myVoice.duration) edPause.textContent = (userPlay ? '' : '⏸') + (defMute ? '🔇︎' : '')
    else edPause.textContent = ''
    if (editingBlock?._voice?.src) progress = (100 * myVoice.currentTime) / myVoice.duration
    else if (editingBlock) {
      progress =
        (100 * (myPlayer.currentTime - editingBlock.dataset.start)) / (editingBlock._end - editingBlock.dataset.start)
    }
    progress = Math.max(0, Math.min(100, progress))
    if (captions && (dur || editingBlock?._voice?.src)) {
      editingBlock?.style.setProperty('--progress', progress + '%')
      editingBlock?.classList.toggle('paused', !userPlay)
    }
    myCancel.innerText = editing ? (myCancel.innerText !== 'Sure ?' ? '✕' : 'Sure ?') : '⌒'
    myCancel.style.color = myCancel.innerText == '⌒' ? 'pink' : 'red'
    const atEnd = caret(editingBlock)?.pos === 'end'
    !!editingBlock?._voice?.src && !myVoice.ended && (syncPlay || editingBlock._atEnd)
      ? myVoice.play()
      : myVoice.pause()
    myVol.innerHTML = editingBlock?._volume == 1 ? 'Volume' : `Volume ${editingBlock?._volume * 100}`
    myDelay.innerHTML = editingBlock?._delay == 0 ? 'Delay' : `Delay ${editingBlock?._delay * 1000}`
    myRate.innerHTML = editingBlock?._rate == 1 ? 'Speed' : `Speed ${editingBlock?._rate}`
    myVoice.playbackRate = editingBlock?._rate || 1
    myPlayer.playbackRate = mediaContent.style.display == 'flex' ? 1 : captions ? fitRate(editingBlock) : rate
    const nudge = dur && captions == 2 && overMedia && ym < trigger()
    if (nudge) syncPlay = 0
    const atStart = !editingBlock?._atEnd && Math.abs(myPlayer.currentTime - editingBlock?.dataset.start) < 0.05
    const parked = xm > 0.5 ? editingBlock?._atEnd : atStart
    if (nudge && editingBlock && delay < 40 && !parked) {
      const b = editingBlock
      offset = 0
      if (xm > 0.5) toEnd(b)
      else {
        b._atEnd = 0
        myPlayer.currentTime = b.dataset.start
      }
    }
    if (!syncPlay) {
      myVoice.pause()
      myPlayer.pause()
    } else if (dur && !editingBlock?._atEnd && myPlayer.currentTime < myPlayer.duration) myPlayer.play()
    myMask.style.pointerEvents = 'auto'
    if (dur && !thumbSheet) lastSeek = myPlayer.currentTime
    if (playlist.match('/inca/music/') && scaleY < 0.7) myMask.style.opacity = 0.7
    else myMask.style.opacity = 1
    if (myPlayer.duration) dur = myPlayer.duration
    if (cues.innerHTML && !thumbSheet && type != 'image' && dur && !myNav.style.display) myCues(myPlayer.currentTime)
  } else {
    if (cursor && type == 'video' && zoom == 1 && !sheets && thumb.matches(':hover')) {
      if (!thumb.readyState) {
        if (thumb.poster && !thumb.dataset.pw && !listView) {
          // poster border-box width, kept on play (clientWidth left out the 1px borders, so the thumb shrank 2px)
          const wrap = thumb.parentElement // a skinny thumb is drawn scaled: undo that to get the layout width
          const vis = wrap ? wrap.getBoundingClientRect().width : 0 // within 1px of the layout width = not scaled (rounding)
          const scale = wrap && wrap.offsetWidth && Math.abs(vis - wrap.offsetWidth) > 1 ? vis / wrap.offsetWidth : 1
          const pw = thumb.getBoundingClientRect().width / (scale || 1)
          if (pw > 0) thumb.dataset.pw = Math.round(pw * 100) / 100
        }
        thumb.load()
        thumb.currentTime = dur < 200 && !playlist ? 0 : defStart + 0.04
      }
      if (thumb.readyState === 4 && thumb.paused && !overTitle) thumb.play()
    }
    title.style.height = overTitle == 2 ? '4em' : ''
    title.style.overflowY = overTitle == 2 ? 'auto' : ''
    title.classList.toggle('editing', overTitle == 2)
    title.style.width = listView ? '100%' : ''
    myMask.style.pointerEvents = null
    if (zoom > 1 && overMedia)
      myMask.style.opacity = 0.9 // strong mask while over a popped thumb
    else myMask.style.opacity = document.querySelector('.thumb-wrap.popped') ? 0.54 : 0
  } // popped thumbs left out and mouse over none: 20% darker than 0.45
  positionMedia(0)
  playerTimes()
  seekbar()
}

function playerTimes() {
  // start / end under myPlayer on hover, red while nudged
  const on = (captions == 2 || (!captions && ym > 0.8)) && playing && overMedia && !thumbSheet
  myTimes.classList.toggle('on', !!on)
  if (!on) return
  const r = myPlayer.getBoundingClientRect(),
    b = captions == 2 && editingBlock
  const s = b ? +b.dataset.start || 0 : 0,
    e = b && isFinite(b._end) ? b._end : dur
  const red = captions && Date.now() - nudgeAt < 700
  myTimes.style.left = r.left + 'px'
  myTimes.style.top = r.bottom + 'px'
  myTimes.style.width = r.width + 'px'
  myTimes.firstChild.textContent = captions ? mmss(s, red && !nudgeEnd) : rate != 1 ? +(+rate).toFixed(2) : ''
  myTimes.lastChild.textContent = captions ? mmss(e, red && nudgeEnd) : skinny != 1 ? +(+skinny).toFixed(2) : ''
  myTimes.firstChild.classList.toggle('nudge', red && !nudgeEnd)
  myTimes.lastChild.classList.toggle('nudge', red && !!nudgeEnd)
  myTimes.firstChild.classList.toggle('red', !!b?.previousElementSibling?.dataset.end) // unlinked boundary: end of block, start of next
  myTimes.lastChild.classList.toggle('red', !!b?.dataset.end)
}

function positionMedia(time) {
  // position myPlayer in window
  let sheetSize = aspect > 1 ? 1.4 : 1
  if (!mediaX) {
    mediaX = screen.width / 2
    mediaY = captions ? screen.height / 3 : screen.height / 2
    xyz = [mediaX, mediaY, sheetSize]
  }
  let x = mediaX,
    y = mediaY - (playlist.match('/inca/music/') ? 100 : 0)
  let z = captions == 2 && !projectMedia.ui.scaleY ? 0.3 * scaleY : scaleY
  if (type == 'document' || type == 'audio' || playlist.match('/inca/music/')) z *= 0.5
  if (thumbSheet) {
    x = xyz[0]
    y = xyz[1]
    z = xyz[2]
  }
  skinny = thumb.style.skinny || skinny
  myPlayerWrap.style.transition = 'opacity ' + time + 's, transform ' + time + 's'
  myPlayerWrap.style.left = x - (window.screenX || 0) - myPlayer.offsetWidth / 2 + 'px'
  myPlayerWrap.style.top = y - (outerHeight - innerHeight) - myPlayer.offsetHeight / 2 + 'px'
  myPlayerWrap.style.transform = 'scale(' + skinny * z + ',' + z + ')'
  if (myPlayerWrap._z != z) {
    myPlayerWrap._z = z
    clearTimeout(myPlayerWrap._t) // glow size unscaled, set after zoom settles
    myPlayerWrap._t = setTimeout(() => myPlayerWrap.style.setProperty('--s', 1 / z + 'em'), 400)
  }
  if (captions == 1) positionEditor()
  setFade()
  void myPlayer.offsetWidth
}

function setFade() {
  // caption fade line = final bottom of player (ignores transition)
  if (!captions) return
  const cs = getComputedStyle(myPlayerWrap),
    showing = hasMedia() && cs.display != 'none' && cs.visibility != 'hidden' && myPlayerWrap.offsetHeight
  const h = myPlayer.offsetHeight,
    z = myPlayerWrap._z || 1
  const pb = parseFloat(myPlayerWrap.style.top) + h / 2 + (h * z) / 2
  viewport.style.setProperty(
    '--fade',
    (showing ? Math.max(0, pb - viewport.getBoundingClientRect().top) : voices.length ? 110 : 0) + 'px'
  )
}

function zoomAnchor() {
  const z = zoomAnchor,
    now = Date.now()
  if (!z.el || now - z.t > 600)
    z.el = [[xPos, yPos], ...[0.5, 0.4, 0.6, 0.3, 0.7].map(f => [innerWidth * f, innerHeight / 2])]
      .map(([x, y]) => document.elementFromPoint(x, y)?.closest('.entry'))
      .find(e => e)
      ?.querySelector('.thumb')
  z.t = now
  return z.el && [z.el, z.el.getBoundingClientRect().top]
}

function hasMedia() {
  return !!(myPlayer.getAttribute('src') || myPlayer.poster)
} // true for jpg (poster) and video; dur is 0 for images

function zoomKeep(a) {
  if (a) myContent.scrollTop += a[0].getBoundingClientRect().top - a[1]
} // same screen height after the resize

let widthTarget = 0 // page-width wheel: one number, stepped and stored; never read back from layout

function storePageWidth(x, load) {
  widthTarget = x
  if (settings && !load) {
    settings.pageWidth = String(x)
    savePrefs({ folder: { pageWidth: x } }) // this page now has its own width
  }
  myView.style.width = x.toFixed(2) + 'px'
}

function applyPageWidth(x) {
  // load path: clamp to the same fixed ends, no layout read-back, nothing saved
  storePageWidth(Math.max(WIDTH_MIN, Math.min(innerWidth - 20, +x || WIDTH_DEF)), 1)
}

// Page prefs live in Node's data\settings.json (before batch 76: the browser's localStorage, which is left alone as a backup).
// Node puts this page's prefs and the global ones into the page as it serves it (incaPrefs). The first time a page has no
// entry there, the values the browser had for it are copied across once. Changes are sent to /settings, merged over 400 ms.
let prefsId = '' // this page's key in settings.json (dir:/pl:/q:), '' = unknown (nothing saved)
let prefsDue = null
let prefsTimer = 0

function loadPrefs() {
  let p = null
  try {
    p = JSON.parse(document.getElementById('incaPrefs').textContent)
  } catch (e) {
    console.warn('incaPrefs missing or unreadable: using the browser values', e)
  }
  const old = () => {
    try {
      const o = JSON.parse(localStorage.getItem(folder) || '{}')
      return o && typeof o == 'object' ? o : {}
    } catch (e) {
      return {}
    }
  }
  const pick = o => {
    // the browser's values for this folder (batch 74: pageWidth only counts when the page had its own width)
    const s = {}
    for (const k of ['view', 'defRate', 'pitch']) if (o[k] != null && o[k] !== '' && !isNaN(o[k])) s[k] = +o[k]
    if (o.widthOwn && o.pageWidth && !isNaN(o.pageWidth)) s.pageWidth = +o.pageWidth
    return s
  }
  const legacy = () => {
    const g = { mute: +localStorage.getItem('incaMute') ? 1 : 0 }
    const w = localStorage.getItem('pageWidth')
    if (w && !isNaN(w)) g.pageWidth = +w
    return g
  }
  prefsId = (p && p.id) || ''
  let g = (p && p.global) || {},
    f = p && p.folder
  if (!p) g = legacy()
  else if (!g.migrated) {
    g = Object.assign(legacy(), g, { migrated: 1 })
    savePrefs({ global: g })
  }
  if (!f || !['view', 'defRate', 'pitch', 'pageWidth', 'copied'].some(k => k in f)) {
    const s = Object.assign(pick(old()), { copied: 1 }) // Node may already hold the list prefs (sort ...) for this page
    f = Object.assign({}, f, s)
    if (prefsId) savePrefs({ folder: s })
  }
  defMute = g.mute == 1 ? 1 : 0
  defModel = Object.values(MODELS).includes(g.voiceModel) ? g.voiceModel : 'chatterbox'
  settings = { view: f.view, defRate: f.defRate, pitch: f.pitch, pageWidth: f.pageWidth ?? g.pageWidth }
}

function markModels() {
  for (const id in MODELS) {
    const a = document.getElementById(id)
    if (a) a.style.color = MODELS[id] == defModel ? 'red' : ''
  }
}

function savePrefs(patch) {
  if (!prefsDue) prefsDue = {}
  for (const k of ['global', 'folder']) if (patch[k]) prefsDue[k] = Object.assign(prefsDue[k] || {}, patch[k])
  clearTimeout(prefsTimer)
  prefsTimer = setTimeout(flushPrefs, 400)
}

function flushPrefs() {
  clearTimeout(prefsTimer)
  if (!prefsDue) return
  if (!prefsId) delete prefsDue.folder
  const body = JSON.stringify(Object.assign({ id: prefsId }, prefsDue))
  prefsDue = null
  fetch(server + 'settings', { method: 'POST', body, keepalive: true }).catch(() => {})
}
addEventListener('pagehide', flushPrefs)

function setThumbSize() {
  myView.style.setProperty('--max-size', +settings.view * (sheets ? 3 : 1) + 'em')
  document.querySelectorAll('.thumb[data-pw]').forEach(t => {
    delete t.dataset.pw // new size: measure the poster again
    if (t.videoWidth) fitThumb(t)
    else t.style.width = '' // not loaded (src released): back to the poster size
  })
}

function thumbHover(e) {
  if (e.target.classList?.contains('thumb') && !beyond(e.clientY)) requestAnimationFrame(() => thumbInfo(e.target))
}

function sheetTime(xm, ym, dur, skinny) {
  // 6x6 sheet → media time (shared)
  if (skinny < 0) xm = 1 - xm
  const row = Math.floor(ym * 6)
  const col = Math.ceil(xm * 6)
  const offset = dur > 61 ? 20 : 0
  let ps = 5 * (row * 6 + col)
  ps = (ps - 1) / 200
  return offset - ps * offset + dur * ps
}

function fitThumb(e) {
  const t = e.target || e
  if (!t.classList.contains('thumb') || !t.videoHeight) return
  const ratio = t.videoWidth / t.videoHeight
  // border-box width: the 1px borders are added back, so portrait thumbs keep the poster height
  const fit = `min(var(--max-size), calc((var(--max-size) - 2px) * ${ratio} + 2px))`
  t.style.width = t.dataset.pw ? t.dataset.pw + 'px' : fit // exactly the poster width it replaced
  requestAnimationFrame(() => thumbInfo(t))
} // label follows the new size

function thumbInfo(t) {
  // faint speed / skinny under a video thumb
  if (listView || playing || t != thumb) return
  let d = entry.querySelector('.thumb-info')
  if (!d)
    entry.append(
      (d = Object.assign(document.createElement('div'), {
        className: 'thumb-info',
        innerHTML: '<span></span><span></span>'
      }))
    )
  const w = t.parentElement,
    sw = w.offsetWidth * Math.abs(skinny) // layout box, so no reflow wait on scale
  d.style.left = w.offsetLeft + (w.offsetWidth - sw) / 2 + 'px'
  d.style.width = sw + 'px'
  d.style.top = w.offsetTop + w.offsetHeight + 'px'
  d.firstChild.textContent = rate && rate != 1 && rate != defRate ? +(+rate).toFixed(2) : '' // own speed only
  d.lastChild.textContent = skinny && skinny != 1 ? +(+skinny).toFixed(2) : ''
}

function positionEditor() {
  // compact captions sit under myPlayer
  const r = myPlayer.getBoundingClientRect()
  editor.style.left = r.left + r.width / 2 + 'px'
  editor.style.top = r.bottom + 24 + 'px'
}

function seekAt(x) {
  // cursor ratio across the bar -> nearest thumbsheet sprite { k, t }; the first and last 5% are dead zones: 0 and dur
  if (x < 0.05) return { k: 0, t: 0 }
  if (x > 0.95) return { k: 35, t: dur }
  const o = dur > 61 ? 20 : 0
  const z = (((x - 0.05) / 0.9) * dur - o) / (dur - o)
  const k = Math.min(35, Math.max(0, Math.round((200 * z - 4) / 5)))
  const zk = (5 * k + 4) / 200
  return { k, t: o - zk * o + dur * zk }
}

function seekbar() {
  // seekbar bar beneath player
  updateContext()
  let cueX = rect.left
  let pos = playing ? myPlayer.currentTime : thumb.currentTime
  pos = Math.round(100 * pos) / 100
  let cueW = (rect.width * pos) / dur
  if (cue && cue <= pos) {
    cueX = rect.left + (rect.width * cue) / dur
    cueW = (rect.width * (pos - cue)) / dur
    if (cue > pos - 0.5) cueW = (rect.width * (dur - cue)) / dur
  } else if (cue) {
    cueX = rect.left + (rect.width * pos) / dur
    cueW = (rect.width * (cue - pos)) / dur
    if (cue < pos + 0.5) {
      cueX = rect.left
      cueW = (rect.width * pos) / dur
    }
  }
  if (rect.bottom > innerHeight) mySeek.style.top = innerHeight - 15 + 'px'
  else mySeek.style.top = rect.top + rect.height - 6 + 'px'
  mySeek.style.left = cueX + 'px'
  if (myNav.style.display || cue || (seekTimer > 3 && dur && zoom == 1 && !title.matches(':hover'))) {
    mySeek.style.background = cue ? 'red' : null
    if (!playing && xm < 1) cueW = rect.width * (xm < 0.05 ? 0 : xm)
    cueW = Math.min(cueW, rect.width)
    mySeek.style.width = cueW + 'px'
    if (dur) mySeek.style.opacity = 1
    const over = xm > 0 && xm < 1 && (ym > trigger() || yw > 0.95) && ym < 1 && !thumbSheet && !sheets && delay < 30
    myPic.style.opacity = over ? 1 : 0
    const fit = playing && (myPlayerWrap._z || scaleY) <= 0.4 // the player's real scale (editor shrinks it to 0.3x)
    myPic.style.width = (fit ? rect.width : thumb.offsetWidth) + 'px'
    myPic.style.height = (fit ? rect.height : thumb.offsetHeight) + 'px'
    myPic.style.top = Math.min(rect.top + rect.height, innerHeight) - myPic.offsetHeight + 'px'
    if (playing && !fit) myPic.style.left = xPos - (skinny * myPic.offsetWidth) / 2 + 'px'
    else myPic.style.left = rect.left + rect.width / 2 - (skinny * myPic.offsetWidth) / 2 + 'px'
    const s = seekAt((xPos - rect.left) / rect.width) // set myPic sprite and set start
    const thumbIndex = s.k
    if (dur) start = s.t
    hoverSeek = over && dur ? start : -1
    if (!thumbIndex || type != 'video') {
      myPic.style.backgroundSize = '100%'
      myPic.style.backgroundImage = thumb.poster ? 'url(\"' + thumb.poster + '\")' : ''
    } else if (type == 'video') {
      myPic.style.backgroundSize = null
      myPic.style.backgroundImage = 'url(\"' + sheetUrl + '\")'
      myPic.style.backgroundPosition = `${(thumbIndex % 6) * 20}% ${Math.floor(thumbIndex / 6) * 20}%`
    }
    if (skinny < 0) myPic.style.left = rect.left + rect.width + 'px'
  } // media flipped
  else {
    mySeek.style.opacity = myPic.style.opacity = 0
    hoverSeek = -1
    start = defStart
  }
}

function setThumb() {
  // sets src, poster, thumbsheet & dimensions
  if (type == 'video') {
    const match = thumb.src.match(/\/([^\/]+?)(?:\.[^.]*?)?$/)
    const filename = match ? match[1] : null
    let path = thumb.poster.replace(/\/posters\//, '/thumbs/').replace(/\/[^\/]*$/, '')
    sheetUrl = path + '/' + filename + '.jpg'
    if (!sheets) thumb.poster = thumb.poster.replace(/\/thumbs\//, '/posters/')
    myPic.style.backgroundImage = 'url(\"' + sheetUrl + '\")' // use 6x6 thumbsheet as poster
    myPlayer.poster = sheetUrl
  } else myPlayer.removeAttribute('src')
  if (!thumbSheet && dur) myPlayer.currentTime = start
  fitPlayer(thumb.offsetWidth, thumb.offsetHeight)
  myPic.style.width = thumb.offsetWidth + 'px'
  myPic.style.height = thumb.offsetHeight + 'px'
  thumb.parentElement.style.transform = 'scale(' + skinny * zoom + ',' + zoom + ')'
  myPic.style.transform = 'scale(' + skinny + ',1)'
  myPic.style.backgroundPosition = '0% 0%'
} // sets to frame 1 of 6x6 thumbSheet

function fitPlayer(w, h) {
  if (!w || !h) return
  aspect = w / h
  const z = innerHeight
  myPlayer.style.width = (aspect < 1 ? z * aspect : z) + 'px'
  myPlayer.style.height = (aspect < 1 ? z : z / aspect) + 'px'
  setFade()
}

function panelLoad() {
  // sections from ahk data: Music Sub Fol Fav + one per search letter
  const d = myPanel.dataset
  const list = s =>
    (s || '')
      .split('|')
      .map((v, i) => [v, i + 1])
      .filter(e => e[0]) // keep ahk list index
  const base = (v, ext) => {
    v = v.replace(/\/$/, '').split('/').pop()
    return ext ? v.replace(/\.[^.]*$/, '') : v
  }
  const paths = (s, key, ext) =>
    list(s).map(([v, n]) => {
      const t = base(v, ext)
      return { t, k: key + '|' + n, c: 'Path', on: t == d.cur }
    })
  pnl = {
    Music: paths(d.music, 'music', 1),
    Sub: paths(d.sub, 'subs'),
    Fol: paths(d.fol, 'fol', 1),
    Fav: paths(d.fav, 'fav', 1)
  }
  for (const [v, n] of list(d.search))
    (pnl[v[0].toUpperCase()] ||= []).push({ t: v, k: 'search|' + n, c: 'Search', on: v == d.term })
}

let pTip
function pTipHide() {
  pTip?.classList.remove('on')
}
function pTipShow(c) {
  // clipped panel entry: its full name, centred over it
  const s = c.firstElementChild
  if (pDrag?.on || !s || s.scrollWidth <= s.clientWidth) return pTipHide()
  pTip ||= document.body.appendChild(Object.assign(document.createElement('div'), { className: 'dragTag pTip' }))
  const r = c.getBoundingClientRect()
  pTip.textContent = s.textContent
  pTip.style.left = r.left + r.width / 2 + 'px'
  pTip.style.top = r.top + r.height / 2 + 'px'
  pTip.classList.add('on')
}

function panelDraw() {
  // whole section, 3 lines filled by column
  const box = myPanel.querySelector('.innerPanel')
  box.replaceChildren()
  pTipHide() // redraw: the hovered entry is gone
  for (const e of pnl[pnlSec] || []) {
    const c = document.createElement('c')
    c.className = 'p2'
    c.append(Object.assign(document.createElement('span'), { textContent: e.t })) // span clips the name at its column
    c.dataset.c = e.c
    c.dataset.k = e.k
    c.dataset.on = e.on ? 1 : ''
    if (e.on) c.style.color = 'pink'
    box.append(c)
  }
}

function panelOpen(id) {
  // Music, Sub, Fol, Fav or myA (search letter A)
  const s = id.startsWith('my') ? id.slice(2) : id
  if (!pnl[s]?.length) {
    if (!pnlSec && s != 'Fol') panelOpen('Fol')
    return
  }
  pnlSec = s
  panelDraw()
  if (/^[A-Z]$/.test(s)) sLet = s.charCodeAt(0) - 65
  searchIcon()
}

function searchIcon() {
  const ch = pnlSec.length == 1 && !primed && pnlSec
  mySearch.classList.toggle('letter', !!ch)
  mySearch.innerHTML = ch || '&#x1F50D;&#xFE0E;'
}

function searchWheel(up) {
  // wheel over the search letter: next or previous letter
  if (up) sLet++
  else if (sLet) sLet--
  else return
  if (sLet > 25) sLet = 25
  filter('mySearch')
}

const FILT = {
  // ribbon heading label for the wheel filter value
  myType: f => ['', 'Video', 'Image', 'Audio', 'Fav'][f] || '',
  myAlpha: f => String.fromCharCode(f + 64),
  mySize: f => f * 10 + ' Mb',
  myDate: f => f + ' months',
  myLength: f => f + ' minutes'
}

function filter(id) {
  // for htm ribbon headings
  if (id == 'mySearch') return panelOpen('my' + String.fromCharCode(sLet + 65))
  const el = document.getElementById(id)
  el.style.color = filt ? 'red' : 'pink'
  if (FILT[id]) el.textContent = filt ? FILT[id](filt) : id.slice(2)
  if (myType.textContent != 'Type') myType.style.color = 'red'
}

function ribbonState() {
  // highlight ribbon from body data set by ahk RenderPage
  const { sort = '', toggles = '', lit = '' } = document.body.dataset
  for (const a of myRibbon2.querySelectorAll('a[id]')) {
    const n = a.id.slice(2)
    if (n == sort) a.classList.add('sorted')
    if (toggles.includes(n)) a.classList.add('on')
  }
  for (const n of lit.split(' ')) if (n) document.getElementById('my' + n)?.classList.add('on')
}

// ONE popup place for everything: fixed, centred, just under the bottom ribbon (#myRibbon2), above the mask, also while playing.
// It holds the selected count (#mySelected) and the toast message (#incaToast). Nothing follows the cursor.
function popBox() {
  let box = document.getElementById('incaPop')
  if (!box) {
    box = document.createElement('div')
    box.id = 'incaPop'
    box.style.cssText =
      'position:fixed;z-index:2147483647;left:50%;transform:translateX(-50%);display:flex;align-items:baseline;justify-content:center;pointer-events:none;color:#e44;font:19.2px "Segoe UI",sans-serif;text-shadow:0 0 3px #000,0 0 6px #000;max-width:80vw;white-space:nowrap'
    const t = document.createElement('span')
    t.id = 'incaToast'
    t.style.cssText =
      'opacity:0;transition:opacity .2s;overflow:hidden;text-overflow:ellipsis;display:inline-block;max-width:80vw;transform-origin:50% 50%'
    box.append(t)
    ;(document.documentElement || document.body).appendChild(box) // not on body: body stays opacity 0 until onload (images), which hid the residual for ~1.5s or left it on the old page
    if (typeof mySelected !== 'undefined' && mySelected) box.prepend(mySelected)
  } // the selected count lives in the same place
  popPlace(box)
  return box
}

function popPlace(box) {
  // just under the bottom ribbon, kept on screen
  const r = typeof myRibbon2 !== 'undefined' && myRibbon2 ? myRibbon2.getBoundingClientRect() : null
  const top = r && r.height ? r.bottom + 9 : innerHeight - 30
  if (document.body.classList.contains('top')) return void (box.style.top = 'calc(10mm - 7px)') // top layout: 10mm from the window top, raised 7px
  box.style.top = Math.max(4, Math.min(innerHeight - 30, top)) + 'px'
}

function toastClip(msg) {
  // filenames in every popup: first 15 characters + …; the rest of the wording stays
  msg = String(msg ?? '')
  const clip = s => {
    const c = Array.from(s) // whole characters, so emoji and other UTF stay intact
    return c.length <= 16 ? s : c.slice(0, 15).join('') + '…'
  }
  if (/^NOT saved|^page out of date/.test(msg)) return msg
  const m = msg.match(/^((?:\d+(?: of \d+)? - )?[a-z][a-z0-9 ]*? - )(.+)$/s) // "3 of 9 - indexing - " then the name; a title with its own " - " is still clipped
  if (m) return m[1] + clip(m[2])
  const i = msg.lastIndexOf(' - ')
  if (i >= 0) return msg.slice(0, i + 3) + clip(msg.slice(i + 3))
  if (/[\\/]/.test(msg) || /\.[a-z0-9]{2,4}$/i.test(msg)) return clip(msg.replace(/^.*[\\/]/, ''))
  return msg
}

function countNote(n, done) {
  // loading count in #incaPop: never 0 or 1; wait ~200 ms (or a real total) so a fast page doesn't flash a stale 1
  n = Number(n)
  if (!(n >= 2)) return
  countNote._n = n
  if (!countNote._t0) {
    // leftover final total from the previous page: show it briefly, not as a running count
    toastHold(n, 800)
    return
  }
  const wait = 200 - (Date.now() - countNote._t0)
  const show = () => {
    if (countNote._n >= 2) {
      countNote._shown = 1
      toast(countNote._n, done || !incaBusy ? 800 : 0)
    }
  }
  clearTimeout(countNote._w)
  if (done || wait <= 0) show()
  else countNote._w = setTimeout(show, wait)
}
countNote.start = () => {
  // a list is being rebuilt: poll /popup quickly, hold the first paint
  popCancel() // drop any leftover toast/fade from this page at once
  countNote._t0 = Date.now()
  countNote._n = 0
  countNote._shown = 0
  clearTimeout(countNote._w)
  watchPopup._fast = 1
}
countNote.finish = () => {
  // page about to reload: carry the total; do not toast (or start a 1s fade) on this dying page — reload must not wait for the fade
  watchPopup._fast = 0
  const n = countNote._n
  try {
    if (n >= 2) sessionStorage.setItem('incaCount', n)
    else sessionStorage.setItem('incaShowSize', '1')
  } catch (e) {} // no live count yet (fast folder): the new page shows its own list size
  countNote._t0 = 0
  clearTimeout(countNote._w)
}

function toastHide(el) {
  // 1 s fade-out, once; do not restart the transition (a /popup clear used to reset it and the fade ran 3–4 s)
  if (!el || toast._fading) return
  toast._fading = 1
  el.style.transition = 'opacity 1s'
  el.style.opacity = '0'
  clearTimeout(toast._c)
  toast._c = setTimeout(() => {
    toast._fading = 0
    if (el.style.opacity === '0') {
      el.textContent = ''
      toast._carry = 0
    }
  }, 1000)
}

function popCancel(keep) {
  // a reload starts: drop timers; keep=1 leaves residual text on this dying page so the hold budget covers the reload wait
  const el = document.getElementById('incaToast')
  clearTimeout(toast._t)
  clearTimeout(toast._c)
  toast._t = toast._c = 0
  if (keep) return
  toast._carry = 0
  toast._fading = 0
  if (el) {
    el.style.transition = 'none'
    el.style.opacity = '0'
    el.textContent = ''
  }
}

function afterPageVisible(fn) {
  // wait only while pageIn is still running — never add a 900ms tail once the page is already visible
  let done = 0
  const go = () => {
    if (done) return
    done = 1
    requestAnimationFrame(() => requestAnimationFrame(fn))
  }
  const body = document.body
  const running =
    body && typeof body.getAnimations === 'function'
      ? body.getAnimations().filter(a => a.playState === 'running' || a.playState === 'pending')
      : []
  if (running.length) {
    Promise.all(running.map(a => a.finished.catch(() => {}))).then(go)
    setTimeout(go, 1000)
  } // safety only; go() is a no-op once the hold has started
  else go()
}


function isTransferNote(msg) {
  // moveFiles popup: "added", "moved", "copied", "3 moved"
  return /^(?:\d+ )?(?:added|moved|copied)$/.test(String(msg || ''))
}

function toastHold(message, ms) {
  // residual / saved: 2.5s from first paint of this toast, then 1s fade (gone at 3.5s). Not from load/pageIn. Never re-arm.
  const hold = ms || 800
  let from = 0
  try {
    const at = sessionStorage.getItem('incaHoldAt')
    if (at) {
      sessionStorage.removeItem('incaHoldAt')
      if (!toast._carry) from = +at || 0
    }
  } catch (e) {}
  const armed = toast._carry
  toast._carry = 1
  toast(message, 0) // paint now; the hold clock starts here (or was already running)
  const el = document.getElementById('incaToast')
  if (armed && toast._t) {
    return
  } // globals/onload and leftover /popup must not restart the 2.5s clock
  const remain = Math.max(0, hold - (from > 0 && from <= Date.now() ? Date.now() - from : 0))
  clearTimeout(toast._t)
  toast._t = setTimeout(() => toastHide(el), remain)
}

function goReload(msg, saved) {
  // keep residual painted
  window._incaNavGo = 1
  try {
    if (saved) sessionStorage.setItem('incaSaved', '1')
    else if (msg && msg !== 1) sessionStorage.setItem('incaToast', msg)
    sessionStorage.removeItem('incaHoldAt')
  } catch (e) {}
  popCancel() // any reload cancels the old popup at once; only the residual on the new page applies
  location.reload()
}

function toast(message, ms) {
  // every popup: toasts, file operations, progress, saved, errors, live list/search counts
  const box = popBox(),
    el = document.getElementById('incaToast')
  if (!(toast._carry && message)) {
    clearTimeout(toast._t)
    clearTimeout(toast._c)
  } // a carry re-paint must not clear the 2.5s hold
  else clearTimeout(toast._c)
  if (message == null || message === '') {
    toastHide(el)
    return
  }
  const fresh = (el.style.opacity !== '1' || toast._fading) && message === 'saved' // only a 'saved' popup that wasn't showing starts 2x big and shrinks to normal
  toast._fading = 0
  popPlace(box)
  el.style.transition = 'opacity 0.2s' // fade-in stays short; a new message during a 1 s fade-out comes back in cleanly
  if (fresh) el.style.transform = 'scale(2)'
  void el.offsetWidth
  el.textContent = toastClip(message)
  el.style.opacity = '1'
  if (fresh) {
    el.style.transition = 'opacity 0.2s, transform 0.7s ease-out'
    el.style.transform = 'scale(1)'
  }
  if (ms === 0) {
    toast._t = 0
    return
  } // sticky: scan / search / indexer, stays until replaced or cleared
  toast._t = setTimeout(() => toastHide(el), ms || 800)
}

let navPend = 0
function navPending(name) {
  // folder / playlist click: no popup; the target name goes into the searchbox in its normal colour and stays there when the page loads
  if (!name || typeof myInput === 'undefined' || !myInput) return
  navPend = 1
  myInput.value = name
  myInput.style.color = '' // normal searchbox colour
  try {
    sessionStorage.setItem('incaNavName', name)
  } catch (e) {}
}
function pendingName(command, address) {
  // name of the folder / playlist / search a Path or Search click is heading for
  if (command != 'Path' && command != 'Search') return ''
  const a = String(address || '')
  const m = a.match(/^(music|fol|fav|subs|search)\|(\d+)$/)
  const base = (v, ext) => {
    v = String(v || '')
      .replace(/[\\\/]+$/, '')
      .split(/[\\\/]/)
      .pop()
    return ext ? v.replace(/\.[^.]*$/, '') : v
  }
  if (m) {
    const d = myPanel.dataset,
      v = (d[m[1] == 'subs' ? 'sub' : m[1]] || '').split('|')[m[2] - 1]
    return v ? base(v, m[1] != 'subs' && m[1] != 'search') : ''
  }
  if (/[\\\/]/.test(a)) return base(a, /\.m3u$/i.test(a))
  return ''
}
function setListSize(n, hover) {
  // total stays in a fixed slot; the hover index is prepended to its left (absolute, so the total never shifts)
  if (typeof myList === 'undefined' || !myList) return
  let num = document.getElementById('myListN'),
    idx = document.getElementById('myHover')
  if (!num) {
    myList.style.position = 'relative'
    idx = Object.assign(document.createElement('span'), { id: 'myHover' })
    idx.style.cssText =
      'position:absolute;right:100%;top:50%;transform:translateY(-50%);margin-right:0.35em;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity 0.4s'
    num = Object.assign(document.createElement('span'), { id: 'myListN' })
    num.textContent = myList.textContent
    myList.textContent = ''
    myList.append(idx, num)
  }
  if (n != null && n !== '') num.textContent = n
  if (hover !== undefined && hover !== setListSize._h) {
    // 'n -' before the total, fading in and out over 0.4 s
    setListSize._h = hover
    clearTimeout(setListSize._t)
    if (hover) {
      idx.textContent = hover + ' -'
      idx.style.opacity = '1'
    } else {
      idx.style.opacity = '0'
      setListSize._t = setTimeout(() => {
        if (idx.style.opacity == '0') idx.textContent = ''
      }, 450)
    }
  }
}

function navPendingClear() {
  if (!navPend) return
  navPend = 0 // leave the name in the searchbox (no flicker, no reset)
  if (!window._incaNavGo)
    try {
      sessionStorage.removeItem('incaNavName')
    } catch (e) {} // stayed on this page: don't apply the name on a later reload
  if (typeof myList !== 'undefined' && myList) setListSize(listSize, 0)
}

// batch 198: an early page (first 32 of a Shuffle list) follows its background walk: the total climbs, and stops when done
let scanId = 0,
  scanOn = 0
function scanFollow(id) {
  scanId = id
  scanOn = 1
  const poll = () => {
    if (!scanOn) return
    fetch(server + 'scan?id=' + id)
      .then(r => r.json())
      .then(j => {
        if (!scanOn || !j) return
        if (j.n > listSize) {
          listSize = j.n
          setListSize(listSize)
        }
        if (!j.scanning) {
          scanOn = 0
          // a More that found nothing while scanning may have stopped: ask again if the list goes on
          if (lastIndex <= listSize && !more) inca('More', lastIndex)
        }
      })
      .catch(() => {})
      .finally(() => scanOn && setTimeout(poll, 250))
  }
  poll()
}

function watchPopup() {
  // Node pushes live scan / indexer / toast| text; only shown while this Inca page is open
  if (watchPopup._on) return
  watchPopup._on = 1
  let fast = 0
  const poll = () => {
    fetch(server + 'popup')
      .then(r => r.json())
      .then(j => {
        fast = watchPopup._fast || (j && j.sticky) // a scan / search is counting: ask again quickly so the count runs like a score
        if (j && j.confirm && j.confirm.id !== watchPopup._conf && document.visibilityState === 'visible') {
          // Node asks Yes / No (first-time voice tools download); a hidden tab would auto-dismiss it as No
          watchPopup._conf = j.confirm.id
          const yes = window.confirm(j.confirm.text)
          fetch(server + 'ai/answer?id=' + j.confirm.id + '&yes=' + (yes ? 1 : 0), {
            method: 'POST',
            headers: { 'X-Inca-Local': '1' }
          }).catch(() => {})
        }
        if (j && watchPopup._gen === undefined) {
          watchPopup._gen = j.gen
          return
        } // first poll on a new page: Node's /popup still holds the previous page's final count; never repaint it (it re-showed the residual after its fade)
        if (toast._carry) return // residual / saved hold and its 1s fade: do not clear, re-show, or re-arm the 2.5s clock
        if (playing || Number(myMask.style.opacity) > 0) {
          // no popups over the player or mask; one already up is cleared
          if (watchPopup._shown) toast('')
          watchPopup._shown = 0
          if (j) watchPopup._gen = j.gen
          return
        }
        if (!j || j.gen === watchPopup._gen) return
        watchPopup._gen = j.gen
        watchPopup._shown = !!j.text
        if (j.text) {
          if (j.sticky && /^\d+$/.test(j.text)) countNote(j.text)
          else toast(j.text, j.sticky ? 0 : 2000)
        } else if (!incaBusy && !window._incaNavGo) toast('') // keep the loading count up while this page is being rebuilt (shuffle / sort / search / reload)
      })
      .catch(() => {})
      .finally(() => setTimeout(poll, fast ? 90 : 300))
  }
  poll()
}

function litFilter(command) {
  // optimistic ribbon state, so Shuffle / sort / type / toggles react on the click, not after the reload
  if (typeof myRibbon2 === 'undefined' || !myRibbon2) return
  const el = document.getElementById(command == 'Recurse' ? 'mySub' : 'my' + command)
  if (/^(Shuffle|Alpha|Length|Date|Size|Type|Playlist)$/.test(command)) {
    for (const a of myRibbon2.querySelectorAll('a.sorted')) a.classList.remove('sorted')
    if (el) el.classList.add('sorted')
  } else if (/^(Reverse|Recurse|Video|Image|Audio|Fav)$/.test(command) && el) el.classList.toggle('on')
}

function reloadShouldHold() {
  // only when a media is actually open or being opened — not because a filter's onmousedown is still down
  if (playing || editing || (typeof editor !== 'undefined' && editor && editor.style.display === 'flex')) return true
  return !!(mouseDown && clickMedia)
} // mousedown on a thumb (opening it), not on the ribbon

function holdReload(content) {
  window._incaReloadLater = content || 1
  clearTimeout(holdReload._t)
  holdReload._t = setTimeout(() => reloadIfHeld(), 1500)
} // fallback if nothing opened

function reloadIfHeld() {
  if (!window._incaReloadLater || reloadShouldHold()) return
  const m = window._incaReloadLater
  window._incaReloadLater = 0
  clearTimeout(holdReload._t)
  goReload(m)
}

function inca(command, value, select, address, newTab) {
  // server messaging to inca.ahk; newTab: open the result in a new tab, leave this page and its selection alone
  if (window.event?.type == 'mousedown' && window.event.button == 1 && window.event.target?.closest?.('#myRibbon1, #myRibbon2')) return
  flushPrefs() // a pref changed just before: saved before the page is rebuilt or left
  if (incaBusy && Date.now() - incaBusyAt < 10000) return // a request with no answer after 10 s no longer blocks
  incaBusy = true
  incaBusyAt = Date.now()
  more = 1
  if (!selected && !newTab) navPending(pendingName(command, address))
  if (
    !newTab &&
    (/^(Path|Search|SearchBox|Shuffle|Alpha|Length|Date|Size|Type|Reverse|Recurse|Video|Image|Audio|Fav|Playlist)$/.test(
      command
    ) ||
      (command == 'Reload' && (address === 'force' || value == 2 || value == 3)))
  ) {
    countNote.start() // poll fast; don't flash 0 — the count appears once it is meaningful, or after 200 ms
    litFilter(command) // paint the filter at once so a click is never a dead wait before the page reloads
    if (command == 'Search' || command == 'SearchBox') {
      // search-term click: show the term at once (the walk can sit ~0.8s on a recursive hidden-file dir)
      const term = command == 'SearchBox' ? String(address || '') : pendingName(command, address)
      if (term) toast(term, 0)
    }
  }
  try {
    if (select) {
      select += ','
    } else select = ''
    if (selected && !newTab && !(command == 'Ffmpeg' && cue) && command != 'addCue' && command != 'Goto') select = selected // cue writes/cuts act on the current media, not the selection
    value = typeof value === 'string' ? value.replaceAll('#', '𝌇') : (value ?? '')
    if (!address) address = ''
    let messages = '#' + command + '#' + value + '#' + select + '#' + address
    const e = window.event
    const long = e && e.type == 'mousedown' ? 0 : longClick ? 1 : 0 // send at once (no mouse-up wait); long Path follows up at 300mS if still held
    const button = e && e.type == 'mousedown' ? (e.button == 2 ? 3 : e.button + 1) : lastClick
    const watch =
      e &&
      e.type == 'mousedown' &&
      e.button == 0 &&
      (command == 'Path' || command == 'Search' || command == 'SearchBox')
    let longSent = false,
      applied = false
    const apply = data => {
      if (applied || data == null) return
      data = String(data).replace(/^\uFEFF/, '')
      if (!data) return
      applied = true
      window.navHold = null
      const type = data.substring(0, data.indexOf('|'))
      const content = data.substring(data.indexOf('|') + 1)
      inca._type = type
      if (type == 'toast') {
        if (/^NOT saved/.test(content)) savedNote(content, 6000)
        else if (isTransferNote(content)) toastHold(content, 2500)
        else toast(content)
      } else if (type == 'job') lastJobId = content
      else if (type == 'clear') {
        clearSelection()
        if (isTransferNote(content)) toastHold(content, 2500) // added / moved / copied: readable, not cleared by the scan count
        else if (content) toast(content)
      } // move / copy changed nothing on this page: keep it, just drop the selection
      else if (type == 'edited') {
        if (content.split('|').includes('reload'))
          goReload(0, 1) // first save of this media: the page is rebuilt, say 'saved' after it
        else savedNote('saved')
      } else if (type == 'html') {
        const keep = index
        const before = lastIndex
        myView.insertAdjacentHTML('beforeend', content)
        if (sheets) sheetPosters()
        while (Param(lastIndex)) {
          lastIndex++
        }
        if (lastIndex === before && scanId && (scanOn || lastIndex <= listSize))
          setTimeout(() => !more && inca('More', lastIndex), 300) // batch 198: still scanning (or the count grew meanwhile), more items may come
        else if (lastIndex === before) lastIndex = listSize + 1
        Param(keep)
      } else if (type == 'address') {
        if (newTab) {
          window.open(content, '_blank')
          return content
        } // middle click on a panel entry: this page stays as it is
        countNote.finish()
        popCancel()
        window._incaNavGo = 1
        if (lastClick === 2) window.open(content, '_blank')
        else window.location.href = content
      } else if (type == 'reload') {
        if (newTab) {
          window.open(location.href, '_blank')
          return content
        }
        countNote.finish()
        if (reloadShouldHold()) {
          holdReload(content)
          return content
        } // a background re-list while a media is opening / open: never reload under the editor
        goReload(content)
      } // Node rendered this tab again; message shown after the reload
      else if (type == 'tab') {
        // Node: SearchBox opens a new tab (inca.exe ran the url)
        window._incaNavGo = 1
        if (!window.open(content, '_blank')) window.location.href = content
      } else if (type == 'cues') {
        if (cues) cues.innerHTML = content
      }
      return content
    }
    if (watch)
      setTimeout(() => {
        // arm now, not after the short reply: a fast render (Pictures, Downloads) used to navigate away and cancel the timer
        if (mouseDown == 1) {
          longSent = true
          window.navHold = null
          fetch(server + 'generate-html', {
            method: 'POST',
            headers: {
              'Content-Type': 'text/plain',
              'X-Inca-Folder': encodeURIComponent(folder),
              'X-Inca-Long': '1',
              'X-Inca-Button': '1'
            },
            body: messages
          })
            .then(r => r.text())
            .then(d => apply(d)) // long Search/SearchBox: Node renders the long-click page
            .catch(() => {})
        }
      }, 300)
    return fetch(server + 'generate-html', {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain',
        'X-Inca-Folder': encodeURIComponent(folder),
        'X-Inca-Long': String(long),
        'X-Inca-Button': String(button || 0)
      },
      body: messages
    })
      .then(response => {
        if (response.status === 204) {
          return null
        }
        return response.text()
      })
      .then(data => {
        if (longSent) return
        if (watch && mouseDown == 1) {
          window.navHold = () => {
            if (!longSent) apply(data)
          }
          return
        }
        return apply(data)
      })
      .catch(err => {
        return null
      })
      .finally(() => {
        incaBusy = false
        navPendingClear()
      })
  } finally {
  }
}

function Param(i) {
  // get media parameters
  i = i || index
  index = i
  if (zoom == 1) thumb.removeAttribute('src') // release media from server
  if (!playing) {
    myPlayer.removeAttribute('poster')
    myPlayer.removeAttribute('src')
  } // release from server
  if (!document.getElementById('thumb' + i)) return // end of media list
  if (!(favicon = document.getElementById('myFavicon' + i))) favicon = '' // fav or cc icon
  if (overTitle != 2) {
    // not renaming title mode
    title.value = title.defaultValue
    title.style.overflow = ''
    title.style.height = ''
    blocks = []
    title = document.getElementById('title' + i)
  } // filename above thumb
  thumb = document.getElementById('thumb' + i) // htm thumb element
  entry = document.getElementById('entry' + i) // thumb and title container
  cues = document.getElementById('cues' + i) // media defaults and time cues
  let vid = document.getElementById('vid' + i)
  let params = entry.dataset.params.split(',')
  type = params[0] // media type eg. video
  defStart = Number(params[1])
  dur = Number(params[2]) || thumb.duration || 0 // to stop console errors on txt
  if (thumb.src != vid.src) thumb.src = vid.src
  size = Number(params[3]) // file size
  skinny = 1
  rate = dur ? defRate : 1
  if (cues && cues.innerHTML) myCues(0) // get 0:00 cues - width, speed etc.
  let x = Number(thumb.style.rate)
  if (x) rate = x // custom css holds edits
  x = Number(thumb.style.skinny)
  if (x) skinny = x
  zoom = thumb.style.pop || 1
  favIndex = matchIndex = -1
  setThumb()
  return 1
}

function globals(...args) {
  // page state and prefs from Node: the incaPage JSON in the page (a page saved before batch 75 passes them as 11 arguments)
  let page = {},
    prefs = {}
  if (args.length) {
    const [fo, wd, mu, pa, so, fi, lv, se, pl, ix, ls] = args
    page = { folder: fo, keepSelected: se, playlist: pl, index: ix, listSize: ls }
    prefs = { wheelDir: wd, defPause: pa, sort: so, filt: fi, listView: lv }
  } else
    try {
      const d = JSON.parse(document.getElementById('incaPage').textContent)
      page = d.page || {}
      prefs = d.prefs || {}
    } catch (e) {
      console.warn('incaPage missing or unreadable', e)
    }
  const fo = String(page.folder ?? ''),
    so = String(prefs.sort ?? ''),
    se = String(page.keepSelected ?? ''),
    ix = +page.index || 0
  let keep = '' // the selection comes back only after a View click (one-shot flag); every other page starts clear
  try {
    keep = sessionStorage.getItem('incaKeepSel') || ''
    sessionStorage.removeItem('incaKeepSel')
  } catch (e) {}
  folder = fo
  filt = +prefs.filt || 0
  wheelDir = +prefs.wheelDir || 1
  defPause = +prefs.defPause || 0
  listView = +prefs.listView || 0
  selected = keep ? se : ''
  playlist = String(page.playlist ?? '')
  listSize = +page.listSize || 0
  if (+page.scan) scanFollow(+page.scan)
  loadPrefs() // defMute and settings (view, defRate, pitch, pageWidth) from data\settings.json
  settings.pageWidth = isNaN(settings.pageWidth) || settings.pageWidth > innerWidth ? String(WIDTH_DEF) : settings.pageWidth
  settings.view =
    isNaN(settings.view) || settings.view === '' || settings.view == null
      ? '10'
      : String(Math.max(VIEW_MIN, Math.min(VIEW_MAX, +settings.view)))
  settings.defRate = isNaN(settings.defRate) || settings.defRate < 0.2 || settings.defRate > 5 ? '1' : settings.defRate
  settings.pitch = settings.pitch == 1 ? 1 : 0
  myView.style.minWidth = '0' // must be able to shrink to WIDTH_MIN (40); min-content held a dead zone
  try {
    const carry = sessionStorage.getItem('incaSheets') // view cycle list -> sheet across the View reload
    sessionStorage.removeItem('incaSheets')
    if (carry == '1' && !listView) sheets = 1
  } catch (e) {}
  setThumbSize()
  if (sheets) sheetPosters()
  applyPageWidth(settings.pageWidth)
  defRate = parseFloat(settings.defRate)
  pitch = parseFloat(settings.pitch)
  ribbonState() // ribbon highlight from body data
  filter('my' + so) // show filter heading in red
  for (x of selected.split(',')) {
    if ((el = document.getElementById('title' + x))) {
      el.style.outline = '1px solid red'
      el.style.opacity = 1
    }
  }
  for (lastIndex = 1; Param(lastIndex); lastIndex++) {} // process null cues (eg. skinny, start, rate)
  if (!ix) index = 1
  else index = ix
  lastMedia = index
  Param() // initialise current media
  try {
    const last = JSON.parse(localStorage.getItem('incaLast:' + folder) || 'null')
    if (last && last.src) {
      for (let i = 1; i < lastIndex; i++) {
        if (mediaSrc(i) == last.src) {
          lastMedia = i
          lastSeek = +last.t || 0
          break
        }
      }
    }
  } catch (e) {}
  showCarriedToast() // usually already painted at script end (before onload / thumbs); will not re-arm
  try {
    // keep the name shown on click if this page is that same folder / playlist
    const navName = sessionStorage.getItem('incaNavName')
    if (navName) {
      sessionStorage.removeItem('incaNavName')
      const same =
        !myInput.value ||
        myInput.value === navName ||
        myInput.defaultValue === navName ||
        myInput.placeholder === navName ||
        navName === folder
      if (same) {
        myInput.value = navName
        myInput.style.color = ''
      }
    }
  } catch (e) {}
  watchPopup()
  if (ix && title) {
    // eg. after switch thumbs/listview
    entry.classList.add('current')
    title.scrollIntoView({ block: 'center' })
  }
}

let cuePrev = 0,
  cuePrevEl = null
function myCues(time) {
  // playback check (time > 0): also fire a cue that playback crossed since the last check (slow tick or high speed)
  const prev = cuePrevEl === cues ? cuePrev : time
  if (time) ((cuePrev = time), (cuePrevEl = cues))
  let x = cues.innerHTML.split(/[\r\n]/)
  for (k = 0; k < x.length; k++) {
    let el = x[k].split('|') // time[0] cue[1] value[2] period[3]
    if (!el[1]) continue
    let t = +el[0]
    let hit = time === 0 ? t === 0 : (t > time - 0.1 && t < time + 0.1) || (prev < t && t <= time)
    if (!hit) continue
    if (el[1] == 'next') {
      lastClick = 2
      clickEvent(0)
    } else if (el[1] == 'goto' && syncPlay) {
      myPlayer.currentTime = start = 1 * el[2]
      if (time) cuePrev = start // the jump itself is not a crossing
    } else if (el[1] == 'rate') rate = 1 * el[2] || defRate
    else if (el[1] == 'skinny') {
      skinny = 1 * el[2] || 1
      if (time) positionMedia(2)
    } else if (el[1] == 'pause') {
      syncPlay = 0
      if (el[2])
        setTimeout(function () {
          syncPlay = 1
        }, 1000 * el[2])
    }
  }
}

function getSrt(scroll = 1) {
  lastBlock = scroll
  const src = document.getElementById('dat' + index)?.getAttribute('data')
  if (editor.style.display === 'flex') editor.style.opacity = 1 // resume visible after Play()
  if (editor.style.display === 'flex') {
    openAtTime = null
    return
  }
  editor.style.display = 'flex'
  captions = captions ? captions : 2
  undo = []
  if (!src) {
    openAtTime = null
    openEditor('new caption') // no srt or json yet
    return
  }
  fetch(src, { cache: 'no-store' })
    .then(response => {
      return response.text()
    })
    .then(data => {
      openEditor(data)
    })
    .catch(() => {
      openAtTime = null
      openEditor('new caption')
    })
}

// cc icon caption popup: hover > 300ms over a cc icon lists its captions; a click starts at that caption
function armCcPop(e) {
  const f = e.target.closest?.('.favicon')
  if (ccPop && !ccPop.contains(e.target) && f != ccFav) closeCcPop() // pointer left the popup and its icon
  if (!f || f == ccFav || f == ccArm || playing || !f.textContent.includes('\u00a9')) return
  clearTimeout(ccTimer)
  ccArm = f
  ccTimer = setTimeout(() => {
    ccArm = null
    openCcPop(f)
  }, 200)
}
document.addEventListener('mouseover', armCcPop)
document.addEventListener('mousemove', armCcPop) // also catches an icon that appears under a resting pointer
document.addEventListener('mouseout', e => {
  const f = e.target.closest?.('.favicon')
  // a layout change under a still pointer also fires mouseout: only a real leave cancels
  if (!ccPop && f && f == ccArm && !f.contains(e.relatedTarget) && !f.matches(':hover')) {
    clearTimeout(ccTimer)
    ccArm = null
  }
})
function ccFavWheel(e) {
  e.preventDefault()
}

function openCcPop(f) {
  const i = +f.id.slice(9),
    src = document.getElementById('dat' + i)?.getAttribute('data')
  if (!src || playing) return
  fetch(src, { cache: 'no-store' })
    .then(r => r.text())
    .then(data => {
      const list = parseInputText(data)?.blocks || []
      if (!list.length || playing || !f.matches(':hover')) return
      ccArm = null
      closeCcPop()
      ccFav = f
      f.classList.add('cc-open')
      f.addEventListener('wheel', ccFavWheel, { passive: false })
      ccPop = Object.assign(document.createElement('div'), { id: 'ccPop' })
      ccPop.dataset.i = i
      list.forEach((b, n) => {
        const d = document.createElement('div')
        d.className = 'cc-item'
        d.dataset.n = b.number || n + 1
        d.dataset.start = b.startTime || 0
        const ts = Object.assign(document.createElement('span'), {
          className: 'cc-time',
          textContent: formatTime(+b.startTime || 0)
        })
        d.append(ts)
        d.append((b.text || '').replace(/<[^>]*>|[\u200B\u00A0]/g, ' '))
        ccPop.append(d)
      })
      const host = f.closest('.entry, .entry-row')
      host.append(ccPop)
      const r = f.getBoundingClientRect(),
        h = host.getBoundingClientRect()
      ccPop.style.left = r.left - h.left - 5 + 'px'
      ccPop.style.top = r.top - h.top + 7 + 'px'
    })
    .catch(() => {})
}

function closeCcPop() {
  clearTimeout(ccTimer)
  ccArm = null
  ccPop?.remove()
  ccFav?.removeEventListener('wheel', ccFavWheel)
  ccFav?.classList.remove('cc-open')
  ccPop = ccFav = null
}

function updateCue(item, val) {
  // rate, skinny, cues
  val = Math.round(1000 * val) / 1000
  if (overEditor && item == 'rate' && !cue) {
    editingBlock._rate = myVoice.playbackRate = val
    editing = 1
    return
  } else if (item == 'rate') {
    rate = val
    if (!playing && !overMedia) defRate = val
    settings.defRate = String(defRate)
    savePrefs({ folder: { defRate } })
  }
  if (type) {
    thumb.style[item] = val
    if (item == 'skinny') skinny = val
    if (!playing) Param(index)
    positionMedia(0.2)
  }
}

function updateContext() {
  // innerHTML values
  if (!type) {
    myCue.innerHTML = myCap.innerHTML = ''
    return
  }
  myCap.innerHTML = 'Captions'
  if (playing) {
    myCue.innerHTML = 'New Cue'
  } else myCue.innerHTML = 'Cues'
  end = dur.toFixed(2)
  let time = myPlayer.currentTime.toFixed(2)
  if (time > cue + 1) {
    end = time
    time = cue
  } else if (time < cue - 1) end = cue
  else if (time >= cue) time = cue
  else {
    time = '0.00'
    end = cue
  }
  const addCue = playing && dur,
    hasCues = !!(cues && cues.textContent.trim()) // any cue line, skinny too
  myCue.innerHTML = addCue ? 'Cue ' + formatTime(myPlayer.currentTime) : 'Show Cues'
  myCue.style.visibility = addCue || hasCues ? '' : 'hidden' // Show Cues only when the track has cues (cell stays, so the grid keeps its shape)
  myCue.classList.toggle('has', !!addCue && hasCues) // red, still clickable (not .done)
  const hs = hoverSeek >= 0 ? ' - ' + formatTime(hoverSeek) : '' // seek position under the cursor
  if (cue && end != dur) myCap.innerHTML = 'GoTo ' + formatTime(end)
  if (cue) myDur.innerHTML = formatTime(time) + ' - ' + formatTime(end)
  else if (dur && playing) myDur.innerHTML = formatTime(myPlayer.currentTime) + ' - ' + formatTime(dur) + hs
  else if (dur) myDur.innerHTML = formatTime(dur) + hs
  else myDur.innerHTML = ''
}

function capButton() {
  // context menu Caption button
  if (playing) start = defStart = +myPlayer.currentTime.toFixed(2)
  else start = defStart
  let x = cue + '|goto|' + start.toFixed(1)
  if (cue)
    inca('Goto', x, index) // add goto cue to media
  else {
    captions = 2
    if (playing) {
      const src = document.getElementById('dat' + index)?.getAttribute('data') || ''
      if (/\/cache\/srt\//i.test(src) || /\.srt(\?|$)/i.test(src)) openAtTime = myPlayer.currentTime // no srt: open at 0, as before
      getSrt()
    } else Play()
  }
}

function clearSelection() {
  for (const x of String(selected).split(',')) {
    const el = x && document.getElementById('title' + x)
    if (el) el.style.outline = null
  }
  selected = ''
}

function sel(i) {
  // highlight selected media in html
  if (!i || !mouseDown || overTitle == 2 || (overTitle && listView) || (gesture && mouseDown == 3)) return
  let x = ',' + selected
  el = document.getElementById('title' + i)
  if (x.match(',' + i + ',')) {
    selected = x.replace(',' + i + ',', ',').slice(1)
    el.style.outline = null
  } else {
    selected = selected + i + ','
    el.style.outline = '1px solid red'
    el.style.opacity = 1
  }
}

function setPitch(val) {
  pitch = val
  settings.pitch = String(val)
  savePrefs({ folder: { pitch: +val } })
  setupContext(myPlayer)
  myPlayer.jungle.setPitchOffset(semiToneTranspose(val))
}

function addFavorite() {
  if (!type || gesture) return
  if (playing) start = myPlayer.currentTime
  if (!playing && zoom == 1)
    if (dur < 200) {
      start = 0.0
    } else start = defStart
  inca('Favorite', start.toFixed(1), index, index)
  favicon.innerHTML += '&#10084'
} // heart symbol on htm thumb

function Ffmpeg(id) {
  myNav.style.display = null
  let target =
    cue +
    '|' +
    id +
    '|' +
    skinny +
    '|' +
    playing +
    '|' +
    decodeURIComponent(myPlayer.src) +
    '|' +
    myPlayer.currentTime.toFixed(2)
  let select = playing || index || overMedia || 0
  runJob(
    'Ffmpeg',
    target,
    select,
    (myPlayer.currentTime === dur ? dur - 0.1 : myPlayer.currentTime).toFixed(2),
    playing ? 0 : 2,
    '✓'
  )
}

function runJob(command, value, select, address, reloadTo, queuedToast) {
  lastJobId = 0
  inca(command, value, select, address).then(() => {
    if (command === 'Ffmpeg') clearSelection() // the job has its own copy of the selection
    const id = lastJobId
    if (!id) return
    if (queuedToast) toast(queuedToast)
    const poll = () => {
      fetch(server + 'job-status?id=' + encodeURIComponent(id))
        .then(r => r.json())
        .then(j => {
          if (j.state === 'queued' || j.state === 'running') {
            if (j.progress && j.progress !== poll._last) {
              poll._last = j.progress
              toast(j.progress, 60000)
            }
            setTimeout(poll, 400)
            return
          }
          if (j.toast) toast(j.toast)
          else if (j.state === 'error') toast(j.error || 'failed')
          else {
            toast('')
          }
          if (reloadTo) {
            // the job changed files: re-list (Ffmpeg: address 'force' = real rescan, even when shuffled); retry if another request is still in flight
            const again = () => {
              if (incaBusy) setTimeout(again, 150)
              else inca('Reload', reloadTo, select, command == 'Ffmpeg' ? 'force' : '')
            }
            again()
          }
        })
        .catch(() => setTimeout(poll, 800))
    }
    setTimeout(poll, 300)
  })
}

function cropSend() {
  // drag released → send x,y,w,h fractions + time
  const c = crop,
    r = myPlayer.getBoundingClientRect()
  crop = 0
  myCrop.style.display = 'none'
  if (Math.abs(c[2] - c[0]) < 8 || Math.abs(c[3] - c[1]) < 50) return 0 // tiny drag = normal click
  const f = (v, o, s) => Math.min(1, Math.max(0, (v - o) / s))
  const x = [c[0], c[2]].map(v => f(v, r.left, r.width)),
    y = [c[1], c[3]].map(v => f(v, r.top, r.height))
  inca(
    'Crop',
    [Math.min(...x), Math.min(...y), Math.abs(x[0] - x[1]), Math.abs(y[0] - y[1])].map(v => v.toFixed(4)),
    index,
    myPlayer.currentTime.toFixed(2)
  )
  return 1
}

function formatTime(seconds) {
  let h = Math.floor(seconds / 3600)
  let m = Math.floor((seconds % 3600) / 60)
  let s = Math.floor(seconds % 60)
    .toString()
    .padStart(2, '0')
  return h ? `${h}:${m.toString().padStart(2, '0')}:${s}` : `${m}:${s}`
}

function sheetPosters() {
  // htm video thumbs: poster <-> 6x6 sheet
  for (const v of document.querySelectorAll('video[id^=thumb]')) {
    const i = v.id.slice(5),
      e = document.getElementById('entry' + i),
      vid = document.getElementById('vid' + i)
    if (!e?.dataset.params?.startsWith('video') || !vid) continue
    v.dataset.poster0 ||= v.poster
    const name = vid.src.match(/\/([^\/]+?)(?:\.[^.]*?)?$/)?.[1]
    v.poster = sheets
      ? v.dataset.poster0.replace(/\/posters\//, '/thumbs/').replace(/\/[^\/]*$/, '/') + name + '.jpg'
      : v.dataset.poster0
  }
}

function Flip() {
  xPos = 0
  skinny *= -1
  thumb.style.skinny = skinny
  Param()
  positionMedia(0.4)
}

function mouseBack() {
  overTitle = 0
  if (ccPop) return closeCcPop()
  releaseMouse() // back always ends any press the page still thinks is down
  if (closeOsk()) return
  else if (playing) closePlayer()
  else if (thumb.style.pop > 1) closePic()
  else if (myContent.scrollTop > 50)
    myContent.scrollTo(0, 0) // else scroll to page top
  else {
    inca('Reload', 3, 0)
  }
} // or finally, reload page & clear selected

function popThumb() {
  thumb.currentTime = defStart
  thumb.play()
  thumb.pause()
  if (type == 'document' || favicon.matches(':hover')) return
  let wrap = thumb.parentElement
  wrap.style.zIndex = 4900 + Zindex++
  wrap.classList.add('popped')
  if (zoom > 1) return
  zoom = thumb.style.pop = 1.2
  wrap.style.position = 'fixed'
  wrap.style.left = xPos - thumb.offsetWidth * xm + 'px'
  wrap.style.top = yPos - thumb.offsetHeight * ym + 'px'
  wrap.style.transform = 'scale(' + Math.abs(skinny) * zoom + ',' + zoom + ')'
}

function closePic() {
  thumb.style.pop = 1
  myPic.style = ''
  thumb.style.pop = ''
  const wrap = thumb.parentElement
  wrap.style.position = wrap.style.left = wrap.style.top = wrap.style.zIndex = wrap.style.transform = ''
  wrap.classList.remove('popped')
  Param()
}

function refreshDownloads() {
  // back on prof\Downloads (player closed, tab shown, page restored): re-list so job outputs show
  if (folder != 'Downloads' || selected || playing || editing || incaBusy) return
  inca('Reload', 2, 0, 'back')
} // Node checks the path, keeps the page's layout (keepOrder) and only reloads if the list changed

function cycleView(dir = 1) {
  // thumb -> list -> sheet -> thumb (dir -1: backwards).
  // list vs thumbs is remembered per folder in the cached page header (inca('View') toggles it), so it reloads the page.
  // sheets is page-only and resets on reload: sessionStorage 'incaSheets' carries it across that one reload.
  const order = ['thumb', 'list', 'sheet']
  const mode = listView ? 'list' : sheets ? 'sheet' : 'thumb'
  const next = order[(order.indexOf(mode) + (dir < 0 ? 2 : 1)) % 3]
  sheets = next == 'sheet' ? 1 : 0
  if ((mode == 'list') != (next == 'list')) {
    try {
      sessionStorage.setItem('incaSheets', sheets ? '1' : '0')
    } catch (e) {}
    viewClick()
    return
  }
  setThumbSize()
  sheetPosters()
}

function viewClick() {
  // View render: the one case that keeps the selection (one-shot flag, read once by globals() on the next page)
  try {
    sessionStorage.setItem('incaKeepSel', '1')
  } catch (e) {}
  inca('View', lastMedia)
}

let mediaProbeGen = 0
function probeMenuMedia() {
  const gen = ++mediaProbeGen
  myMp4.classList.remove('done')
  myLoudnorm.classList.remove('done')
  if (myNav.classList.contains('editor-mode')) return
  const id = overMedia || (type ? index : 0)
  if (!id) return
  fetch(server + 'media-probe?id=' + encodeURIComponent(id), {
    cache: 'no-store',
    headers: { 'X-Inca-Folder': encodeURIComponent(folder) }
  })
    .then(r => (r.ok ? r.json() : null))
    .then(j => {
      if (!j || gen !== mediaProbeGen || !myNav.style.display) return
      if (j.inca && !cue) myMp4.classList.add('done') // a cue set after the menu opened counts
      if (j.loudnorm) myLoudnorm.classList.add('done')
    })
    .catch(() => {})
}

function placeContext() {
  // open the menu so the cursor lands on the top row (Select, or cut/copy/paste in the editor menu), clamped inside the window
  myNav.style.display = 'block'
  probeMenuMedia() // menu is already open; paint red when ffprobe returns
  const ed = myNav.classList.contains('editor-mode')
  const target = ed ? myNav.querySelector('.menu.editor .nav-grid') : mySelect
  const w = myNav.offsetWidth,
    h = myNav.offsetHeight
  const tr = target.getBoundingClientRect(),
    nr = myNav.getBoundingClientRect()
  const ox = tr.left - nr.left + tr.width / 2
  const oy = tr.top - nr.top + tr.height / 2
  myNav.style.left = Math.max(4, Math.min(xPos - ox, innerWidth - w - 4)) + 'px'
  myNav.style.top = Math.max(4, Math.min(yPos - oy, innerHeight - h - 4)) + 'px'
}

// voice / Emotion lists open below their grid cell, or above it when there is no room below; kept inside the window sideways
for (const cell of myNav.querySelectorAll('.subcell'))
  cell.addEventListener('mouseenter', () => {
    const sub = cell.querySelector('.submenu'),
      cr = cell.getBoundingClientRect()
    sub.classList.remove('up')
    sub.style.left = null
    sub.style.right = null
    const h = sub.offsetHeight
    if (cr.bottom + h > innerHeight - 4 && cr.top - h >= 4) sub.classList.add('up')
    const sr = sub.getBoundingClientRect()
    if (sr.right > innerWidth - 4) {
      sub.style.left = 'auto'
      sub.style.right = '0'
    }
  })

function closeContext() {
  myNav.style.display = viewport.style.overflowY = null
  if (overEditor && editingBlock && myPlayer.paused) {
    const b = editingBlock,
      t = myPlayer.currentTime,
      n = b.nextElementSibling
    if (b._atEnd || (dur && t >= dur - 0.05)) {
      if (b._end != t) {
        editing = b._fit = 1
        const coupled = n && !b.dataset.end
        setEnd(b, t)
        if (coupled && !(+n.dataset.end > t || +n.nextElementSibling?.dataset.start > t)) {
          // next block now has no valid end
          n.dataset.end = t + 4
          if (n._voice?.src)
            Object.assign(new Audio(n._voice.src.replace(/#/g, '%23')), {
              onloadedmetadata() {
                n.dataset.end = (t + (this.duration / (n._rate || 1)) * rate).toFixed(2)
              }
            })
        }
      }
    } else if (b.dataset.start != t) {
      editing = b._fit = 1
      b.dataset.start = t
    }
  } // otherwise set start
  else if (thumb.style.rate || thumb.style.skinny) {
    if (type) {
      let x = (thumb.style.rate || '') + ',' + (thumb.style.skinny || '')
      const now = +myPlayer.currentTime.toFixed(2)
      if (cue) {
        // cue set → write user cue + reset cue
        const r = x
          .split(',')
          .map(v => (v ? '1.0' : '0'))
          .join(',')
        Promise.resolve(inca('addCue', x, index, cue)).then(() => {
          inca('addCue', r, index, now) // now ≈ cue-0.1 (player paused), so reset fires first
          thumb.style.rate = thumb.style.skinny = ''
          rate = 1
          skinny = 1
          myPlayer.playbackRate = 1
          positionMedia(0.2)
        })
      } else inca('addCue', x, index, cue) // plain save (writes 0.00|... if cue=0)
      cue = 0
    }
  }
}

function showCarriedToast() {
  // residual from the previous page: paint as soon as this script runs (end of body), not at window.onload
  if (showCarriedToast._done) return
  try {
    const saved = sessionStorage.getItem('incaSaved')
    let c = sessionStorage.getItem('incaCount')
    const t = sessionStorage.getItem('incaToast')
    const want = sessionStorage.getItem('incaShowSize')
    sessionStorage.removeItem('incaShowSize')
    let earlyScan = 0
    try {
      earlyScan = +JSON.parse(document.getElementById('incaPage')?.textContent || '{}').page?.scan || 0
    } catch (e) {}
    if (earlyScan) {
      // early 32-item page still scanning in background: don't flash 32 in the toast
      if (c) sessionStorage.removeItem('incaCount')
      c = null
    } else {
      if (!c && !saved && !t && want && typeof myList !== 'undefined' && myList) {
        // folder / playlist click: the load was too quick for a live count, so show the new list size
        const n = parseInt((document.getElementById('myListN') || myList).textContent.replace(/\D/g, ''))
        if (n >= 0) {
          sessionStorage.setItem('incaCount', n)
          c = String(n)
        }
      }
      if (c && typeof myList !== 'undefined' && myList) {
        // the carried live count can be stale (last poll before reload): show this page's real list size
        const n = parseInt((document.getElementById('myListN') || myList).textContent.replace(/\D/g, ''))
        if (n >= 0) c = String(n)
      }
    }
    if (!saved && !c && !t && !sessionStorage.getItem('incaShowSize')) return
    showCarriedToast._done = 1
    if (saved) {
      sessionStorage.removeItem('incaSaved')
      savedNote('saved', 800)
    }
    if (c) sessionStorage.removeItem('incaCount')
    if (c && !isTransferNote(t)) {
      toastHold(c, 800)
    } // a transfer note (added / moved / copied) replaces the carried list count
    if (t) {
      sessionStorage.removeItem('incaToast')
      toastHold(t, isTransferNote(t) ? 2500 : 800)
    } // 2.5s from first paint (minus time already shown on the old page during reload)
  } catch (e) {}
}

function savedNote(msg, ms) {
  toastHold(msg, ms || 800)
} // save confirmation: 2.5s from first paint, then 1s fade (gone at 3.5s)

async function saveEdited(json) {
  // one direct POST, independent of inca() / incaBusy; true only when Node says the file is written
  // After a long edit the browser's idle connection to Node may already be closed (Node drops idle keep-alive sockets), so the first POST can fail at once
  // with no answer. A second try on a fresh connection works, so retry quietly (same bytes, the save overwrites the same file) and only report if every try failed.
  const body = '#Edited#' + json + '#' + (selected || index + ',') + '#'
  const headers = {
    'Content-Type': 'text/plain',
    'X-Inca-Folder': encodeURIComponent(folder),
    'X-Inca-Long': '0',
    'X-Inca-Button': '0'
  }
  let r = ''
  for (const wait of [0, 300, 1000, 2500]) {
    if (wait) await new Promise(ok => setTimeout(ok, wait))
    r = ''
    try {
      const res = await fetch(server + 'generate-html', { method: 'POST', headers, body })
      r = res.status === 204 ? '' : String(await res.text()).replace(/^\uFEFF/, '')
    } catch (e) {}
    if (/^edited\|/.test(r)) break
    if (/^toast\|NOT saved/.test(r)) break // refused for good: another try gives the same answer
  }
  if (/^edited\|/.test(r)) {
    if (r.split('|').includes('reload')) goReload(0, 1)
    return true
  } // first save of this media: page rebuilt, 'saved' shown after it
  if (!/^toast\|NOT saved/.test(r) && (await onDisk(json))) return true // the reply was lost but the file on disk is exactly what we sent: saved, no error, no download
  console.warn('saveEdited: no edited| reply, got', JSON.stringify(r))
  savedNote(
    (/^toast\|NOT saved/.test(r) ? r.slice(6) : 'NOT saved - no answer from Inca') + ' - copy in Downloads',
    6000
  )
  unsavedDump(json)
  return false
}

async function onDisk(json) {
  // read the caption file back from Node: true only when it holds the text just sent
  try {
    const text = String(json).replaceAll('𝌇', '#')
    const m = /"src"\s*:\s*"([^"]+)"/.exec(text)
    if (!m) return false
    const name = decodeURIComponent(m[1])
      .replace(/^.*[\\/]/, '')
      .replace(/\.[^.]*$/, '')
    const res = await fetch(server + 'inca/cache/json/' + encodeURIComponent(name) + '.json', { cache: 'no-store' })
    const norm = s =>
      String(s)
        .replace(/^\uFEFF/, '')
        .replace(/\r\n/g, '\n')
    return res.ok && norm(await res.text()) === norm(text)
  } catch (e) {
    return false
  }
}

function unsavedDump(json) {
  // any refused / failed save: the edit goes to Downloads as 'could not save - <media>.json', never lost
  try {
    const text = String(json).replaceAll('𝌇', '#')
    const m = /"src"\s*:\s*"([^"]+)"/.exec(text)
    const name = (
      m
        ? decodeURIComponent(m[1])
            .replace(/^.*[\\/]/, '')
            .replace(/\.[^.]*$/, '')
        : 'captions'
    ).replace(/[<>:"\\/|?*]/g, '_')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    a.download = 'could not save - ' + name + '.json'
    document.documentElement.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  } catch (e) {}
}

async function closePlayer() {
  closeOsk()
  const t = myPlayer.currentTime
  const i = playing || lastMedia
  if (i && !thumbSheet) saveResume(mediaSrc(i), t)
  let savedOk = 0
  if (editing && !blocks.length) editing = 0 // editor never opened: nothing to save
  if (editing) {
    editing = 0
    const json = makeJSON().replaceAll('#', '𝌇')
    const ok = await saveEdited(json)
    if (!ok && !closePlayer._failed) {
      closePlayer._failed = 1
      editing = 1
      return
    } // stay in the editor so nothing is lost; closing again anyway is allowed
    if (!ok) {
      try {
        localStorage.setItem('incaUnsaved', JSON.stringify({ media: i, json, at: Date.now() }))
      } catch (e) {}
    } // second failure: keep the text somewhere
    savedOk = ok
    closePlayer._failed = 0
  }
  try {
    if (i && !thumbSheet) await inca('History', t.toFixed(1), i)
  } finally {
    playing = 0
    closePic()
    myPlayer.removeAttribute('src')
    const faces = document.getElementById('voice-faces')
    if (faces) faces.style.display = 'none'
    myPlayer.muted = myVoice.muted = true
    mouseDown = start = captions = thumbSheet = cue = overTitle = mediaX = mySeek.style.width = 0
    myMask.style = myDur.innerHTML = myVoice.src = ''
    overBlock = editingBlock = editor.style.display = myNav.style.display = null
    undo = [] // snapshots are only for this editor session
    myPlayerWrap.style.visibility = myPlayer.style.visibility = null
    scaleY = innerHeight > innerWidth ? 0.65 : 0.55
    const r = title.getBoundingClientRect()
    if (r.top < 0 + 40 || r.bottom > innerHeight - 180 || r.left < 0 || r.right > innerWidth)
      title.scrollIntoView({ block: 'center' })
  }
  if (savedOk) savedNote('saved')
  setTimeout(refreshDownloads, 400)
  if (window._incaReloadLater && !playing) {
    // the page reload that was held back while the player / editor was open
    const m = window._incaReloadLater
    window._incaReloadLater = 0
    setTimeout(() => {
      if (!playing && !editing) goReload(m)
    }, 400)
  }
} // the player is gone now: 'saved' where it can be seen (searchbox or beside the cursor), not under the closing editor

function openEditor(text) {
  projectMedia.defaultSrc = originalPlayerSrc = decodeURIComponent(type === 'image' ? thumb.poster : thumb.src)
  mediaX = mediaY = 0
  lastBlock = type === 'image' && lastBlock ? 1 : lastBlock
  voices = []
  editor.style.transition = 'opacity 1s'
  editor.style.width = ''
  editor.style.opacity = 1
  document.querySelectorAll('.dropdown-content').forEach(c => (c.style.display = 'none'))
  const parsed = parseInputText(text)
  viewport.replaceChildren()
  viewport.innerHTML = ''
  blocks = []
  ;(parsed?.blocks || []).forEach(b => {
    const block = addBlock(
      b.number || blocks.length + 1,
      parseFloat(b.startTime) || 0,
      (b.text || '').replace(/<[^>]*>|[\u200B\u00A0]/g, ' '),
      b.fav || 0,
      b
    )
    lastVoice = b.voiceName || lastVoice
    block._voiceName = b.voiceName || ''
    block._volume = b.volume || 1
    block._rate = b.rate || 1
    block._delay = b.delay || 0
    if (b.endTime) block.dataset.end = b.endTime
    if (b.voice) block._voice = { src: b.voice }
    else lastVoice = block._voiceName = ''
  })
  if (projectMedia.defaultSrc) swapMedia(projectMedia.defaultSrc, lastBlock === 1 ? defStart || 0 : 0)
  overMedia = 0
  if (!lastBlock) lastBlock = parsed?.lastSelectedId || 1
  let first = blocks[lastBlock - 1] || blocks[0]
  if (openAtTime != null) {
    // last caption that starts at or before the playback time; skipped when there is no srt
    const t = openAtTime
    openAtTime = null
    if (blocks.length && first && first.innerHTML != 'new caption') {
      let pick = blocks[0]
      for (const b of blocks) if ((+b.dataset.start || 0) <= t + 0.05) pick = b
      if (pick) {
        first = pick
        lastBlock = +pick.dataset.num || lastBlock
      }
    }
  }
  if (first.innerHTML == 'new caption') first.dataset.start = defStart
  else if (type == 'image') captions = 1
  activateBlock(first, userPlay)
  myPlayer.currentTime = first.dataset.start
  matchCountSpan.textContent = ''
  setTimeout(() => updateBlockAlignments(), 10)
  projectMedia.ui = parsed.ui || {}
  if (parsed.ui) {
    const u = parsed.ui
    if (captions == 2) {
      faceZoom = u.faceZoom || 1
      document.getElementById('voice-faces')?.style.setProperty('--fz', faceZoom)
      editor.style.width = u.width || ''
    }
    if (u.mediaX) {
      mediaX = u.mediaX
      mediaY = u.mediaY
    }
    if (parsed.ui.scaleY > 0) scaleY = parsed.ui.scaleY
    void myPlayerWrap.offsetWidth
    if (u.scaleY > 0) scaleY = u.scaleY
  }
  setTimeout(() => {
    editing = 0
    first.focus()
    toLine(first)
    syncPlay = 0
    undo.length || snap(first, 'opened')
  }, 240)
}

const activateBlock = (block, play, force) => {
  offset = 0
  if (Chatterbox.busy || searchHeader.matches(':hover')) return
  const startDelay = overEditor ? 0 : block._delay * 1000 || 0
  block.style.setProperty('--progress', '0%')
  if (!blocks.length) blocks = [...document.querySelectorAll('.text-block')]
  if (overBlock && searchTerm) CSS.highlights.delete('search')
  mediaHeader.textContent = title.value || null
  lastVoice = editingBlock?._voiceName || lastVoice
  block._end = +block.dataset.end || natEnd(block)
  if (force) editingBlock = null
  const isSameBlock = editingBlock === block
  const media = getEffectiveMedia(block)
  const time = isSameBlock
    ? myPlayer.currentTime
    : Number.isFinite(+block.dataset.start)
      ? +block.dataset.start + 0.04
      : 0
  if (!isSameBlock) block._atEnd = 0
  swapMedia(media?.src || originalPlayerSrc, time || 0)
  if (block._voice?.src) {
    if (!isSameBlock && decodeURIComponent(myVoice.src) != block._voice.src)
      myVoice.src = block._voice.src.replace(/%/g, '%25').replace(/#/g, '%23')
    myPlayer.muted = true
    myVoice.muted = defMute
    block.classList.add('has-voice')
  } else {
    block.classList.remove('has-voice')
    myVoice.muted = true
    myPlayer.muted = defMute
  }
  if (!isSameBlock) {
    if (editingBlock && (undo.dirty || (editingBlock._t0 != null && editingBlock.textContent != editingBlock._t0)))
      snap(editingBlock)
    block._t0 = block.textContent
    if (editingBlock) editingBlock.classList.remove('editing', 'paused')
    block.classList.add('editing')
    editingBlock = block
  }
  myPlayer.volume = myVoice.volume = block._volume || 1
  if (userPlay && !overEditor && startDelay) setTimeout(() => (syncPlay = play), startDelay)
  else syncPlay = play
  if (captions == 1) {
    // compact captions
    const rec = block.getBoundingClientRect()
    editor.style.height = rec.height + 'px'
    editor.style.pointerEvents = 'none'
    editor.style.background = 'transparent'
    block.style.backgroundColor = 'transparent'
    block.style.outline = 'none'
    viewport.style.overflowY = 'hidden'
  } else {
    // caption editor mode
    viewport.style.overflowY = ''
    editor.style.height = editor.style.top = editor.style.left = ''
    block.style.backgroundColor = ''
    editor.style.pointerEvents = ''
    editor.style.background = ''
    block.style.outline = ''
  }
  block.dataset.hasMedia = !!block._voice?.src || hasMedia() ? '1' : '0'
  repairTiming(block)
  updateBlockAlignments()
  setFade()
  updateFaceHighlights()
}

function updateBlockAlignments() {
  const box =
    document.getElementById('voice-faces') ||
    editor.appendChild(Object.assign(document.createElement('div'), { id: 'voice-faces' }))
  const list = [...new Set(blocks.map(b => (b._voiceName || '').trim()).filter(Boolean))].slice(0, 6)
  if (list + '' !== voices + '') {
    voices = list
    box.replaceChildren(
      ...list.map(v => {
        const w = Object.assign(document.createElement('div'), {
          className: 'voice-face-wrap',
          innerHTML: '<img class="voice-face" draggable="false"><div class="voice-face-name"></div>'
        })
        w.dataset.voice = v
        w.firstChild.onerror = function () {
          this.onerror = null
          this.src = '/inca/cache/voices/default.jpg'
        }
        w.firstChild.src = `/inca/cache/voices/${encodeURIComponent(v)}.jpg`
        w.lastChild.textContent = v
        return w
      })
    )
  }
  box.style.setProperty('--fz', faceZoom)
  box.style.display = list.length && editor.offsetWidth && captions ? 'flex' : 'none'
}

function updateFaceHighlights(block) {
  const v = ((block || editingBlock)?._voiceName || '').trim()
  document
    .querySelectorAll('.voice-face-wrap')
    .forEach(w => w.firstChild.classList.toggle('active', w.dataset.voice === v))
}

function swapMedia(src, time) {
  try {
    src = decodeURIComponent(src)
  } catch (e) {}
  const newSrc = src
    .split('/')
    .map((s, i) => (i < 3 ? s : encodeURIComponent(s)))
    .join('/')
  const changed = decodeURIComponent(myPlayer.src) !== src ? 1 : 0
  const isImage = /\.(jpe?g|png|gif|webp)$/i.test(src)
  const isText = /\.txt$/i.test(src)
  if (changed && decodeURIComponent(myPlayer.poster || myPlayer.src || '') !== src) myPlayerWrap.style.opacity = 0
  const was = decodeURIComponent((isImage ? myPlayer.poster : myPlayer.src) || '')
  if (!isText && was !== src) inca('addHistory', src)
  if (isImage) {
    myPlayer.removeAttribute('src')
    myPlayer.poster = newSrc
    myPlayer.load()
  } else if (isText) {
    myPlayer.removeAttribute('poster')
    myPlayer.removeAttribute('src')
    myPlayer.load()
  } else {
    if (type !== 'audio') myPlayer.removeAttribute('poster')
    if (changed) {
      myPlayer.src = newSrc
      myPlayer.load()
    }
  }
  const d = Math.abs(myPlayer.currentTime - time)
  if (d > 0.5 || ((mouseDown || changed || editingBlock?._voice?.src) && d > 0.02)) myPlayer.currentTime = time
  if (mouseDown || changed || isImage)
    setTimeout(() => {
      positionMedia(2.4)
      myPlayerWrap.style.opacity = 1
    }, 50)
  if (isImage) {
    const img = new Image()
    img.onload = () => {
      fitPlayer(img.naturalWidth, img.naturalHeight)
    }
    img.src = newSrc
  } else if (changed && !isText)
    myPlayer.onloadedmetadata = () => {
      fitPlayer(myPlayer.videoWidth, myPlayer.videoHeight)
    }
}

function createBlock(num, startSec, text, fav, extra = {}) {
  const block = document.createElement('pre')
  block.className = 'text-block'
  block.dataset.num = num
  block.dataset.start = startSec
  block.contentEditable = true
  block.textContent = text || ' '
  block.dataset.fav = fav || '0'
  if (extra.media != null) block._media = extra.media ? { src: extra.media } : false
  if (extra.voice) block._voice = { src: extra.voice, name: extra.voiceName || '' }
  block._volume = extra.volume || 1
  block._rate = extra.rate || 1
  block._delay = extra.delay || 0
  if (block._voice?.src) block.classList.add('has-voice')
  return block
}

function addBlock(num, startSec, text, fav, cues = {}) {
  const block = createBlock(num, startSec, text, fav, cues)
  viewport.appendChild(block)
  blocks.push(block)
  return block
}

function getEffectiveMedia(block) {
  for (let b = block; b && b._media !== false; b = b.previousElementSibling) if (b._media?.src) return b._media
  return projectMedia.defaultSrc ? { src: projectMedia.defaultSrc } : null
}

function renumberBlocks() {
  blocks = Array.from(viewport.children)
  blocks.forEach((b, i) => (b.dataset.num = i + 1))
  void viewport.offsetHeight
}

function selectVoice(name) {
  if (!name || !editingBlock) return
  editingBlock._voiceName = myVoiceHeader.textContent = name
  myNav.style.display = 'none'
  Chatterbox()
}

function closeMenu() {
  mediaContent.style.display = 'none'
  document.getElementById('voice-faces')?.style.removeProperty('display')
  const media = getEffectiveMedia(editingBlock)
  swapMedia(media?.src || originalPlayerSrc, editingBlock?.dataset.start || 0)
  syncPlay = 0
  currentPreviewItem = null
  updateBlockAlignments()
}

async function historyOpen() {
  // history dropdown, opened by click
  if (mediaContent.style.display == 'flex') return
  document.querySelectorAll('.dropdown-content').forEach(c => (c.style.display = 'none'))
  mediaContent.style.display = 'flex'
  document.getElementById('voice-faces')?.style.setProperty('display', 'none')

  try {
    const resp = await fetch('/inca/fav/History.m3u')
    const historyText = resp.ok ? (await resp.text()).trim() : ''
    const text = historyText + (historyText ? '\n' : '')
    const lines = text
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean)
    const entries = []
    let st = 0 // m3u: #EXTVLCOPT:start-time=N belongs to the next path
    for (const l of lines) {
      const m = /^#EXTVLCOPT:\s*start-time\s*=\s*(.*)$/i.exec(l)
      if (m) st = parseFloat(m[1]) || 0
      else if (l[0] != '#') {
        entries.push([l, st])
        st = 0
      }
    }
    const items = entries
      .map(([path, startSec]) => {
        const name = path.split(/[\\/]/).pop()
        const short = name.length > 60 ? name.slice(0, 60) : name
        const url =
          server +
          path
            .replace(/\\/g, '/')
            .split('/')
            .map(s => encodeURIComponent(s))
            .join('/')
        return { url, startSec, name, short }
      })
      .filter(i => i.url && !i.name.endsWith('.txt') && !i.name.endsWith('.m3u'))
    items.reverse()
    mediaContent.innerHTML = ''

    const none = document.createElement('div')
    none.textContent = 'Default Media'
    none.style.marginLeft = '1.7em'

    none.onclick = e => {
      e.stopPropagation()
      mediaContent.style.display = 'none'
      let lastSrc = editingBlock?._voice?.src || null
      if (editingBlock) {
        const custom = (getEffectiveMedia(editingBlock)?.src || '') !== (projectMedia.defaultSrc || '')
        if (editingBlock._voice && !custom) {
          delete editingBlock._voice
          delete editingBlock._voiceName
        } else editingBlock._media = false
        const prev = editingBlock.previousElementSibling
        const newStart = prev ? (parseFloat(prev.dataset.start) || 0) + 2 : 0
        editingBlock.dataset.start = newStart
        editing = 1
        swapMedia(projectMedia.defaultSrc || originalPlayerSrc, editingBlock.dataset.start)
        activateBlock(editingBlock, 1)
        setTimeout(() => (myPlayer.currentTime = editingBlock.dataset.start), 20)
        if (lastSrc) inca('addHistory', lastSrc)
      }
    }

    mediaContent.appendChild(none)

    items.forEach(item => {
      const row = document.createElement('div')
      row.style.display = 'flex'
      row.style.alignItems = 'center'
      row.style.gap = '6px'
      row.style.padding = '2px 4px'
      row.style.cursor = 'default'
      if (item.url.includes('.mp3')) row.dataset.isVoiceAsset = 'true'
      const label = document.createElement('span')
      label.textContent = item.short
      label.style.flex = '1'
      row.append(label)
      mediaContent.appendChild(row)

      row.addEventListener('mouseenter', () => {
        if (currentPreviewItem === row) return
        currentPreviewItem = row
        const isImage = /\.(jpe?g|png|gif|webp)$/i.test(item.url)
        if (isImage) myPlayer.poster = item.url
        else {
          myPlayer.src = item.url
          myPlayer.currentTime = item.startSec
          myPlayer.muted = false
          syncPlay = 1
        }
        myVoice.muted = true
        myPlayer.load()
      })

      row.addEventListener('mouseleave', () => {
        if (mediaContent.style.display != 'none') {
          myPlayer.src = (getEffectiveMedia(editingBlock)?.src || originalPlayerSrc)
            .replace(/%/g, '%25')
            .replace(/#/g, '%23')
          myPlayer.removeAttribute('poster')
          myVoice.muted = false
          myPlayer.muted = !!editingBlock._voice?.src
          myPlayer.load()
          myPlayer.currentTime = editingBlock.dataset.start
          syncPlay = 0
          currentPreviewItem = null
        }
      })

      label.addEventListener('click', e => {
        e.stopPropagation()
        mediaContent.style.display = 'none'
        const mediaObj = { src: item.url, name: item.short }
        if (editingBlock) {
          if (row.dataset.isVoiceAsset === 'true') {
            if (editingBlock._voice?.src) inca('addHistory', editingBlock._voice.src)
            if (!editingBlock._voice) editingBlock._voice = {}
            editingBlock._voice.src =
              '/' +
              decodeURIComponent(item.url.replace(/^https?:\/\/[^/]+\/?/i, ''))
                .replace(/\\/g, '/')
                .replace(/^.*?\/inca\//i, 'inca/')
            editingBlock._voiceName = editingBlock._voiceName || lastVoice || ''
            myVoice.src = item.url
          } else {
            editingBlock._media = mediaObj
            editingBlock.dataset.start = item.startSec
          }
          editing = 1
        }
        swapMedia(mediaObj.src, item.startSec)
        setTimeout(() => activateBlock(editingBlock, 1), 100)
        if (!editingBlock._voice?.src) myPlayer.currentTime = editingBlock.dataset.start
      })
    })
  } catch (_) {
    mediaContent.innerHTML = '<div style="color:#ffc0cb66;padding:8px;">No media</div>'
  }
}

function dropClick(t) {
  // click: open / close undo and history lists
  const undoOn = myUndo.classList.contains('open'),
    histOn = mediaContent.style.display == 'flex'
  if (t.closest('#myUndo > a')) {
    if (histOn) closeMenu()
    undoOn ? undoClose() : undoOpen()
    return 1
  }
  if (t.closest('#media-header > .header')) {
    undoClose()
    histOn ? closeMenu() : historyOpen()
    return 1
  }
  if (t.closest('[data-undo]')) {
    undoPick(t)
    undoClose()
    return 1
  }
  if (t.closest('.undo-list, #media-header .dropdown-content')) return 1 // items handle their own clicks
  if (undoOn) undoClose()
  if (histOn) closeMenu()
  return undoOn || histOn
}

function populateVoices() {
  const myVoiceHeader = document.getElementById('myVoiceHeader')
  const voiceSub = document.getElementById('voiceSub')
  voiceSub.innerHTML = ''
  voiceSub.style.padding = '0 1.5em 0 1.2em'
  const current = editingBlock?._voiceName || lastVoice || ''
  myVoiceHeader.textContent = current || 'None'
  const addGap = () => {
    const gap = document.createElement('div')
    gap.style.height = '8px'
    voiceSub.appendChild(gap)
  }
  const none = document.createElement('div')
  none.textContent = 'None'
  none.style.color = '#ffc0cb88'
  none.onclick = () => {
    if (editingBlock) {
      delete editingBlock._voice
      delete editingBlock._voiceName
      delete editingBlock.dataset.voiceName
      editingBlock.classList.remove('has-voice')
      editing = 1
      lastVoice = ''
      myVoice.pause()
      myVoice.src = ''
      activateBlock(editingBlock, 0)
    }
    myVoiceHeader.textContent = 'None'
  }
  voiceSub.appendChild(none)
  addGap()
  inca('getVoices', 0, index)?.then(result => {
    if (!result) return
    result
      .split('|')
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .forEach(name => {
        const row = document.createElement('div')
        row.textContent = name
        if (name === current) row.style.color = 'pink'
        row.onclick = () => selectVoice(name)
        voiceSub.appendChild(row)
      })
  })
}

function makeJSON() {
  if (captions == 1) {
    editing = 0
    return
  }
  const data = {
    defaultMedia: originalPlayerSrc ? { src: originalPlayerSrc.replace(/\\/g, '/') } : null,
    ui: {
      width: editor.style.width,
      mediaX,
      mediaY,
      scaleY: captions == 2 && !projectMedia.ui.scaleY ? 0.3 * scaleY : scaleY,
      faceZoom
    },
    lastSelectedId: editingBlock ? parseInt(editingBlock.dataset.num) : 0,
    blocks: blocks.map(b => {
      const start = parseFloat(b.dataset.start)
      return {
        number: parseInt(b.dataset.num),
        startTime: isNaN(start) ? null : start.toFixed(1),
        ...(b.dataset.end && { endTime: b.dataset.end }),
        fav: b.dataset.fav === '1' ? 1 : 0,
        text: b.innerText.trim(),
        media: b._media === false ? false : b._media?.src ? b._media.src.replace(/\\/g, '/') : null,
        voice: b._voice?.src ? b._voice.src.replace(/\\/g, '/') : null,
        voiceName: b._voiceName,
        volume: b._volume,
        rate: b._rate,
        delay: b._delay
      }
    })
  }
  return JSON.stringify(data, null, 2)
}

function parseInputText(text) {
  text = text.trim()
  if (!text) return { blocks: [] }
  if (text.startsWith('{') || text.startsWith('[')) {
    try {
      return JSON.parse(text)
    } catch (e) {}
  }
  const blocksOut = []
  const paragraphs = text.split(/\r?\n\r?\n+/)
  paragraphs.forEach((para, i) => {
    const lines = para
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean)
    if (!lines.length) return
    let startSec = i * 4
    let caption = para.trim()
    if (/^\d+$/.test(lines[0])) {
      const m = (lines[1] || '').match(/(\d{1,2}:[\d.,:]+)\s*--?>\s*\d/)
      if (m) {
        startSec = parseSrtTimeFlexible(m[1])
        caption = lines.slice(2).join('\n')
      }
    } else {
      const m = lines[0].match(/^(\d{1,2}:[\d.,:]+)\s*--?>\s*\d/)
      if (m) {
        startSec = parseSrtTimeFlexible(m[1])
        caption = lines.slice(1).join('\n')
      }
    }
    if (caption.trim()) {
      blocksOut.push({
        number: blocksOut.length + 1,
        startTime: startSec,
        text: caption.trim(),
        extras: {}
      })
    }
  })
  if (!blocksOut.length && text) {
    blocksOut.push({ number: 1, startTime: 0, text: text, extras: {} })
  }
  return { blocks: blocksOut }
}

function parseSrtTimeFlexible(t) {
  t = t.replace(',', '.').trim()
  const parts = t.split(':').map(p => parseFloat(p) || 0)
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return parseFloat(t) || 0
}

function splitIfNeeded(e) {
  if (!editingBlock || e.target.id) return
  e.preventDefault()
  const block = editingBlock
  const sel = window.getSelection()
  if (!sel.rangeCount) return
  const range = sel.getRangeAt(0)
  const preRange = document.createRange()
  preRange.selectNodeContents(block)
  preRange.setEnd(range.startContainer, range.startOffset)
  const beforeText = preRange.toString().replace(/\r\n/g, '\n')
  const fullText = block.innerText.replace(/\r\n/g, '\n')
  const afterText = fullText.substring(beforeText.length)
  const isSecondEnter = beforeText.endsWith('\n') || e.ctrlKey // Ctrl+Enter splits at once
  if (!isSecondEnter) {
    const left = beforeText.replace(/[ \t]+$/, '')
    const rest = afterText.replace(/^ +/, '')
    block.textContent = left + '\n' + (rest || '\u200B') || '\u200B'
    const n = block.firstChild,
      p = left.length + 1
    range.setStart(n, Math.min(p, n.length))
    range.collapse(true)
    sel.removeAllRanges()
    sel.addRange(range)
    editing = 1
    return
  }
  const part1 = beforeText.replace(/\n+$/, '')
  const part2 = afterText.replace(/^[\n ]+/, '')
  if (!part1.trim() && !part2.trim()) return
  const startSec = parseFloat(block.dataset.start) || 0
  const nextSibling = block.nextSibling
  const idx = blocks.indexOf(block)
  block.textContent = part1
  const v = voiceLen(block)
  const end =
    +block.dataset.end ||
    (v ? startSec + v : !block.nextElementSibling ? Math.min(startSec + 4, dur || Infinity) : natEnd(block)) // this block's own end: Enter at the end follows on from it
  const newBlock = createBlock(
    null,
    +(startSec + ((end - startSec) * part1.length) / ((part1 + part2).length || 1)).toFixed(2),
    part2,
    '0',
    {}
  )
  if (part2 === '' || part2 === '\u200B') {
    newBlock.innerHTML = ' ' // keeps the empty block alive; dropped on the first keystroke
    newBlock.addEventListener(
      'input',
      () => {
        const t = newBlock.firstChild
        if (!t || t.nodeType !== 3 || t.data[0] !== ' ' || t.data.length < 2) return
        const s = getSelection()
        const at = s.anchorNode === t ? s.anchorOffset : t.data.length
        t.deleteData(0, 1)
        s.collapse(t, Math.max(0, at - 1))
      },
      { once: true }
    )
  }
  if (block._voice) {
    newBlock._voice = Object.assign({}, block._voice)
    newBlock.dataset.voiceName = block.dataset.voiceName || ''
    newBlock._voice.src = null
  }
  if (block._media) newBlock._media = block._media
  if (block.dataset.rate) newBlock.dataset.rate = block.dataset.rate
  if (block._rate) newBlock._rate = block._rate
  viewport.insertBefore(newBlock, nextSibling)
  blocks.splice(idx + 1, 0, newBlock)
  renumberBlocks()
  activateBlock(newBlock, 0)
  newBlock.focus()
  const newRange = document.createRange()
  newRange.selectNodeContents(newBlock)
  newRange.collapse(false)
  sel.removeAllRanges()
  sel.addRange(newRange)
}

function Backspace(e) {
  e.preventDefault()
  const fromOsk = !e.isTrusted // new
  syncPlay = 0
  if (captions) editing = 1
  if (!fromOsk && overBlock && editingBlock != overBlock) activateBlock(e.target.closest('.text-block'), 0) // changed
  const sel = window.getSelection()
  let atStart = false
  if (sel.rangeCount && editingBlock) {
    const range = sel.getRangeAt(0)
    if (range.collapsed && editingBlock.contains(range.startContainer)) {
      const preRange = document.createRange()
      preRange.selectNodeContents(editingBlock)
      preRange.setEnd(range.startContainer, range.startOffset)
      atStart = preRange.toString() === ''
    }
  }
  if (captions && e.target.id !== 'caption-search-input' && atStart) {
    // merge always allowed
    const prev = editingBlock?.previousElementSibling
    if (prev) {
      const prevText = prev.textContent
      const currText = editingBlock.textContent
      const joinAt = prevText.length
      const needsNewline = currText.trim().length > 0 && prevText.length > 0
      prev.textContent = prevText + (needsNewline ? '\n' : '') + currText
      const removed = editingBlock
      editingBlock.remove()
      blocks = blocks.filter(b => b !== removed)
      overBlock = prev
      activateBlock(prev, 0)
      prev.focus()
      const newRange = document.createRange()
      const sel2 = window.getSelection()
      prev.normalize()
      if (prev.firstChild && prev.firstChild.nodeType === 3) {
        const textNode = prev.firstChild
        newRange.setStart(textNode, Math.min(joinAt, textNode.length))
      } else {
        newRange.selectNodeContents(prev)
        newRange.collapse(false)
      }
      newRange.collapse(true)
      sel2.removeAllRanges()
      sel2.addRange(newRange)
      renumberBlocks()
      return
    }
    return
  }
  if (!fromOsk && overBlock && atStart) {
    document.execCommand('forwardDelete')
    return
  } // changed
  document.execCommand('delete')
}

function mergeNext(e) {
  // Delete at end: join next caption, keep first start
  e.preventDefault()
  const b = editingBlock,
    n = b.nextElementSibling,
    at = b.textContent.trimEnd().length
  b.textContent = (b.textContent.trimEnd() + ' ' + n.textContent.trim()).trim() || ' '
  n.dataset.end ? (b.dataset.end = n.dataset.end) : delete b.dataset.end
  n.remove()
  renumberBlocks()
  editing = 1
  getSelection().collapse(b.firstChild, Math.min(at, b.firstChild.length))
}

function snap(b = editingBlock, label) {
  // undo snapshot, skipped if unchanged
  undo.dirty = 0
  if (captions != 2 || !b) return
  const json = makeJSON()
  if (json == undo.at(-1)?.json) return
  undo.push({ json, t: Date.now(), text: label || b.textContent.trim() || '-' })
  if (undo.length > 20) undo.shift()
}

function restore(u) {
  // reload a snapshot: captions, active caption, scroll — does not drop later entries
  if (!u) return
  if (editingBlock && (undo.dirty || (editingBlock._t0 != null && editingBlock.textContent != editingBlock._t0)))
    snap(editingBlock)
  lastBlock = 0
  openEditor(u.json)
  setTimeout(() => (editing = 1), 300)
} // editing=1 so a close saves through saveEdited / verified Edited

function captionUndo() {
  // Ctrl+Z when native per-caption undo has nothing left
  const cur = makeJSON()
  for (let i = undo.length - 1; i >= 0; i--)
    if (undo[i].json !== cur) {
      restore(undo[i])
      return
    }
}

function undoOpen() {
  // undo dropdown: build rows, newest first
  editor.style.zIndex = 5012
  myUndo.classList.add('open')
  myUndo.lastChild.replaceChildren(...undo.map(undoRow).reverse())
}

function undoRow(u, i) {
  // one row: minutes ago, caption text
  const r = document.createElement('div')
  r.dataset.undo = i
  r.append(
    Object.assign(document.createElement('b'), { textContent: Math.floor((Date.now() - u.t) / 60000) + 'm' }),
    Object.assign(document.createElement('span'), { textContent: u.text })
  )
  return r
}

function undoClose() {
  editor.style.zIndex = ''
  myUndo.classList.remove('open')
}

function dropLeave(e) {
  // mouse left icon + list: close after a short grace
  const d = e.currentTarget
  clearTimeout(d._t)
  d._t = setTimeout(d == myUndo ? undoClose : () => mediaContent.style.display == 'flex' && closeMenu(), 100)
}

function dropStay(e) {
  clearTimeout(e.currentTarget._t)
} // back inside within the grace: stay open

function undoPick(el) {
  restore(undo[el.closest('[data-undo]').dataset.undo])
}

function replArrow() {
  // search box: Right arrow at end starts replace mode
  const v = searchInput.value
  if (searchInput.selectionStart < v.length || !v.trim() || v.includes('⟶')) return 0
  searchInput.value = v + ' ⟶ '
  searchInput.selectionStart = searchInput.selectionEnd = v.length + 3
  paintSearch()
  return 1
}

function paintSearch() {
  // replace mode: old red, new green (on input only)
  const [a, b] = searchInput.value.split('⟶'),
    on = b != null
  searchHeader.classList.toggle('repl', on)
  repl = []
  if (!on) return
  searchOv.replaceChildren(
    Object.assign(document.createElement('i'), { textContent: a }),
    '⟶',
    Object.assign(document.createElement('b'), { textContent: b })
  )
  searchOv.style.left = searchInput.offsetLeft + 'px'
  searchOv.style.width = searchInput.clientWidth + 'px'
  searchOv.scrollLeft = searchInput.scrollLeft
}

function replaceNext(fwd) {
  // wheel down: replace in next block, up: undo last
  const [a, b] = searchInput.value.split('⟶').map(s => s.trim())
  if (!fwd) {
    const r = repl.pop()
    if (r) {
      r[0].textContent = r[1]
      toLine(r[0])
    }
  } else if (a) {
    const re = new RegExp('(?<!\\w)' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?!\\w)', 'gi') // whole words
    const from = repl.length ? blocks.indexOf(repl.at(-1)[0]) + 1 : 0
    const n = blocks.slice(from).find(x => x.textContent.search(re) >= 0)
    if (!n) return
    repl.push([n, n.textContent])
    n.textContent = n.textContent.replace(re, () => b)
    editing = undo.dirty = 1
    toLine(n)
  }
  matchCountSpan.textContent = repl.length + ' \u2713'
}

function screenBelow(el) {
  // a point just under the element, in screen pixels (for the helper's window move)
  const r = el.getBoundingClientRect()
  const dx =
    window.mozInnerScreenX != null
      ? window.mozInnerScreenX
      : window.screenX + Math.max(0, window.outerWidth - window.innerWidth)
  const dy =
    window.mozInnerScreenY != null
      ? window.mozInnerScreenY
      : window.screenY + Math.max(0, window.outerHeight - window.innerHeight)
  return Math.round(dx + r.left) + ',' + Math.round(dy + r.bottom + 12)
}

function oskSend(op, addr, then) {
  // page -> Node -> AhkLink -> inca.exe; silent if inca.exe is not there
  fetch(server + 'generate-html', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', 'X-Inca-Folder': encodeURIComponent(folder) },
    body: '#Osk#' + op + '##' + (addr || '')
  })
    .then(r => r.text())
    .then(d => {
      then && then(String(d || '').replace(/^\uFEFF/, ''))
    })
    .catch(() => {
      then && then('')
    })
}

function placeCloneOsk(inp) {
  // input above the OSK, both fully visible, no overlap
  const gap = 12
  const had = !!document.getElementById('osk')
  osk()
  newClone._madeOsk = !had && !!document.getElementById('osk')
  const kb = document.getElementById('osk')
  const inpH = inp.offsetHeight || 36
  const kbH = kb ? kb.getBoundingClientRect().height || 220 : 220
  const kbW = kb ? kb.getBoundingClientRect().width || 400 : 400
  let top = Math.min(yPos, innerHeight - inpH - gap - kbH - 8)
  if (top < 8) top = 8
  let left = Math.max(8, Math.min(xPos, innerWidth - Math.max(inp.offsetWidth || 160, 80) - 8))
  inp.style.left = left + 'px'
  inp.style.top = top + 'px'
  if (kb) {
    let kbLeft = Math.max(8, Math.min(left, innerWidth - kbW - 8))
    let kbTop = inp.getBoundingClientRect().bottom + gap
    if (kbTop + kbH > innerHeight - 8) {
      // not enough room below: OSK at the bottom, lift the input
      kbTop = innerHeight - kbH - 8
      inp.style.top = Math.max(8, kbTop - gap - inpH) + 'px'
    }
    kb.style.left = kbLeft + 'px'
    kb.style.top = kbTop + 'px'
  }
  inp.focus()
  inp.select()
}

function closeCloneInput(inp) {
  if (!inp || inp._done) return
  inp._done = 1
  if (newClone._madeOsk) closeOsk()
  newClone._madeOsk = 0
  if (newClone._opened) {
    oskSend('close')
    newClone._opened = 0
  }
  inp.remove()
}

function newClone() {
  const prev = document.getElementById('myVoiceInput')
  if (prev) closeCloneInput(prev)
  let inp = document.createElement('input')
  inp.className = 'voice-input'
  inp.id = 'myVoiceInput'
  inp.value = editingBlock?._voiceName || ''
  inp.style.padding = '1em'
  inp.style.left = xPos + 'px'
  inp.style.top = yPos + 'px'
  document.body.appendChild(inp)
  placeCloneOsk(inp) // in-page Inca OSK only (Windows osk.exe steals focus and dismisses it)
  oskSend('close') // close leftover osk.exe so it cannot steal focus
  newClone._opened = 0
  inp.onblur = () =>
    setTimeout(() => {
      if (inp._done || document.activeElement === inp) return
      const kb = document.getElementById('osk')
      if (kb && (kb.contains(document.activeElement) || kb.matches(':hover'))) return
      closeCloneInput(inp)
    }, 200)
  inp.onkeydown = e => {
    if (e.key == 'F24' || e.key == 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      closeCloneInput(inp)
      return
    }
    if (e.key != 'Enter') return
    e.preventDefault()
    e.stopPropagation()
    let name = inp.value.trim() || 'clone'
    if ((name = name.charAt(0).toUpperCase() + name.slice(1))) {
      if (editingBlock) {
        editingBlock._voiceName = name
        activateBlock(editingBlock, 0)
      }
      inca('newClone', myPlayer.currentTime.toFixed(1), index, name)
    }
    closeCloneInput(inp)
  }
}

function nextMatch(e) {
  wheel += Math.ceil(Math.abs(e.deltaY))
  if (wheel < delay) return
  delay = 200
  wheel = 0
  if (!searchHeader.matches(':hover')) {
    if (mediaContent.style.display == 'none') nextCaption(e.deltaY)
    return
  }
  syncPlay = 0
  if (searchHeader.classList.contains('repl')) return replaceNext(e.deltaY > 0)
  newSearch()
  if (!searchTerm || searchTerm.length < 3) {
    const favs = blocks.filter(b => b.dataset.fav === '1') // bookmark search
    if (!favs.length) return
    favIndex = (favIndex + (e.deltaY > 0 ? 1 : -1) + favs.length) % favs.length
    matchCountSpan.textContent = `${favIndex + 1} : ${favs.length}`
    toLine(favs[favIndex])
    activateBlock(favs[favIndex], userPlay)
    return
  }
  const term = searchInput.value.split('⟶')[0].trim().toLowerCase()
  matches = blocks.filter(b => b.textContent.toLowerCase().includes(term))
  if (!matches.length) return
  matchIndex = (matchIndex + (e.deltaY > 0 ? 1 : -1) + matches.length) % matches.length
  matchCountSpan.textContent = String(matchIndex + 1) + ' : ' + String(matches.length)
  toLine(matches[matchIndex])
}

function newSearch() {
  const term = searchInput.value.split('⟶')[0].trim().toLowerCase()
  if (term) searchTerm = term
  CSS.highlights.delete('search')
  if (term.length < 3) {
    matchIndex = 0
    return
  }
  const hl = new Highlight()
  matches = blocks.filter(b => {
    const n = b.firstChild,
      i = n?.data?.toLowerCase().indexOf(term)
    if (!(i >= 0)) return 0
    const r = new Range()
    r.setStart(n, i)
    r.setEnd(n, i + term.length)
    hl.add(r)
    return 1
  })
  CSS.highlights.set('search', hl)
  matchCountSpan.textContent = matches.length > 0 ? `1 : ${matches.length}` : '0 : 0'
  if (matches.length) toLine(matches[0])
}

function newVoice() {
  const name = document.elementFromPoint(xPos, yPos)?.closest('.voice-face-wrap')?.dataset.voice
  if (!name || !editingBlock) return
  editingBlock._voiceName = name
  userPlay = 0
  Chatterbox()
}

function Chatterbox(id) {
  myNav.style.display = null
  if (!editingBlock || Chatterbox.busy || gesture) return
  let block = overBlock || editingBlock
  userPlay = syncPlay = block._atEnd = 0
  const voiceName = editingBlock._voiceName || lastVoice || 'Amai'
  block._voiceName = voiceName
  activateBlock(block, 0)
  Chatterbox.busy = 1
  myPlayer.currentTime = block.dataset.start
  let last = block?._voice?.src || projectMedia.defaultSrc
  let text = block.innerText.replace(/<[^>]*>|[\u200B\u00A0]/g, ' ').trim()
  let provider = MODELS[id] || defModel
  editing = 1
  delay = 100
  block.style.outline = '1.4px dotted orange'
  fetch(server + 'generate-voice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ voiceName, text, provider, title: title?.defaultValue.trim() })
  })
    .then(async res => {
      const data = await res.json()
      if (!res.ok) throw data.error || res.status
      return data.path
    })
    .then(path => {
      block.style.outline = ''
      if (!editingBlock) {
        inca('addHistory', last, 0, path)
        return
      } // editor closed: just save it
      if (!block._voice) block._voice = {}
      myVoice.src = path.replace(/%/g, '%25').replace(/#/g, '%23')
      block._voice.src = path
      block._rate = 1
      block._fit = 0
      userPlay = 1
      editing = 1
      myVoice.addEventListener(
        'loadedmetadata',
        () => {
          if (isFinite(myVoice.duration)) {
            const t = (+block.dataset.start + myVoice.duration * rate).toFixed(2)
            if (!block.dataset.end || !block.nextElementSibling) setEnd(block, t)
          } // uncoupled: leave the boundary
          window.getSelection().removeAllRanges()
          activateBlock(block, 1, 1)
          snap(block)
        },
        { once: true }
      )
      inca('addHistory', last, 0, path)
    })
    .catch(err => {
      block.style.outline = ''
      if (!(err instanceof Error)) alert(err || 'chatterbox not responding') // a fetch cut off by the page going back is not a server error
    })
    .finally(() => {
      Chatterbox.busy = 0
    })
}

function scrollUntilBlock(dir) {
  // wheel strip: crawl to next block
  const want = dir > 0 ? editingBlock?.nextElementSibling : editingBlock?.previousElementSibling
  if (crawl || !want) return
  crawl = dir > 0 ? 1 : -1
  lastBlock = 0
  requestAnimationFrame(tick)
  function tick(t) {
    if (!crawl) return
    const dt = tick.t ? Math.min(t - tick.t, 50) : 16
    tick.t = t
    let y = viewport.scrollTop
    viewport.scrollTop += crawl * Math.max(1, Math.round(0.2 * dt)) // crawl speed
    const stuck = viewport.scrollTop === y
    let top = want.getBoundingClientRect().top
    if (stuck || (crawl > 0 ? top <= line() : top >= line())) {
      toLine(want)
      myPlayer.currentTime = +want.dataset.start + 0.04
      activateBlock(want, (userPlay = 1))
      crawl = 0
    } else requestAnimationFrame(tick)
  }
}

function playerProgress() {
  const b = editingBlock,
    t = myPlayer.currentTime
  if (!captions || !b || t === playerProgress.t) return
  playerProgress.t = t
  if (overMedia || myNav.style.display || mediaContent.style.display === 'flex' || crawl || !playing) return
  if (!myPlayer.paused && t >= endOf(b) - 0.02 && (b._atEnd || overEditor || captions == 1)) return toEnd(b)
  const next = b.nextElementSibling
  if (!next || b._atEnd || overEditor || t <= b._end || voiceBusy(b)) return
  activateBlock(next, userPlay)
  toLine(next, 1)
}

function nextCaption(dir, force) {
  syncPlay = 0
  if (ribbon.matches(':hover') || !userPlay) return
  if (!captions || myNav.style.display) return
  if (overEditor && !force && !overMedia) return
  let next = dir < 0 ? editingBlock?.previousElementSibling : editingBlock?.nextElementSibling
  if (!next || overMedia) {
    userPlay = 0
    return
  }
  myVoice.currentTime = 0
  activateBlock(next, userPlay)
  toLine(next, 1)
}

function playerEnded() {
  if (!playing || (editingBlock?._voice?.src && !myVoice.ended)) return
  syncPlay = userPlay = 0
  myPlayer.currentTime = myPlayer.duration + 2
  if (playlist.match('/inca/music/')) {
    if (Param((index += 1))) {
      start = 0
      Play()
      syncPlay = 1
    } else closePlayer()
  } else if (!captions && !defPause && delay < 30 && type != 'audio' && !longClick) {
    getStart()
    syncPlay = 1
  }
  title.scrollIntoView({ block: 'center' })
  delay = 60
}

let dwell // top panel
let pnl = {},
  pnlSec = '',
  primed = 0 // sections, current section
const icons = [...document.querySelectorAll('#myMusic, #myFav, #myFol, #mySub, #mySearch')]

icons.forEach(a => {
  a.addEventListener(
    'mouseenter',
    () => (dwell = setTimeout(() => (a.id == 'mySearch' ? filter('mySearch') : panelOpen(a.id.slice(2))), 260))
  )
  a.addEventListener('mouseleave', () => clearTimeout(dwell))
})
panelLoad()
panelOpen('Fol')
showCarriedToast() // before onload (load waits for thumbnails / posters ~1.5s)
watchPopup()

const fit = () =>
  (myInput.style.fontSize =
    Math.max(0.65, Math.min(1, myInput.clientWidth / 12 / (myInput.value || myInput.placeholder).length)) + 'em')
fit()
for (const ev of ['input', 'click'])
  myInput.addEventListener(ev, () => {
    primed = !!myInput.value
    searchIcon()
    fit()
  })

myPanel.addEventListener('mouseover', e => {
  const c = e.target.closest('.innerPanel .p2')
  if (c) pTipShow(c)
})
myPanel.addEventListener('mouseout', e => {
  const c = e.target.closest('.innerPanel .p2')
  if (c && !c.contains(e.relatedTarget)) pTipHide()
})

myPanel.addEventListener('mousedown', e => {
  // top panel entry click
  const c = e.target.closest('c')
  if (!c) return
  if (e.button == 1) {
    // middle click: open the entry in a new tab
    e.preventDefault()
    if (c.dataset.c == 'Path' && c.dataset.on)
      window.open(location.href, '_blank') // the folder this tab already shows
    else inca(c.dataset.c, index, '', c.dataset.k, 1)
    return
  }
  if (e.button != 0 || c.dataset.k.startsWith('subs|'))
    return inca(c.dataset.c, c.dataset.c == 'Path' && c.dataset.on ? '' : index, '', c.dataset.k)
  e.preventDefault() // no text selection while dragging
  pDrag = { c }
  setTimeout(() => {
    if (pDrag?.c == c && mouseDown == 1 && !pDrag.on) {
      pDrag.sent = 1 // held 300 ms without moving: long click, as before
      panelSend(c, 1)
    }
  }, 300)
})

let pDrag

function panelSend(c, long) {
  const was = longClick
  longClick = long
  inca(c.dataset.c, c.dataset.c == 'Path' && c.dataset.on ? '' : index, '', c.dataset.k)
  longClick = was
}

addEventListener('mouseup', e => {
  if (!pDrag || e.button != 0) return
  const d = pDrag
  pDrag = null
  d.tag?.remove()
  myPanel.querySelector('.innerPanel').classList.remove('dragging')
  myPanel.querySelector('.drop')?.classList.remove('drop')
  if (!d.on) {
    if (!d.sent) panelSend(d.c, 0) // plain click
    return
  }
  const t = document.elementFromPoint(e.clientX, e.clientY)?.closest('c')
  if (!t || t == d.c) return
  const [list, from] = d.c.dataset.k.split('|'),
    to = t.dataset.k.split('|')[1]
  fetch(server + 'generate-html', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain', 'X-Inca-Folder': encodeURIComponent(folder) },
    body: '#Reorder#' + list + '#' + from + '#' + to
  })
    .then(r => r.text())
    .then(r => {
      if (!r.startsWith('panel|')) return r && toast(r.replace(/^toast\|/, ''))
      Object.assign(myPanel.dataset, JSON.parse(r.slice(6)))
      panelLoad()
      panelDraw()
    })
    .catch(() => {})
})
