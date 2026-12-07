// Music view: a plain track list that plays inline, and a sound processor (Web Audio) in a ribbon above the icons.
// Loaded only on music pages (render.js isMusicPage: a playlist or folder in <inca>\music\, not a search).
// java.js still runs the ribbons, the panel, lazy loading and the right-click menu. Left and middle clicks on a
// track row stop here and never reach java.js, so its player, mask and editor stay out of the way.

const music = (() => {
  const audio = new Audio()
  audio.preload = 'auto'
  let row = null // the playing (or paused) row
  let ctx = null // AudioContext, made on the first play (needs a user click)
  let fx = null // the sound chain nodes
  let raf = 0
  let wantNext = 0 // waiting for lazy-loaded rows to continue the list

  const PLAYABLE = ['audio', 'video']
  const rows = () => [...myView.querySelectorAll('.music-row')]
  const params = r => r.dataset.params.split(',') // type, start, dur, size
  const typeOf = r => params(r)[0]
  const nameOf = r => r.querySelector('.mr-title').textContent
  const mmss = t => {
    t = Math.max(0, Math.round(t || 0))
    const h = Math.floor(t / 3600),
      m = Math.floor((t % 3600) / 60),
      s = String(t % 60).padStart(2, '0')
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s
  }

  function applyRate() {
    // Keith's default speed (settings.defRate, per folder, 0.2–5, usually 1), already loaded into defRate by globals()
    const r = Number(defRate)
    audio.playbackRate = Number.isFinite(r) && r >= 0.2 && r <= 5 ? r : 1
  }

  let metaListen = null // loadedmetadata handler for the src play() last set
  let playedAt = 0 // when play() last started a track (a double click's second press must not seek it)
  const dbg = (...a) => console.log('[inca music]', ...a) // TEMP diagnostic (batch 26): remove once the 20s start is settled

  // ---------- playing ----------

  function play(r) {
    if (!r) return
    if (typeOf(r) == 'm3u') {
      // a playlist inside a music folder: open it, as History does
      const p = decodeURIComponent(r.dataset.src.replace(server, ''))
      inca('Path', '', '', p.replace(/\//g, '\\'))
      return
    }
    if (!PLAYABLE.includes(typeOf(r))) return
    setupAudio()
    if (row) clearRow(row)
    row = r
    playedAt = Date.now()
    row.classList.add('playing')
    buildViz(row)
    paintPlay()
    // only an explicit #EXTVLCOPT:start-time on the current m3u (data-m3u-start). fav, cues and the thumb preview are ignored
    const start = Number(r.dataset.m3uStart) || 0
    if (metaListen) audio.removeEventListener('loadedmetadata', metaListen)
    audio.src = r.dataset.src
    const wantSrc = audio.src
    applyRate()
    const onMeta = () => {
      if (audio.src != wantSrc) return // a later play() has already set a new src
      // always set the start (0 unless the current m3u has a start-time), so a previous track's time does not carry over
      audio.currentTime = start > 0 && isFinite(audio.duration) && start < audio.duration - 1 ? start : 0
      dbg('loadedmetadata: set currentTime', audio.currentTime, 'start', start, nameOf(row))
      const d = row.querySelector('.mr-dur')
      if (!d.textContent && isFinite(audio.duration)) d.textContent = mmss(audio.duration)
    }
    metaListen = onMeta
    audio.addEventListener('loadedmetadata', onMeta, { once: true })
    if (audio.readyState >= 1) onMeta()
    audio.play().catch(() => {})
    row.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    mediaSession()
    loadMoreIfNear()
  }

  function clearRow(r) {
    r.classList.remove('playing', 'paused')
    r.style.removeProperty('--pos')
    r.querySelector('.mr-eq').innerHTML = ''
  }

  function toggle() {
    if (!row) return play(next(null))
    if (audio.paused) audio.play().catch(() => {})
    else audio.pause()
  }

  // the next playable row in page order (the order as rendered: shuffle, alpha ...)
  function next(r, step = 1) {
    const list = rows()
    let i = r ? list.indexOf(r) : step > 0 ? -1 : list.length
    for (i += step; i >= 0 && i < list.length; i += step) if (PLAYABLE.includes(typeOf(list[i]))) return list[i]
    return null
  }

  function playNext() {
    const n = next(row)
    if (n) return play(n)
    if (lastIndex < listSize) {
      wantNext = 1 // the rest of the list is not on the page yet: ask java.js for more and carry on when it lands
      inca('More', lastIndex)
      return
    }
    if (row) clearRow(row)
    row = null
    paintPlay()
  }

  function playPrevious() {
    if (audio.currentTime > 3) audio.currentTime = 0
    else play(next(row, -1) || row)
  }

  function loadMoreIfNear() {
    const list = rows()
    if (list.length - list.indexOf(row) < 4 && lastIndex < listSize && !more) inca('More', lastIndex)
  }

  new MutationObserver(() => {
    if (!wantNext) return
    wantNext = 0
    const n = next(row)
    if (n) play(n)
  }).observe(myView, { childList: true })

  audio.addEventListener('ended', playNext)
  audio.addEventListener('seeking', () => dbg('seeking to', audio.currentTime))
  audio.addEventListener('error', () => {
    if (!row || !audio.getAttribute('src')) return
    if (typeof toast == 'function') toast('Cannot play ' + nameOf(row))
    setTimeout(playNext, 800)
  })
  audio.addEventListener('play', () => {
    row?.classList.remove('paused')
    if (ctx?.state == 'suspended') ctx.resume()
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing'
    applyRate()
    paintPlay()
    animate()
  })
  audio.addEventListener('pause', () => {
    row?.classList.add('paused')
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'
    paintPlay()
  })

  // ---------- the row: played part as a background fill, live animation at the end ----------

  const VIZ = ['bars', 'mirror', 'dots', 'wave']
  let viz = 'bars'
  try {
    if (VIZ.includes(localStorage.getItem('incaViz'))) viz = localStorage.getItem('incaViz')
  } catch (e) {}

  function bandLevel(data, k, n) {
    // log spaced bands from ~60 Hz to ~12 kHz
    const hz = ctx.sampleRate / 2 / data.length
    const lo = Math.floor((60 * Math.pow(200, k / n)) / hz),
      hi = Math.max(lo + 1, Math.floor((60 * Math.pow(200, (k + 1) / n)) / hz))
    let sum = 0
    for (let i = lo; i < hi && i < data.length; i++) sum += data[i]
    return Math.max(0, Math.min(1, sum / (hi - lo) / 255))
  }

  function buildViz(r) {
    const el = r.querySelector('.mr-eq')
    el.dataset.viz = viz
    el.title = 'Click for another style'
    if (viz == 'wave')
      el.innerHTML = '<svg viewBox="0 0 32 12" preserveAspectRatio="none"><polyline points="0,10 32,10" /></svg>'
    else el.innerHTML = '<i></i>'.repeat(viz == 'dots' ? 8 : 6)
  }

  function cycleViz(r) {
    viz = VIZ[(VIZ.indexOf(viz) + 1) % VIZ.length]
    try {
      localStorage.setItem('incaViz', viz)
    } catch (e) {}
    buildViz(r)
    if (!audio.paused) animate()
  }

  function animate() {
    cancelAnimationFrame(raf)
    const data = new Uint8Array(fx ? fx.analyser.frequencyBinCount : 0)
    const frame = () => {
      if (!row) return
      if (audio.duration) row.style.setProperty('--pos', audio.currentTime / audio.duration)
      const el = row.querySelector('.mr-eq')
      const paused = audio.paused
      if (fx && !paused) fx.analyser.getByteFrequencyData(data)
      if (viz == 'wave') {
        const line = el.querySelector('polyline')
        if (line) {
          const n = 16,
            pts = []
          for (let k = 0; k < n; k++) {
            const lv = paused || !fx ? 0.08 : Math.max(0.08, bandLevel(data, k, n))
            pts.push(((k * 32) / (n - 1)).toFixed(1) + ',' + (11.2 - lv * 10).toFixed(1))
          }
          line.setAttribute('points', pts.join(' '))
        }
      } else {
        const bars = el.querySelectorAll('i')
        bars.forEach((b, k) => {
          const lv = paused || !fx ? 0.15 : Math.max(0.15, bandLevel(data, k, bars.length))
          if (viz == 'dots') b.style.marginBottom = ((lv - 0.15) * 0.8).toFixed(2) + 'em'
          else b.style.transform = 'scaleY(' + lv.toFixed(2) + ')'
        })
      }
      if (paused) return // stops the loop; play starts it again
      raf = requestAnimationFrame(frame)
    }
    frame()
  }

  // ---------- clicks and keys ----------

  myView.addEventListener('mousedown', e => {
    const r = e.target.closest('.music-row')
    if (!r || e.button > 1) return // right click: java.js's context menu (it knows the hovered track)
    e.stopPropagation() // java.js never sees it
    e.preventDefault() // no middle-click autoscroll, no text selection
    dbg('press', nameOf(r), 'btn', e.button, 'detail', e.detail, 'new', r != row, 'ms', Date.now() - playedAt)
    if (r != row) return play(r) // a new row always starts at its start (or the m3u start-time)
    // the second press of a double click (or a press right after the track started) is not a seek, or a double click
    // on a new track would jump to wherever on the row the pointer was (about 20s in for a click near the title)
    if (e.button == 0 && (e.detail > 1 || Date.now() - playedAt < 500)) return
    if (e.button == 1 || audio.paused) return toggle() // middle click, or a click on the paused current row: pause / resume
    if (e.target.closest('.mr-eq')) return cycleViz(r) // the animation: next visual style
    const box = r.getBoundingClientRect() // only the already-playing row seeks
    if (audio.duration) {
      audio.currentTime = ((e.clientX - box.left) / box.width) * audio.duration
      dbg('click-seek to', audio.currentTime)
    }
    animate()
  })
  myView.addEventListener('mouseup', e => e.target.closest('.music-row') && e.button < 2 && e.stopPropagation())
  myView.addEventListener('auxclick', e => e.target.closest('.music-row') && e.preventDefault())

  // click on the page background (not a row, not the ribbons/menus) toggles play/pause
  document.addEventListener(
    'mousedown',
    e => {
      if (e.button != 0) return
      if (e.target.closest('.music-row, #soundPanel, #myMenu, #myNav, input, textarea, select, a')) return
      if (!['myContent', 'myView', 'myBody'].includes(e.target.id) && e.target !== document.documentElement) return
      e.stopPropagation()
      e.preventDefault()
      toggle()
    },
    true
  )

  // hover: tell java.js which track is under the pointer (its context menu, list count and selection use it)
  myView.addEventListener('mouseover', e => {
    const r = e.target.closest('.music-row')
    if (!r) return
    const j = +r.id.slice(5)
    if (index != j) Param(j)
    document.getElementById('thumb' + j).style.opacity = 1
  })
  myView.addEventListener('mouseout', e => {
    const r = e.target.closest('.music-row')
    if (r && !r.contains(e.relatedTarget)) document.getElementById('thumb' + r.id.slice(5)).style.opacity = 0
  })

  // the plain wheel over the zoom icon zooms thumbs, and there are none here (a held button still sets the text size)
  myThumbs.addEventListener(
    'wheel',
    e => {
      if (mouseDown) return
      e.stopPropagation()
      e.preventDefault()
    },
    { passive: false }
  )

  let swallowF23 = 0
  document.addEventListener(
    'keydown',
    e => {
      const typing = e.target.closest?.('input, textarea, select, [contenteditable]')
      if (e.key == 'F22' && myNav.style.display) {
        // a second right click with the menu open would start java.js's player on the last media: just close the menu
        myNav.style.display = null
        swallowF23 = 1
        e.stopImmediatePropagation()
      } else if (e.key == 'F23' && swallowF23) {
        swallowF23 = 0
        e.stopImmediatePropagation()
      } else if (typing && e.target.type != 'range') return
      else if (e.code == 'Space') {
        e.preventDefault()
        e.stopImmediatePropagation()
        toggle()
      } else if (row && (e.code == 'ArrowRight' || e.code == 'ArrowLeft')) {
        e.preventDefault()
        e.stopImmediatePropagation()
        audio.currentTime += e.code == 'ArrowRight' ? 10 : -10
      }
    },
    true
  )

  // media keys, headphone buttons and the Windows media overlay
  function mediaSession() {
    if (!('mediaSession' in navigator)) return
    navigator.mediaSession.metadata = new MediaMetadata({ title: nameOf(row), artist: folder, album: 'Inca' })
  }
  if ('mediaSession' in navigator) {
    const ms = navigator.mediaSession
    const on = (action, fn) => {
      try {
        ms.setActionHandler(action, fn)
      } catch (e) {}
    }
    on('play', () => (row ? audio.play() : toggle()))
    on('pause', () => audio.pause())
    on('nexttrack', playNext)
    on('previoustrack', playPrevious)
    on('seekto', d => (audio.currentTime = d.seekTime))
  }

  // ---------- sound processor ----------

  const EQ_HZ = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]
  const SLIDERS = ['clarity', 'sparkle', 'ambience', 'width', 'boost', 'bass']
  const LABELS = {
    clarity: 'Clarity',
    sparkle: 'Sparkle',
    ambience: 'Ambience',
    width: 'Width',
    boost: 'Dynamic',
    bass: 'Bass'
  }
  const flat = () => EQ_HZ.map(() => 0)
  const PRESETS = {
    Default: { clarity: 40, sparkle: 30, ambience: 15, width: 25, boost: 40, bass: 30, eq: flat() },
    Voice: {
      clarity: 65,
      sparkle: 15,
      ambience: 0,
      width: 0,
      boost: 60,
      bass: 0,
      eq: [-6, -4, -1, 0, 0, 1, 2, 2, 0, -1]
    },
    Bass: {
      clarity: 25,
      sparkle: 20,
      ambience: 10,
      width: 20,
      boost: 40,
      bass: 75,
      eq: [4, 3, 1, 0, 0, 0, 0, 0, 0, 0]
    },
    Bright: {
      clarity: 55,
      sparkle: 60,
      ambience: 10,
      width: 30,
      boost: 35,
      bass: 15,
      eq: [0, 0, 0, 0, 0, 0, 1, 2, 3, 3]
    },
    'Late night': { clarity: 45, sparkle: 15, ambience: 5, width: 10, boost: 90, bass: 10, eq: flat() }
  }
  const PRESET_LABEL = { Voice: 'Voice', Bass: 'Bass' }

  let sound = { on: true, preset: 'Default', eqOpen: false, ...structuredClone(PRESETS.Default) }
  try {
    const saved = JSON.parse(localStorage.getItem('incaSound') || 'null')
    if (saved && Array.isArray(saved.eq) && saved.eq.length == EQ_HZ.length) {
      sound = { ...sound, ...saved }
      if (sound.preset == 'Off' || !PRESETS[sound.preset]) sound.preset = sound.preset == 'Default' ? 'Default' : ''
    }
  } catch (e) {}
  delete sound.volume // Volume left the ribbon; don't keep a saved level stuck below 1
  const save = () => localStorage.setItem('incaSound', JSON.stringify(sound))

  function setupAudio() {
    if (ctx) return
    ctx = new AudioContext()
    const g = (v = 1) => new GainNode(ctx, { gain: v })
    const filter = (type, frequency, Q = 1) => new BiquadFilterNode(ctx, { type, frequency, Q, gain: 0 })
    fx = { src: ctx.createMediaElementSource(audio), analyser: new AnalyserNode(ctx, { fftSize: 1024 }) }
    fx.analyser.smoothingTimeConstant = 0.7

    fx.trim = g(0.8) // input trim: headroom for the boosts below
    fx.clarity = filter('peaking', 3500, 0.9)
    // sparkle: the highs above 5 kHz through a soft clipper add a little new harmonic sheen, mixed back in
    fx.sparkleHp = filter('highpass', 5000, 0.7)
    fx.shaper = new WaveShaperNode(ctx, { curve: softClip(4), oversample: '2x' })
    fx.sparkle = g(0)
    fx.sum1 = g()
    fx.bass = filter('lowshelf', 100)
    fx.eq = EQ_HZ.map(f => filter('peaking', f, 1.4))
    // width: mid/side. A forced-stereo gain first, so mono files come out on both sides at full level
    fx.stereo = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' })
    fx.split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 })
    fx.mid = g(0.5)
    fx.sideL = g(0.5)
    fx.sideR = g(-0.5)
    fx.side = g(1)
    fx.sideInv = g(-1)
    fx.merge = new ChannelMergerNode(ctx, { numberOfInputs: 2 })
    // ambience: a short synthetic room, wet mix
    fx.room = new ConvolverNode(ctx, { buffer: impulse(1.3) })
    fx.wet = g(0)
    fx.sum2 = g()
    // dynamic boost: compressor and make-up gain
    fx.comp = new DynamicsCompressorNode(ctx, { threshold: 0, ratio: 1, knee: 20, attack: 0.01, release: 0.25 })
    fx.makeup = g()
    // output: gain trim and a fast limiter so nothing clips
    fx.out = g(0.95)
    fx.limit = new DynamicsCompressorNode(ctx, { threshold: -2, knee: 0, ratio: 20, attack: 0.002, release: 0.1 })

    const chain = (...n) => n.reduce((a, b) => (a.connect(b), b))
    chain(fx.trim, fx.clarity, fx.sum1)
    chain(fx.clarity, fx.sparkleHp, fx.shaper, fx.sparkle, fx.sum1)
    chain(fx.sum1, fx.bass, ...fx.eq, fx.stereo, fx.split)
    fx.split.connect(fx.mid, 0)
    fx.split.connect(fx.mid, 1)
    fx.split.connect(fx.sideL, 0)
    fx.split.connect(fx.sideR, 1)
    fx.sideL.connect(fx.side)
    fx.sideR.connect(fx.side)
    fx.mid.connect(fx.merge, 0, 0)
    fx.mid.connect(fx.merge, 0, 1)
    fx.side.connect(fx.merge, 0, 0)
    chain(fx.side, fx.sideInv)
    fx.sideInv.connect(fx.merge, 0, 1)
    chain(fx.merge, fx.sum2)
    chain(fx.merge, fx.room, fx.wet, fx.sum2)
    chain(fx.sum2, fx.comp, fx.makeup, fx.out, fx.limit, fx.analyser)
    fx.analyser.connect(ctx.destination)
    route()
    apply(true)
  }

  function softClip(k) {
    const n = 2048,
      c = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1
      c[i] = Math.tanh(k * x) / Math.tanh(k)
    }
    return c
  }

  function impulse(seconds) {
    const rate = ctx.sampleRate,
      len = Math.floor(rate * seconds),
      pre = Math.floor(rate * 0.012),
      b = ctx.createBuffer(2, len, rate)
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch)
      for (let i = pre; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - (i - pre) / (len - pre), 3.5)
    }
    return b
  }

  // true bypass: the file goes straight to the output (A/B compare with the On button)
  function route() {
    fx.src.disconnect()
    fx.src.connect(sound.on ? fx.trim : fx.analyser)
  }

  function apply(now) {
    audio.volume = 1
    if (!fx) return
    const t = ctx.currentTime,
      tc = now ? 0.001 : 0.06
    const set = (param, v) => param.setTargetAtTime(v, t, tc)
    const v = k => (+sound[k] || 0) / 100
    set(fx.clarity.gain, v('clarity') * 7) // dB
    set(fx.sparkle.gain, v('sparkle') * 0.35)
    set(fx.bass.gain, v('bass') * 10) // dB
    fx.eq.forEach((f, i) => set(f.gain, +sound.eq[i] || 0))
    set(fx.side.gain, 1 + v('width')) // 0 = as recorded, 100 = twice the side signal
    set(fx.wet.gain, v('ambience') * 0.3)
    const b = v('boost')
    set(fx.comp.threshold, -b * 34)
    set(fx.comp.ratio, 1 + b * 5)
    set(fx.makeup.gain, Math.pow(10, (b * 9) / 20))
  }

  // ---------- the sound ribbon (above the icon ribbon) ----------

  const panel = document.createElement('div')
  panel.id = 'soundPanel'
  panel.className = 'ribbon'
  panel.innerHTML =
    "<div class='sp-side sp-left'><a id='spOn' title='On / off (true bypass) to compare'></a>" +
    Object.keys(PRESETS)
      .map(p => "<a class='sp-preset' data-preset='" + p + "'>" + (PRESET_LABEL[p] || p) + '</a>')
      .join('') +
    "</div><a id='spPlay' title='Play / pause'></a><div class='sp-side sp-right'><div class='sp-words'>" +
    SLIDERS.map(k => '<a class="sp-word" data-k="' + k + '">' + LABELS[k] + '</a>').join('') +
    "</div><div class='sp-eq'>" +
    EQ_HZ.map(
      (f, i) =>
        "<label><span></span><input type='range' min='-12' max='12' step='0.5' data-eq='" +
        i +
        "'>" +
        (f < 1000 ? f : f / 1000 + 'k') +
        '</label>'
    ).join('') +
    "<a id='spEqFlat'>flat</a></div><a id='spEqToggle'>EQ</a></div>"
  myPanel.append(panel) // last child of a column-reverse flex: visually above the icon ribbon

  function fitBar() {
    // --bar-h is the ribbon's top, so the 20px fade (#z2) sits just above it, as on a normal page
    const top = panel.getBoundingClientRect().top
    document.body.style.setProperty('--bar-h', Math.max(0, innerHeight - top) + 'px')
  }
  new ResizeObserver(fitBar).observe(panel)

  function paintPlay() {
    const on = !!(row && !audio.paused)
    spPlay.classList.toggle('is-playing', on)
    spPlay.textContent = ''
    spPlay.title = on ? 'Pause' : 'Play'
  }

  function paint() {
    panel.classList.toggle('off', !sound.on)
    panel.classList.toggle('eq-open', !!sound.eqOpen)
    spOn.textContent = sound.on ? 'On' : 'Off'
    panel.querySelectorAll('.sp-preset').forEach(a => a.classList.toggle('on', a.dataset.preset == sound.preset))
    panel.querySelectorAll('.sp-word').forEach(el => {
      const n = Math.max(0, Math.min(100, +sound[el.dataset.k] || 0))
      el.style.setProperty('--lvl', n)
      el.title = LABELS[el.dataset.k] + ' ' + n
    })
    panel.querySelectorAll('[data-eq]').forEach(s => {
      s.value = sound.eq[s.dataset.eq]
      const x = +sound.eq[s.dataset.eq]
      s.previousElementSibling.textContent = x > 0 ? '+' + x : x || ''
    })
    paintPlay()
    fitBar()
  }

  panel.addEventListener('mousedown', e => e.stopPropagation()) // java.js: no long-click, no gestures in here
  panel.addEventListener('mouseup', e => e.stopPropagation())
  panel.addEventListener('click', e => {
    const a = e.target.closest('a')
    if (!a || a.classList.contains('sp-word')) return
    if (a.id == 'spPlay') return toggle()
    if (a.id == 'spOn') {
      sound.on = !sound.on
      if (fx) route()
    } else if (a.id == 'spEqToggle') sound.eqOpen = !sound.eqOpen
    else if (a.id == 'spEqFlat') {
      sound.eq = flat()
      sound.preset = ''
    } else if (a.dataset.preset) {
      sound.on = true
      Object.assign(sound, structuredClone(PRESETS[a.dataset.preset]), { preset: a.dataset.preset })
      if (fx) route()
    }
    apply()
    paint()
    save()
  })
  panel.addEventListener('input', e => {
    const s = e.target
    if (s.dataset.eq) sound.eq[s.dataset.eq] = +s.value
    else return
    sound.preset = ''
    apply()
    paint()
    save()
  })
  panel.addEventListener(
    'wheel',
    e => {
      const word = e.target.closest('.sp-word')
      const eq = e.target.closest('input[data-eq]')
      if (!word && !eq) return
      e.preventDefault()
      e.stopPropagation()
      // same accumulation as java.js wheelEvent: count delta, then one step once it passes delay
      wheel += Math.ceil(Math.abs(e.deltaY))
      if (wheel < delay) return
      const up = wheelDir * e.deltaY > 0
      if (word) {
        const k = word.dataset.k
        sound[k] = Math.max(0, Math.min(100, (+sound[k] || 0) + (up ? 5 : -5)))
        sound.preset = ''
      } else {
        const i = +eq.dataset.eq
        sound.eq[i] = Math.max(-12, Math.min(12, Math.round((+sound.eq[i] || 0) + (up ? 1 : -1))))
        sound.preset = ''
      }
      apply()
      paint()
      save()
      wheel = 0
      delay = 90
    },
    { passive: false }
  )
  panel.addEventListener('dblclick', e => {
    const word = e.target.closest('.sp-word')
    const eq = e.target.closest('input[data-eq]')
    if (word) {
      sound[word.dataset.k] = 0
      sound.preset = ''
    } else if (eq) {
      sound.eq[+eq.dataset.eq] = 0
      sound.preset = ''
    } else return
    apply()
    paint()
    save()
  })
  paint()
  fitBar()

  // Speed on the icon ribbon writes defRate in updateCue; apply it to the track that is already playing
  const _updateCue = updateCue
  updateCue = function (item, val) {
    _updateCue(item, val)
    if (item == 'rate') applyRate()
  }

  return {
    audio,
    play,
    toggle,
    playNext,
    playPrevious,
    get row() {
      return row
    },
    get sound() {
      return sound
    }
  }
})()
