import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { createVocalSessionPool } from '../src/vocal-session.js'

test('reuses one verified model and one session per backend across sections', async () => {
  const bytes = Uint8Array.from([1, 2, 3])
  const expectedHash = createHash('sha256').update(bytes).digest('hex')
  let fetches = 0
  const loaded = []
  const freed = []
  const pool = createVocalSessionPool({
    expectedHash,
    async fetchBytes() { fetches++; return bytes },
    async loadSession(model, options) {
      assert.equal(model, bytes)
      loaded.push(options)
      return { inputs: [{ name: 'input' }], outputs: [{ name: 'output' }],
        async run() { return options.backend }, free() { freed.push(options.backend) } }
    },
  })

  const gpuOptions = { device: 'webgpu', wasmPaths: '/wasm/' }
  const first = await pool.session('/model.onnx', gpuOptions)
  first.free()
  const second = await pool.session('/model.onnx', gpuOptions)
  assert.equal(await second.run(), 'webgpu')
  assert.equal(loaded.length, 1)
  assert.deepEqual(freed, [])

  await pool.release('webgpu')
  const cpu = await pool.session('/model.onnx', { device: 'wasm', wasmPaths: '/wasm/' })
  assert.equal(await cpu.run(), 'wasm')
  await pool.releaseAll()

  assert.equal(fetches, 1)
  assert.deepEqual(loaded.map(({ backend }) => backend), ['webgpu', 'wasm'])
  assert.deepEqual(loaded[0].sessionOptions, { enableCpuMemArena: false, enableMemPattern: false })
  assert.deepEqual(freed, ['webgpu', 'wasm'])
})

test('rejects altered model bytes before creating a session', async () => {
  let loaded = false
  const pool = createVocalSessionPool({
    expectedHash: 'bad',
    async fetchBytes() { return Uint8Array.of(1) },
    async loadSession() { loaded = true },
  })
  await assert.rejects(pool.session('/model.onnx', { device: 'webgpu' }), /SHA-256/)
  assert.equal(loaded, false)
})
