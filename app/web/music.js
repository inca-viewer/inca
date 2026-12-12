// Music view: a track list that plays inline, and a sound processor (Web Audio) in a ribbon above the icons.
// Loaded on music pages (render.js isMusicPage: a folder in <inca>\music\, not a search), in list and thumbs.
// List (body.music-page): the track rows play through a dedicated <audio>. Thumbs (body.music-thumbs): the
// same ribbon and FX chain attach to java.js's myPlayer. Thumb hover previews stay muted and are not hooked.
// java.js still runs the ribbons, the panel, lazy loading, the right-click menu and the view cycle.
// Left clicks on a list row stop here. Middle click is left to java.js so it can cycle list/thumbs/sheets.

const music = (() => {
  const isList = document.body.classList.contains('music-page')
  const audio = new Audio()
  audio.preload = 'auto'
  let row = null // the playing (or paused) row (list view)
  let ctx = null // AudioContext, made on the first play or ribbon use (needs a user click)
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
  // current time of the playing row, in the duration's format (render.js timeFmt)
  const posFmt = (t, d) => {
    t = Math.max(0, Math.floor(t || 0))
    const pad = n => String(n).padStart(2, '0'),
      m = Math.floor(t / 60)
    if (d >= 3600) return Math.floor(m / 60) + ':' + pad(m % 60) + ':' + pad(t % 60)
    return (d >= 600 ? pad(m) : m) + ':' + pad(t % 60)
  }

  function applyRate() {
    // Keith's default speed (settings.defRate, per folder, 0.2–5, usually 1), already loaded into defRate by globals()
    const r = Number(defRate)
    audio.playbackRate = Number.isFinite(r) && r >= 0.2 && r <= 5 ? r : 1
  }

  let metaListen = null // loadedmetadata handler for the src play() last set
  let playedAt = 0 // when play() last started a track (a double click's second press must not seek it)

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
    // music always plays from 0: playlist start-times, fav, cues and the thumb preview are ignored
    if (metaListen) audio.removeEventListener('loadedmetadata', metaListen)
    audio.src = r.dataset.src
    const wantSrc = audio.src
    applyRate()
    const onMeta = () => {
      if (audio.src != wantSrc) return // a later play() has already set a new src
      audio.currentTime = 0 // so a previous track's time does not carry over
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
    r.querySelector('.mr-pos').textContent = ''
  }

  function toggle() {
    if (!isList) {
      // thumbs: pause / resume java.js's player; leave Play() itself to java.js
      if (typeof playing === 'undefined' || !playing) return
      if (myPlayer.paused) {
        userPlay = syncPlay = 1
        myPlayer.play().catch(() => {})
      } else {
        userPlay = syncPlay = 0
        myPlayer.pause()
      }
      return
    }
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
    animate()
  })
  audio.addEventListener('timeupdate', () => {
    // hidden tab: requestAnimationFrame stops, so the row's cues are checked here
    if (document.hidden && row && !audio.paused) rowCues()
  })
  audio.addEventListener('pause', () => {
    row?.classList.add('paused')
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused'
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

  // ---------- cues (list view): the row's hidden cues%j%, same lines as java.js myCues ----------
  // time|goto|target, time|next, time|rate|x, time|pause|seconds. A cue fires when playback crosses its time, or is inside its +/-0.1s window;
  // it fires once until playback leaves that window.

  let cueRow = null,
    cueDone = new Set(),
    cuePrev = 0
  function rowCues() {
    if (cueRow != row) {
      cueRow = row
      cueDone = new Set()
      cuePrev = 0
    }
    const c = row.querySelector('[id^=cues]')
    const time = audio.currentTime,
      prev = cuePrev
    cuePrev = time
    if (!c || !c.textContent.trim()) return
    c.textContent.split(/[\r\n]/).forEach((line, k) => {
      const el = line.split('|')
      if (!el[1]) return
      const t = +el[0]
      const crossed = prev < t && t <= time // a slow frame or high speed can jump over the window
      if (!crossed && !(t > time - 0.1 && t < time + 0.1)) return cueDone.delete(k)
      if (cueDone.has(k)) return
      cueDone.add(k)
      if (el[1] == 'goto') cuePrev = audio.currentTime = 1 * el[2] // the jump itself is not a crossing
      else if (el[1] == 'next') playNext()
      else if (el[1] == 'rate') audio.playbackRate = 1 * el[2] || audio.playbackRate
      else if (el[1] == 'pause') {
        audio.pause()
        if (el[2]) setTimeout(() => audio.play().catch(() => {}), 1000 * el[2])
      }
    })
  }

  function animate() {
    cancelAnimationFrame(raf)
    const data = new Uint8Array(fx ? fx.analyser.frequencyBinCount : 0)
    const frame = () => {
      if (!row) return
      if (!audio.paused) rowCues()
      if (audio.duration) row.style.setProperty('--pos', audio.currentTime / audio.duration)
      row.querySelector('.mr-pos').textContent = posFmt(audio.currentTime, audio.duration)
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

  // ---------- clicks and keys (list view only; thumbs keeps java.js's player) ----------

  if (isList)
    myView.addEventListener('mousedown', e => {
      const r = e.target.closest('.music-row')
      if (!r || e.button != 0) return // right click: java.js context menu; middle click: java.js cycles list/thumbs/sheets
      e.stopPropagation() // java.js never sees a left click on a row
      e.preventDefault()
      if (e.target.closest('.mr-cue')) return inca('Notepad', 'myCue', +r.id.slice(5)) // cue entry: open the track's cue file
      if (r != row) return play(r) // a new row always starts at 0
      // the second press of a double click (or a press right after the track started) is not a seek
      if (e.detail > 1 || Date.now() - playedAt < 500) return
      if (audio.paused) return toggle() // a click on the paused current row: pause / resume
      if (e.target.closest('.mr-eq')) return cycleViz(r) // the animation: next visual style
      const box = r.getBoundingClientRect() // only the already-playing row seeks
      if (audio.duration) audio.currentTime = ((e.clientX - box.left) / box.width) * audio.duration
      animate()
    })
  myView.addEventListener(
    'mouseup',
    e => isList && e.target.closest('.music-row') && e.button == 0 && e.stopPropagation()
  )

  // click on the page background (not a row, not the ribbons/menus) toggles play/pause
  document.addEventListener(
    'mousedown',
    e => {
      if (!isList || e.button != 0) return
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
  })

  // the plain wheel over the zoom icon zooms thumbs, and there are none here
  if (isList)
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
      if (!isList) return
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
  if (isList && 'mediaSession' in navigator) {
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

  const EQ_HZ = [100, 220, 500, 1100, 2400, 5400, 12000] // log-even 100 Hz–12 kHz; Bass stays a low shelf at 100 Hz
  const EQ_LAB = ['100', '220', '500', '1.1k', '2.4k', '5.4k', '12k']
  const SLIDERS = ['clarity', 'sparkle', 'boost', 'loudness']
  const LABELS = {
    clarity: 'Clarity',
    sparkle: 'Sparkle',
    boost: 'Dynamic',
    loudness: 'Loudness'
  }
  const flat = () => EQ_HZ.map(() => 0)
  const DEFAULTS = { clarity: 40, sparkle: 30, boost: 40, loudness: 0, eq: flat() }
  const NULLS = { on: true, clarity: 0, sparkle: 0, boost: 0, loudness: 0, eq: flat() }
  const snap = () => {
    const o = { on: !!sound.on }
    for (const k of SLIDERS) o[k] = +sound[k] || 0
    o.eq = sound.eq.slice()
    return o
  }
  // an old saved Custom may lack a slider added later or hold dropped ones (bass, width, ambience): keep only the current keys
  const clean = c => {
    const o = { on: c.on !== false }
    for (const k of SLIDERS) o[k] = +c[k] || 0
    o.eq = Array.isArray(c.eq) && c.eq.length == EQ_HZ.length ? c.eq.slice() : flat()
    return o
  }

  let sound = { on: true, ...structuredClone(DEFAULTS) }
  try {
    const saved = JSON.parse(localStorage.getItem('incaSound') || 'null')
    if (saved) {
      const { eq, custom, preset, volume, eqOpen, ...rest } = saved
      Object.assign(sound, rest)
      if (Array.isArray(eq) && eq.length == EQ_HZ.length) sound.eq = eq
      if (custom && typeof custom == 'object') sound.custom = clean(custom)
    }
  } catch (e) {}
  delete sound.volume // Volume left the ribbon; don't keep a saved level stuck below 1
  delete sound.bass // Bass became Loudness
  delete sound.ambience // Ambience left the ribbon
  delete sound.width // Width left the ribbon
  delete sound.preset
  delete sound.eqOpen
  const save = () => localStorage.setItem('incaSound', JSON.stringify(sound))

  function setupAudio() {
    if (ctx) return
    ctx = new AudioContext()
    const g = (v = 1) => new GainNode(ctx, { gain: v })
    const filter = (type, frequency, Q = 1) => new BiquadFilterNode(ctx, { type, frequency, Q, gain: 0 })
    fx = { analyser: new AnalyserNode(ctx, { fftSize: 1024 }) }
    fx.analyser.smoothingTimeConstant = 0.7

    fx.trim = g(0.8) // input trim: headroom for the boosts below
    fx.clarity = filter('peaking', 3500, 0.9)
    // sparkle: the highs above 5 kHz through a soft clipper add a little new harmonic sheen, mixed back in
    fx.sparkleHp = filter('highpass', 5000, 0.7)
    fx.shaper = new WaveShaperNode(ctx, { curve: softClip(4), oversample: '2x' })
    fx.sparkle = g(0)
    fx.sum1 = g()
    fx.bass = filter('lowshelf', 100) // loudness: low shelf
    fx.loudHi = filter('highshelf', 10000) // loudness: high shelf
    fx.eq = EQ_HZ.map(f => filter('peaking', f, 1.2)) // ~1.15 octave spacing
    // width: mid/side. A forced-stereo gain first, so mono files come out on both sides at full level
    fx.stereo = new GainNode(ctx, { channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' })
    fx.split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 })
    fx.mid = g(0.5)
    fx.sideL = g(0.5)
    fx.sideR = g(-0.5)
    fx.side = g(1)
    fx.sideInv = g(-1)
    fx.merge = new ChannelMergerNode(ctx, { numberOfInputs: 2 })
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
    chain(fx.sum1, fx.bass, fx.loudHi, ...fx.eq, fx.stereo, fx.split)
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

  // attach once per media element (createMediaElementSource can only be called once)
  function mediaEl() {
    return isList ? audio : typeof myPlayer !== 'undefined' ? myPlayer : null
  }
  function attachMedia() {
    const el = mediaEl()
    if (!ctx || !el) return
    if (el.mediaElementSource) {
      fx.src = el.mediaElementSource
      return
    }
    try {
      el.mediaElementSource = ctx.createMediaElementSource(el)
      el.context = ctx // so pitch.js setupContext reuses this context and source
      fx.src = el.mediaElementSource
    } catch (err) {
      if (el.mediaElementSource) fx.src = el.mediaElementSource
    }
  }

  // true bypass: the file goes straight to the output (A/B compare with the On button)
  function route() {
    if (!fx) return
    attachMedia()
    if (!fx.src) return
    try {
      fx.src.disconnect()
    } catch (e) {}
    const el = mediaEl()
    if (el && el.jungle) {
      try {
        el.jungle.output.disconnect()
      } catch (e) {}
      fx.src.connect(el.jungle.input)
      el.jungle.output.connect(sound.on ? fx.trim : fx.analyser)
    } else fx.src.connect(sound.on ? fx.trim : fx.analyser)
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
    const l = v('loudness') // classic hi-fi loudness: bass and treble shelves
    set(fx.bass.gain, l * 10) // dB
    set(fx.loudHi.gain, l * 6) // dB
    fx.eq.forEach((f, i) => set(f.gain, +sound.eq[i] || 0))
    const b = v('boost')
    set(fx.comp.threshold, -b * 34)
    set(fx.comp.ratio, 1 + b * 5)
    set(fx.makeup.gain, Math.pow(10, (b * 9) / 20))
  }

  // ---------- the sound ribbon (under the sort ribbon, same 9px gap) ----------

  const panel = document.createElement('div')
  panel.id = 'soundPanel'
  panel.className = 'ribbon'
  panel.innerHTML =
    "<a id='spOn'></a>" +
    "<a id='spCustom' title='long click to set'>Custom</a>" +
    "<a id='spDefault'>Default</a>" +
    SLIDERS.map(k => '<a class="sp-word" data-k="' + k + '">' + LABELS[k] + '</a>').join('') +
    EQ_HZ.map((f, i) => '<a class="sp-word sp-eqw" data-eq="' + i + '">' + EQ_LAB[i] + '</a>').join('')
  myPanel.append(panel) // last child of myPanel, position:absolute under #myRibbon2 (not in the flex flow)
  padTop() // top menu: the thumbs start below it

  function paint() {
    panel.classList.toggle('off', !sound.on)
    spOn.textContent = sound.on ? 'On' : 'Off'
    spCustom.classList.toggle('on', !!sound.custom)
    panel.querySelectorAll('.sp-word[data-k]').forEach(el => {
      const n = Math.max(0, Math.min(100, +sound[el.dataset.k] || 0))
      el.style.setProperty('--lvl', n)
    })
    panel.querySelectorAll('.sp-word[data-eq]').forEach(el => {
      const x = Math.max(-12, Math.min(12, +sound.eq[el.dataset.eq] || 0))
      const amt = (Math.abs(x) / 12) * 100
      el.style.setProperty('--cut', x < 0 ? amt : 0)
      el.style.setProperty('--boost', x > 0 ? amt : 0)
    })
  }

  let customHold = 0,
    customTimer = 0
  const endCustom = e => {
    clearTimeout(customTimer)
    document.removeEventListener('mouseup', endCustom, true)
    if (e && !customHold && sound.custom && e.target.closest?.('#spCustom')) {
      const keep = sound.custom
      Object.assign(sound, clean(keep))
      sound.custom = keep
      setupAudio()
      if (ctx.state === 'suspended') ctx.resume()
      route()
      apply()
      paint()
      save()
    }
    customHold = 0
  }
  panel.addEventListener('mousedown', e => {
    e.stopPropagation() // java.js: no long-click, no gestures in here
    const a = e.target.closest('#spCustom')
    if (!a || e.button > 1) return // left or middle, same as Inca (right click is unused here)
    e.preventDefault()
    customHold = 0
    clearTimeout(customTimer)
    document.removeEventListener('mouseup', endCustom, true)
    customTimer = setTimeout(() => {
      customHold = 1
      sound.custom = snap()
      save()
      paint()
      a.classList.remove('flash')
      void a.offsetWidth
      a.classList.add('flash')
      a.addEventListener('animationend', () => a.classList.remove('flash'), { once: true })
    }, 280) // Inca long-click delay
    document.addEventListener('mouseup', endCustom, true)
  })
  panel.addEventListener('mouseup', e => e.stopPropagation())
  panel.addEventListener('click', e => {
    const a = e.target.closest('a')
    if (!a || a.classList.contains('sp-word') || a.id == 'spCustom') return
    if (a.id == 'spOn') {
      sound.on = !sound.on
      setupAudio()
      if (ctx.state === 'suspended') ctx.resume()
      route()
    } else if (a.id == 'spDefault') {
      const keep = sound.custom
      Object.assign(sound, { ...NULLS, eq: flat() })
      sound.custom = keep // Default does not overwrite the Custom snapshot
      setupAudio()
      if (ctx.state === 'suspended') ctx.resume()
      route()
    } else return
    apply()
    paint()
    save()
  })
  panel.addEventListener(
    'wheel',
    e => {
      const word = e.target.closest('.sp-word')
      if (!word) return
      e.preventDefault()
      e.stopPropagation()
      setupAudio()
      if (ctx.state === 'suspended') ctx.resume()
      // same accumulation as java.js wheelEvent: count delta, then one step once it passes delay
      wheel += Math.ceil(Math.abs(e.deltaY))
      if (wheel < delay) return
      const up = wheelDir * e.deltaY > 0
      if (word.dataset.eq != null) {
        const i = +word.dataset.eq
        sound.eq[i] = Math.max(-12, Math.min(12, Math.round((+sound.eq[i] || 0) + (up ? 1 : -1))))
      } else {
        const k = word.dataset.k
        sound[k] = Math.max(0, Math.min(100, (+sound[k] || 0) + (up ? 5 : -5)))
      }
      apply()
      paint()
      save()
      wheel = 0
      delay = 90
    },
    { passive: false }
  )
  panel.addEventListener('click', e => {
    const word = e.target.closest('.sp-word')
    if (!word) return
    setupAudio()
    if (ctx.state === 'suspended') ctx.resume()
    if (word.dataset.eq != null) sound.eq[+word.dataset.eq] = 0
    else sound[word.dataset.k] = 0
    apply()
    paint()
    save()
  })
  panel.addEventListener('dblclick', e => {
    const word = e.target.closest('.sp-word')
    if (!word) return
    setupAudio()
    if (ctx.state === 'suspended') ctx.resume()
    if (word.dataset.eq != null) sound.eq[+word.dataset.eq] = 0
    else sound[word.dataset.k] = 0
    apply()
    paint()
    save()
  })
  paint()

  // thumbs: shape myPlayer; reuse our source if pitch.js later calls setupContext
  if (!isList) {
    if (typeof setupContext === 'function') {
      const _setupContext = setupContext
      setupContext = function (input) {
        if (input !== myPlayer) return _setupContext(input)
        setupAudio()
        if (ctx.state === 'suspended') ctx.resume()
        if (!input.jungle && typeof Jungle === 'function') input.jungle = new Jungle(ctx)
        if (input.jungle && typeof semiToneTranspose === 'function')
          input.jungle.setPitchOffset(semiToneTranspose(pitch))
        route()
        apply(true)
      }
    }
    myPlayer.addEventListener('play', () => {
      setupAudio()
      if (ctx.state === 'suspended') ctx.resume()
      route()
      apply()
    })
  }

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
