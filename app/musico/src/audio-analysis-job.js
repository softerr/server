async function decode(blob, signal) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext
  if (!AudioContextClass) return null
  const bytes = await blob.arrayBuffer()
  signal.throwIfAborted()
  const context = new AudioContextClass()
  const close = () => context.close().catch(() => {})
  signal.addEventListener('abort', close, { once: true })
  try {
    return await context.decodeAudioData(bytes)
  } catch {
    // Metadata can still be analyzed for formats the browser cannot decode.
    signal.throwIfAborted()
    return null
  } finally {
    signal.removeEventListener('abort', close)
    if (!signal.aborted) await close()
  }
}

export async function analyzeTrackAudio(trackId, columns, signal) {
  const response = await fetch(`/api/musico/tracks/${trackId}/file`, { signal })
  if (!response.ok) throw new Error('Could not load audio for analysis.')
  const blob = await response.blob()
  const buffer = await decode(blob, signal)
  signal.throwIfAborted()
  const worker = new Worker(new URL('./audio-analysis.worker.js', import.meta.url), { type: 'module' })
  let abort
  try {
    const result = await new Promise((resolve, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
      worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data)
      worker.onerror = event => reject(new Error(event.message || 'Audio analysis stopped unexpectedly.'))
      const samples = buffer?.getChannelData(0).slice()
      worker.postMessage({ blob, samples, sampleRate: buffer?.sampleRate, channels: buffer?.numberOfChannels, columns },
        samples ? [samples.buffer] : [])
    })
    return { ...result, buffer }
  } finally {
    signal.removeEventListener('abort', abort)
    worker.terminate()
  }
}
