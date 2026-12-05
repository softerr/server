export function readColumnFilters(params) {
  const filters = new Map()
  for (const [key, value] of params) {
    const match = /^filter\[([1-9]\d*)\]$/.exec(key)
    if (!match) continue
    const id = Number(match[1])
    const term = value.trim()
    if (Number.isSafeInteger(id) && term && !term.includes('\0') && [...term].length <= 200) {
      filters.set(id, term)
    }
  }
  return filters
}

export function writeColumnFilters(params, filters) {
  for (const key of [...params.keys()]) {
    if (key.startsWith('filter[')) params.delete(key)
  }
  for (const [id, term] of filters) params.set(`filter[${id}]`, term)
}

export function addColumnFilter(heading, column, filters, applyFilters) {
  const term = filters.get(column.id) ?? ''
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'mdb-column-action mdb-column-filter'
  button.classList.toggle('is-active', Boolean(term))
  button.dataset.filterColumn = String(column.id)
  button.title = term ? `Filter ${column.name} · ${term}` : `Filter ${column.name}`
  button.setAttribute('aria-label', button.title)
  button.setAttribute('aria-haspopup', 'dialog')
  button.innerHTML = `<svg viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" fill="none" aria-hidden="true">
    <path d="M1.5 2.5h13l-5 5.8v4.3l-3 1V8.3z"/></svg>`

  const form = document.createElement('form')
  form.popover = 'auto'
  form.className = 'mdb-filter-popover'
  form.setAttribute('role', 'dialog')
  form.setAttribute('aria-label', `Filter ${column.name}`)
  form.autocomplete = 'off'
  const anchor = `--mdb-filter-${column.id}`
  button.style.setProperty('anchor-name', anchor)
  form.style.setProperty('position-anchor', anchor)
  button.popoverTargetElement = form
  heading.append(button, form)

  function commit(value, clearAll = false) {
    form.hidePopover()
    const next = new Map(filters)
    if (clearAll) next.clear()
    else if (value) next.set(column.id, value)
    else next.delete(column.id)
    applyFilters(next, column.id)
  }

  form.addEventListener('beforetoggle', (event) => {
    if (event.newState !== 'open') return
    const bounds = button.getBoundingClientRect()
    form.style.setProperty('--filter-left', `${bounds.left}px`)
    form.style.setProperty('--filter-bottom', `${bounds.bottom}px`)
    form.innerHTML = `
      <label class="field"><span></span></label>
      <div class="mdb-filter-actions">
        <button type="button" data-clear>Clear filter</button>
        <button type="button" data-clear-all>Clear all</button>
        <button type="submit">Apply</button>
      </div>`
    const label = form.querySelector('label')
    label.querySelector('span').textContent = `Filter ${column.name}`
    let control
    if (column.type === 'checkbox' || column.type === 'image') {
      control = document.createElement('select')
      control.add(new Option('Any', ''))
      control.add(new Option(column.type === 'image' ? 'Has image' : 'Checked', 'yes'))
      control.add(new Option(column.type === 'image' ? 'No image' : 'Unchecked', 'no'))
    } else {
      control = document.createElement('input')
      control.type = 'search'
      control.placeholder = 'Contains…'
      control.maxLength = 200
    }
    control.name = 'term'
    control.autofocus = true
    control.value = term
    label.append(control)
    const clear = form.querySelector('[data-clear]')
    clear.hidden = !term
    clear.addEventListener('click', () => commit(''))
    const clearAll = form.querySelector('[data-clear-all]')
    clearAll.hidden = filters.size < 2
    clearAll.addEventListener('click', () => commit('', true))
  })
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    commit(form.elements.term.value.trim())
  })
  form.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      form.hidePopover()
    }
  })
}
