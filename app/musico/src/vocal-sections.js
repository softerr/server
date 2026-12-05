export function vocalSections(length, sampleRate, { sectionSeconds = 30, overlapSeconds = 6 } = {}) {
  const stride = Math.max(1, Math.round(sectionSeconds * sampleRate))
  const overlap = Math.max(1, Math.round(overlapSeconds * sampleRate))
  const sections = []
  for (let start = 0; start < length; start += stride) {
    const end = Math.min(length, start + stride + overlap)
    sections.push({ start, end })
    if (end === length) break
  }
  return sections
}

export async function stitchVocalSections(channels, sampleRate, run, onCompleted, options = {}) {
  const length = channels[0].length
  const sections = vocalSections(length, sampleRate, options)
  let output = null
  let previousEnd = 0
  for (const [index, { start, end }] of sections.entries()) {
    const input = channels.map((channel) => channel.subarray(start, end))
    const stem = await run(input, index, sections.length)
    if (!output) output = stem.map(() => new Float32Array(length))
    if (stem.length !== output.length || stem.some((channel) => channel.length !== end - start)) {
      throw new Error('Vocal model returned audio with an unexpected length.')
    }
    const fadeLength = Math.max(0, previousEnd - start)
    for (let channel = 0; channel < stem.length; channel++) {
      const target = output[channel]
      const source = stem[channel]
      for (let n = 0; n < fadeLength; n++) {
        const blend = n / fadeLength
        target[start + n] = target[start + n] * (1 - blend) + source[n] * blend
      }
      target.set(source.subarray(fadeLength), start + fadeLength)
    }
    previousEnd = end
    onCompleted?.(index + 1, sections.length)
  }
  return output ?? channels.map(() => new Float32Array(0))
}
