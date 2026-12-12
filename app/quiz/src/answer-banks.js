import { removeIcon } from './icons.js'
import { enableFieldNavigation, removeEmptyRowOnBackspace } from './field-navigation.js'

function newId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), word => word.toString(16).padStart(8, '0')).join('')
}

export function mountAnswerBanks(section, { quizId, requestJson, responseError, setStatus, onSaved }) {
  section.innerHTML = `
    <div class="questions-heading">
      <h2>Answer banks</h2>
      <button class="auth-button auth-button-secondary" type="button" data-new-bank>Create bank</button>
    </div>
    <div class="answer-bank-list" data-bank-list></div>
    <dialog class="quiz-dialog" aria-labelledby="bank-title">
      <form>
        <h2 id="bank-title"></h2>
        <label class="field"><span>Bank name</span><input name="bankName" type="text" maxlength="100" required /></label>
        <fieldset class="bank-answers">
          <legend>Answers</legend>
          <div data-answers></div>
          <div class="question-row-placeholder">
            <label class="field"><input type="text" data-add-answer placeholder="Answer" aria-label="Add answer" maxlength="150" /></label>
          </div>
        </fieldset>
        <p class="form-status" role="status" aria-live="polite"></p>
        <div class="dialog-actions">
          <button type="button" class="text-button" data-delete-bank>Delete bank</button>
          <button type="button" class="auth-button auth-button-secondary" data-cancel>Cancel</button>
          <button type="submit" class="auth-button auth-button-primary">Save bank</button>
        </div>
      </form>
    </dialog>`
  const dialog = section.querySelector('dialog')
  const form = dialog.querySelector('form')
  const list = section.querySelector('[data-bank-list]')
  const rows = form.querySelector('[data-answers]')
  const nameInput = form.elements.bankName
  const add = form.querySelector('[data-add-answer]')
  const remove = form.querySelector('[data-delete-bank]')
  const status = form.querySelector('[role=status]')
  const create = section.querySelector('[data-new-bank]')
  let editingId
  let onCreated
  let saving = false

  function updateRows() {
    Array.from(rows.children).forEach((row, i) => {
      row.firstElementChild.setAttribute('aria-label', `Answer ${i + 1}`)
      const button = row.lastElementChild
      button.setAttribute('aria-label', `Remove answer ${i + 1}`)
      button.disabled = rows.childElementCount <= 2
    })
    add.disabled = rows.childElementCount >= 100
  }

  function addRow(answer = {}) {
    const row = document.createElement('div')
    row.className = 'bank-answer-row field'
    row.innerHTML = `<input type="text" placeholder="Answer" maxlength="150" required /><button class="icon-action" type="button" data-remove-row>${removeIcon}</button>`
    const input = row.firstElementChild
    input.value = answer.text ?? ''
    input.dataset.id = answer.id ?? newId()
    row.lastElementChild.addEventListener('click', () => {
      row.remove()
      updateRows()
    })
    rows.append(row)
    removeEmptyRowOnBackspace(input, row)
    updateRows()
    return input
  }

  function open(bank, afterCreate) {
    onCreated = afterCreate
    editingId = bank?.id ?? newId()
    form.querySelector('h2').textContent = bank ? 'Edit answer bank' : 'Create answer bank'
    nameInput.value = bank?.name ?? ''
    rows.replaceChildren()
    for (const answer of bank?.answers ?? [{}, {}]) addRow(answer)
    remove.hidden = !bank
    setStatus(status, '')
    dialog.showModal()
    nameInput.focus()
  }

  function showBanks(banks) {
    list.replaceChildren()
    for (const bank of banks) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'auth-button auth-button-secondary'
      button.textContent = bank.name
      button.setAttribute('aria-label', `Edit answer bank ${bank.name}`)
      button.addEventListener('click', () => open(bank))
      list.append(button)
    }
    create.disabled = banks.length >= 100
    section.hidden = false
  }

  async function save(deleting) {
    if (saving) return
    const payload = deleting ? undefined : {
      name: nameInput.value.trim(),
      answers: Array.from(rows.querySelectorAll('input'), input => ({ id: input.dataset.id, text: input.value.trim() })),
    }
    saving = true
    form.inert = true
    setStatus(status, 'Saving…')
    try {
      const [response, result] = await requestJson(deleting ? 'DELETE' : 'PUT',
        `/api/quiz/quizzes/${quizId}/answer-banks/${editingId}`, payload)
      if (!section.isConnected) return
      if (!response.ok) {
        setStatus(status, responseError(response, result), true)
        return
      }
      showBanks(result.answer_banks)
      onSaved(result.answer_banks)
      dialog.close()
      onCreated?.(editingId)
    } catch {
      setStatus(status, 'Could not save answer banks. Please try again.', true)
    } finally {
      saving = false
      form.inert = false
    }
  }

  enableFieldNavigation(form, () => form.querySelector('[type="submit"]').focus())
  create.addEventListener('click', () => open())
  add.addEventListener('focus', () => addRow().focus())
  form.querySelector('[data-cancel]').addEventListener('click', () => dialog.close())
  dialog.addEventListener('cancel', (event) => { if (saving) event.preventDefault() })
  remove.addEventListener('click', () => {
    if (window.confirm(`Delete the answer bank “${nameInput.value}”?`)) void save(true)
  })
  form.addEventListener('submit', event => { event.preventDefault(); void save(false) })
  return { showBanks, createBank: afterCreate => open(null, afterCreate) }
}
