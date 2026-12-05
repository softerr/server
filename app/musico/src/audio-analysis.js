import { mixGains } from './stem-mix.js'
import { instrumentPreviewResponse, levelForDecibels, playbackResponseGains } from './audio-effects.js'

function accent() {
  return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#d08b38'
}

const fftPlans = new Map()
function fftPlan(size) {
  if (fftPlans.has(size)) return fftPlans.get(size)
  const half = size / 2
  const window = Float32Array.from({ length: size }, (_, n) =>
    0.5 - 0.5 * Math.cos(2 * Math.PI * n / (size - 1)))
  const reverse = new Uint16Array(size)
  const bitCount = Math.log2(size)
  for (let n = 0; n < size; n++) {
    let bits = n
    for (let shift = 0; shift < bitCount; shift++) {
      reverse[n] = (reverse[n] << 1) | (bits & 1)
      bits >>= 1
    }
  }
  const stages = []
  for (let length = 2; length <= size; length *= 2) {
    const cosine = new Float32Array(length / 2)
    const sine = new Float32Array(length / 2)
    for (let n = 0; n < length / 2; n++) {
      const angle = -2 * Math.PI * n / length
      cosine[n] = Math.cos(angle)
      sine[n] = Math.sin(angle)
    }
    stages.push({ length, cosine, sine })
  }
  const plan = { size, half, window, reverse, stages }
  fftPlans.set(size, plan)
  return plan
}

function fftSizeFor(sampleRate, frequencySpan, timeFrameSeconds, height) {
  let size = 2048
  // Add frequency detail when zoomed in without letting one FFT cover too much of the visible time.
  while (size < 8192 && size * frequencySpan / sampleRate < height / 3
    && size * 2 <= sampleRate * timeFrameSeconds / 4) size *= 2
  return size
}

const spectrumCaches = new WeakMap()
const maxCachedSpectrumBytes = 64 * 1024 * 1024

function spectrumFor(buffer, channels, start, plan, mix) {
  let cache = spectrumCaches.get(buffer)
  if (!cache) {
    cache = { columns: new Map(), scratch: new Map(), bytes: 0, stem: null }
    spectrumCaches.set(buffer, cache)
  }
  if (cache.stem !== mix.source || cache.settings !== mix.settings) {
    cache.columns.clear()
    cache.bytes = 0
    cache.stem = mix.source
    cache.settings = mix.settings
  }
  const key = `${plan.size}:${start}:${mix.vocalDelta}`
  const cached = cache.columns.get(key)
  if (cached) {
    cache.columns.delete(key)
    cache.columns.set(key, cached)
    return cached
  }
  let scratch = cache.scratch.get(plan.size)
  if (!scratch) {
    scratch = { real: new Float32Array(plan.size), imaginary: new Float32Array(plan.size),
      leftReal: new Float32Array(plan.half), leftImaginary: new Float32Array(plan.half) }
    cache.scratch.set(plan.size, scratch)
  }
  const { real, imaginary, leftReal, leftImaginary } = scratch
  function transform(samples, channel) {
    for (let n = 0; n < plan.size; n++) {
      const index = start + n
      let value = (samples[index] ?? 0) * mix.original
      for (const term of mix.terms) value += term.gain * (term.channels[channel][index] ?? 0)
      real[plan.reverse[n]] = value * plan.window[n]
      imaginary[n] = 0
    }
    for (const { length, cosine, sine } of plan.stages) {
      const span = length / 2
      for (let base = 0; base < plan.size; base += length) {
        for (let n = 0; n < span; n++) {
          const a = base + n
          const b = a + span
          const r = real[b] * cosine[n] - imaginary[b] * sine[n]
          const i = real[b] * sine[n] + imaginary[b] * cosine[n]
          real[b] = real[a] - r
          imaginary[b] = imaginary[a] - i
          real[a] += r
          imaginary[a] += i
        }
      }
    }
  }
  const mid = new Float32Array(plan.half)
  const side = new Float32Array(plan.half)
  transform(channels[0], 0)
  if (channels.length === 1) {
    for (let n = 0; n < plan.half; n++) mid[n] = Math.hypot(real[n], imaginary[n]) / (plan.size / 4)
  } else {
    leftReal.set(real.subarray(0, plan.half))
    leftImaginary.set(imaginary.subarray(0, plan.half))
    transform(channels[1], 1)
    const pairWeight = 2 / channels.length
    for (let n = 0; n < plan.half; n++) {
      const midReal = (leftReal[n] + real[n]) / 2
      const midImaginary = (leftImaginary[n] + imaginary[n]) / 2
      const sideReal = (leftReal[n] - real[n]) / 2
      const sideImaginary = (leftImaginary[n] - imaginary[n]) / 2
      mid[n] = (midReal * midReal + midImaginary * midImaginary) * pairWeight
      side[n] = (sideReal * sideReal + sideImaginary * sideImaginary) * pairWeight
    }
    for (let channel = 2; channel < channels.length; channel++) {
      transform(channels[channel], channel)
      for (let n = 0; n < plan.half; n++) {
        side[n] += (real[n] * real[n] + imaginary[n] * imaginary[n]) / channels.length
      }
    }
    for (let n = 0; n < plan.half; n++) {
      mid[n] = Math.sqrt(mid[n]) / (plan.size / 4)
      side[n] = Math.sqrt(side[n]) / (plan.size / 4)
    }
  }
  const result = { mid, side }
  cache.columns.set(key, result)
  cache.bytes += mid.byteLength + side.byteLength
  while (cache.bytes > maxCachedSpectrumBytes) {
    const oldest = cache.columns.keys().next().value
    const removed = cache.columns.get(oldest)
    cache.bytes -= removed.mid.byteLength + removed.side.byteLength
    cache.columns.delete(oldest)
  }
  return result
}

export function createSpectrogramRender(
  buffer, canvas, maxFrequencyHz = Math.min(22050, buffer.sampleRate / 2),
  timeOffsetSeconds = 0, timeFrameSeconds = buffer.duration, minFrequencyHz = 0, bassDb = 0, vocalsDb = 0,
  vocalStem = null, mixer = null, instrumentPreview = null, target = canvas,
) {
  const scale = Math.min(window.devicePixelRatio || 1, 2)
  const width = Math.min(1600, Math.max(640, Math.ceil((canvas.clientWidth || canvas.width) * scale)))
  const height = Math.min(720, Math.max(300, Math.ceil((canvas.clientHeight || canvas.height) * scale)))
  const plan = fftPlan(fftSizeFor(buffer.sampleRate, maxFrequencyHz - minFrequencyHz, timeFrameSeconds, height))
  const channels = Array.from({ length: buffer.numberOfChannels || 1 }, (_, index) => buffer.getChannelData(index))
  if ((mixer?.stems.vocals ?? vocalStem)?.numberOfChannels > 1 && channels.length === 1) channels.push(channels[0])
  const vocalDelta = vocalStem && !mixer ? levelForDecibels(vocalsDb) - 1 : 0
  const gains = mixer ? mixGains(mixer.mix) : { original: 1, stems: { vocals: vocalDelta } }
  const stems = mixer?.stems ?? { vocals: vocalStem }
  const terms = Object.entries(stems).filter(([name, stem]) => stem && gains.stems[name] !== 0)
    .map(([name, stem]) => ({ gain: gains.stems[name], channels: channels.map((_, i) =>
      stem.getChannelData(Math.min(i, stem.numberOfChannels - 1))) }))
  const mix = { source: mixer?.stems ?? vocalStem, settings: mixer?.mix, original: gains.original, terms, vocalDelta }
  const samples = channels[0]
  const firstSample = Math.max(0, Math.min(samples.length - 1, Math.round(timeOffsetSeconds * buffer.sampleRate)))
  const frameSamples = Math.max(1, Math.min(samples.length - firstSample, Math.round(timeFrameSeconds * buffer.sampleRate)))
  const spectrum = target.getContext('2d')
  const image = spectrum.createImageData(width, height)
  const maxBin = Math.min(plan.half - 1, Math.floor(maxFrequencyHz * plan.size / buffer.sampleRate))
  const minBin = Math.max(0, Math.min(maxBin, Math.floor(minFrequencyHz * plan.size / buffer.sampleRate)))
  const bins = Float32Array.from({ length: height }, (_, row) =>
    minBin + (height - 1 - row) / height * (maxBin - minBin))
  const centerGain = new Float32Array(height)
  const sideGain = new Float32Array(height)
  for (let row = 0; row < height; row++) {
    const hz = bins[row] * buffer.sampleRate / plan.size
    const preview = mixer ? 1 : instrumentPreviewResponse(hz, buffer.sampleRate, instrumentPreview)
    const gains = playbackResponseGains(hz, buffer.sampleRate,
      mixer ? 0 : bassDb, mixer || vocalStem ? 0 : vocalsDb)
    centerGain[row] = gains.center * preview
    sideGain[row] = gains.side * preview
  }
  const color = /^#[\da-f]{6}$/i.test(accent()) ? accent() : '#d08b38'
  const middle = [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16))
  const dark = [18, 18, 18]
  const light = [235, 235, 235]
  let x = 0
  function renderColumn() {
    const start = Math.max(0, Math.min(samples.length - plan.size,
      Math.floor(firstSample + (x + 0.5) * frameSamples / width - plan.half)))
    const { mid, side } = spectrumFor(buffer, channels, start, plan, mix)
    for (let y = 0; y < height; y++) {
      const bin = bins[y]
      const lower = Math.floor(bin)
      const upper = Math.min(lower + 1, plan.half - 1)
      const binFraction = bin - lower
      const midLevel = mid[lower] * (1 - binFraction) + mid[upper] * binFraction
      const sideLevel = side[lower] * (1 - binFraction) + side[upper] * binFraction
      const magnitude = Math.hypot(midLevel * centerGain[y], sideLevel * sideGain[y])
      const db = 20 * Math.log10(Math.max(magnitude, 1e-8))
      const intensity = Math.max(0, Math.min(1, (db + 80) / 75))
      const first = intensity <= 0.65
      const blend = first ? intensity / 0.65 : (intensity - 0.65) / 0.35
      const from = first ? dark : middle
      const to = first ? middle : light
      const offset = (y * width + x) * 4
      for (let channel = 0; channel < 3; channel++) image.data[offset + channel] = from[channel] + (to[channel] - from[channel]) * blend
      image.data[offset + 3] = 255
    }
    x++
  }
  return {
    step(budgetMs = Infinity, progressive = false) {
      if (x >= width) return true
      const firstColumn = x
      const deadline = performance.now() + budgetMs
      do { renderColumn() } while (x < width && performance.now() < deadline)
      if (progressive && target.width === width && target.height === height) {
        spectrum.putImageData(image, 0, 0, firstColumn, 0, x - firstColumn, height)
      }
      if (x < width) return false
      target.width = width
      target.height = height
      spectrum.putImageData(image, 0, 0)
      return true
    },
  }
}

export function drawSpectrogram(...args) {
  createSpectrogramRender(...args).step()
}

export function drawWaveforms(waveform, beatWave, { peaks, energy }) {
  const wave = waveform.getContext('2d')
  wave.clearRect(0, 0, waveform.width, waveform.height)
  wave.strokeStyle = accent()
  wave.beginPath()
  const beat = beatWave.getContext('2d')
  beat.clearRect(0, 0, beatWave.width, beatWave.height)
  beat.fillStyle = accent()
  for (let x = 0; x < waveform.width; x++) {
    wave.moveTo(x, waveform.height / 2 - peaks[x] * waveform.height / 2)
    wave.lineTo(x, waveform.height / 2 + peaks[x] * waveform.height / 2)
    const xBeat = Math.floor(x * beatWave.width / waveform.width)
    const height = Math.min(beatWave.height, energy[x] * beatWave.height * 2)
    beat.fillRect(xBeat, beatWave.height - height, 1, height)
  }
  wave.stroke()
}
