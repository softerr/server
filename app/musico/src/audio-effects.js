const crossoverHz = 250
const butterworthQ = Math.SQRT1_2

export function levelForDecibels(decibels) {
  return decibels <= -60 ? 0 : 10 ** (decibels / 20)
}

function crossoverWeights(frequencyHz, sampleRate) {
  const nyquist = sampleRate / 2
  if (frequencyHz >= nyquist) return [0, 1]
  const warped = Math.tan(Math.PI * Math.max(0, frequencyHz) / sampleRate)
  const crossover = Math.tan(Math.PI * crossoverHz / sampleRate)
  const ratio = warped / crossover
  const fourthPower = ratio ** 4
  return [1 / (1 + fourthPower), fourthPower / (1 + fourthPower)]
}

export function bassResponseGain(frequencyHz, sampleRate, decibels) {
  const [low, high] = crossoverWeights(frequencyHz, sampleRate)
  return levelForDecibels(decibels) * low + high
}

export function playbackResponseGains(frequencyHz, sampleRate, bassDb, vocalsDb) {
  const [low, high] = crossoverWeights(frequencyHz, sampleRate)
  const bass = levelForDecibels(bassDb) * low
  return { center: bass + levelForDecibels(vocalsDb) * high, side: bass + high }
}

// Lightweight EQ preview before SCNet has produced individual instrument stems.
const instrumentBands = {
  drums: { hz: 4800, q: 0.7 },
  other: { hz: 900, q: 0.8 },
}

function previewFrequency(hz, sampleRate) {
  return Math.min(hz, sampleRate * 0.45)
}

export function createInstrumentPreview(context) {
  const filters = {}
  for (const [name, { hz, q }] of Object.entries(instrumentBands)) {
    const filter = context.createBiquadFilter()
    filter.type = 'peaking'
    filter.frequency.value = previewFrequency(hz, context.sampleRate)
    filter.Q.value = q
    filters[name] = filter
  }
  filters.drums.connect(filters.other)
  filters.other.connect(context.destination)
  return {
    input: filters.drums,
    setInstrumentPreview(levels) {
      for (const [name, filter] of Object.entries(filters)) {
        filter.gain.setTargetAtTime(levels[name], context.currentTime, 0.02)
      }
    },
  }
}

export function instrumentPreviewResponse(frequency, sampleRate, levels) {
  if (!levels || (!levels.drums && !levels.other)) return 1
  const omega = 2 * Math.PI * frequency / sampleRate
  let response = 1
  for (const [name, { hz, q }] of Object.entries(instrumentBands)) {
    if (!levels[name]) continue
    // Magnitude of the same peaking biquad used in the playback graph.
    const center = 2 * Math.PI * previewFrequency(hz, sampleRate) / sampleRate
    const real = Math.cos(omega) - Math.cos(center)
    const imaginary = Math.sin(center) * Math.sin(omega) / (2 * q)
    const gain = 10 ** (levels[name] / 40)
    response *= Math.hypot(real, imaginary * gain) / Math.hypot(real, imaginary / gain)
  }
  return response
}

export function createBassBands(context, destination = context.destination) {
  const bassGain = context.createGain()

  function filter(type) {
    const node = context.createBiquadFilter()
    node.type = type
    node.frequency.value = crossoverHz
    node.Q.value = butterworthQ
    return node
  }

  const low1 = filter('lowpass')
  const low2 = filter('lowpass')
  const high1 = filter('highpass')
  const high2 = filter('highpass')
  low1.connect(low2)
  low2.connect(bassGain)
  bassGain.connect(destination)
  high1.connect(high2)
  return {
    lowInput: low1,
    highInput: high1,
    highOutput: high2,
    setBassDecibels(decibels) {
      bassGain.gain.setTargetAtTime(levelForDecibels(decibels), context.currentTime, 0.02)
    },
  }
}

export function createAudioEffects(audio, AudioContextClass) {
  const context = new AudioContextClass()
  const preview = createInstrumentPreview(context)
  const bands = createBassBands(context, preview.input)
  const vocalDelta = context.createGain()
  vocalDelta.gain.value = 0
  const highBus = context.createGain()
  highBus.channelCount = 2
  highBus.channelCountMode = 'explicit'
  bands.highOutput.connect(highBus)
  highBus.connect(preview.input)
  const splitter = context.createChannelSplitter(2)
  const merger = context.createChannelMerger(2)
  const leftHalf = context.createGain()
  const rightHalf = context.createGain()
  leftHalf.gain.value = 0.5
  rightHalf.gain.value = 0.5
  highBus.connect(splitter)
  splitter.connect(leftHalf, 0, 0)
  splitter.connect(rightHalf, 1, 0)
  leftHalf.connect(vocalDelta)
  rightHalf.connect(vocalDelta)
  vocalDelta.connect(merger, 0, 0)
  vocalDelta.connect(merger, 0, 1)
  merger.connect(preview.input)
  const source = context.createMediaElementSource(audio)
  source.connect(bands.lowInput)
  source.connect(bands.highInput)

  return {
    setInstrumentPreview: preview.setInstrumentPreview,
    setBassDecibels: bands.setBassDecibels,
    setVocalsDecibels(decibels) {
      vocalDelta.gain.setTargetAtTime(levelForDecibels(decibels) - 1, context.currentTime, 0.02)
    },
    resume() { if (context.state !== 'running') context.resume().catch(() => {}) },
  }
}
