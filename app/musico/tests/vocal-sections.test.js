import assert from 'node:assert/strict'
import test from 'node:test'
import { stitchVocalSections, vocalSections } from '../src/vocal-sections.js'

test('vocal sections cover the song and blend adjacent results without a seam', async () => {
  assert.deepEqual(vocalSections(75, 1), [
    { start: 0, end: 36 }, { start: 30, end: 66 }, { start: 60, end: 75 },
  ])
  const progress = []
  const output = await stitchVocalSections([new Float32Array(75)], 1,
    async (input, index) => [new Float32Array(input[0].length).fill(index + 1)],
    (completed, total) => progress.push([completed, total]))
  assert.deepEqual(progress, [[1, 3], [2, 3], [3, 3]])
  assert.equal(output[0].length, 75)
  assert.equal(output[0][29], 1)
  assert.equal(output[0][30], 1)
  assert.equal(output[0][33], 1.5)
  assert.equal(output[0][36], 2)
  assert.equal(output[0][63], 2.5)
  assert.equal(output[0][66], 3)
})

test('long vocal sections retain overlap while reducing repeated model work', async () => {
  assert.deepEqual(vocalSections(240, 1, { sectionSeconds: 180 }), [
    { start: 0, end: 186 }, { start: 180, end: 240 },
  ])
  const progress = []
  const output = await stitchVocalSections([new Float32Array(240)], 1,
    async (input, index) => [new Float32Array(input[0].length).fill(index + 1)],
    (completed, total) => progress.push([completed, total]), { sectionSeconds: 180 })
  assert.deepEqual(progress, [[1, 2], [2, 2]])
  assert.equal(output[0][179], 1)
  assert.equal(output[0][183], 1.5)
  assert.equal(output[0][186], 2)
})

test('mixer sections crossfade all four stereo pairs at the same samples', async () => {
  const output = await stitchVocalSections([new Float32Array(41)], 1, async (input, section) =>
    Array.from({ length: 8 }, (_, plane) => new Float32Array(input[0].length).fill(plane * 10 + section)),
  null, { sectionSeconds: 24, overlapSeconds: 6 })
  assert.equal(output.length, 8)
  for (const [plane, samples] of output.entries()) {
    assert.equal(samples.length, 41)
    assert.equal(samples[24], plane * 10)
    assert.equal(samples[27], plane * 10 + 0.5)
    assert.equal(samples[30], plane * 10 + 1)
  }
})
