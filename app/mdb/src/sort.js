export function readSort(params) {
  const id = params.get('sort_column_id')
  const columnId = Number(id)
  const direction = params.get('direction') ?? 'asc'
  if (!id || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(columnId)
    || !['asc', 'desc'].includes(direction)) return null
  return { columnId, direction }
}

export function writeSort(params, sort) {
  if (sort) {
    params.set('sort_column_id', String(sort.columnId))
    params.set('direction', sort.direction)
  } else {
    params.delete('sort_column_id')
    params.delete('direction')
  }
}
