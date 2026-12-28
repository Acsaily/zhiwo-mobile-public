import { localDate, scheduledDate } from './domain/calendar.js'

const select = selector => document.querySelector(`#sheet ${selector}`)
const activeDays = () => [...document.querySelectorAll('#week [aria-pressed=true]')].map(button => Number(button.dataset.day))

export function refreshBuilder() {
  const backlog = select('[name=bucket][value=backlog]')
  if (backlog) {
    backlog.disabled = select('[name=type][value=fixed]').checked
    if (backlog.disabled && backlog.checked) {
      select('[name=bucket][value=scheduled]').checked = true
      select('[name=date]').value = ''
      select('[name=date]').form.dataset.rescheduled = 'true'
    }
  }
  for (const button of document.querySelectorAll('[data-block]')) {
    document.getElementById(button.dataset.block).hidden = button.ariaPressed !== 'true'
  }
  const kind = select('#week').dataset.kind
  for (const button of document.querySelectorAll('[data-pattern]')) button.ariaPressed = button.dataset.pattern === kind
  select('#week').hidden = kind !== 'weekly'
  select('#interval').hidden = select('#interval input').disabled = kind !== 'interval'
  const scheduled = select('[name=bucket][value=scheduled]')
  select('[name=date]').hidden = scheduled.type !== 'hidden' && !scheduled.checked
}

export function configure(button) {
  const { block, pattern, day } = button.dataset
  if (block || day) button.ariaPressed = button.ariaPressed !== 'true'
  if (pattern) select('#week').dataset.kind = pattern
  refreshBuilder()
}

function positiveInteger(value, label) {
  const digits = value.normalize('NFKC').trim()
  if (!/^\d{1,4}$/.test(digits) || Number(digits) < 1) throw new Error(`${label}需为 1 至 9999 的整数`)
  return Number(digits)
}

export function readBuilder(sheet, editing) {
  const form = new FormData(sheet)
  const bucket = form.get('bucket')
  const today = localDate(Date.now())
  const date = bucket === 'scheduled' ? form.get('date')
    : editing && !sheet.dataset.rescheduled ? editing.scheduledDate : scheduledDate(bucket, today)
  const fields = {
    fixed: form.get('type') === 'fixed',
    title: select('#title').value, mainlineId: form.get('line'), bucket, scheduledDate: date,
    valueTierId: form.get('tier'), slot: form.get('slot') || null, recurrence: null,
    counter: form.get('target') ? { mode: 'target', target: positiveInteger(form.get('target'), '推进目标') }
      : editing?.counter?.mode === 'open' ? editing.counter : null
  }
  if (form.get('short') || editing?.shortLabel) fields.shortLabel = form.get('short')
  const kind = select('#week').dataset.kind
  if (kind !== 'off') {
    const rule = { kind }
    if (kind === 'weekly') {
      rule.weekdays = activeDays()
      if (!rule.weekdays.length) throw new Error('请至少选择一天')
    }
    if (kind === 'interval') {
      rule.everyDays = positiveInteger(form.get('interval'), '间隔天数')
      rule.anchorDate = editing?.recurrence?.kind === kind && editing.scheduledDate === date
        ? editing.recurrence.anchorDate : date ?? today
    }
    fields.recurrence = rule
  }
  return fields
}
