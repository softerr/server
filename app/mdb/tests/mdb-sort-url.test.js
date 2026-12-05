import assert from 'node:assert/strict'
import test from 'node:test'
import { readSort, writeSort } from '../src/sort.js'

test('database links round-trip each sort direction and retain the other view settings', () => {
  const params = new URLSearchParams('id=12&q=North&filter[3]=yes')
  const original = params.toString()
  for (const direction of ['asc', 'desc']) {
    const sort = { columnId: 7, direction }
    writeSort(params, sort)
    assert.deepEqual(readSort(new URLSearchParams(params.toString())), sort)
  }
  writeSort(params, null)
  assert.equal(params.toString(), original)
})

test('a sort column defaults to ascending and malformed sorts use saved row order', () => {
  assert.deepEqual(readSort(new URLSearchParams('sort_column_id=7')), { columnId: 7, direction: 'asc' })
  for (const query of ['', 'direction=desc', 'sort_column_id=0', 'sort_column_id=2.5',
    'sort_column_id=9007199254740993', 'sort_column_id=7&direction=invalid']) {
    assert.equal(readSort(new URLSearchParams(query)), null)
  }
})
