import { mixGains } from './stem-mix.js'
import { createBassBands, createInstrumentPreview, levelForDecibels } from './audio-effects.js'

export class StemTransport extends EventTarget {
  constructor(original, vocals, AudioContextClass, stems = null) {
    super()
    this.context = new AudioContextClass()
    this.original = original
    this.stems = stems || { vocals }
    this.duration = original.duration
    this.paused = true
    this.offset = 0
    this.startedAt = 0
    this.sources = null
    this.timer = null
    this.generation = 0
    this.disposed = false

    const mix = this.context.createGain()
    this.mix = mix
    this.stemGains = {}
    for (const name of Object.keys(this.stems)) {
      const node = this.context.createGain()
      node.gain.value = 0
      node.connect(mix)
      this.stemGains[name] = node
    }
    this.vocalDelta = this.stemGains.vocals
    if (stems) {
      this.originalGain = this.context.createGain()
      this.originalGain.connect(mix)
      mix.connect(this.context.destination)
      return
    }
    const preview = createInstrumentPreview(this.context)
    this.setInstrumentPreview = preview.setInstrumentPreview
    const bass = createBassBands(this.context, preview.input)
    this.setBassDecibels = bass.setBassDecibels
    mix.connect(bass.lowInput)
    mix.connect(bass.highInput)
    bass.highOutput.connect(preview.input)
  }

  get currentTime() {
    if (this.paused) return this.offset
    return Math.min(this.duration, Math.max(this.offset, this.context.currentTime - this.startedAt))
  }

  set currentTime(seconds) {
    if (!Number.isFinite(seconds)) return
    const offset = Math.max(0, Math.min(this.duration, seconds))
    if (!this.paused) this.stopSources()
    this.offset = offset
    if (!this.paused && offset < this.duration) this.startSources()
    else if (!this.paused) this.finish()
    this.dispatchEvent(new Event('timeupdate'))
  }

  startSources() {
    const original = this.context.createBufferSource()
    original.buffer = this.original
    original.connect(this.originalGain || this.mix)
    this.sources = [original]
    for (const [name, buffer] of Object.entries(this.stems)) {
      const source = this.context.createBufferSource()
      source.buffer = buffer
      source.connect(this.stemGains[name])
      this.sources.push(source)
    }
    const generation = ++this.generation
    original.onended = () => {
      if (generation === this.generation && !this.paused) this.finish()
    }
    // Queue all sources for the same render quantum, including after a seek.
    const when = this.context.currentTime + 0.02
    this.startedAt = when - this.offset
    for (const source of this.sources) source.start(when, this.offset)
    this.timer = setInterval(() => this.dispatchEvent(new Event('timeupdate')), 250)
  }

  stopSources() {
    this.generation++
    if (this.sources) {
      for (const source of this.sources) {
        source.onended = null
        try { source.stop() } catch { /* An ended source has already stopped. */ }
        source.disconnect()
      }
      this.sources = null
    }
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
  }

  finish() {
    this.stopSources()
    this.offset = this.duration
    this.paused = true
    this.dispatchEvent(new Event('ended'))
  }

  async play() {
    if (this.disposed || !this.paused) return
    const generation = ++this.generation
    await this.context.resume()
    if (this.disposed || !this.paused || generation !== this.generation) return
    if (this.offset >= this.duration) this.offset = 0
    this.startSources()
    this.paused = false
    this.dispatchEvent(new Event('playing'))
  }

  pause() {
    if (this.paused) { this.generation++; return }
    this.offset = this.currentTime
    this.paused = true
    this.stopSources()
    this.dispatchEvent(new Event('pause'))
  }

  setMix(settings) {
    const gains = mixGains(settings)
    const now = this.context.currentTime
    const apply = (node, gain) => {
      if (this.paused) {
        node.gain.cancelScheduledValues(now)
        node.gain.value = gain
      } else node.gain.setTargetAtTime(gain, now, 0.02)
    }
    apply(this.originalGain, gains.original)
    for (const [name, gain] of Object.entries(gains.stems)) apply(this.stemGains[name], gain)
  }

  setVocalsDecibels(decibels) {
    this.vocalDelta.gain.setTargetAtTime(levelForDecibels(decibels) - 1, this.context.currentTime, 0.02)
  }

  hasAttribute(name) { return name === 'src' && !this.disposed }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.paused = true
    this.stopSources()
    this.context.close().catch(() => {})
  }
}
