import { shuffleIcon } from './icons.js'
import { shuffle } from './shuffle.js'

export function renderBankChoices(form, template, bank, config) {
  const choices = document.createElement('fieldset')
  choices.className = 'bank-answers'
  choices.dataset.bankId = bank.id
  choices.setAttribute('aria-label', 'Bank answers')
  choices.innerHTML = `
    <table class="bank-choice-table">
      <thead><tr><th scope="col">Answer</th><th scope="col">Correct</th><th scope="col">Incorrect</th></tr></thead>
      <tbody></tbody>
    </table>
    <div class="bank-choice-actions">
      <label class="quiz-setting-toggle"><input type="checkbox" data-all-incorrect /> Show all incorrect</label>
      <div class="bank-random-actions">
        <label class="field"><span>Pick</span><select aria-label="Number of incorrect answers to select"></select></label>
        <button type="button" class="icon-action" aria-label="Select random incorrect answers" title="Select random incorrect answers">${shuffleIcon}</button>
      </div>
    </div>`

  const body = choices.querySelector('tbody')
  const all = choices.querySelector('[data-all-incorrect]')
  const count = choices.querySelector('select')
  const random = choices.querySelector('button')
  all.checked = config.incorrect_answer_ids == null

  for (const { id, text } of bank.answers) {
    const row = body.insertRow()
    row.insertCell().textContent = text
    const correct = document.createElement('input')
    correct.type = template === 'one_choice' ? 'radio' : 'checkbox'
    correct.name = form.dataset.correctGroup
    correct.value = id
    correct.dataset.bankAnswer = ''
    correct.checked = config.correct_answer_ids?.includes(id) ?? false
    correct.setAttribute('aria-label', `Mark ${text} correct`)
    row.insertCell().append(correct)
    const incorrect = document.createElement('input')
    incorrect.type = 'checkbox'
    incorrect.value = id
    incorrect.dataset.bankIncorrect = ''
    incorrect.checked = config.incorrect_answer_ids?.includes(id) ?? false
    incorrect.setAttribute('aria-label', `Show ${text} as incorrect`)
    row.insertCell().append(incorrect)
  }

  function syncChoices(preferredCount) {
    let available = 0
    for (const row of body.rows) {
      const correct = row.querySelector('[data-bank-answer]')
      const incorrect = row.querySelector('[data-bank-incorrect]')
      incorrect.disabled = correct.checked
      if (correct.checked) incorrect.checked = false
      else {
        available++
        if (all.checked) incorrect.checked = true
      }
    }
    count.replaceChildren()
    for (let n = 1; n <= available; n++) count.add(new Option(String(n), String(n)))
    count.value = String(Math.min(preferredCount || 3, available))
    count.disabled = random.disabled = available === 0
  }

  choices.addEventListener('change', event => {
    if (event.target.matches('[data-bank-incorrect]')) all.checked = false
    if (event.target === all && !all.checked) {
      for (const input of body.querySelectorAll('[data-bank-incorrect]')) input.checked = false
    }
    if (event.target !== count) syncChoices(Number(count.value))
  })
  random.addEventListener('click', () => {
    const candidates = [...body.querySelectorAll('[data-bank-incorrect]:enabled')]
    const selected = new Set(shuffle(candidates).slice(0, Number(count.value)))
    all.checked = false
    for (const input of candidates) input.checked = selected.has(input)
    form.dispatchEvent(new Event('input'))
  })
  syncChoices(config.incorrect_answer_ids?.length)
  return choices
}

export function collectBankChoices(choices) {
  const config = { answer_bank_id: choices.dataset.bankId, correct_answer_ids: [], options: [] }
  if (!choices.querySelector('[data-all-incorrect]').checked) config.incorrect_answer_ids = []
  for (const row of choices.querySelector('tbody').rows) {
    const correct = row.querySelector('[data-bank-answer]')
    const incorrect = row.querySelector('[data-bank-incorrect]')
    if (correct.checked) config.correct_answer_ids.push(correct.value)
    else if (incorrect.checked) config.incorrect_answer_ids?.push(incorrect.value)
    if (correct.checked || incorrect.checked) config.options.push({ text: row.cells[0].textContent, correct: correct.checked })
  }
  return config
}
