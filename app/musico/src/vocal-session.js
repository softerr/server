import { models } from '@audio/neural-separate'
import { fetchModel, load } from '@audio/neural-runtime'

const sessionOptions = { enableCpuMemArena: false, enableMemPattern: false }

export function createVocalSessionPool({ fetchBytes = fetchModel, loadSession = load,
  expectedHash = models.scnet.sha256 } = {}) {
  let modelBytes
  const sessions = new Map()

  function verifiedModel(spec) {
    if (!modelBytes) modelBytes = (async () => {
      const bytes = typeof spec === 'string' ? await fetchBytes(spec) : spec
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
        (byte) => byte.toString(16).padStart(2, '0')).join('')
      if (hash !== expectedHash) throw new Error('The vocal model failed its SHA-256 check.')
      return bytes
    })()
    return modelBytes
  }

  async function session(spec, opts) {
    const backend = opts.device
    let pending = sessions.get(backend)
    if (!pending) {
      pending = verifiedModel(spec).then((bytes) => loadSession(bytes, {
        backend, sessionOptions, wasmPaths: opts.wasmPaths,
      }))
      sessions.set(backend, pending)
    }
    let shared
    try { shared = await pending }
    catch (error) {
      if (sessions.get(backend) === pending) sessions.delete(backend)
      throw error
    }
    // neural-separate calls free() after each section; the pool owns this session.
    return { inputs: shared.inputs, outputs: shared.outputs, run: shared.run, free() {} }
  }

  async function release(backend) {
    const pending = sessions.get(backend)
    sessions.delete(backend)
    if (pending) (await pending.catch(() => null))?.free()
  }

  async function releaseAll() {
    await Promise.all([...sessions.keys()].map(release))
  }

  return { session, release, releaseAll }
}
