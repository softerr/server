import { parseBlob } from 'music-metadata'
import { estimateTempoAndKey } from './music-theory.js'

function safeInteger(value, min, max) {
  const rounded = Math.round(value)
  return Number.isFinite(value) && rounded >= min && rounded <= max ? rounded : null
}

self.onmessage = async ({ data: { blob, samples, sampleRate, channels, columns } }) => {
  try {
    const { format } = await parseBlob(blob, { skipCovers: true })
    const analysis = {
      duration_ms: safeInteger(format.duration * 1000, 0, 86400000),
      bit_rate: safeInteger(format.bitrate, 1, 1000000000),
      sample_rate_hz: safeInteger(format.sampleRate, 1, 1000000),
      bit_depth: safeInteger(format.bitsPerSample, 1, 64),
      channels: safeInteger(format.numberOfChannels, 1, 64),
      codec: typeof format.codec === 'string' && format.codec.trim()
        && new TextEncoder().encode(format.codec.trim()).length <= 100 ? format.codec.trim() : null,
      estimated_bpm: null, estimated_key: null, peak_db: null, average_db: null, dynamic_range_db: null,
    }
    let plots = null
    if (samples?.length) {
      const peaks = new Float32Array(columns)
      const energy = new Float32Array(columns)
      let totalSquared = 0
      let peak = 0
      for (let x = 0; x < columns; x++) {
        const start = Math.floor(x * samples.length / columns)
        const end = Math.floor((x + 1) * samples.length / columns)
        let squared = 0
        let localPeak = 0
        for (let i = start; i < end; i++) {
          const value = samples[i]
          localPeak = Math.max(localPeak, Math.abs(value))
          squared += value * value
        }
        totalSquared += squared
        peak = Math.max(peak, localPeak)
        peaks[x] = localPeak
        energy[x] = Math.sqrt(squared / Math.max(1, end - start))
      }
      plots = { peaks, energy }
      const music = estimateTempoAndKey({ sampleRate, getChannelData: () => samples })
      const peakDb = 20 * Math.log10(Math.max(peak, 1e-9))
      const averageDb = 20 * Math.log10(Math.max(Math.sqrt(totalSquared / samples.length), 1e-9))
      analysis.duration_ms ??= safeInteger(samples.length / sampleRate * 1000, 0, 86400000)
      analysis.sample_rate_hz ??= safeInteger(sampleRate, 1, 1000000)
      analysis.channels ??= safeInteger(channels, 1, 64)
      analysis.estimated_bpm = music.bpm
      analysis.estimated_key = music.key
      analysis.peak_db = Number(peakDb.toFixed(2))
      analysis.average_db = Number(averageDb.toFixed(2))
      analysis.dynamic_range_db = Number((peakDb - averageDb).toFixed(2))
    }
    self.postMessage({ analysis, plots })
  } catch (error) {
    self.postMessage({ error: error.message || 'Could not analyze audio.' })
  }
}
