import assert from 'node:assert/strict'
import test from 'node:test'
import { initialMix, mixGains, stemNames } from '../src/stem-mix.js'
import { StemTransport } from '../src/stem-transport.js'

class FakeContext {
  constructor() {
    this.currentTime = 10
    this.destination = {}
    this.sources = []
    this.gains = []
  }
  node() { return { connections: [], connect(target) { this.connections.push(target) }, disconnect() {} } }
  createGain() {
    const node = Object.assign(this.node(), { gain: { value: 1, changes: [],
      cancelScheduledValues() {}, setTargetAtTime(...args) { this.changes.push(args) } } })
    this.gains.push(node)
    return node
  }
  createBiquadFilter() { return Object.assign(this.node(), { frequency: {}, Q: {} }) }
  createBufferSource() {
    const node = Object.assign(this.node(), { starts: [], stopped: false,
      start(...args) { this.starts.push(args) }, stop() { this.stopped = true } })
    this.sources.push(node)
    return node
  }
  resume() { return Promise.resolve() }
  close() { return Promise.resolve() }
}

test('separated vocal gain uses sample-aligned sources through the same bass crossover', async () => {
  const original = { duration: 20 }
  const vocals = { duration: 20 }
  const player = new StemTransport(original, vocals, FakeContext)
  const context = player.context
  player.currentTime = 4
  player.setVocalsDecibels(-60)
  player.setBassDecibels(12)
  assert.equal(context.gains[2].gain.changes.at(-1)[0], 10 ** (12 / 20))
  assert.equal(player.vocalDelta.gain.changes.at(-1)[0], -1)
  await player.play()
  assert.deepEqual(context.sources.map((source) => source.starts), [[[10.02, 4]], [[10.02, 4]]])
  assert.equal(context.sources[0].buffer, original)
  assert.equal(context.sources[1].buffer, vocals)
  assert.equal(player.paused, false)
  context.currentTime = 12.02
  assert.equal(player.currentTime, 6)
  player.setVocalsDecibels(0)
  assert.equal(player.vocalDelta.gain.changes.at(-1)[0], 0)
  player.setVocalsDecibels(12)
  assert.equal(player.vocalDelta.gain.changes.at(-1)[0], 10 ** (12 / 20) - 1)
  player.currentTime = 9
  assert.deepEqual(context.sources.slice(2).map((source) => source.starts), [[[12.02 + 0.02, 9]], [[12.02 + 0.02, 9]]])
  assert.ok(context.sources.slice(0, 2).every((source) => source.stopped))
  player.pause()
  assert.equal(player.currentTime, 9)
  player.dispose()
})

test('instrument mixer preserves the original and updates aligned sources in place', async () => {
  const original = { duration: 20 }
  const stems = Object.fromEntries(stemNames.map(name => [name, { duration: 20 }]))
  const mix = initialMix()
  const player = new StemTransport(original, stems.vocals, FakeContext, stems)
  try {
    player.setMix(mix)
    assert.equal(player.originalGain.gain.value, 1)
    assert.ok(Object.values(player.stemGains).every(node => node.gain.value === 0))
    player.currentTime = 2
    await player.play()
    const sources = player.context.sources
    assert.deepEqual(sources.map(s => s.buffer), [original, ...Object.values(stems)])
    assert.ok(sources.every(s => s.starts[0][0] === 10.02 && s.starts[0][1] === 2))
    player.setMix({ ...mix, muted: { drums: true }, levels: { ...mix.levels, bass: 6 } })
    assert.equal(player.originalGain.gain.changes.at(-1)[0], 1)
    assert.equal(player.stemGains.drums.gain.changes.at(-1)[0], -1)
    assert.equal(player.stemGains.bass.gain.changes.at(-1)[0], 10 ** 0.3 - 1)
    player.setMix({ ...mix, solo: 'other' })
    assert.equal(player.originalGain.gain.changes.at(-1)[0], 0)
    for (const name of stemNames) assert.equal(player.stemGains[name].gain.changes.at(-1)[0], Number(name === 'other'))
    assert.equal(sources.length, 5)
    player.currentTime = 7
    assert.ok(sources.slice(0, 5).every(s => s.stopped))
    assert.equal(sources.length, 10)
    assert.ok(sources.slice(5).every(s => s.starts[0][0] === 10.02 && s.starts[0][1] === 7))
  } finally { player.dispose() }
})

test('lowering every fader together scales the original including the separation residual', () => {
  const mix = initialMix()
  for (const db of [-6, -60]) {
    const levels = Object.fromEntries(stemNames.map(name => [name, db]))
    const gains = mixGains({ ...mix, levels })
    assert.equal(gains.original, db === -60 ? 0 : 10 ** (-6 / 20))
    assert.ok(Object.values(gains.stems).every(gain => gain === 0))
  }
  const muted = Object.fromEntries(stemNames.map(name => [name, true]))
  const gains = mixGains({ ...mix, muted })
  assert.equal(gains.original, 0)
  assert.ok(Object.values(gains.stems).every(gain => gain === 0))
})

test('Drums and Other instruments keep their own levels when switching to prepared stems', () => {
  const levels = { drums: -10, other: -60, bass: 2, vocals: -4 }
  const mix = initialMix(levels)
  const gains = mixGains(mix)
  for (const name of stemNames) {
    const expected = name === 'other' ? 0 : 10 ** (levels[name] / 20)
    assert.ok(Math.abs(gains.original + gains.stems[name] - expected) < 1e-12)
  }
  assert.deepEqual(mixGains({ ...mix, solo: 'drums' }).stems, { drums: 10 ** (-10 / 20), bass: 0, other: 0, vocals: 0 })
})
