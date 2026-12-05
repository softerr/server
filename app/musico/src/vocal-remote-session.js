import resample from '@audio/resample-sinc'

const shapes = {
  fast: { input: 'mag', output: 'estimate', channels: 2, frames: null },
  quality: { input: 'mix_spec', output: 'stems_spec', channels: 4, frames: 476 },
}

function inferenceHeaders(jobId) {
  const headers = { 'Content-Type': 'application/octet-stream' }
  if (jobId) headers['X-Musico-Job'] = jobId
  return headers
}

export function createRemoteVocalSession(modelName, device = 'cpu', jobId) {
  const shape = shapes[modelName]
  if (!shape) throw new Error('Unknown vocal model.')
  return async () => ({
    inputs: [{ name: shape.input, dims: shape.frames ? [1, shape.channels, 2049, shape.frames] : undefined }],
    outputs: [{ name: shape.output }],
    async run(feeds) {
      const input = feeds[shape.input]
      const frames = input?.dims?.[3]
      if (input?.type !== 'float32' || !(input.data instanceof Float32Array)
        || input.dims?.[0] !== 1 || input.dims?.[1] !== shape.channels || input.dims?.[2] !== 2049
        || !Number.isInteger(frames) || frames < 1 || frames > 1600
        || input.data.length !== shape.channels * 2049 * frames
        || (shape.frames !== null && frames !== shape.frames)) {
        throw new Error('The vocal model received an unexpected input shape.')
      }
      const response = await fetch(`/api/musico/vocal-infer/${modelName}?frames=${frames}${device === 'gpu' ? '&device=gpu' : ''}`, {
        method: 'POST', headers: inferenceHeaders(jobId), body: input.data,
      })
      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(body.error || `Server vocal inference failed (${response.status}).`)
      }
      const buffer = await response.arrayBuffer()
      const dims = modelName === 'fast' ? [1, 2, 2049, frames] : [1, 16, 2049, 476]
      const length = dims.reduce((total, size) => total * size, 1)
      if (buffer.byteLength !== length * 4) throw new Error('Server vocal inference returned an unexpected result.')
      return { [shape.output]: { data: new Float32Array(buffer), dims, type: 'float32' } }
    },
    free() {},
  })
}

export async function separateServerAudio(channels, sampleRate, device, model, mixer = false, jobId) {
  const length = channels[0].length
  const modelRate = 44100
  const convert = (channel, from, to) => from === to ? channel : resample(channel, { from, to })
  const left = convert(channels[0], sampleRate, modelRate)
  const channelCount = mixer ? 8 : 2
  if (!left.length) return Array.from({ length: channelCount }, () => new Float32Array(length))
  const right = channels.length === 1 ? left : convert(channels[1], sampleRate, modelRate)
  const input = new Float32Array(2 * left.length)
  input.set(left)
  input.set(right, left.length)
  const response = await fetch(`/api/musico/vocal-infer/${model}-audio?samples=${left.length}&device=${device}${mixer ? '&output=mixer' : ''}`, {
    method: 'POST', headers: inferenceHeaders(jobId), body: input,
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || `Server vocal inference failed (${response.status}).`)
  }
  const buffer = await response.arrayBuffer()
  if (buffer.byteLength !== left.byteLength * channelCount) throw new Error('Server returned an unexpected audio length.')
  return Array.from({ length: channelCount }, (_, index) => {
    const channel = new Float32Array(buffer, index * left.byteLength, left.length)
    const converted = convert(channel, modelRate, sampleRate)
    if (converted.length === length) return converted
    const fitted = new Float32Array(length)
    fitted.set(converted.subarray(0, length))
    return fitted
  })
}
