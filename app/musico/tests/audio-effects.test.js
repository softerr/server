import assert from 'node:assert/strict'
import test from 'node:test'
import { bassResponseGain, createAudioEffects, instrumentPreviewResponse, playbackResponseGains } from '../src/audio-effects.js'

test('bass and centered vocal responses match the playback crossover', () => {
  assert.equal(bassResponseGain(100, 44100, 0), 1)
  assert.equal(bassResponseGain(250, 44100, -60), 0.5)
  assert.ok(bassResponseGain(50, 44100, -60) < 0.002)
  assert.ok(bassResponseGain(1000, 44100, -60) > 0.996)
  assert.ok(Math.abs(bassResponseGain(250, 44100, 12) - (1 + 10 ** (12 / 20)) / 2) < 1e-6)
  assert.deepEqual(playbackResponseGains(1000, 44100, 0, 0), { center: 1, side: 1 })
  const muted = playbackResponseGains(1000, 44100, 0, -60)
  assert.ok(muted.center < 0.004)
  assert.equal(muted.side, 1)
  const boosted = playbackResponseGains(1000, 44100, 0, 12)
  assert.ok(boosted.center > 3.95)
  assert.equal(boosted.side, 1)
})

test('audio effects split bass and adjust only the centered high band', () => {
  let context
  class FakeAudioContext {
    constructor() {
      context = this
      this.currentTime = 3
      this.sampleRate = 44100
      this.destination = { name: 'output' }
      this.filters = []
      this.gains = []
      this.resumed = false
    }
    node() {
      return { connections: [], connect(target, output = 0, input = 0) {
        this.connections.push({ target, output, input })
      } }
    }
    createMediaElementSource(audio) {
      this.audio = audio
      this.source = this.node()
      return this.source
    }
    createBiquadFilter() {
      const node = Object.assign(this.node(), { frequency: {}, Q: {}, gain: { changes: [], setTargetAtTime(...args) { this.changes.push(args) } } })
      this.filters.push(node)
      return node
    }
    createGain() {
      const node = Object.assign(this.node(), { gain: {
        value: 1, changes: [], setTargetAtTime(...args) { this.changes.push(args) },
      } })
      this.gains.push(node)
      return node
    }
    createChannelSplitter(channels) {
      this.splitter = this.node()
      this.splitter.channels = channels
      return this.splitter
    }
    createChannelMerger(channels) {
      this.merger = this.node()
      this.merger.channels = channels
      return this.merger
    }
    resume() { this.resumed = true; return Promise.resolve() }
  }

  const audio = {}
  const effects = createAudioEffects(audio, FakeAudioContext)
  const [bassGain, vocalDelta, highBus, leftHalf, rightHalf] = context.gains
  assert.equal(context.audio, audio)
  const [drums, other, low1, low2, high1, high2] = context.filters
  assert.deepEqual(context.source.connections.map(({ target }) => target), [low1, high1])
  assert.deepEqual([low1, low2, high1, high2].map(node => node.type), ['lowpass', 'lowpass', 'highpass', 'highpass'])
  assert.ok([low1, low2, high1, high2].every(node => node.frequency.value === 250 && node.Q.value === Math.SQRT1_2))
  assert.equal(low1.connections[0].target, low2)
  assert.equal(low2.connections[0].target, bassGain)
  assert.equal(bassGain.connections[0].target, drums)
  assert.equal(high1.connections[0].target, high2)
  assert.equal(high2.connections[0].target, highBus)
  assert.equal(drums.connections[0].target, other)
  assert.equal(other.connections[0].target, context.destination)
  effects.setInstrumentPreview({ drums: -12, other: 6 })
  assert.deepEqual(drums.gain.changes.at(-1), [-12, 3, 0.02])
  assert.deepEqual(other.gain.changes.at(-1), [6, 3, 0.02])
  assert.equal(highBus.channelCount, 2)
  assert.equal(highBus.channelCountMode, 'explicit')
  assert.deepEqual(highBus.connections.map(({ target }) => target), [drums, context.splitter])
  assert.deepEqual(context.splitter.connections, [
    { target: leftHalf, output: 0, input: 0 }, { target: rightHalf, output: 1, input: 0 },
  ])
  assert.equal(leftHalf.gain.value, 0.5)
  assert.equal(rightHalf.gain.value, 0.5)
  assert.equal(leftHalf.connections[0].target, vocalDelta)
  assert.equal(rightHalf.connections[0].target, vocalDelta)
  assert.equal(vocalDelta.gain.value, 0)
  assert.deepEqual(vocalDelta.connections, [
    { target: context.merger, output: 0, input: 0 }, { target: context.merger, output: 0, input: 1 },
  ])
  assert.equal(context.merger.connections[0].target, drums)
  for (const decibels of [-60, 0, 12]) {
    effects.setBassDecibels(decibels)
    effects.setVocalsDecibels(decibels)
  }
  assert.deepEqual(bassGain.gain.changes.map(([value]) => value), [0, 1, 10 ** (12 / 20)])
  assert.deepEqual(vocalDelta.gain.changes.map(([value]) => value), [-1, 0, 10 ** (12 / 20) - 1])
  assert.ok([...bassGain.gain.changes, ...vocalDelta.gain.changes].every((change) => change[1] === 3 && change[2] === 0.02))
  effects.resume()
  assert.equal(context.resumed, true)
})

test('neutral preview is unity and each preview band reaches its selected gain at its center', () => {
  for (const [name, hz] of [['drums', 4800], ['other', 900]]) {
    assert.equal(instrumentPreviewResponse(hz, 44100, { drums: 0, other: 0 }), 1)
    for (const db of [-60, -6, 12]) {
      assert.ok(Math.abs(instrumentPreviewResponse(hz, 44100, { [name]: db }) - 10 ** (db / 20)) < 1e-10)
    }
  }
})
