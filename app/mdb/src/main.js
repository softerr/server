import './style.css'
import { startAuthApp } from '@softerr/shared/auth-app.js'
import { createPageNotice } from '@softerr/shared/page-notice.js'
import { deleteIcon, editIcon } from '@softerr/shared/icons.js'
import { setupMdbSuggestions } from './suggestions.js'
import { renderDatabases } from './library.js'
import { setupMdbSharing } from './sharing.js'
import { createImagePicker } from './image-picker.js'
import { createOrderingController } from './ordering.js'
import { createCsvController } from './csv.js'
import { createChoiceController } from './choices.js'
import { createTableController } from './table.js'
import { readColumnFilters, writeColumnFilters } from './column-filters.js'
import { readSort, writeSort } from './sort.js'
import { createColumnDialog } from './column-dialog.js'
import { createDeleteDialog } from './delete-dialog.js'

const pageArrowIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14 5-7 7 7 7"/></svg>`
const importCsvIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12 3v12m-4-4 4 4 4-4M4 17v3h16v-3"/>
</svg>`
const exportCsvIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M12 16V4m-4 4 4-4 4 4M4 17v3h16v-3"/>
</svg>`
const suggestionsIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M20 11.5c0 4.2-3.6 7.5-8 7.5-1.1 0-2.1-.2-3-.6L4 20l1.1-4.1A7.2 7.2 0 0 1 4 11.5C4 7.4 7.6 4 12 4s8 3.4 8 7.5Z"/>
  <path d="M8.5 10h7M8.5 13h5"/>
</svg>`
const shareIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <circle cx="9" cy="8" r="3"/><path d="M3.5 19v-1.5a5.5 5.5 0 0 1 11 0V19H3.5ZM19 8v6m-3-3h6"/>
</svg>`

function renderDatabaseEditor(app, { requestJson, postJson, responseError, setStatus }) {
  const page = app.querySelector('#page')
  const routeParams = new URLSearchParams(window.location.hash.slice('#database?'.length))
  const databaseId = Number(routeParams.get('id'))
  if (!Number.isSafeInteger(databaseId) || databaseId < 1) {
    page.innerHTML = '<main class="mdb-page"><a class="back-button" href="#home">← Databases</a><p>Database not found.</p></main>'
    return
  }
  const endpoint = `/api/mdb/databases/${databaseId}`
  page.innerHTML = `
    <main class="mdb-page mdb-editor">
      <header class="mdb-editor-heading">
        <div class="mdb-editor-heading-main">
          <a class="back-button" href="#home">← Databases</a>
          <h1 id="mdb-editor-title" class="section-title">Database</h1>
          <button id="mdb-rename-button" class="mdb-rename-button" type="button" aria-label="Rename database" title="Rename database" hidden>${editIcon}</button>
        </div>
        <div class="mdb-editor-actions">
          <label class="mdb-editor-search">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>
            <input id="mdb-row-search" type="search" aria-label="Search rows" placeholder="Search rows" autocomplete="off" />
          </label>
          <button id="mdb-import-button" class="auth-button auth-button-secondary mdb-editor-tool" type="button" aria-label="Import CSV" title="Import CSV">${importCsvIcon}</button>
          <button id="mdb-export-button" class="auth-button auth-button-secondary mdb-editor-tool" type="button" aria-label="Export CSV" aria-haspopup="dialog" title="Export CSV" disabled>${exportCsvIcon}</button>
          <button id="mdb-suggestions-button" class="auth-button auth-button-secondary mdb-editor-tool" type="button" aria-label="Suggestions" title="Suggestions">${suggestionsIcon}<span class="mdb-suggestions-count" aria-hidden="true" hidden></span></button>
          <button id="mdb-share-button" class="auth-button auth-button-secondary mdb-editor-tool" type="button" aria-label="Share database" title="Share database" hidden>${shareIcon}</button>
          <div class="mdb-header-pager">
            <label class="mdb-page-size">Rows
              <select id="mdb-page-size" aria-label="Rows per page">
                <option value="25">25</option>
                <option value="50" selected>50</option>
                <option value="100">100</option>
                <option value="200">200</option>
                <option value="all">All</option>
              </select>
            </label>
            <nav class="mdb-table-pager" aria-label="Table pages">
              <span id="mdb-page-summary" class="mdb-page-summary" aria-live="polite"></span>
              <div id="mdb-page-arrows" class="mdb-page-arrows">
                <button id="mdb-page-prev" class="mdb-page-arrow" type="button" aria-label="Previous page" title="Previous page">${pageArrowIcon}</button>
                <button id="mdb-page-next" class="mdb-page-arrow is-next" type="button" aria-label="Next page" title="Next page">${pageArrowIcon}</button>
              </div>
            </nav>
          </div>
          <input id="mdb-import-file" type="file" accept=".csv,text/csv" hidden />
        </div>
      </header>
      <p id="mdb-editor-status" class="form-status" role="status" aria-live="polite"></p>
      <div id="mdb-table-area" class="mdb-table-area"></div>
    </main>
    <dialog id="mdb-share-dialog" class="mdb-dialog mdb-share-dialog" aria-labelledby="mdb-share-title">
      <div class="mdb-dialog-heading">
        <h2 id="mdb-share-title">Share database</h2>
        <button id="mdb-share-close" type="button" aria-label="Close sharing">×</button>
      </div>
      <p>Choose what each person can do with this database.</p>
      <div id="mdb-share-list" class="mdb-share-list"></div>
      <form id="mdb-share-form">
        <label class="field"><span>Username</span><input name="username" maxlength="100" required autocomplete="off" /></label>
        <label class="field"><span>Access</span><select name="permission"><option value="view">Can view</option><option value="edit">Can edit</option></select></label>
        <p id="mdb-share-status" class="form-status" role="status" aria-live="polite"></p>
        <div class="dialog-actions"><button class="auth-button auth-button-primary" type="submit">Share</button></div>
      </form>
    </dialog>
    <dialog id="mdb-rename-dialog" class="mdb-dialog" aria-labelledby="mdb-rename-title">
      <h2 id="mdb-rename-title">Rename database</h2>
      <form id="mdb-rename-form">
        <label class="field"><span>Name</span><input name="name" maxlength="100" required autocomplete="off" /></label>
        <p id="mdb-rename-status" class="form-status" role="status" aria-live="polite"></p>
        <div class="dialog-actions">
          <button id="mdb-rename-cancel" class="auth-button auth-button-secondary" type="button">Cancel</button>
          <button class="auth-button auth-button-primary" type="submit">Save</button>
        </div>
      </form>
    </dialog>
    <dialog id="mdb-column-dialog" class="mdb-dialog" aria-labelledby="mdb-column-title">
      <div class="mdb-dialog-heading">
        <h2 id="mdb-column-title">Add column</h2>
        <button id="mdb-column-delete" class="mdb-dialog-delete" type="button" aria-label="Delete column" title="Delete column" hidden>${deleteIcon}</button>
      </div>
      <form id="mdb-column-form">
        <label class="field"><span>Column name</span><input name="name" maxlength="100" required autocomplete="off" /></label>
        <label class="field"><span>Type</span><select name="type">
          <option value="text">Text</option><option value="number">Number</option>
          <option value="date">Date</option><option value="checkbox">Checkbox</option><option value="image">Image</option>
          <option value="select">Select</option><option value="multi_select">Multi-select</option>
          <option value="relation">Relation</option><option value="multi_relation">Multi-relation</option>
        </select></label>
        <div id="mdb-options-field" class="field" hidden>
          <span>Options</span>
          <div id="mdb-column-options" class="mdb-column-option-list"></div>
        </div>
        <label id="mdb-relation-field" class="field" hidden><span>Related database</span><select name="relation_database_id"></select></label>
        <label id="mdb-relation-display-field" class="field" hidden><span>Display column</span><select name="relation_display_column_id"></select></label>
        <p id="mdb-column-status" class="form-status" role="status" aria-live="polite"></p>
        <div class="dialog-actions">
          <button id="mdb-column-cancel" class="auth-button auth-button-secondary" type="button">Cancel</button>
          <button id="mdb-column-submit" class="auth-button auth-button-primary" type="submit">Add column</button>
        </div>
      </form>
    </dialog>
    <dialog id="mdb-multi-dialog" class="mdb-dialog" aria-labelledby="mdb-multi-title">
      <h2 id="mdb-multi-title">Select options</h2>
      <form id="mdb-multi-form">
        <input id="mdb-related-search" type="search" aria-label="Search related rows" placeholder="Search related rows" autocomplete="off" hidden />
        <div id="mdb-multi-options" class="mdb-option-list"></div>
        <nav id="mdb-related-pages" class="mdb-table-pager mdb-related-pages" aria-label="Related row pages" hidden>
          <span id="mdb-related-summary" class="mdb-page-summary" aria-live="polite"></span>
          <div class="mdb-page-arrows">
            <button id="mdb-related-prev" class="mdb-page-arrow" type="button" aria-label="Previous related rows page" title="Previous page">${pageArrowIcon}</button>
            <button id="mdb-related-next" class="mdb-page-arrow is-next" type="button" aria-label="Next related rows page" title="Next page">${pageArrowIcon}</button>
          </div>
        </nav>
        <p id="mdb-multi-status" class="form-status" role="status" aria-live="polite"></p>
        <div class="dialog-actions">
          <button id="mdb-multi-cancel" class="auth-button auth-button-secondary" type="button">Cancel</button>
          <button class="auth-button auth-button-primary" type="submit">Save</button>
        </div>
      </form>
    </dialog>
    <dialog id="mdb-delete-dialog" class="mdb-dialog mdb-delete-dialog" aria-labelledby="mdb-delete-title">
      <h2 id="mdb-delete-title"></h2>
      <p id="mdb-delete-description"></p>
      <div id="mdb-delete-usage" class="mdb-delete-usage" hidden>
        <p id="mdb-delete-usage-summary"></p>
        <ul id="mdb-delete-usage-list"></ul>
      </div>
      <p id="mdb-delete-status" class="form-status" role="status" aria-live="polite"></p>
      <div class="dialog-actions">
        <button id="mdb-delete-cancel" class="auth-button auth-button-secondary" type="button">Cancel</button>
        <button id="mdb-delete-confirm" class="auth-button auth-button-primary" type="button">Delete</button>
      </div>
    </dialog>
    <dialog id="mdb-export-dialog" class="mdb-dialog" aria-labelledby="mdb-export-title">
      <h2 id="mdb-export-title">Choose columns to export</h2>
      <form id="mdb-export-form">
        <label class="mdb-option"><input id="mdb-export-all" type="checkbox" />All columns</label>
        <div id="mdb-export-columns" class="mdb-option-list" role="group" aria-label="Export columns"></div>
        <div class="dialog-actions">
          <button id="mdb-export-cancel" class="auth-button auth-button-secondary" type="button">Cancel</button>
          <button class="auth-button auth-button-primary" type="submit">Export CSV</button>
        </div>
      </form>
    </dialog>
    <dialog id="mdb-import-dialog" class="mdb-dialog mdb-import-dialog" aria-labelledby="mdb-import-title">
      <h2 id="mdb-import-title">Review CSV columns</h2>
      <p id="mdb-import-summary"></p>
      <form id="mdb-import-form">
        <div id="mdb-import-columns" class="mdb-import-columns"></div>
        <p id="mdb-import-status" class="form-status" role="status" aria-live="polite"></p>
        <div class="dialog-actions">
          <button id="mdb-import-cancel" class="auth-button auth-button-secondary" type="button">Cancel</button>
          <button class="auth-button auth-button-primary" type="submit">Import</button>
        </div>
      </form>
    </dialog>
  `

  const notice = createPageNotice(page.querySelector('.mdb-page'))
  const title = page.querySelector('#mdb-editor-title')
  const status = page.querySelector('#mdb-editor-status')
  const renameButton = page.querySelector('#mdb-rename-button')
  const renameDialog = page.querySelector('#mdb-rename-dialog')
  const renameForm = page.querySelector('#mdb-rename-form')
  const renameStatus = page.querySelector('#mdb-rename-status')
  const searchInput = page.querySelector('#mdb-row-search')
  const tableArea = page.querySelector('#mdb-table-area')
  const pageSizeSelect = page.querySelector('#mdb-page-size')
  const pageSizeStorageKey = 'mdb.rowsPerPage'
  try {
    const savedPageSize = window.localStorage.getItem(pageSizeStorageKey)
    if ([...pageSizeSelect.options].some((option) => option.value === savedPageSize)) {
      pageSizeSelect.value = savedPageSize
    }
  } catch { /* Storage may be unavailable; the default page size still works. */ }
  const pagePrev = page.querySelector('#mdb-page-prev')
  const pageNext = page.querySelector('#mdb-page-next')
  const pageArrows = page.querySelector('#mdb-page-arrows')
  const pageSummary = page.querySelector('#mdb-page-summary')
  const exportButton = page.querySelector('#mdb-export-button')
  const pendingWrites = new Set()
  let databases = []
  let relatedDatabases = new Map()
  let relationRefreshes = new Map()
  let relationChoiceCaches = new Map()
  let refreshGeneration = 0
  let rowsReady = Promise.resolve()
  let activeSort = readSort(routeParams)
  let columnFilters = new Map()
  let displayedRowsFiltered = false
  searchInput.value = routeParams.get('q') ?? ''
  let searchQuery = searchInput.value.trim()
  let pageOffset = 0
  let pageSize = pageSizeSelect.value === 'all' ? null : Number(pageSizeSelect.value)
  let pageTotal = 0
  let loadedRows = 0
  let allRowsLoading = false
  let currentTable = null
  let canEdit = false

  renameButton.addEventListener('click', () => {
    renameForm.elements.name.value = currentTable?.database.name ?? title.textContent
    setStatus(renameStatus, '')
    renameDialog.showModal()
    renameForm.elements.name.focus()
    renameForm.elements.name.select()
  })
  page.querySelector('#mdb-rename-cancel').addEventListener('click', () => renameDialog.close())
  renameForm.addEventListener('submit', async (event) => {
    event.preventDefault()
    const name = renameForm.elements.name.value.trim()
    if (!name) {
      setStatus(renameStatus, 'Enter a database name.', true)
      renameForm.elements.name.focus()
      return
    }
    if (name === currentTable?.database.name) { renameDialog.close(); return }
    const button = renameForm.querySelector('[type="submit"]')
    if (button.disabled) return
    button.disabled = true
    setStatus(renameStatus, '')
    try {
      await Promise.all([...pendingWrites])
      const [response, payload] = await requestJson('PATCH', endpoint, { name })
      if (!page.isConnected) return
      if (!response.ok) {
        setStatus(renameStatus, responseError(response, payload), true)
        return
      }
      title.textContent = payload.name
      if (currentTable) currentTable.database.name = payload.name
      const listed = databases.find((database) => database.id === databaseId)
      if (listed) listed.name = payload.name
      const related = relatedDatabases.get(databaseId)
      if (related) related.database.name = payload.name
      renameDialog.close()
      notice.show('Database renamed.')
    } catch (error) {
      if (page.isConnected) setStatus(renameStatus,
        error.message || 'Could not rename database. Please try again.', true)
    } finally {
      button.disabled = false
    }
  })

  function updateViewUrl({ pushHistory = false } = {}) {
    writeSort(routeParams, activeSort)
    if (searchQuery) routeParams.set('q', searchQuery)
    else routeParams.delete('q')
    const hash = `#database?${routeParams}`
    if (window.location.hash === hash) return
    if (pushHistory) window.history.pushState(window.history.state, '', hash)
    else window.history.replaceState(window.history.state, '', hash)
  }

  function setActiveSort(sort, options) {
    activeSort = sort
    updateViewUrl(options)
  }

  function setColumnFilters(filters, options) {
    columnFilters = filters
    writeColumnFilters(routeParams, filters)
    updateViewUrl(options)
  }

  setColumnFilters(readColumnFilters(routeParams))
  async function applyColumnFilters(filters, columnId) {
    setColumnFilters(filters, { pushHistory: true })
    pageOffset = 0
    if (await refresh({ preserveScroll: true }) && document.activeElement === document.body) {
      tableArea.querySelector(`[data-filter-column="${columnId}"]`)?.focus({ preventScroll: true })
    }
  }

  function hasRowFilters() {
    return searchQuery !== '' || columnFilters.size > 0
  }

  function rowsCannotReorder() {
    return allRowsLoading || activeSort !== null || hasRowFilters() || displayedRowsFiltered
  }

  function viewParameters() {
    const params = new URLSearchParams()
    if (searchQuery) params.set('q', searchQuery)
    writeColumnFilters(params, columnFilters)
    writeSort(params, activeSort)
    return params
  }

  let searchTimer = null
  let newSearchEntry = true
  searchInput.addEventListener('input', () => {
    const next = searchInput.value.trim()
    if (next === searchQuery) return
    searchQuery = next
    updateViewUrl({ pushHistory: newSearchEntry })
    newSearchEntry = false
    pageOffset = 0
    clearTimeout(searchTimer)
    searchTimer = setTimeout(() => refresh(), 250)
  })
  searchInput.addEventListener('blur', () => { newSearchEntry = true })
  function clearRowFilters() {
    if (!searchInput.value && !columnFilters.size) return
    clearTimeout(searchTimer)
    searchInput.value = ''
    searchQuery = ''
    setColumnFilters(new Map())
    pageOffset = 0
  }
  pageSizeSelect.addEventListener('change', () => {
    pageSize = pageSizeSelect.value === 'all' ? null : Number(pageSizeSelect.value)
    try { window.localStorage.setItem(pageSizeStorageKey, pageSizeSelect.value) } catch { /* Keep this choice for the current page. */ }
    pageOffset = 0
    refresh()
  })
  pagePrev.addEventListener('click', () => {
    if (pageSize === null) return
    pageOffset = Math.max(0, pageOffset - pageSize)
    refresh()
  })
  pageNext.addEventListener('click', () => {
    if (pageSize === null) return
    pageOffset += pageSize
    refresh()
  })
  function updatePageControls() {
    const first = pageTotal === 0 ? 0 : pageOffset + 1
    const last = Math.min(pageOffset + (pageSize ?? loadedRows), pageTotal)
    pageSummary.textContent = pageTotal === 0 ? '0 rows' : `${first}–${last} of ${pageTotal}`
    pageArrows.hidden = pageSize === null || pageTotal <= pageSize
    pagePrev.disabled = pageSize === null || pageOffset === 0
    pageNext.disabled = pageSize === null || pageOffset + pageSize >= pageTotal
  }

  function revealRow(rowId) {
    const row = tableArea.querySelector(`tbody tr.mdb-data-row[data-row-id="${rowId}"]`)
    if (!row) return false
    row.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    row.querySelector('.mdb-cell-control, .mdb-multi-button')?.focus({ preventScroll: true })
    return true
  }

  async function loadRelationLabels(rows, columns, relatedIds, generation, refreshStart = new Map()) {
    if (!page.isConnected || generation !== refreshGeneration) return
    await Promise.all(relatedIds.map(async (id) => {
      if (id !== databaseId && !databases.some((database) => database.id === id)) return
      for (const column of columns.filter((item) => item.relation_database_id === id)) {
        const ids = [...new Set(rows.flatMap((row) => {
          const value = row.values?.[column.id]
          return Array.isArray(value) ? value : value == null ? [] : [value]
        }))]
        const cache = relationChoiceCaches.get(column.id)
        if (!cache || !ids.length) continue
        for (let offset = 0; offset < ids.length; offset += 100) {
          const selected = ids.slice(offset, offset + 100)
          const params = new URLSearchParams({ ids: selected.join(','),
            display_column_id: String(column.relation_display_column_id ?? 0) })
          const [choiceResponse, choicePayload] = await requestJson('GET',
            `/api/mdb/databases/${id}/choices?${params}`)
          if (!choiceResponse.ok) throw new Error(responseError(choiceResponse, choicePayload))
          if (!page.isConnected || generation !== refreshGeneration) return
          for (const choice of choicePayload.choices) cache.labels.set(choice.id, choice.label)
        }
      }
      if (!page.isConnected || generation !== refreshGeneration) return
      for (const update of (relationRefreshes.get(id) ?? []).slice(refreshStart.get(id) ?? 0)) update()
    }))
  }

  const { dragHandle, dropTarget } = createOrderingController({
    page, tableArea, endpoint, requestJson, responseError, setStatus, status, notice, pendingWrites,
    refresh, applyRowOrder: (oldIds, nextIds, movedId, offset, size) => {
      if (pageOffset !== offset || pageSize !== size || rowsCannotReorder()) return false
      return currentTable?.reorderRows(oldIds, nextIds, movedId) ?? false
    },
    rowsCannotReorder,
    getPageSize: () => pageSize, getPageOffset: () => pageOffset,
  })

  function saveCell(control, rowId, columnId, value, previous, restore, saved) {
    if (!canEdit) return null
    if (JSON.stringify(value) === JSON.stringify(previous)) return null
    control.disabled = true
    notice.show('Saving cell…', 'info')
    const write = requestJson('PUT', `${endpoint}/rows/${rowId}/cells/${columnId}`, { value })
      .then(([response, payload]) => {
        if (!page.isConnected) return
        if (!response.ok) throw new Error(responseError(response, payload))
        saved(payload.value)
        const row = currentTable?.rows.get(rowId)
        if (row) row.values[columnId] = payload.value
        if (activeSort?.columnId === columnId || hasRowFilters()) refresh()
        setStatus(status, '')
        notice.show('Saved.')
        return true
      })
      .catch((error) => {
        if (!page.isConnected) return
        restore(previous)
        setStatus(status, '')
        notice.show(error.message || 'Could not save cell.', 'error')
        return false
      })
      .finally(() => {
        control.disabled = false
        pendingWrites.delete(write)
      })
    pendingWrites.add(write)
    return write
  }

  const { addChoiceControl } = createChoiceController({ page, endpoint, requestJson, postJson,
    responseError, setStatus, notice, pendingWrites, saveCell, refresh,
    getRelatedDatabases: () => relatedDatabases,
    getRelationChoiceCaches: () => relationChoiceCaches,
    getRelationRefreshes: () => relationRefreshes })
  const { openImageDialog } = createImagePicker({ page, requestJson, responseError, setStatus, notice, saveCell })

  async function applyRowDeletion(rowId) {
    const table = currentTable
    if (!table?.rows.has(rowId) || rowsCannotReorder()
      || loadedRows !== Math.min(pageSize ?? pageTotal, pageTotal - pageOffset)) return false
    const remainingTotal = pageTotal - 1
    if (pageSize !== null && pageOffset > 0 && pageOffset >= remainingTotal) return false
    const needsReplacement = pageSize !== null && pageOffset + pageSize <= remainingTotal
    const generation = refreshGeneration
    const deletedPosition = table.removeRow(rowId)
    if (deletedPosition === null) return false
    pageTotal = remainingTotal
    loadedRows -= 1
    updatePageControls()
    for (const [id, updates] of relationRefreshes) {
      relationRefreshes.set(id, updates.filter((update) => update.rowId !== rowId))
    }
    for (const column of table.columns) {
      if (column.relation_database_id !== databaseId) continue
      const labels = relationChoiceCaches.get(column.id)?.labels
      if (!labels) continue
      labels.delete(rowId)
      if (column.relation_display_column_id !== null) continue
      for (const [id, label] of labels) {
        const match = /^Row (\d+)(?=:|$)/.exec(label)
        if (match && Number(match[1]) > deletedPosition) {
          labels.set(id, label.replace(/^Row \d+/, `Row ${Number(match[1]) - 1}`))
        }
      }
    }
    for (const update of relationRefreshes.get(databaseId) ?? []) update()
    if (!needsReplacement) return true
    try {
      const params = new URLSearchParams({ limit: '1', offset: String(pageOffset + pageSize - 1) })
      const [response, payload] = await requestJson('GET', `${endpoint}?${params}`)
      if (!page.isConnected || generation !== refreshGeneration || currentTable !== table) return true
      if (!response.ok || payload.total_rows !== pageTotal || payload.rows?.length !== 1
        || table.rows.has(payload.rows[0].id) || payload.columns?.length !== table.columns.length
        || payload.columns.some((column, index) => column.id !== table.columns[index].id)) return false
      const relatedIds = [...new Set(table.columns.filter((column) =>
        ['relation', 'multi_relation'].includes(column.type)).map((column) => column.relation_database_id))]
      const refreshStart = new Map(relatedIds.map((id) => [id,
        relationRefreshes.get(id)?.length ?? 0]))
      table.appendPage(payload.rows)
      loadedRows += 1
      updatePageControls()
      await loadRelationLabels(payload.rows, table.columns, relatedIds, generation, refreshStart)
      return true
    } catch {
      return false
    }
  }

  const { openDeleteDialog } = createDeleteDialog({ page, endpoint, requestJson, responseError,
    setStatus, notice, pendingWrites, refresh, applyRowDeletion, getRowsReady: () => rowsReady })
  const { openColumnDialog } = createColumnDialog({ page, endpoint, databaseId, requestJson,
    postJson, responseError, setStatus, notice, pendingWrites, refresh, openDeleteDialog,
    getDatabases: () => databases, getRelatedDatabases: () => relatedDatabases })
  const { showTable } = createTableController({ page, endpoint, requestJson, responseError, notice,
    pendingWrites, tableArea, title, saveCell, openImageDialog, addChoiceControl,
    dragHandle, dropTarget, openColumnDialog, openDeleteDialog, createRow, refresh,
    getActiveSort: () => activeSort, setActiveSort,
    hasRowFilters, rowsCannotReorder, applyColumnFilters,
    setPageOffset: (next) => { pageOffset = next },
    resetRelationCaches: () => { relationRefreshes = new Map(); relationChoiceCaches = new Map() },
  })

  async function refresh({ preserveScroll = false, revealRowId = null } = {}) {
    const generation = ++refreshGeneration
    let scrollPosition = preserveScroll
      ? { top: tableArea.scrollTop, left: tableArea.scrollLeft } : null
    let pendingRowId = revealRowId
    function restoreTableView() {
      if (scrollPosition) {
        tableArea.scrollTop = scrollPosition.top
        tableArea.scrollLeft = scrollPosition.left
        // In "All rows" mode, later batches may be needed to reach the saved offset.
        if (tableArea.scrollTop >= scrollPosition.top && tableArea.scrollLeft >= scrollPosition.left) {
          scrollPosition = null
        }
      }
      if (pendingRowId !== null) {
        if (revealRow(pendingRowId)) {
          pendingRowId = null
          scrollPosition = null
        }
      }
    }
    exportButton.disabled = true
    setStatus(status, '')
    try {
      const parameters = viewParameters()
      const requestedFilteredRows = hasRowFilters()
      parameters.set('limit', String(pageSize ?? 50))
      parameters.set('offset', String(pageOffset))
      const [[response, payload], [listResponse, listPayload]] = await Promise.all([
        requestJson('GET', `${endpoint}?${parameters}`), requestJson('GET', '/api/mdb/databases'),
      ])
      if (!page.isConnected || generation !== refreshGeneration) return false
      if (response.status === 400 && payload?.error === 'Invalid sort column' && activeSort) {
        setActiveSort(null)
        pageOffset = 0
        return refresh({ preserveScroll, revealRowId })
      }
      if (response.status === 400 && payload?.error === 'Invalid filter column') {
        const filters = new Map(columnFilters)
        for (const id of payload.column_ids) filters.delete(id)
        if (filters.size < columnFilters.size) {
          setColumnFilters(filters)
          pageOffset = 0
          return refresh({ preserveScroll, revealRowId })
        }
      }
      if (!response.ok) throw new Error(responseError(response, payload))
      if (!listResponse.ok) throw new Error(responseError(listResponse, listPayload))
      databases = listPayload.databases
      canEdit = payload.database.permission !== 'view'
      page.querySelector('.mdb-editor').dataset.permission = payload.database.permission
      page.querySelector('#mdb-share-button').hidden = !payload.database.is_owner
      renameButton.hidden = !payload.database.is_owner
      page.querySelector('#mdb-suggestions-button').hidden = !payload.database.is_owner
      page.querySelector('#mdb-import-button').hidden = !canEdit
      if (pageSize !== null && pageOffset > 0 && payload.total_rows <= pageOffset) {
        pageOffset = Math.max(0, Math.ceil(payload.total_rows / pageSize) - 1) * pageSize
        return refresh({ preserveScroll, revealRowId })
      }
      pageTotal = payload.total_rows
      loadedRows = payload.rows.length
      allRowsLoading = pageSize === null && loadedRows < pageTotal
      updatePageControls()
      const related = new Map()
      relatedDatabases = related
      displayedRowsFiltered = requestedFilteredRows
      const table = showTable(payload, related, columnFilters)
      currentTable = table
      restoreTableView()
      const relatedIds = [...new Set(payload.columns.filter((column) => ['relation', 'multi_relation'].includes(column.type))
        .map((column) => column.relation_database_id))]
      const metadataReady = Promise.all(relatedIds.map(async (id) => {
        if (id !== databaseId && !databases.some((database) => database.id === id)) return
        const target = id === databaseId ? payload : await (async () => {
          const [relatedResponse, relatedPayload] = await requestJson('GET',
            `/api/mdb/databases/${id}?limit=1`)
          if (!relatedResponse.ok) throw new Error(responseError(relatedResponse, relatedPayload))
          return relatedPayload
        })()
        if (!page.isConnected || generation !== refreshGeneration) return
        related.set(id, target)
      }))
      rowsReady = metadataReady.then(() => loadRelationLabels(payload.rows,
        payload.columns, relatedIds, generation))
      const results = await Promise.allSettled([rowsReady])
      if (!page.isConnected || generation !== refreshGeneration) return false
      for (const result of results) {
        if (result.status === 'rejected') throw result.reason
      }
      setStatus(status, '')
      exportButton.disabled = payload.columns.length === 0
      exportButton.title = payload.columns.length === 0
        ? 'Add a column before exporting CSV' : 'Export CSV'
      if (allRowsLoading) {
        void (async () => {
          try {
            while (loadedRows < pageTotal) {
              if (!page.isConnected || generation !== refreshGeneration) return
              const nextParameters = new URLSearchParams(parameters)
              nextParameters.set('limit', '200')
              nextParameters.set('offset', String(loadedRows))
              const [nextResponse, nextPayload] = await requestJson('GET', `${endpoint}?${nextParameters}`)
              if (!page.isConnected || generation !== refreshGeneration) return
              if (!nextResponse.ok) throw new Error(responseError(nextResponse, nextPayload))
              if (!Array.isArray(nextPayload?.rows) || nextPayload.rows.length === 0
                || nextPayload.total_rows !== pageTotal
                || nextPayload.rows.some((row) => table.rows.has(row.id))) {
                throw new Error('Database rows changed while loading. Reload to try again.')
              }
              const refreshStart = new Map(relatedIds.map((id) => [id,
                relationRefreshes.get(id)?.length ?? 0]))
              table.appendPage(nextPayload.rows)
              loadedRows += nextPayload.rows.length
              restoreTableView()
              updatePageControls()
              await loadRelationLabels(nextPayload.rows, payload.columns,
                relatedIds, generation, refreshStart)
            }
            if (!page.isConnected || generation !== refreshGeneration) return
            allRowsLoading = false
            table.updateRowDragHandles()
          } catch (error) {
            if (page.isConnected && generation === refreshGeneration) {
              setStatus(status, error.message || 'Could not load all rows.', true)
            }
          }
        })()
      }
      return true
    } catch (error) {
      if (page.isConnected && generation === refreshGeneration) {
        setStatus(status, error.message || 'Could not load database.', true)
      }
      return false
    }
  }

  createCsvController({ page, endpoint, requestJson, responseError, setStatus, notice, pendingWrites,
    exportButton, refresh, clearRowFilters, getCurrentTable: () => currentTable,
    getRefreshGeneration: () => refreshGeneration, viewParameters, getDatabases: () => databases })

  async function createRow(button) {
    if (button.disabled || !canEdit) return
    button.disabled = true
    try {
      await rowsReady
      if (!button.isConnected) return
      await Promise.all([...pendingWrites])
      const [response, payload] = await postJson(`${endpoint}/rows`, {})
      if (!page.isConnected) return
      if (!response.ok) throw new Error(responseError(response, payload))
      setStatus(status, '')
      const targetOffset = pageSize === null ? 0 : Math.floor((payload.position - 1) / pageSize) * pageSize
      const canAppend = currentTable && !rowsCannotReorder()
        && payload.position === pageTotal + 1
        && loadedRows === pageTotal - pageOffset
        && targetOffset === pageOffset
      const canShowNewPage = currentTable && !hasRowFilters() && !displayedRowsFiltered
        && pageSize !== null && payload.position === pageTotal + 1
        && targetOffset === payload.position - 1
      clearRowFilters()
      setActiveSort(null)
      if (canAppend) {
        currentTable.appendPage([payload])
        loadedRows += 1
        pageTotal += 1
        updatePageControls()
        revealRow(payload.id)
        notice.show('Row added.')
        return
      }
      if (canShowNewPage) {
        const { database, columns } = currentTable
        refreshGeneration += 1
        allRowsLoading = false
        pageOffset = targetOffset
        pageTotal += 1
        loadedRows = 1
        updatePageControls()
        currentTable = showTable({ database, columns, rows: [payload] }, relatedDatabases, columnFilters)
        revealRow(payload.id)
        notice.show('Row added.')
        return
      }
      pageOffset = targetOffset
      if (await refresh({ preserveScroll: true, revealRowId: payload.id })) {
        notice.show('Row added.')
      }
    } catch (error) {
      if (page.isConnected) {
        setStatus(status, '')
        notice.show(error.message || 'Could not add row.', 'error')
      }
    } finally {
      button.disabled = false
    }
  }
  setupMdbSuggestions(page, { endpoint, requestJson, responseError, setStatus, notice,
    refresh, waitForWrites: () => Promise.all([...pendingWrites]) })
  setupMdbSharing(page, { endpoint, requestJson, responseError, setStatus, notice })
  refresh()
}

startAuthApp({
  name: 'MDB',
  homeHref: '/mdb/',
  signupPrompt: 'New to MDB?',
  views: ['home', 'database'],
  links: [{ view: 'home', label: 'Databases' }],
  renderView(view, app, helpers) {
    if (view === 'home') renderDatabases(app, helpers)
    else if (view === 'database') renderDatabaseEditor(app, helpers)
    else return false
    return true
  },
})
