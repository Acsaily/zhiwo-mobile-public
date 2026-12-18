import { activity, taskState } from './board.js'
import { dateRange, dueOn, monday, moveMonth, shift } from './calendar.js'

export function calendarDays(view, dates) {
  const days = new Map(dates.map(date => [date, []]))
  for (const task of view.tasks) {
    const { byDay, datesDone } = activity(task, view.date)
    for (const [date, entries] of days) {
      const completed = datesDone.has(date)
      const pushes = byDay.get(date)?.count ?? 0
      const planned = task.recurrence ? dueOn(task, date) : !task.done && task.scheduledDate === date
      if (completed || pushes || planned) entries.push({ task, completed, pushes, planned })
    }
  }
  return days
}

export function periodDates(range, cursor) {
  if (range === 'week') return dateRange(monday(cursor), 7)
  const first = cursor.slice(0, 7) + '-01'
  return dateRange(first, Number(shift(moveMonth(first, 1), -1).slice(-2)))
}

function counts() {
  return { done: 0, pushes: 0 }
}

export function statistics(view, range, cursor, selected = null) {
  const dates = range === 'all' ? null : periodDates(range, cursor)
  const total = counts()
  const tiers = [...view.tiers, ...view.disabled.filter(tier => view.tasks.some(task => task.valueTierId === tier.id))]
    .map(tier => ({ ...tier, ...counts() }))
  const lines = view.lines.map(line => ({ id: line.id, title: line.title, color: line.tier.color, ...counts() }))
  const unassigned = { id: null, title: '待归属', color: '#8297b5', ...counts() }
  if (view.unassigned.length) lines.push(unassigned)
  const events = []
  const streaks = []
  for (const task of view.tasks) {
    const { byDay, datesDone } = activity(task, view.date)
    const tier = tiers.find(row => row.id === task.tier.id)
    const line = lines.find(row => row.id === task.mainlineId) ?? unassigned
    if (task.recurrence && task.archivedAt == null) streaks.push({ title: task.title, streak: taskState(task, view.date).streak })
    for (const date of new Set([...datesDone, ...byDay.keys()])) {
      if (dates && (date < dates[0] || date > dates.at(-1))) continue
      const done = Number(datesDone.has(date))
      const pushes = byDay.get(date)?.count ?? 0
      for (const row of [tier, line, total]) {
        row.done += done
        row.pushes += pushes
      }
      events.push({ date, done, pushes, tierId: tier.id })
    }
  }
  const volume = row => row.done + row.pushes
  for (const tier of tiers) tier.share = volume(tier) / (volume(total) || 1)
  const first = dates?.[0] ?? events.reduce((start, event) => event.date < start ? event.date : start, view.date)
  const last = dates?.at(-1) ?? events.reduce((end, event) => event.date > end ? event.date : end, view.date)
  const offset = date => (Date.parse(date) - Date.parse(first)) / 86400000
  const step = range === 'all' ? Math.ceil((offset(last) + 1) / 14) : 1
  const trend = []
  for (let date = first; date <= last;) {
    const end = [shift(date, Math.min(step - 1, offset(last) - offset(date))), `${date.slice(0, 4)}-12-31`].sort()[0]
    trend.push(range === 'all' ? { date, end, ...counts() } : { date, ...counts() })
    if (end === last) break
    date = shift(end, 1)
  }
  for (const event of events) {
    if (selected && selected !== event.tierId) continue
    const point = range === 'all' ? trend.find(row => event.date <= row.end) : trend[offset(event.date)]
    point.done += event.done
    point.pushes += event.pushes
  }
  return { ...total, high: tiers.find(tier => tier.id === 'high')?.share ?? 0, tiers, trend, step,
    lines: lines.sort((first, second) => volume(second) - volume(first)),
    streaks: streaks.sort((first, second) => second.streak - first.streak) }
}
