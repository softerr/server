import { initialMix } from './stem-mix.js'
import { mediaImageUrl, mediaThumbnailUrl } from '@softerr/shared/media-client.js'
import { createAudioEffects } from './audio-effects.js'
import { StemTransport } from './stem-transport.js'

const modes = ['Shuffle', 'Loop', 'Order', 'Single', 'Repeat']
const icon = (paths, viewBox = '0 0 24 24', strokeWidth = 1.8) => `<svg viewBox="${viewBox}" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
const modeIcons = {
  Shuffle: icon('<path d="M48 80h48l64 96h48m-24-24 24 24-24 24M48 176h48l64-96h48m-24-24 24 24-24 24"/>', '0 0 256 256', 16),
  Loop: icon('<path d="M64 104V80h128m-24-24 24 24-24 24m24 48v24H64m24 24-24-24 24-24"/>', '0 0 256 256', 16),
  Order: icon('<path d="M128 48v160m0 0-48-48m48 48 48-48"/>', '0 0 256 256', 16),
  Single: icon('<path d="m64 48 128 80-128 80Z"/>', '0 0 256 256', 16),
  Repeat: icon('<path d="M160 80a64 64 0 1 1-32-16l-24-24m24 24-24 24"/>', '0 0 256 256', 16),
}
const previousIcon = icon('<path d="M5 5v14M19 5l-10 7 10 7V5Z"/>')
const nextIcon = icon('<path d="M19 5v14M5 5l10 7-10 7V5Z"/>')
export const playIcon = icon('<path d="m8 5 11 7-11 7V5Z"/>')
const pauseIcon = icon('<path d="M8 5v14M16 5v14"/>')
const stopIcon = icon('<rect x="6" y="6" width="12" height="12" rx="1"/>')
const noteIcon = icon('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>')
const timerIcon = icon('<circle cx="12" cy="13" r="8"/><path d="M12 9v5l3 2M9 2h6"/>')

export function createPlayer(requestJson) {
  const root = document.createElement('aside')
  root.className = 'musico-player-bar'
  root.hidden = true
  root.innerHTML = `
    <div class="musico-player-inner">
      <div class="musico-player-track">
        <div class="musico-player-art"><img data-art alt="" hidden><span data-art-placeholder>${noteIcon}</span></div>
        <div class="musico-player-name"><a data-title href="#songs">Nothing playing</a><span data-artist></span></div>
      </div>
      <div class="musico-player-controls">
        <button type="button" data-previous aria-label="Previous song" title="Previous song">${previousIcon}</button>
        <button type="button" data-toggle class="musico-player-toggle" aria-label="Play" title="Play">${playIcon}</button>
        <button type="button" data-next aria-label="Next song" title="Next song">${nextIcon}</button>
        <button type="button" data-stop aria-label="Stop and close player" title="Stop and close player">${stopIcon}</button>
      </div>
      <div class="musico-player-options">
        <button type="button" class="musico-mode-button" data-mode aria-label="Playback mode: Order"><span data-mode-icon>${modeIcons.Order}</span><span data-mode-name>Order</span></button>
        <label class="musico-effect-label musico-bass-option"><span>Bass</span><input data-bass type="range" min="-60" max="12" step="1" value="0"><output data-bass-value>0 dB</output></label>
        <label class="musico-effect-label musico-vocals-option"><span>Vocals</span><input data-vocals type="range" min="-60" max="12" step="1" value="0"><output data-vocals-value>0 dB</output></label>
        <a data-mixer-link hidden>Instrument mixer</a>
        <label class="musico-timer-label">${timerIcon}<span>Stop in</span><input data-timer type="number" min="0" max="1440" step="1" value="0" aria-label="Sleep timer in minutes"><span>min</span></label>
      </div>
      <div class="musico-player-progress"><span data-current>0:00</span><input type="range" data-seek aria-label="Playback position" min="0" max="1000" value="0"><span data-duration>0:00</span></div>
    </div>
    <audio preload="metadata"></audio>
  `
  document.body.append(root)
  const nativeAudio = root.querySelector('audio')
  let audio = nativeAudio
  const mode = root.querySelector('[data-mode]')
  const toggle = root.querySelector('[data-toggle]')
  const seek = root.querySelector('[data-seek]')
  const bass = root.querySelector('[data-bass]')
  const bassValue = root.querySelector('[data-bass-value]')
  const vocals = root.querySelector('[data-vocals]')
  const vocalsValue = root.querySelector('[data-vocals-value]')
  const timer = root.querySelector('[data-timer]')
  const art = root.querySelector('[data-art]')
  const artPlaceholder = root.querySelector('[data-art-placeholder]')
  let playMode
  try { playMode = localStorage.getItem('musico-play-mode') } catch { /* Storage may be unavailable. */ }
  if (!modes.includes(playMode)) playMode = 'Order'
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  function savedLevel(name) {
    try {
      const value = Number(localStorage.getItem(`musico-${name}-db`))
      if (Number.isInteger(value) && value >= -60 && value <= 12) return value
    } catch { /* Use the default when storage is unavailable. */ }
    return 0
  }
  let bassDb = savedLevel('bass')
  let vocalsDb = savedLevel('vocals')
  let instrumentPreview = { drums: savedLevel('drums'), other: savedLevel('other') }
  let audioEffects = null
  const effectsListeners = new Set()
  const vocalStems = new Map()
  bass.disabled = vocals.disabled = !AudioContextClass

  function updateEffect(input, output, decibels) {
    const value = decibels <= -60 ? 'Mute' : `${decibels > 0 ? '+' : ''}${decibels} dB`
    input.value = String(decibels)
    output.textContent = input.disabled ? 'Unavailable' : value
    input.setAttribute('aria-valuetext', input.disabled ? 'Control unavailable' : value)
  }

  function updateEffects() {
    updateEffect(bass, bassValue, bassDb)
    updateEffect(vocals, vocalsValue, vocalsDb)
  }

  function notifyEffects() { for (const listener of effectsListeners) listener() }

  function activateEffects() {
    if (audio !== nativeAudio) {
      const prepared = vocalStems.get(`${queue[index].id}:${queue[index].content_sha256}`)
      if (prepared?.mix) {
        audio.setMix(prepared.mix)
        return
      }
      audio.setInstrumentPreview(instrumentPreview)
      audio.setBassDecibels(bassDb)
      audio.setVocalsDecibels(vocalsDb)
      return
    }
    if (bass.disabled || (!audioEffects && bassDb === 0 && vocalsDb === 0 && !instrumentPreview.drums && !instrumentPreview.other)) return
    if (!audioEffects) {
      try { audioEffects = createAudioEffects(nativeAudio, AudioContextClass) } catch {
        bass.disabled = vocals.disabled = true
        updateEffects()
        notifyEffects()
        return
      }
    }
    audioEffects.setInstrumentPreview(instrumentPreview)
    audioEffects.setBassDecibels(bassDb)
    audioEffects.setVocalsDecibels(vocalsDb)
    audioEffects.resume()
  }

  function playAudio() {
    activateEffects()
    audio.play().catch(() => {})
  }

  function setBassDecibels(value) {
    if (bass.disabled || !Number.isInteger(value) || value < -60 || value > 12) return
    bassDb = value
    updateEffects()
    if (audio.hasAttribute('src')) activateEffects()
    try { localStorage.setItem('musico-bass-db', String(bassDb)) } catch { /* Keep it for this page. */ }
    notifyEffects()
  }

  function setVocalsDecibels(value) {
    if (vocals.disabled || !Number.isInteger(value) || value < -60 || value > 12) return
    vocalsDb = value
    updateEffects()
    if (audio.hasAttribute('src')) activateEffects()
    try { localStorage.setItem('musico-vocals-db', String(vocalsDb)) } catch { /* Keep it for this page. */ }
    notifyEffects()
  }

  updateEffects()
  let queue = []
  let index = -1
  let startedId = null
  let lastTick = 0
  let pendingMs = 0
  let timerHandle = null
  const pendingEvents = new Map()

  function sendEvent(event) {
    if (event.inFlight) return
    event.inFlight = true
    requestJson('POST', `/api/musico/tracks/${event.trackId}/listen`, event.body,
      { 'Idempotency-Key': event.key }).then(([response]) => {
      if (response.ok || (response.status < 500 && response.status !== 429)) {
        pendingEvents.delete(event.key)
        return
      }
      retryEvent(event)
    }).catch(() => retryEvent(event)).finally(() => { event.inFlight = false })
  }

  function retryEvent(event) {
    event.delay = Math.min(event.delay * 2, 30000)
    window.setTimeout(() => {
      if (pendingEvents.has(event.key)) sendEvent(event)
    }, event.delay)
  }

  function recordEvent(trackId, body) {
    const event = { trackId, body, key: crypto.randomUUID(), delay: 1000, inFlight: false }
    pendingEvents.set(event.key, event)
    sendEvent(event)
  }

  function sendPendingOnExit() {
    for (const event of pendingEvents.values()) {
      fetch(`/api/musico/tracks/${event.trackId}/listen`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': event.key },
        body: JSON.stringify(event.body), keepalive: true,
      }).catch(() => {})
    }
  }

  function clock(seconds) {
    if (!Number.isFinite(seconds)) return '0:00'
    const value = Math.floor(seconds)
    return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`
  }

  function flush() {
    if (index < 0 || pendingMs < 1) return
    const id = queue[index]?.id
    const milliseconds = Math.min(60000, pendingMs)
    pendingMs -= milliseconds
    if (id) recordEvent(id, { milliseconds })
  }

  function tick(force = false) {
    if ((!force && audio.paused) || index < 0) return
    const now = Date.now()
    if (lastTick) pendingMs += Math.min(now - lastTick, 15000)
    lastTick = now
    if (pendingMs >= 10000) flush()
  }

  function update() {
    const track = queue[index]
    root.hidden = !track
    if (!track) return
    root.querySelector('[data-title]').textContent = track.title
    root.querySelector('[data-title]').href = `#details?id=${track.id}&from=songs`
    root.querySelector('[data-artist]').textContent = track.artist || track.album || ''
    const prepared = vocalStems.get(`${track.id}:${track.content_sha256}`)
    const mixerLink = root.querySelector('[data-mixer-link]')
    mixerLink.hidden = !prepared?.mix
    mixerLink.href = root.querySelector('[data-title]').href
    bass.closest('label').hidden = vocals.closest('label').hidden = !!prepared?.mix
    const vocalHint = prepared ? 'Adjusts the separated voice'
      : 'For stronger removal, choose Vocal isolation in song details'
    vocals.title = vocalHint
    vocals.setAttribute('aria-description', vocalHint)
    const action = audio.paused ? 'Play' : 'Pause'
    if (toggle.title !== action) {
      toggle.innerHTML = audio.paused ? playIcon : pauseIcon
      toggle.setAttribute('aria-label', action)
      toggle.title = action
    }
    const artId = track.art_image_id ? String(track.art_image_id) : ''
    if (art.dataset.imageId !== artId) {
      art.dataset.imageId = artId
      art.hidden = !artId
      artPlaceholder.hidden = !!artId
      if (artId) art.src = mediaThumbnailUrl(artId)
      else art.removeAttribute('src')
    }
    root.querySelector('[data-current]').textContent = clock(audio.currentTime)
    root.querySelector('[data-duration]').textContent = clock(audio.duration)
    seek.value = Number.isFinite(audio.duration) && audio.duration > 0
      ? String(Math.round(audio.currentTime / audio.duration * 1000)) : '0'
    seek.style.setProperty('--seek-progress', `${Number(seek.value) / 10}%`)
  }

  function select(tracks, selectedIndex) {
    if (!tracks[selectedIndex]) return
    tick(true)
    flush()
    queue = [...tracks]
    index = selectedIndex
    startedId = null
    pendingMs = 0
    lastTick = 0
    if (audio !== nativeAudio) audio.dispose()
    else nativeAudio.pause()
    const stem = vocalStems.get(`${queue[index].id}:${queue[index].content_sha256}`)
    if (stem && AudioContextClass) {
      nativeAudio.removeAttribute('src')
      nativeAudio.load()
      audio = new StemTransport(stem.original, stem.vocals, AudioContextClass, stem.stems)
      bindAudioEvents(audio)
    } else {
      audio = nativeAudio
      nativeAudio.src = `/api/musico/tracks/${queue[index].id}/file`
    }
    if ('mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: queue[index].title, artist: queue[index].artist, album: queue[index].album,
        artwork: queue[index].art_image_id ? [{ src: mediaImageUrl(queue[index].art_image_id), sizes: '512x512' }] : [],
      })
    }
    update()
    playAudio()
  }

  function step(direction) {
    if (!queue.length || index < 0) return
    let next
    if (playMode === 'Shuffle') {
      next = queue.length === 1 ? 0 : (index + 1 + Math.floor(Math.random() * (queue.length - 1))) % queue.length
    } else if (playMode === 'Repeat') next = index
    else if (playMode === 'Single' && direction > 0) { audio.pause(); audio.currentTime = 0; update(); return }
    else next = index + direction
    if (next < 0 || next >= queue.length) {
      if (playMode !== 'Loop') { audio.pause(); update(); return }
      next = (next + queue.length) % queue.length
    }
    select(queue, next)
  }

  function stop() {
    tick(true)
    flush()
    if (audio !== nativeAudio) {
      audio.dispose()
      audio = nativeAudio
    }
    nativeAudio.pause()
    nativeAudio.removeAttribute('src')
    nativeAudio.load()
    queue = []
    index = -1
    startedId = null
    pendingMs = 0
    lastTick = 0
    window.clearTimeout(timerHandle)
    timerHandle = null
    timer.value = '0'
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = null
    update()
  }

  function bindAudioEvents(target) {
    target.addEventListener('playing', () => {
      if (target !== audio) return
      if (queue[index] && startedId !== queue[index].id) {
        startedId = queue[index].id
        recordEvent(startedId, { started: true })
      }
      lastTick = Date.now()
      update()
    })
    target.addEventListener('pause', () => {
      if (target !== audio) return
      tick(true); flush(); lastTick = 0; update()
    })
    target.addEventListener('timeupdate', () => { if (target === audio) update() })
    target.addEventListener('loadedmetadata', () => { if (target === audio) update() })
    target.addEventListener('ended', () => {
      if (target !== audio) return
      tick(true); flush(); lastTick = 0
      if (playMode === 'Single') { update(); return }
      step(1)
    })
  }
  bindAudioEvents(nativeAudio)
  root.querySelector('[data-previous]').addEventListener('click', () => step(-1))
  root.querySelector('[data-next]').addEventListener('click', () => step(1))
  root.querySelector('[data-stop]').addEventListener('click', stop)
  toggle.addEventListener('click', () => { if (audio.paused) playAudio(); else audio.pause() })
  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', playAudio)
    navigator.mediaSession.setActionHandler('pause', () => audio.pause())
    navigator.mediaSession.setActionHandler('previoustrack', () => step(-1))
    navigator.mediaSession.setActionHandler('nexttrack', () => step(1))
    navigator.mediaSession.setActionHandler('seekto', ({ seekTime }) => {
      if (Number.isFinite(seekTime)) audio.currentTime = seekTime
    })
  }
  seek.addEventListener('input', () => {
    if (Number.isFinite(audio.duration)) audio.currentTime = Number(seek.value) / 1000 * audio.duration
  })
  function updateMode() {
    mode.querySelector('[data-mode-icon]').innerHTML = modeIcons[playMode]
    mode.querySelector('[data-mode-name]').textContent = playMode
    const next = modes[(modes.indexOf(playMode) + 1) % modes.length]
    mode.setAttribute('aria-label', `Playback mode: ${playMode}. Click for ${next}`)
    mode.title = `Playback mode: ${playMode}. Click for ${next}`
  }
  updateMode()
  bass.addEventListener('input', () => setBassDecibels(Number(bass.value)))
  vocals.addEventListener('input', () => setVocalsDecibels(Number(vocals.value)))
  mode.addEventListener('click', () => {
    playMode = modes[(modes.indexOf(playMode) + 1) % modes.length]
    updateMode()
    try { localStorage.setItem('musico-play-mode', playMode) } catch { /* Keep it for this page. */ }
  })
  art.addEventListener('error', () => { art.hidden = true; artPlaceholder.hidden = false })
  timer.addEventListener('change', () => {
    window.clearTimeout(timerHandle)
    const minutes = Number(timer.value)
    if (Number.isInteger(minutes) && minutes > 0 && minutes <= 1440) {
      timerHandle = window.setTimeout(() => { audio.pause(); timer.value = '0' }, minutes * 60000)
    } else timer.value = '0'
  })
  window.setInterval(tick, 5000)
  window.addEventListener('pagehide', () => { tick(true); flush(); sendPendingOnExit() })

  return {
    select,
    stop,
    getVocalStem(track) { return vocalStems.get(`${track.id}:${track.content_sha256}`) ?? null },
    setStemMix(track, mix) {
      const key = `${track.id}:${track.content_sha256}`
      const prepared = vocalStems.get(key)
      if (!prepared?.stems) return
      prepared.mix = mix
      if (audio !== nativeAudio && queue[index]?.id === track.id && queue[index]?.content_sha256 === track.content_sha256) {
        audio.setMix(mix)
      }
      notifyEffects()
    },
    registerVocalStem(track, original, vocals, stems = null) {
      const key = `${track.id}:${track.content_sha256}`
      const mix = stems ? vocalStems.get(key)?.mix || initialMix({ bass: bassDb, vocals: vocalsDb, ...instrumentPreview }) : null
      vocalStems.set(key, { original, vocals, stems, mix })
      if (queue[index]?.id === track.id && queue[index]?.content_sha256 === track.content_sha256) {
        const position = audio.currentTime
        const playing = !audio.paused
        tick(true); flush(); lastTick = 0
        if (audio !== nativeAudio) audio.dispose()
        else nativeAudio.pause()
        nativeAudio.removeAttribute('src')
        nativeAudio.load()
        audio = new StemTransport(original, vocals, AudioContextClass, stems)
        bindAudioEvents(audio)
        audio.currentTime = position
        update()
        if (playing) playAudio()
      }
      notifyEffects()
    },
    clearVocalStems() { vocalStems.clear() },
    getInstrumentPreview() { return instrumentPreview },
    setInstrumentPreview(name, db) {
      if (bass.disabled || !['drums', 'other'].includes(name) || !Number.isInteger(db) || db < -60 || db > 12) return
      instrumentPreview = { ...instrumentPreview, [name]: db }
      if (audio.hasAttribute('src')) activateEffects()
      try { localStorage.setItem(`musico-${name}-db`, String(db)) } catch { /* Keep it for this page. */ }
      notifyEffects()
    },
    getBassDecibels() { return bass.disabled ? 0 : bassDb },
    bassAvailable() { return !bass.disabled },
    setBassDecibels,
    getVocalsDecibels() { return vocals.disabled ? 0 : vocalsDb },
    vocalsAvailable() { return !vocals.disabled },
    setVocalsDecibels,
    subscribeEffects(listener) { effectsListeners.add(listener); return () => effectsListeners.delete(listener) },
    remove(id) { if (queue[index]?.id === id) { stop() } else queue = queue.filter((track) => track.id !== id) },
    updateTrack(track) { queue = queue.map((item) => item.id === track.id ? track : item); update() },
  }
}
