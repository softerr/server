import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeTrackAudio } from '../src/audio-analysis-job.js'

test('stopping an in-flight decode closes its context and discards a late result', async t => {
  const started = Promise.withResolvers()
  const decoded = Promise.withResolvers()
  let closes = 0
  class FakeContext {
    decodeAudioData() { started.resolve(); return decoded.promise }
    close() { closes++; return Promise.resolve() }
  }
  globalThis.window = { AudioContext: FakeContext }
  t.after(() => { delete globalThis.window })
  t.mock.method(globalThis, 'fetch', async () => new Response(new Blob(['audio'])))
  const controller = new AbortController()
  const run = analyzeTrackAudio(42, 640, controller.signal)
  await started.promise
  controller.abort()
  assert.equal(closes, 1)
  decoded.resolve({})
  await assert.rejects(run, { name: 'AbortError' })
  assert.equal(closes, 1)
})

test('stopping sample analysis terminates the worker and rejects the run', async t => {
  const posted = Promise.withResolvers()
  let terminated = false
  class FakeWorker {
    postMessage() { posted.resolve() }
    terminate() { terminated = true }
  }
  globalThis.window = {}
  globalThis.Worker = FakeWorker
  t.after(() => { delete globalThis.window; delete globalThis.Worker })
  const controller = new AbortController()
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    assert.equal(url, '/api/musico/tracks/42/file')
    assert.equal(signal, controller.signal)
    return new Response(new Blob(['audio']))
  })
  const run = analyzeTrackAudio(42, 640, controller.signal)
  await posted.promise
  controller.abort()
  await assert.rejects(run, { name: 'AbortError' })
  assert.ok(terminated)
})
