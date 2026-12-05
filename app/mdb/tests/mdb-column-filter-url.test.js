import assert from 'node:assert/strict'
import test from 'node:test'
import { readColumnFilters, writeColumnFilters } from '../src/column-filters.js'

test('column filters round-trip in a database link and clearing preserves other parameters', () => {
  const params = new URLSearchParams('id=12&source=library&filter[8]=old')
  const filters = new Map([[42, 'Šiauliai & A+B? #1 / 50%'], [7, 'no']])
  writeColumnFilters(params, filters)
  const shared = new URLSearchParams(params.toString())
  assert.deepEqual(readColumnFilters(shared), filters)
  writeColumnFilters(shared, new Map())
  assert.equal(shared.toString(), 'id=12&source=library')
})

test('a malformed filter in a shared link does not prevent other filters from loading', () => {
  const params = new URLSearchParams([
    ['filter[0]', 'city'], ['filter[9007199254740993]', 'name'], ['filter[x]', 'value'],
    ['filter[1]', '   '], ['filter[2]', 'x'.repeat(201)], ['filter[3]', 'a\0b'],
    ['filter[4]', '  yes  '],
  ])
  assert.deepEqual(readColumnFilters(params), new Map([[4, 'yes']]))
})
