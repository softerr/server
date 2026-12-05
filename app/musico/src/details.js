import { stemLabels } from './stem-mix.js'
import { createSpectrogramRender, drawWaveforms } from './audio-analysis.js'
import { analyzeTrackAudio } from './audio-analysis-job.js'
import { mountSongEditor } from './song-editor.js'
import { editIcon } from '@softerr/shared/icons.js'
import { createPageNotice } from '@softerr/shared/page-notice.js'
import { bindPointerDrag } from '@softerr/shared/pointer-drag.js'
import { versionHeader } from './api.js'
import { mediaThumbnailUrl } from '@softerr/shared/media-client.js'
import { playIcon } from './player.js'
import { musicPlayer } from './view-ui.js'

let gpuUnavailableForPage = false
const vocalIsolationTimes = new Map()

const downloadIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3"/></svg>'
const copyIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>'

function duration(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function isolationDuration(milliseconds) {
  const seconds = Math.round(milliseconds / 1000)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds % 3600 / 60)
  const remaining = seconds % 60
  return [hours && `${hours} hr`, (hours || minutes) && `${minutes} min`, `${remaining} sec`]
    .filter(Boolean).join(' ')
}

function timePosition(seconds) {
  const tenths = Math.round(seconds * 10)
  return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`
}

function analysisFields(analysis) {
  if (!analysis) return []
  return [
    ['Duration', analysis.duration_ms === null ? null : duration(analysis.duration_ms)],
    ['Bit rate', analysis.bit_rate === null ? null : `${Math.round(analysis.bit_rate / 1000)} kbps`],
    ['Sample rate', analysis.sample_rate_hz === null ? null : `${(analysis.sample_rate_hz / 1000).toFixed(1)} kHz`],
    ['Bit depth', analysis.bit_depth === null ? null : `${analysis.bit_depth} bit`],
    ['Channels', analysis.channels],
    ['Codec', analysis.codec],
    ['Estimated BPM', analysis.estimated_bpm ?? 'Unclear'],
    ['Estimated key', analysis.estimated_key ?? 'Unclear'],
    ['Peak level', analysis.peak_db === null ? null : `${analysis.peak_db.toFixed(1)} dBFS`],
    ['Average level', analysis.average_db === null ? null : `${analysis.average_db.toFixed(1)} dBFS`],
    ['Dynamic range', analysis.dynamic_range_db === null ? null : `${analysis.dynamic_range_db.toFixed(1)} dB`],
  ]
}

export function renderSongDetails(app, { requestJson, responseError, onTrackUpdated }) {
  const page = app.querySelector('#page')
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const trackId = Number(params.get('id'))
  const from = params.get('from') ?? ''
  const back = /^(songs|playlists)(\?.*)?$/.test(from) ? `#${from}` : '#songs'
  const backLabel = from.startsWith('playlists') ? 'Playlists' : 'Songs'
  const detail = document.createElement('main')
  detail.className = 'musico-page musico-details-page'
  detail.innerHTML = `
    <a data-back class="musico-back" href="#songs">← ${backLabel}</a>
    <h1 class="section-title">Song details</h1>
    <section data-content hidden>
    <div class="musico-details-heading">
      <img data-art alt="" hidden>
      <div class="musico-details-name"><strong data-title></strong><span data-artist></span></div>
      <div class="musico-details-actions">
        <button data-play type="button" class="musico-icon-action" aria-label="Play song" title="Play song">${playIcon}</button>
        <button data-edit type="button" class="musico-icon-action" aria-label="Edit song" title="Edit song">${editIcon}</button>
        <a data-download class="musico-icon-action" aria-label="Download audio" title="Download audio">${downloadIcon}</a>
        <button data-copy type="button" class="musico-icon-action" aria-label="Copy song name" title="Copy song name">${copyIcon}</button>
      </div>
    </div>
    <dl data-fields class="musico-details-fields"></dl>
    <section class="musico-control-panel" aria-labelledby="musico-analysis-title">
      <header class="musico-control-heading">
        <h2 id="musico-analysis-title">Audio analysis</h2>
        <button data-analyze type="button" class="auth-button auth-button-secondary">Analyze audio</button>
      </header>
      <div data-analysis-notice class="musico-control-notice"></div>
      <dl data-technical class="musico-analysis-fields" hidden></dl>
      <div class="musico-wave-plots">
        <figure><figcaption>Waveform</figcaption><canvas data-waveform width="640" height="120" aria-label="Audio waveform" hidden></canvas></figure>
        <figure><figcaption>Energy</figcaption><canvas data-beat-wave width="640" height="80" aria-label="Audio energy over time" hidden></canvas></figure>
      </div>
      <div data-spectrogram-layout class="musico-spectrogram-layout" hidden>
        <input data-max-frequency type="range" min="1000" max="22050" value="22050" step="any" aria-label="Maximum spectrogram frequency">
        <div data-frequency-axis class="musico-frequency-axis" aria-hidden="true"></div>
        <canvas data-spectrogram width="1200" height="400" aria-label="Audio frequency spectrogram" title="Scroll to zoom in time; drag to move in time and frequency when zoomed in"></canvas>
      </div>
      <div data-spectrogram-time-controls class="musico-spectrogram-time-controls" hidden>
        <div class="musico-spectrogram-time-control">
          <label for="musico-time-frame">Time frame</label>
          <input id="musico-time-frame" data-time-frame type="range" min="1" max="1" value="1" step="any">
          <output data-time-frame-value for="musico-time-frame"></output>
        </div>
        <div class="musico-spectrogram-time-control">
          <label for="musico-time-offset">Time offset</label>
          <input id="musico-time-offset" data-time-offset type="range" min="0" max="0" value="0" step="any">
          <output data-time-offset-value for="musico-time-offset"></output>
        </div>
      </div>
    </section>
    <section data-stem-mixer class="musico-control-panel" aria-labelledby="musico-mixer-title">
      <header class="musico-control-heading">
        <h2 id="musico-mixer-title">Instrument mixer <span class="musico-beta-tag">Beta</span></h2>
        <button data-separate-vocals type="button" class="auth-button auth-button-primary">Prepare mixer</button>
      </header>
      <div class="musico-stem-levels">
        ${['bass', 'vocals', 'drums', 'other'].map(name => `<div class="musico-stem-row" data-stem="${name}">
          <label for="musico-stem-${name}">${stemLabels[name]}</label>
          <input id="musico-stem-${name}" type="range" min="-60" max="12" step="1" value="0">
          <output for="musico-stem-${name}">0 dB</output>
          <button type="button" data-mute hidden aria-label="Mute ${stemLabels[name]}" aria-pressed="false">Mute</button>
          <button type="button" data-solo hidden aria-label="Solo ${stemLabels[name]}" aria-pressed="false">Solo</button>
        </div>`).join('')}
      </div>
      <p data-preview-hint class="musico-control-hint">Drums and Other instruments preview frequency bands. Prepare the mixer to isolate, mute, or solo individual stems.</p>
      <details class="musico-separation-settings">
        <summary>Separation settings <span data-settings-summary></span></summary>
        <div class="musico-settings-grid">
          <label class="musico-vocal-model" for="musico-output">Output
            <select id="musico-output" data-separation-output>
              <option value="mixer">Instrument mixer</option>
              <option value="vocals">Vocal isolation</option>
            </select>
          </label>
          <label class="musico-vocal-model" for="musico-vocal-model">Model
            <select id="musico-vocal-model" data-vocal-model>
              <option value="fast" disabled>Fast · Open-Unmix</option>
              <option value="quality" selected>Balanced · SCNet</option>
              <option value="studio">High quality · SCNet Large</option>
            </select>
          </label>
          <label class="musico-vocal-model" for="musico-vocal-execution">Run on
            <select id="musico-vocal-execution" data-vocal-execution>
              <option value="browser">Browser</option>
              <option value="server" selected>Server</option>
            </select>
          </label>
          <label class="musico-vocal-model" for="musico-vocal-device">Processor
            <select id="musico-vocal-device" data-vocal-device>
              <option value="auto">Automatic</option>
              <option value="cpu">CPU</option>
              <option value="gpu">GPU</option>
            </select>
          </label>
        </div>
        <p class="musico-control-hint">Browser processing keeps audio on this device. Server GPU processing requires CUDA.</p>
      </details>
      <div data-separation-notice class="musico-control-notice"></div>
      <p data-vocal-duration class="musico-vocal-duration" role="status" hidden></p>
    </section>
    </section>
  `
  page.replaceChildren(detail)
  const playback = musicPlayer(requestJson)
  const notice = createPageNotice(detail)
  const separationStatus = detail.querySelector('[data-separation-notice]')
  const separationNotice = createPageNotice(separationStatus)
  const analysisNotice = createPageNotice(detail.querySelector('[data-analysis-notice]'))
  notice.show('Loading song…', 'info')
  detail.querySelector('[data-back]').href = back
  let current = null
  let decodedBuffer = null
  let analysisController = null
  let separationController = null
  const active = () => app.contains(detail)
  const frequency = detail.querySelector('[data-max-frequency]')
  const spectrogram = detail.querySelector('[data-spectrogram]')
  const spectrogramLayout = detail.querySelector('[data-spectrogram-layout]')
  const timeControls = detail.querySelector('[data-spectrogram-time-controls]')
  const timeFrame = detail.querySelector('[data-time-frame]')
  const timeOffset = detail.querySelector('[data-time-offset]')
  const timeFrameValue = detail.querySelector('[data-time-frame-value]')
  const timeOffsetValue = detail.querySelector('[data-time-offset-value]')
  const frequencyAxis = detail.querySelector('[data-frequency-axis]')
  const frequencyMarks = Array.from({ length: 5 }, (_, index) => {
    const mark = document.createElement('span')
    mark.className = 'musico-frequency-mark'
    mark.style.top = `${index * 25}%`
    frequencyAxis.append(mark)
    return mark
  })
  let minFrequencyHz = 0
  function canPan() {
    const canPanTime = Number(timeOffset.max) > 0
    const canPanFrequency = Number(frequency.value) - minFrequencyHz < Number(frequency.max) - 1e-6
    return canPanTime || canPanFrequency
  }
  function updatePanCursor() {
    spectrogram.classList.toggle('musico-spectrogram-pannable', canPan())
  }
  function updateFrequencyScale() {
    const maxHz = Number(frequency.value)
    minFrequencyHz = Math.max(0, Math.min(minFrequencyHz, maxHz - Number(frequency.min)))
    frequencyMarks.forEach((mark, index) => {
      const hertz = minFrequencyHz + (maxHz - minFrequencyHz) * (4 - index) / 4
      mark.textContent = hertz >= 1000 ? `${(hertz / 1000).toFixed(1)} kHz` : `${Math.round(hertz)} Hz`
    })
    updatePanCursor()
  }
  function setFrequencyWindow(bottomHz, spanHz) {
    minFrequencyHz = Math.max(0, Math.min(bottomHz, Number(frequency.max) - spanHz))
    frequency.value = String(minFrequencyHz + spanHz)
    updateFrequencyScale()
  }
  function updateTimeControls(offsetSeconds = Number(timeOffset.value)) {
    const frameSeconds = Number(timeFrame.value)
    const maxOffset = Math.max(0, decodedBuffer.duration - frameSeconds)
    timeOffset.max = String(maxOffset)
    timeOffset.value = String(Math.max(0, Math.min(offsetSeconds, maxOffset)))
    timeOffset.disabled = maxOffset === 0
    updatePanCursor()
    timeFrameValue.textContent = timePosition(frameSeconds)
    timeOffsetValue.textContent = timePosition(Number(timeOffset.value))
    timeFrame.setAttribute('aria-valuetext', `${frameSeconds.toFixed(1)} seconds`)
    timeOffset.setAttribute('aria-valuetext', `${Number(timeOffset.value).toFixed(1)} seconds`)
  }
  const overview = document.createElement('canvas')
  const precise = document.createElement('canvas')
  let overviewView = null
  let preciseView = null
  let previewFrame = null
  let spectrogramTimer = null
  let renderVersion = 0
  function currentSpectrogramView() {
    const prepared = current && playback.getVocalStem(current)
    return { timeOffset: Number(timeOffset.value), timeFrame: Number(timeFrame.value),
      minFrequency: minFrequencyHz, maxFrequency: Number(frequency.value),
      bassDb: playback.getBassDecibels(), vocalsDb: playback.getVocalsDecibels(),
      instrumentPreview: playback.getInstrumentPreview(),
      vocalStem: prepared?.vocals ?? null, mixer: prepared?.mix ? { stems: prepared.stems, mix: prepared.mix } : null }
  }
  function sameView(a, b) {
    return a && b && Math.abs(a.timeOffset - b.timeOffset) < 1e-6
      && Math.abs(a.timeFrame - b.timeFrame) < 1e-6
      && Math.abs(a.minFrequency - b.minFrequency) < 1e-6
      && Math.abs(a.maxFrequency - b.maxFrequency) < 1e-6
      && a.bassDb === b.bassDb
      && a.vocalsDb === b.vocalsDb && a.instrumentPreview === b.instrumentPreview
      && a.vocalStem === b.vocalStem && a.mixer?.mix === b.mixer?.mix
  }
  function snapshot(view, initial = false) {
    precise.width = spectrogram.width
    precise.height = spectrogram.height
    precise.getContext('2d').drawImage(spectrogram, 0, 0)
    preciseView = view
    if (initial) {
      overview.width = spectrogram.width
      overview.height = spectrogram.height
      overview.getContext('2d').drawImage(spectrogram, 0, 0)
      overviewView = view
    }
  }
  function previewSpectrogram(view) {
    if (!overviewView) return
    const context = spectrogram.getContext('2d')
    const width = spectrogram.width
    const height = spectrogram.height
    context.fillStyle = '#121212'
    context.fillRect(0, 0, width, height)
    for (const [source, oldView] of [[overview, overviewView], [precise, preciseView]]) {
      if (!oldView) continue
      const timeStart = Math.max(oldView.timeOffset, view.timeOffset)
      const timeEnd = Math.min(oldView.timeOffset + oldView.timeFrame, view.timeOffset + view.timeFrame)
      const frequencyStart = Math.max(oldView.minFrequency, view.minFrequency)
      const frequencyEnd = Math.min(oldView.maxFrequency, view.maxFrequency)
      if (timeEnd <= timeStart || frequencyEnd <= frequencyStart) continue
      const sourceFrequencySpan = oldView.maxFrequency - oldView.minFrequency
      const viewFrequencySpan = view.maxFrequency - view.minFrequency
      context.drawImage(source,
        (timeStart - oldView.timeOffset) / oldView.timeFrame * source.width,
        (oldView.maxFrequency - frequencyEnd) / sourceFrequencySpan * source.height,
        (timeEnd - timeStart) / oldView.timeFrame * source.width,
        (frequencyEnd - frequencyStart) / sourceFrequencySpan * source.height,
        (timeStart - view.timeOffset) / view.timeFrame * width,
        (view.maxFrequency - frequencyEnd) / viewFrequencySpan * height,
        (timeEnd - timeStart) / view.timeFrame * width,
        (frequencyEnd - frequencyStart) / viewFrequencySpan * height)
    }
  }
  function schedulePreview() {
    if (previewFrame !== null) return
    previewFrame = window.requestAnimationFrame(() => {
      previewFrame = null
      if (active() && decodedBuffer) previewSpectrogram(currentSpectrogramView())
    })
  }
  function scheduleSpectrogram(delay = 120) {
    if (!decodedBuffer) return
    const view = currentSpectrogramView()
    const version = ++renderVersion
    window.clearTimeout(spectrogramTimer)
    spectrogramTimer = null
    schedulePreview()
    if (sameView(view, preciseView)) return
    spectrogramTimer = window.setTimeout(() => {
      spectrogramTimer = null
      if (!active() || !decodedBuffer || version !== renderVersion) return
      const job = createSpectrogramRender(decodedBuffer, spectrogram, view.maxFrequency,
        view.timeOffset, view.timeFrame, view.minFrequency, view.bassDb, view.vocalsDb, view.vocalStem, view.mixer, view.instrumentPreview)
      function step() {
        if (!active() || version !== renderVersion) return
        if (job.step(8, true)) snapshot(view)
        else window.requestAnimationFrame(step)
      }
      window.requestAnimationFrame(step)
    }, delay)
  }
  function setTimeWindow(frameSeconds, offsetSeconds) {
    timeFrame.value = String(frameSeconds)
    updateTimeControls(offsetSeconds)
    scheduleSpectrogram()
  }
  frequency.addEventListener('input', () => {
    updateFrequencyScale()
    scheduleSpectrogram()
  })
  timeFrame.addEventListener('input', () => { updateTimeControls(); scheduleSpectrogram() })
  timeOffset.addEventListener('input', () => { updateTimeControls(); scheduleSpectrogram() })
  function updateEffectControl(input, output, available, decibels, muteAtMinimum) {
    const value = muteAtMinimum && decibels <= -60 ? 'Mute' : `${decibels > 0 ? '+' : ''}${decibels} dB`
    input.disabled = !available
    input.value = String(decibels)
    output.textContent = available ? value : 'Unavailable'
    input.setAttribute('aria-valuetext', available ? value : 'Control unavailable')
  }
  const mixerPanel = detail.querySelector('[data-stem-mixer]')
  function currentMix() { return current && playback.getVocalStem(current)?.mix }
  function changeMix(patch) {
    const mix = currentMix()
    if (mix) playback.setStemMix(current, { ...mix, ...patch(mix) })
  }
  const mixerRows = [...mixerPanel.querySelectorAll('[data-stem]')]
  for (const row of mixerRows) {
    const name = row.dataset.stem
    row.querySelector('input').addEventListener('input', event => {
      const db = Number(event.target.value)
      if (currentMix()) changeMix(mix => ({ levels: { ...mix.levels, [name]: db } }))
      else if (name === 'bass') playback.setBassDecibels(db)
      else if (name === 'vocals') playback.setVocalsDecibels(db)
      else playback.setInstrumentPreview(name, db)
    })
    row.querySelector('[data-mute]').addEventListener('click', () => changeMix(mix =>
      ({ muted: { ...mix.muted, [name]: !mix.muted[name] } })))
    row.querySelector('[data-solo]').addEventListener('click', () => changeMix(mix =>
      ({ solo: mix.solo === name ? null : name })))
  }
  function updateDetailsEffects() {
    const mix = currentMix()
    const levels = mix?.levels ?? {
      ...playback.getInstrumentPreview(), bass: playback.getBassDecibels(), vocals: playback.getVocalsDecibels(),
    }
    for (const row of mixerRows) {
      const name = row.dataset.stem
      const mute = row.querySelector('[data-mute]')
      const solo = row.querySelector('[data-solo]')
      mute.hidden = solo.hidden = !mix
      mute.setAttribute('aria-pressed', String(!!mix?.muted[name]))
      solo.setAttribute('aria-pressed', String(mix?.solo === name))
      updateEffectControl(row.querySelector('input'), row.querySelector('output'), !!mix || playback.bassAvailable(),
        levels[name], !!mix || name === 'bass' || name === 'vocals')
    }
    mixerPanel.querySelector('[data-preview-hint]').hidden = !!mix
  }
  updateDetailsEffects()
  const unsubscribeEffects = playback.subscribeEffects(() => {
    if (!active()) return
    updateDetailsEffects()
    scheduleSpectrogram(40)
  })
  const pageObserver = new MutationObserver(() => {
    if (active()) return
    analysisController?.abort()
    unsubscribeEffects()
    separationController?.abort()
    pageObserver.disconnect()
  })
  pageObserver.observe(page, { childList: true })
  pageObserver.observe(app, { childList: true })
  spectrogram.addEventListener('wheel', (event) => {
    if (!decodedBuffer || spectrogramLayout.hidden) return
    const bounds = spectrogram.getBoundingClientRect()
    if (!bounds.width) return
    const oldFrame = Number(timeFrame.value)
    const wheelPixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? spectrogram.clientHeight : 1)
    const zoom = Math.exp(Math.max(-2, Math.min(2, wheelPixels / 400)))
    const nextFrame = Math.max(Number(timeFrame.min), Math.min(decodedBuffer.duration, oldFrame * zoom))
    event.preventDefault()
    if (Math.abs(nextFrame - oldFrame) < 1e-6) return
    const position = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
    const anchor = Number(timeOffset.value) + position * oldFrame
    setTimeWindow(nextFrame, anchor - position * nextFrame)
  }, { passive: false })
  const cancelPan = bindPointerDrag(spectrogram, {
    canStart: (event) => !!decodedBuffer && !spectrogramLayout.hidden && spectrogram.clientWidth > 0
      && spectrogram.clientHeight > 0 && canPan()
      && (event.pointerType === 'mouse' || event.pointerType === 'pen'),
    preventDefaultOnDown: true,
    onDown(drag) {
      drag.frame = Number(timeFrame.value)
      drag.offset = Number(timeOffset.value)
      const bounds = spectrogram.getBoundingClientRect()
      drag.width = bounds.width
      drag.frequencyBottom = minFrequencyHz
      drag.frequencySpan = Number(frequency.value) - minFrequencyHz
      drag.height = bounds.height
    },
    onStart() { spectrogram.classList.add('musico-spectrogram-dragging') },
    onMove(drag) {
      updateTimeControls(drag.offset - (drag.x - drag.startX) / drag.width * drag.frame)
      setFrequencyWindow(drag.frequencyBottom + (drag.y - drag.startY) / drag.height * drag.frequencySpan, drag.frequencySpan)
      scheduleSpectrogram()
    },
    onFinish(drag, committed) {
      spectrogram.classList.remove('musico-spectrogram-dragging')
      if (!drag.started || !decodedBuffer) return
      updateTimeControls(committed ? drag.offset - (drag.x - drag.startX) / drag.width * drag.frame : drag.offset)
      setFrequencyWindow(committed
        ? drag.frequencyBottom + (drag.y - drag.startY) / drag.height * drag.frequencySpan : drag.frequencyBottom, drag.frequencySpan)
      scheduleSpectrogram()
    },
  })
  const editor = mountSongEditor(detail, {
    requestJson, responseError,
    onSaved(track) {
      showTrack(track)
      onTrackUpdated?.(track)
      notice.show('Song updated.')
    },
  })
  detail.querySelector('[data-play]').addEventListener('click', () => {
    if (current) playback.select([current], 0)
  })
  detail.querySelector('[data-edit]').addEventListener('click', () => { if (current) editor.open(current) })

  const outputControl = detail.querySelector('[data-separation-output]')
  function updateSeparationAction() {
    const mixer = outputControl.value === 'mixer'
    const model = detail.querySelector('[data-vocal-model]')
    model.querySelector('[value="fast"]').disabled = mixer
    if (mixer && model.value === 'fast') model.value = 'quality'
    const execution = detail.querySelector('[data-vocal-execution]').selectedOptions[0].textContent
    const device = detail.querySelector('[data-vocal-device]').selectedOptions[0].textContent
    detail.querySelector('[data-settings-summary]').textContent =
      [model.selectedOptions[0].textContent, execution, device].join(' · ')
    const prepared = current && playback.getVocalStem(current)
    const button = detail.querySelector('[data-separate-vocals]')
    const busy = !!separationController
    for (const select of detail.querySelectorAll('.musico-separation-settings select')) select.disabled = busy
    button.disabled = !!separationController?.signal.aborted
    if (busy) {
      button.textContent = button.disabled ? 'Stopping…' : mixer ? 'Stop preparation' : 'Stop vocal isolation'
      return
    }
    button.textContent = mixer
      ? (prepared?.mix ? 'Reprocess mixer' : 'Prepare mixer')
      : (prepared && !prepared.mix ? 'Reprocess vocals' : 'Improve vocal isolation')
  }
  detail.querySelector('.musico-separation-settings').addEventListener('change', updateSeparationAction)
  detail.querySelector('[data-separate-vocals]').addEventListener('click', async () => {
    if (separationController) {
      separationController.abort()
      updateSeparationAction()
      return
    }
    if (!current) return
    separationController = new AbortController()
    const { signal } = separationController
    updateSeparationAction()
    const mixer = outputControl.value === 'mixer'
    const target = mixer ? 'stems' : 'vocals'
    const track = current
    const modelControl = detail.querySelector('[data-vocal-model]')
    const executionControl = detail.querySelector('[data-vocal-execution]')
    const deviceControl = detail.querySelector('[data-vocal-device]')
    const processor = deviceControl.value
    const durationLine = detail.querySelector('[data-vocal-duration]')
    const trackKey = `${track.id}:${track.content_sha256}`
    const vocalModel = modelControl.value
    const execution = executionControl.value
    const modelName = { fast: 'Open-Unmix', quality: 'SCNet', studio: 'SCNet Large' }[vocalModel]
    const previousTime = vocalIsolationTimes.get(trackKey)
    durationLine.hidden = true
    let jobId
    let worker
    let stopWorker
    let serverStopped
    const startedAt = performance.now()
    const elapsed = () => duration(performance.now() - startedAt)
    const elapsedLabel = document.createElement('span')
    elapsedLabel.className = 'musico-separation-elapsed'
    elapsedLabel.setAttribute('aria-hidden', 'true')
    separationStatus.querySelector('.page-notice-message').after(elapsedLabel)
    const updateElapsed = () => { elapsedLabel.textContent = `Elapsed ${elapsed()}` }
    updateElapsed()
    const elapsedTimer = window.setInterval(updateElapsed, 1000)
    separationNotice.show('Starting separation…', 'info')
    try {
      if (!window.AudioContext && !window.webkitAudioContext) throw new Error('Audio separation needs Web Audio support.')
      if (execution === 'server') {
        const response = await fetch('/api/musico/vocal-infer/status', { signal })
        if (!response.ok) throw new Error('Could not check server vocal processing.')
        const status = await response.json()
        if (status.cancellable) jobId = Array.from(crypto.getRandomValues(new Uint8Array(16)),
          byte => byte.toString(16).padStart(2, '0')).join('')
        if (processor === 'gpu' && !status.gpuInstalled) throw new Error('Server GPU processing requires CUDA. Select CPU or Browser GPU.')
        if (mixer && !status.mixer) throw new Error('This server needs the instrument mixer update. Choose Browser for local processing.')
        if (!status[vocalModel]) throw new Error('Server vocal processing is not installed. Choose Browser or install the server runtime.')
      }
      separationNotice.show('Loading song audio…', 'info')
      let buffer = decodedBuffer ?? playback.getVocalStem(track)?.original
      if (!buffer) {
        const response = await fetch(`/api/musico/tracks/${track.id}/file`, { signal })
        if (!response.ok) throw new Error('Could not load the song for separation.')
        const bytes = await response.arrayBuffer()
        signal.throwIfAborted()
        const context = new (window.AudioContext || window.webkitAudioContext)()
        let stopDecode
        try {
          buffer = await new Promise((resolve, reject) => {
            stopDecode = () => reject(signal.reason)
            signal.addEventListener('abort', stopDecode, { once: true })
            context.decodeAudioData(bytes).then(resolve, reject)
          })
        } finally {
          signal.removeEventListener('abort', stopDecode)
          await context.close()
        }
      }
      signal.throwIfAborted()
      if (!active() || current?.id !== track.id) return
      if (buffer.numberOfChannels > 2) throw new Error('Separation supports mono and stereo songs.')
      const channels = Array.from({ length: buffer.numberOfChannels }, (_, index) =>
        Float32Array.from(buffer.getChannelData(index)))
      const result = await new Promise((resolve, reject) => {
        worker = new Worker(new URL('./vocal-separation.worker.js', import.meta.url), { type: 'module' })
        stopWorker = () => {
          worker.terminate()
          if (jobId) {
            serverStopped = fetch('/api/musico/vocal-infer/cancel', {
              method: 'POST', headers: { 'X-Musico-Job': jobId }, keepalive: true, signal: AbortSignal.timeout(10000),
            }).then(response => response.ok, () => false)
          }
          reject(signal.reason)
        }
        signal.addEventListener('abort', stopWorker, { once: true })
        let backendName = ''
        worker.onmessage = ({ data }) => {
          if (signal.aborted) return
          if (data.type === 'loading') separationNotice.show(execution === 'server'
            ? `Starting ${modelName} on the server…` : `Downloading and loading ${modelName}…`, 'info')
          else if (data.type === 'gpu-unavailable') {
            gpuUnavailableForPage = true
          }
          else if (data.type === 'backend') {
            backendName = data.name
            if (data.resumed) separationNotice.show(`GPU stopped in section ${data.completedSections + 1}/${data.totalSections}. Continuing ${modelName} with ${data.name}; ${data.completedSections} completed sections kept. ${data.gpuFailure}`, 'info')
            else {
              const reason = data.gpuFailure ? ` GPU unavailable: ${data.gpuFailure}` : ''
              separationNotice.show(`Separating ${target} using ${modelName} with ${data.name}.${reason}`, 'info')
            }
          }
          else if (data.type === 'progress') {
            const remaining = data.remainingSeconds === null ? ''
              : ` · about ${Math.max(1, Math.ceil(data.remainingSeconds / 60))} min left`
            const part = data.part ? ` · model part ${data.part}/${data.totalParts}` : ''
            const backend = backendName ? ` with ${backendName}` : ''
            separationNotice.show(`Separating ${target} using ${modelName}${backend}: ${data.completed}/${data.totalChunks} sections${part}${remaining}`, 'info')
          }
          else if (data.type === 'complete') resolve({ ...data, backendName })
          else if (data.type === 'error') reject(new Error(data.message))
        }
        worker.onerror = () => reject(new Error('Audio separation stopped unexpectedly.'))
        const gpuTarget = new URLSearchParams(window.location.search).get('vocalGpu')
        const gpuRequested = gpuTarget === 'intel' || gpuTarget === 'amd'
        const useGpu = execution === 'browser' && (processor === 'gpu' || (processor === 'auto'
          && vocalModel !== 'fast' && gpuTarget !== 'cpu' && !gpuUnavailableForPage))
        worker.postMessage({ channels, sampleRate: buffer.sampleRate,
          tryGpu: useGpu, processor, mixer, jobId,
          gpuTarget: useGpu && gpuRequested ? gpuTarget : null,
          pageHasWebGpu: !!navigator.gpu?.requestAdapter, vocalModel, execution },
          channels.map((channel) => channel.buffer))
      })
      signal.throwIfAborted()
      if (!active() || current?.id !== track.id) return
      const stems = {}
      for (const [name, planes] of Object.entries(result.stems)) {
        await new Promise(resolve => window.setTimeout(resolve, 0))
        signal.throwIfAborted()
        const stem = new AudioBuffer({ numberOfChannels: planes.length, length: buffer.length, sampleRate: buffer.sampleRate })
        planes.forEach((channel, index) => stem.copyToChannel(channel, index))
        stems[name] = stem
      }
      playback.registerVocalStem(track, buffer, stems.vocals, mixer ? stems : null)
      const timeTaken = `${modelName} (${result.backendName}) separated ${target} in ${isolationDuration(performance.now() - startedAt)}.`
      vocalIsolationTimes.set(trackKey, timeTaken)
      durationLine.textContent = timeTaken
      durationLine.hidden = false
      separationNotice.clear()
    } catch (error) {
      if (signal.aborted) {
        const confirmed = await serverStopped
        if (active()) {
          const message = mixer ? 'Mixer preparation stopped.' : 'Vocal isolation stopped.'
          const pending = execution === 'server' && worker && !confirmed
          separationNotice.show(pending ? `${message} The server may finish its current section.` : message, pending ? 'warning' : 'info')
        }
      } else if (active()) separationNotice.show(`${error.message || 'Could not separate the song.'} Elapsed ${elapsed()}.`, 'error')
      if (active() && current?.id === track.id && previousTime) {
        durationLine.textContent = previousTime
        durationLine.hidden = false
      }
    } finally {
      window.clearInterval(elapsedTimer)
      elapsedLabel.remove()
      if (stopWorker) signal.removeEventListener('abort', stopWorker)
      if (!signal.aborted) worker?.terminate()
      separationController = null
      if (active()) updateSeparationAction()
    }
  })

  function setFields(element, fields) {
    element.replaceChildren()
    for (const [label, value] of fields) {
      if (value === null || value === undefined || value === '') continue
      const term = document.createElement('dt')
      term.textContent = label
      const detail = document.createElement('dd')
      detail.textContent = String(value)
      element.append(term, detail)
    }
  }

  detail.querySelector('[data-copy]').addEventListener('click', async () => {
    if (!current) return
    try {
      await navigator.clipboard.writeText(`${current.artist} - ${current.title}`)
      if (active()) notice.show('Song name copied.')
    } catch { if (active()) notice.show('Could not copy song name.', 'error') }
  })

  const analyzeButton = detail.querySelector('[data-analyze]')
  analyzeButton.addEventListener('click', async () => {
    if (!current) return
    if (analysisController) {
      analysisController.abort()
      analysisController = null
      analyzeButton.textContent = 'Analyze audio'
      analysisNotice.show('Audio analysis stopped.', 'info')
      return
    }
    const controller = new AbortController()
    analysisController = controller
    const { signal } = controller
    const trackId = current.id
    const waveform = detail.querySelector('[data-waveform]')
    const beatWave = detail.querySelector('[data-beat-wave]')
    analyzeButton.textContent = 'Stop analysis'
    analysisNotice.show('Analyzing audio…', 'info')
    try {
      const { buffer, analysis, plots } = await analyzeTrackAudio(trackId, waveform.width, signal)
      signal.throwIfAborted()
      let view
      let image
      if (buffer) {
        view = { ...currentSpectrogramView(), timeOffset: 0, timeFrame: buffer.duration,
          minFrequency: 0, maxFrequency: Math.min(22050, Math.floor(buffer.sampleRate / 2)) }
        image = document.createElement('canvas')
        const render = createSpectrogramRender(buffer, spectrogram, view.maxFrequency, 0, buffer.duration, 0,
          view.bassDb, view.vocalsDb, view.vocalStem, view.mixer, view.instrumentPreview, image)
        while (!render.step(8)) {
          await new Promise(resolve => window.setTimeout(resolve, 0))
          signal.throwIfAborted()
        }
      }

      // Once the write starts, stopping cannot roll back a server commit.
      if (!active() || current?.id !== trackId) return
      analyzeButton.disabled = true
      analyzeButton.textContent = 'Saving…'
      const save = await fetch(`/api/musico/tracks/${trackId}/analysis`, {
        method: 'PUT', signal,
        headers: { 'Content-Type': 'application/json', ...versionHeader(current.version) },
        body: JSON.stringify(analysis),
      })
      const saved = await save.json().catch(() => null)
      if (!save.ok) throw new Error(saved?.error ?? 'Could not save audio analysis.')
      if (signal.aborted || !active() || current?.id !== trackId) return
      current.analysis = saved.analysis
      current.version = saved.version
      const technical = detail.querySelector('[data-technical]')
      setFields(technical, analysisFields(saved.analysis))
      technical.hidden = false

      cancelPan()
      renderVersion++
      window.clearTimeout(spectrogramTimer)
      if (previewFrame !== null) window.cancelAnimationFrame(previewFrame)
      previewFrame = null
      decodedBuffer = buffer
      waveform.hidden = beatWave.hidden = spectrogramLayout.hidden = timeControls.hidden = !buffer
      if (buffer) {
        drawWaveforms(waveform, beatWave, plots)
        frequency.max = String(view.maxFrequency)
        frequency.min = String(Math.min(1000, view.maxFrequency))
        frequency.value = frequency.max
        minFrequencyHz = 0
        updateFrequencyScale()
        timeFrame.min = String(Math.min(1, buffer.duration / 4))
        timeFrame.max = String(buffer.duration)
        timeFrame.value = timeFrame.max
        updateTimeControls(0)
        spectrogram.width = image.width
        spectrogram.height = image.height
        spectrogram.getContext('2d').drawImage(image, 0, 0)
        snapshot(view, true)
        if (!sameView(view, currentSpectrogramView())) scheduleSpectrogram(0)
        analysisNotice.show('Audio analysis complete.')
      } else {
        analysisNotice.show('File details loaded, but this browser could not decode the audio for BPM and key analysis.', 'warning')
      }
    } catch (error) {
      if (!signal.aborted && active()) analysisNotice.show(error.message || 'Could not analyze audio.', 'error')
    } finally {
      if (analysisController === controller) {
        analysisController = null
        analyzeButton.disabled = false
        analyzeButton.textContent = 'Analyze audio'
      }
    }
  })

  function showTrack(track) {
    current = track
    detail.querySelector('[data-title]').textContent = track.title
    detail.querySelector('[data-artist]').textContent = track.artist
    const art = detail.querySelector('[data-art]')
    art.hidden = !track.art_image_id
    if (track.art_image_id) art.src = mediaThumbnailUrl(track.art_image_id)
    else art.removeAttribute('src')
    art.onerror = () => { art.hidden = true }
    setFields(detail.querySelector('[data-fields]'), [
      ['Album', track.album], ['Genre', track.genre], ['Year', track.year],
      ['Track number', track.track_number], ['Rating', track.rating === null ? 'Unrated' : `${track.rating}/10`],
      ['Plays', track.play_count], ['Listen time', duration(track.listen_ms)],
      ['File', track.original_name], ['Size', `${(track.size_bytes / 1048576).toFixed(1)} MiB`],
    ])
    const download = detail.querySelector('[data-download]')
    download.href = `/api/musico/tracks/${track.id}/file`
    download.download = track.original_name
    const technical = detail.querySelector('[data-technical]')
    setFields(technical, analysisFields(track.analysis))
    technical.hidden = !technical.children.length
    const prepared = !!playback.getVocalStem(track)
    const timeTaken = prepared && vocalIsolationTimes.get(`${track.id}:${track.content_sha256}`)
    const durationLine = detail.querySelector('[data-vocal-duration]')
    durationLine.textContent = timeTaken || ''
    durationLine.hidden = !timeTaken
    updateSeparationAction()
    updateDetailsEffects()
    detail.querySelector('[data-content]').hidden = false
  }

  async function load() {
    if (!Number.isSafeInteger(trackId) || trackId < 1) {
      notice.show('Invalid song link.', 'error')
      return
    }
    try {
      const [response, track] = await requestJson('GET', `/api/musico/tracks/${trackId}`)
      if (!active()) return
      if (!response.ok) throw new Error(responseError(response, track))
      showTrack(track)
      notice.clear()
    } catch (error) {
      if (active()) notice.show(error.message || 'Could not load song.', 'error')
    }
  }
  load()
}
