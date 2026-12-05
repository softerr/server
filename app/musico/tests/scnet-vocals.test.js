import assert from 'node:assert/strict'
import test from 'node:test'
import { refineScnetVocals } from '../src/scnet-vocals.js'

test('cancellation uses each stereo channel’s complex source power', () => {
  const mix = Float32Array.of(1, 0, 0, 2)
  const stems = new Float32Array(16)
  stems[0] = 1 // left: only drums
  stems[15] = 2 // right: only vocals, imaginary component
  refineScnetVocals(mix, stems)
  assert.deepEqual(stems.subarray(12), Float32Array.of(0, 0, 0, 2.16))
})
