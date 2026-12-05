import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRemoteVocalSession, separateServerAudio } from '../src/vocal-remote-session.js'

test('server vocal session sends the model tensor and validates its output', async () => {
  const oldFetch = globalThis.fetch
  const input = new Float32Array(2 * 2049 * 2)
  const output = new Float32Array(input.length)
  let requested = false
  globalThis.fetch = async (url, options) => {
    assert.equal(url, '/api/musico/vocal-infer/fast?frames=2')
    assert.equal(options.method, 'POST')
    assert.equal(options.body, input)
    assert.equal(options.headers['X-Musico-Job'], 'test-run')
    requested = true
    return { ok: true, arrayBuffer: async () => output.buffer }
  }
  try {
    const session = await createRemoteVocalSession('fast', 'cpu', 'test-run')()
    const result = await session.run({ mag: { type: 'float32', data: input, dims: [1, 2, 2049, 2] } })
    assert.equal(requested, true)
    assert.deepEqual(result.estimate.dims, [1, 2, 2049, 2])
    assert.equal(result.estimate.data.length, input.length)
    await assert.rejects(session.run({ mag: { type: 'float32', data: input,
      dims: [1, 2, 2049, 3] } }), /unexpected input shape/)
  } finally {
    globalThis.fetch = oldFetch
  }
})

test('server waveform adapter duplicates mono and returns sample-aligned stereo', async (t) => {
  const source = Float32Array.of(0.1, 0.5, -0.25)
  t.mock.method(globalThis, 'fetch', async (url, { body }) => {
    assert.equal(url, '/api/musico/vocal-infer/studio-audio?samples=3&device=gpu')
    assert.deepEqual([...body], [...source, ...source])
    return { ok: true, arrayBuffer: async () => body.buffer }
  })
  assert.deepEqual(await separateServerAudio([source], 44100, 'gpu', 'studio'), [source, source])
})

test('waveform resampling preserves odd source lengths and rejects truncated responses', async (t) => {
  const source = Float32Array.from({ length: 601 }, (_, i) => Math.sin(i / 10))
  const fetch = t.mock.method(globalThis, 'fetch', async (_url, { body }) => ({
    ok: true, arrayBuffer: async () => body.buffer,
  }))
  const result = await separateServerAudio([source, source], 48000, 'cpu', 'quality')
  assert.equal(result[0].length, source.length)
  assert.deepEqual(result[0], result[1])
  fetch.mock.mockImplementation(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) }))
  await assert.rejects(separateServerAudio([source], 48000, 'cpu', 'quality'), /unexpected audio length/)
})

test('mixer waveform response contains one stereo pair per stem in model order', async (t) => {
  const left = Float32Array.of(1, 2, 3)
  const right = Float32Array.of(4, 5, 6)
  const planes = Array.from({ length: 8 }, (_, i) => left.map(v => v + 10 * i))
  const packed = Float32Array.from(planes.flatMap(p => [...p]))
  const fetch = t.mock.method(globalThis, 'fetch', async (url, { body, headers }) => {
    assert.equal(headers['X-Musico-Job'], 'test-run')
    assert.equal(url, '/api/musico/vocal-infer/quality-audio?samples=3&device=cpu&output=mixer')
    assert.deepEqual([...body], [...left, ...right])
    return { ok: true, arrayBuffer: async () => packed.buffer }
  })
  assert.deepEqual(await separateServerAudio([left, right], 44100, 'cpu', 'quality', true, 'test-run'), planes)
  fetch.mock.mockImplementation(async () => ({ ok: true, arrayBuffer: async () => packed.slice(0, 6).buffer }))
  await assert.rejects(separateServerAudio([left, right], 44100, 'cpu', 'quality', true), /unexpected audio length/)
})
