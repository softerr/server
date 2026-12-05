import assert from 'node:assert/strict'
import test from 'node:test'
import { initialMix } from '../src/stem-mix.js'
import { drawSpectrogram } from '../src/audio-analysis.js'

test('narrow frequency views resolve nearby tones', () => {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    getComputedStyle: globalThis.getComputedStyle,
  }
  globalThis.window = { devicePixelRatio: 2 }
  globalThis.document = { documentElement: {} }
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#d08b38' })
  try {
    const sampleRate = 44100
    const samples = Float32Array.from({ length: sampleRate }, (_, i) =>
      0.5 * Math.sin(2 * Math.PI * 440 * i / sampleRate)
      + 0.5 * Math.sin(2 * Math.PI * 470 * i / sampleRate))
    const buffer = { sampleRate, duration: 1, getChannelData: () => samples }
    const canvas = {
      clientWidth: 320, clientHeight: 360,
      getContext: () => ({
        createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        putImageData: (image) => { canvas.image = image },
      }),
    }
    drawSpectrogram(buffer, canvas, 1000)
    const brightnessAt = (frequency) => {
      const row = Math.round(canvas.height * (1 - frequency / 1000))
      return canvas.image.data[(row * canvas.width + canvas.width / 2) * 4]
    }
    assert.ok(brightnessAt(440) > brightnessAt(455) + 35)
    assert.ok(brightnessAt(470) > brightnessAt(455) + 35)
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
  }
})

test('bass adjustment changes low frequencies while preserving higher tones from the other channel', () => {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    getComputedStyle: globalThis.getComputedStyle,
  }
  globalThis.window = { devicePixelRatio: 1 }
  globalThis.document = { documentElement: {} }
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#d08b38' })
  try {
    const sampleRate = 8000
    const silence = new Float32Array(sampleRate)
    const sound = Float32Array.from({ length: sampleRate }, (_, i) =>
      0.005 * Math.sin(2 * Math.PI * 100 * i / sampleRate)
      + 0.005 * Math.sin(2 * Math.PI * 1000 * i / sampleRate))
    const buffer = { sampleRate, duration: 1, numberOfChannels: 2,
      getChannelData: (index) => index === 0 ? silence : sound }
    function render(bassDb) {
      const canvas = {
        clientWidth: 320, clientHeight: 300,
        getContext: () => ({
          createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
          putImageData: (image) => { canvas.image = image },
        }),
      }
      drawSpectrogram(buffer, canvas, 1500, 0, 1, 0, bassDb)
      return (frequency) => {
        const row = Math.round(canvas.height * (1 - frequency / 1500))
        return canvas.image.data[(row * canvas.width + canvas.width / 2) * 4]
      }
    }
    const neutral = render(0)
    const muted = render(-60)
    const boosted = render(12)
    assert.ok(neutral(100) > muted(100) + 40)
    assert.ok(boosted(100) > neutral(100) + 15)
    assert.ok(Math.abs(neutral(1000) - muted(1000)) < 10)
    assert.ok(neutral(1000) > 100)
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
  }
})

test('vocal control changes centered audio while preserving stereo side audio', () => {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    getComputedStyle: globalThis.getComputedStyle,
  }
  globalThis.window = { devicePixelRatio: 1 }
  globalThis.document = { documentElement: {} }
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#d08b38' })
  try {
    const sampleRate = 8000
    const tone = Float32Array.from({ length: sampleRate }, (_, i) =>
      0.005 * Math.sin(2 * Math.PI * 1000 * i / sampleRate))
    const opposite = Float32Array.from(tone, (sample) => -sample)
    function brightness(right, vocalsDb) {
      const buffer = { sampleRate, duration: 1, numberOfChannels: 2,
        getChannelData: (index) => index === 0 ? tone : right }
      const canvas = {
        clientWidth: 320, clientHeight: 300,
        getContext: () => ({
          createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
          putImageData: (image) => { canvas.image = image },
        }),
      }
      drawSpectrogram(buffer, canvas, 1500, 0, 1, 0, 0, vocalsDb)
      const row = Math.round(canvas.height * (1 - 1000 / 1500))
      return canvas.image.data[(row * canvas.width + canvas.width / 2) * 4]
    }
    const normal = brightness(tone, 0)
    assert.ok(normal > brightness(tone, -60) + 40)
    assert.ok(brightness(tone, 12) > normal + 15)
    assert.ok(Math.abs(brightness(opposite, 0) - brightness(opposite, -60)) < 2)
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
  }
})

test('prepared vocal stem changes off-center audio at mute and boost', () => {
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    getComputedStyle: globalThis.getComputedStyle,
  }
  globalThis.window = { devicePixelRatio: 1 }
  globalThis.document = { documentElement: {} }
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#d08b38' })
  try {
    const sampleRate = 8000
    const left = Float32Array.from({ length: sampleRate }, (_, i) =>
      0.005 * Math.sin(2 * Math.PI * 1000 * i / sampleRate))
    const right = new Float32Array(sampleRate)
    const buffer = { sampleRate, duration: 1, numberOfChannels: 2,
      getChannelData: (index) => index === 0 ? left : right }
    const stem = { numberOfChannels: 2, getChannelData: (index) => index === 0 ? left : right }
    function brightness(vocalsDb, mixer = null) {
      const canvas = {
        clientWidth: 320, clientHeight: 300,
        getContext: () => ({
          createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
          putImageData: (image) => { canvas.image = image },
        }),
      }
      drawSpectrogram(buffer, canvas, 1500, 0, 1, 0, 0, vocalsDb, stem, mixer)
      const row = Math.round(canvas.height * (1 - 1000 / 1500))
      return canvas.image.data[(row * canvas.width + canvas.width / 2) * 4]
    }
    const normal = brightness(0)
    assert.ok(normal > brightness(-60) + 50)
    assert.ok(brightness(12) > normal + 10)
    const silence = { numberOfChannels: 2, getChannelData: () => right }
    const stems = { drums: silence, bass: stem, other: silence, vocals: silence }
    const mix = initialMix()
    assert.equal(brightness(-60, { stems, mix }), normal)
    assert.ok(normal > brightness(0, { stems, mix: { ...mix, solo: 'drums' } }) + 50)
    assert.equal(brightness(0, { stems, mix: { ...mix, solo: 'bass' } }), normal)
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[key]
      else globalThis[key] = value
    }
  }
})
