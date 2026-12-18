export const buckets = ['today', 'tomorrow', 'backlog', 'scheduled']
export const dates = ['今天', '明天', '待排', '指定日期']
export const filters = buckets.slice(0, 3)
export const slots = ['上午', '下午', '晚上']
export const weekdays = '一二三四五六日'

export function localDate(now) {
  const date = new Date(now)
  return new Date(now - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

export function shift(date, days) {
  return new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10)
}

export function scheduledDate(bucket, today) {
  if (bucket === 'afterTomorrow') return shift(today, 2)
  if (bucket === 'scheduled') throw new Error('请选择指定日期')
  return bucket === 'backlog' ? null : shift(today, buckets.indexOf(bucket))
}

export function bucketOn(task, today) {
  const date = task.scheduledDate
  if (!date) return 'backlog'
  if (date <= today) return 'today'
  return date === shift(today, 1) ? 'tomorrow' : 'scheduled'
}

export function dateOnly(date) {
  return typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) && !date.startsWith('0000')
    && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().startsWith(date)
}

export function monday(date) {
  return shift(date, 1 - (new Date(date).getUTCDay() || 7))
}

export function moveMonth(date, offset) {
  const first = new Date(date.slice(0, 7) + '-01')
  first.setUTCMonth(first.getUTCMonth() + offset + 1, 0)
  first.setUTCDate(Math.min(first.getUTCDate(), Number(date.slice(-2))))
  return first.toISOString().slice(0, 10)
}

export function dateRange(first, length) {
  return Array.from({ length }, (_, index) => shift(first, index))
}

export function shortLabel(task) {
  const title = task.title.replace(/[\s，。、：]/g, '')
  const core = title.replace(/^(?:完成|整理|准备|修订|完善|测试|复盘|精读|收集|去|做|给)/, '')
  return [...(task.shortLabel || core || title)].slice(0, 4).join('')
}

export function matches(rule, date) {
  if (rule.kind === 'daily') return true
  if (rule.kind === 'weekly') return rule.weekdays.includes(new Date(date).getUTCDay() || 7)
  const days = (Date.parse(date) - Date.parse(rule.anchorDate)) / 86400000
  return days >= 0 && days % rule.everyDays === 0
}

export function dueOn(task, date) {
  return !!task.recurrence && task.archivedAt == null && !!task.scheduledDate
    && task.scheduledDate <= date && matches(task.recurrence, date)
}

export function recurrenceLabel(rule) {
  if (rule.kind === 'daily') return '每天'
  if (rule.kind === 'interval') return `每隔 ${rule.everyDays} 天`
  return '每周' + rule.weekdays.map(day => weekdays[day - 1]).join('·')
}

export function streakOf(rule, datesDone, date) {
  let streak = 0
  let cursor = date
  if (rule.kind === 'interval') {
    if (date < rule.anchorDate) return 0
    cursor = shift(date, -(((Date.parse(date) - Date.parse(rule.anchorDate)) / 86400000) % rule.everyDays))
  }
  while (streak < datesDone.size) {
    if (rule.kind === 'interval' && cursor < rule.anchorDate) break
    if (matches(rule, cursor)) {
      if (datesDone.has(cursor)) streak++
      else if (cursor !== date) break
    }
    cursor = shift(cursor, rule.kind === 'interval' ? -rule.everyDays : -1)
  }
  return streak
}
