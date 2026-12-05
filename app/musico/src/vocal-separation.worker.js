import { stemNames } from './stem-mix.js'
import separate from '@audio/neural-separate'
import { stitchVocalSections } from './vocal-sections.js'
import { createVocalSessionPool } from './vocal-session.js'
import { vocalModels } from './vocal-models.js'
import { refineScnetVocals } from './scnet-vocals.js'
import { createRemoteVocalSession, separateServerAudio } from './vocal-remote-session.js'
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import wasmModule from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'
import gpuModule from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url'
import gpuWasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url'

// An external module URL also tells Emscripten what script to load in its
// pthread workers. The bundled Musico worker has its own message protocol.
function runtimePaths(mjs, wasm) {
  return { mjs: new URL(mjs, self.location.href).href, wasm: new URL(wasm, self.location.href).href }
}
const runtimeAssets = {
  wasm: runtimePaths(wasmModule, wasmUrl),
  webgpu: runtimePaths(gpuModule, gpuWasm),
}

self.onmessage = async ({ data }) => {
  const { channels, sampleRate, tryGpu = true, pageHasWebGpu = false, gpuTarget = null,
    vocalModel = 'fast', execution = 'browser', processor = 'auto', mixer = false, jobId } = data
  const selectedModel = vocalModels[vocalModel] || vocalModels.fast
  const onServer = execution === 'server'
  const serverDevice = processor === 'gpu' ? 'gpu' : 'cpu'
  const pool = onServer ? null : createVocalSessionPool({ expectedHash: selectedModel.sha256 })
  const loadSession = onServer ? createRemoteVocalSession('fast', serverDevice, jobId) : pool.session
  async function session(spec, opts) {
    const loaded = await loadSession(spec, { ...opts, wasmPaths: runtimeAssets[opts.device] })
    if (mixer || vocalModel !== 'quality') return loaded
    return { ...loaded, async run(feeds) {
      const output = await loaded.run(feeds)
      refineScnetVocals(feeds.mix_spec.data, output.stems_spec.data)
      return output
    } }
  }
  try {
    if (mixer && vocalModel === 'fast') throw new Error('The mixer requires SCNet or SCNet Large.')
    if (!channels[0]?.length) throw new Error('Audio contains no samples.')
    const targets = mixer ? stemNames : ['vocals']
    self.postMessage({ type: 'loading' })
    let adapter = null
    let gpuFailure = ''
    const gpu = self.navigator.gpu
    const usable = (candidate) => candidate && !candidate.isFallbackAdapter
      && !candidate.info?.isFallbackAdapter
      && !/swiftshader|llvmpipe/i.test([candidate.info?.architecture, candidate.info?.description]
        .filter(Boolean).join(' '))
    if (tryGpu && gpu?.requestAdapter) {
      const powerPreference = gpuTarget === 'intel' ? 'low-power' : 'high-performance'
      try { adapter = await gpu.requestAdapter({ powerPreference }) }
      catch (error) { gpuFailure = error?.message || 'The GPU adapter request failed.' }
      if (!usable(adapter) && !gpuTarget) {
        try { adapter = await gpu.requestAdapter() }
        catch (error) { gpuFailure = error?.message || 'The default adapter request failed.' }
      }
    }
    if (tryGpu && !gpu?.requestAdapter) gpuFailure = pageHasWebGpu
      ? 'WebGPU is available in the page but unavailable in the audio worker.'
      : 'WebGPU is unavailable on this page and in the audio worker.'
    else if (tryGpu && !adapter && !gpuFailure) gpuFailure = gpuTarget
      ? `The browser did not provide a ${gpuTarget} WebGPU adapter.`
      : 'Neither GPU adapter request returned an adapter.'
    if (adapter && !usable(adapter)) {
      gpuFailure = 'Only a software GPU adapter was available.'
    }
    let device = onServer ? 'server' : usable(adapter) ? 'webgpu' : 'wasm'
    const gpuName = adapter?.info?.description || [adapter?.info?.vendor, adapter?.info?.architecture]
      .filter(Boolean).join(' ')
    let gpuIdentityUnavailable = false
    if (device === 'webgpu' && gpuTarget) {
      const identity = [adapter.info?.vendor, adapter.info?.architecture, adapter.info?.device,
        adapter.info?.description].filter(Boolean).join(' ').toLowerCase()
      const vendor = /intel|8086/.test(identity) ? 'intel' : /amd|radeon|1002/.test(identity) ? 'amd' : null
      gpuIdentityUnavailable = !vendor
      if (vendor && vendor !== gpuTarget) {
        gpuFailure = `The browser selected ${gpuName || vendor} instead of ${gpuTarget}.`
        device = 'wasm'
      }
    }
    if (device === 'webgpu') {
      try { (await import('onnxruntime-web/webgpu')).env.webgpu.adapter = adapter }
      catch (error) {
        gpuFailure = `${gpuName ? `${gpuName}: ` : ''}${error?.message || 'The GPU model could not start.'}`
        device = 'wasm'
      }
    }
    if (!onServer && processor === 'gpu' && device !== 'webgpu') {
      throw new Error(gpuFailure || 'Browser GPU unavailable. Select CPU to continue.')
    }
    if (gpuFailure) self.postMessage({ type: 'gpu-unavailable' })
    function announceBackend(reason = '', resumed = false, completedSections = 0, totalSections = 0) {
      self.postMessage({ type: 'backend', name: self.crossOriginIsolated ? 'multithreaded CPU' : 'single-threaded CPU',
        gpuFailure: reason.slice(0, 240), resumed, completedSections, totalSections })
    }
    if (device === 'server') self.postMessage({ type: 'backend', name: `server ${serverDevice.toUpperCase()}` })
    else if (device === 'webgpu') {
      const preferred = gpuTarget === 'intel' ? 'low-power' : 'high-performance'
      const label = gpuIdentityUnavailable && gpuTarget
        ? `${preferred} preference, identity unavailable`
        : gpuName || 'identity unavailable'
      self.postMessage({ type: 'backend', name: `GPU (${label})`, gpuIdentityUnavailable })
    }
    else announceBackend(gpuFailure)

    let backendStartedAt = performance.now()
    let backendStartSection = 0
    // The library splits and overlaps model windows itself. Larger outer sections
    // avoid repeating those windows; GPU sections stay short for crash recovery.
    const serverAudio = onServer && vocalModel !== 'fast'
    const sectionSeconds = onServer ? { fast: 180, quality: mixer ? 24 : 49.5, studio: 8 }[vocalModel]
      : device === 'wasm' ? 90 : 30
    const overlapSeconds = onServer && vocalModel === 'studio' ? 3 : 6
    function remainingSeconds(completed, total) {
      const count = completed - backendStartSection
      return count > 0 ? Math.ceil((performance.now() - backendStartedAt) / 1000 / count * (total - completed)) : null
    }
    const planes = await stitchVocalSections(channels, sampleRate, async (input, index, total) => {
      if (serverAudio) return separateServerAudio(input, sampleRate, serverDevice, vocalModel, mixer, jobId)
      const options = {
        model: selectedModel.model, modelType: selectedModel.modelType,
        targetRate: selectedModel.targetRate,
        // The library pads both edges for large steps, even if the clip fits one window.
        step: selectedModel.step && input[0].length <= 11 * sampleRate ? 0.5 : selectedModel.step,
        targets, sampleRate, session,
        progress: ({ chunk, totalChunks }) => self.postMessage({ type: 'progress', completed: index,
          totalChunks: total, part: chunk, totalParts: totalChunks,
          remainingSeconds: remainingSeconds(index + (chunk - 1) / totalChunks, total) }),
      }
      async function run() {
        const { stems } = await separate(input, { ...options, device })
        return targets.flatMap(name => stems[name])
      }
      try { return await run() }
      catch (error) {
        if (device !== 'webgpu' || processor === 'gpu') throw error
        await pool.release('webgpu')
        gpuFailure = `${gpuName ? `${gpuName}: ` : ''}${error?.message || 'GPU processing stopped.'}`
        device = 'wasm'
        backendStartSection = index
        backendStartedAt = performance.now()
        self.postMessage({ type: 'gpu-unavailable' })
        announceBackend(gpuFailure, true, index, total)
        return run()
      }
    }, (completed, total) => self.postMessage({ type: 'progress', completed, totalChunks: total,
      remainingSeconds: remainingSeconds(completed, total) }), { sectionSeconds, overlapSeconds })
    await pool?.releaseAll()
    const channelsPerStem = planes.length / targets.length
    const stems = Object.fromEntries(targets.map((name, i) =>
      [name, planes.slice(i * channelsPerStem, (i + 1) * channelsPerStem)]))
    self.postMessage({ type: 'complete', stems, vocals: stems.vocals, sampleRate },
      planes.map((channel) => channel.buffer))
  } catch (error) {
    await pool?.releaseAll()
    const message = error?.message || 'Vocal separation failed.'
    self.postMessage({ type: 'error', message: /Failed to fetch dynamically imported module|Outdated Optimize Dep/.test(message)
      ? 'The development server changed its audio dependencies. Reload Musico and try again.' : message })
  }
}
