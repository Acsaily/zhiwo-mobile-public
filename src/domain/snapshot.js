import { buckets, dateOnly, localDate, scheduledDate, slots } from './calendar.js'
import { defaults } from './tiers.js'

const lineKeys = ['id', 'title', 'color', 'createdAt', 'updatedAt', 'deletedAt']
const directionKeys = [...lineKeys, 'order', 'archivedAt', 'vaultRef']
const taskKeys = ['id', 'title', 'mainlineId', 'bucket', 'done', 'doneAt', 'createdAt', 'updatedAt', 'deletedAt']
const ledgers = ['completions', 'progressLogs']
const optional = ['dueDate', 'slot', 'recurrence', 'archivedAt', 'counter', 'occurrenceDone', 'counterLogs',
  'scheduledDate', 'shortLabel', 'progressCount', ...ledgers]
export { buckets }

function requireValid(condition) {
  if (!condition) throw new Error('备份文件格式有误，未写入数据')
}

function timestamp(value) {
  if (typeof value === 'number') {
    requireValid(Number.isSafeInteger(value) && value >= 0 && new Date(value).getUTCFullYear() <= 9999)
    return value
  }
  requireValid(typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value))
  const time = Date.parse(value)
  requireValid(Number.isFinite(time) && new Date(time).toISOString().slice(0, 19) === value.slice(0, 19))
  return time
}

function validId(value) {
  return typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(value)
}

function positive(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 9999
}

export function validateRule(rule) {
  if (rule === null) return null
  requireValid(rule && typeof rule === 'object')
  const { kind, weekdays, everyDays, anchorDate } = rule
  if (kind === 'weekly') {
    requireValid(Object.keys(rule).length === 2 && Array.isArray(weekdays) && weekdays.length
      && weekdays.every(day => positive(day) && day <= 7) && new Set(weekdays).size === weekdays.length)
    return { kind, weekdays: [...weekdays].sort() }
  }
  if (kind === 'interval') {
    requireValid(Object.keys(rule).length === 3 && positive(everyDays) && dateOnly(anchorDate))
    return { kind, everyDays, anchorDate }
  }
  requireValid(kind === 'daily' && Object.keys(rule).length === 1)
  return { kind }
}

export function counterWithLogs(counter, logs) {
  if (counter === null) return null
  requireValid(counter && ['open', 'target'].includes(counter.mode))
  const result = { mode: counter.mode, count: logs.filter(log => log.deletedAt === null).length }
  if (counter.mode === 'target') {
    requireValid(positive(counter.target))
    result.target = counter.target
  }
  return result
}

function validateLogs(logs, updated, allowGoal = false) {
  requireValid(Array.isArray(logs))
  const ids = new Set()
  return logs.map(log => {
    requireValid(log && validId(log.id) && !ids.has(log.id))
    const hasGoal = allowGoal && Object.hasOwn(log, 'goal')
    requireValid(Object.keys(log).length === (hasGoal ? 5 : 4))
    ids.add(log.id)
    requireValid(dateOnly(log.date) && timestamp(log.updatedAt) <= updated)
    if (log.deletedAt !== null) requireValid(timestamp(log.deletedAt) <= timestamp(log.updatedAt))
    const result = { id: log.id, date: log.date, updatedAt: log.updatedAt, deletedAt: log.deletedAt }
    if (hasGoal) {
      requireValid(positive(log.goal))
      result.goal = log.goal
    }
    return result
  }).sort((first, second) => compare(first.id, second.id))
}

function modules(row, updated) {
  const result = {}
  const legacy = !('scheduledDate' in row)
  if ('dueDate' in row) requireValid(legacy && dateOnly(row.dueDate))
  if (legacy) requireValid(row.bucket !== 'scheduled')
  result.scheduledDate = legacy ? row.dueDate ?? scheduledDate(row.bucket, localDate(timestamp(row.createdAt))) : row.scheduledDate
  requireValid(row.bucket === 'backlog' ? result.scheduledDate === null : dateOnly(result.scheduledDate))
  if (row.bucket === 'afterTomorrow') {
    requireValid(legacy)
    result.bucket = 'scheduled'
  }
  if ('shortLabel' in row) {
    requireValid(typeof row.shortLabel === 'string' && [...row.shortLabel].length <= 4)
    result.shortLabel = row.shortLabel
  }
  if ('slot' in row) {
    requireValid(row.slot === null || slots.includes(row.slot))
    result.slot = row.slot
  }
  if ('recurrence' in row) {
    result.recurrence = validateRule(row.recurrence)
    requireValid(!row.recurrence || !row.done)
  }
  if ('archivedAt' in row) {
    requireValid(row.archivedAt === null || (row.recurrence && timestamp(row.archivedAt) <= updated))
    result.archivedAt = row.archivedAt
  }
  for (const key of [...ledgers, 'occurrenceDone', 'counterLogs']) {
    if (key in row) requireValid(Array.isArray(row[key]))
  }
  requireValid(!('counterLogs' in row && 'progressLogs' in row) && !('occurrenceDone' in row && 'completions' in row))
  const logs = validateLogs(row.progressLogs ?? row.counterLogs ?? row.counter?.logs ?? [], updated, true)
  if ('counter' in row) {
    if (row.counter !== null) {
      const { mode, count } = row.counter
      requireValid(Object.keys(row.counter).every(key => ['mode', 'count', 'logs'].includes(key) || (key === 'target' && mode === 'target')))
      requireValid(count === undefined || (Number.isSafeInteger(count) && count >= 0))
      if ('logs' in row.counter) requireValid(JSON.stringify(validateLogs(row.counter.logs, updated, true)) === JSON.stringify(logs))
    }
    result.counter = counterWithLogs(row.counter, logs)
  }
  if ('progressCount' in row) requireValid(Number.isSafeInteger(row.progressCount) && row.progressCount >= 0)
  result.progressCount = logs.filter(log => log.deletedAt === null).length
  result.completions = validateLogs(row.completions ?? row.occurrenceDone ?? [], updated)
  if (row.done && !('completions' in row)) {
    result.completions.push({ id: `legacy-${timestamp(row.doneAt)}`, date: localDate(timestamp(row.doneAt)), updatedAt: row.doneAt, deletedAt: null })
  }
  result.progressLogs = logs
  return result
}

function validateRows(rows, keys, tiers = false) {
  requireValid(Array.isArray(rows))
  const ids = new Set()
  const extras = tiers || keys === directionKeys ? [] : ['valueTierId', 'vaultRef',
    ...(keys === taskKeys ? optional : ['directionId', 'archivedAt'])]
  return rows.map(row => {
    requireValid(row && keys.every(key => Object.hasOwn(row, key)))
    requireValid(Object.keys(row).every(key => keys.includes(key) || extras.includes(key)))
    requireValid(!('vaultRef' in row) || row.vaultRef === null)
    requireValid(validId(row.id) && !ids.has(row.id))
    ids.add(row.id)
    requireValid(typeof row.title === 'string' && row.title.trim() && row.title.length <= 120)
    const created = timestamp(row.createdAt)
    const updated = timestamp(row.updatedAt)
    requireValid(created <= updated)
    if (row.deletedAt !== null) {
      const deleted = timestamp(row.deletedAt)
      requireValid(created <= deleted && deleted <= updated)
    }
    if (keys === taskKeys) {
      requireValid(validId(row.mainlineId) && (buckets.includes(row.bucket) || row.bucket === 'afterTomorrow'))
      requireValid(typeof row.done === 'boolean' && row.done === (row.doneAt !== null))
      if (row.done) {
        const done = timestamp(row.doneAt)
        requireValid(created <= done && done <= updated)
      }
    } else {
      requireValid(typeof row.color === 'string' && /^#[\da-f]{6}$/i.test(row.color))
      if (tiers) requireValid(row.title.length <= 12)
    }
    const result = Object.fromEntries(keys.map(key => [key, row[key]]))
    if (keys === directionKeys) {
      requireValid(Number.isSafeInteger(row.order))
      requireValid(row.archivedAt === null || (created <= timestamp(row.archivedAt) && timestamp(row.archivedAt) <= updated))
    } else if (!tiers) {
      result.vaultRef = null
      if (keys === lineKeys) {
        result.directionId = row.directionId ?? null
        requireValid(result.directionId === null || validId(result.directionId))
      }
      result.valueTierId = Object.hasOwn(row, 'valueTierId') ? row.valueTierId : 'daily'
      requireValid(validId(result.valueTierId))
      if (keys === lineKeys && 'archivedAt' in row) {
        requireValid(row.archivedAt === null || timestamp(row.archivedAt) <= updated)
        result.archivedAt = row.archivedAt
      }
    }
    return keys === taskKeys ? Object.assign(result, modules(row, updated)) : result
  })
}

export function validateSnapshot(snapshot) {
  requireValid(snapshot && Object.keys(snapshot).every(key => ['directions', 'mainlines', 'tasks', 'valueTiers'].includes(key)))
  return {
    directions: validateRows('directions' in snapshot ? snapshot.directions : [], directionKeys),
    mainlines: validateRows(snapshot.mainlines, lineKeys),
    tasks: validateRows(snapshot.tasks, taskKeys),
    valueTiers: validateRows('valueTiers' in snapshot ? snapshot.valueTiers : [], lineKeys, true)
  }
}

function compare(first, second) {
  return first === second ? 0 : first > second ? 1 : -1
}

function scalarKey(row) {
  const { completions, progressLogs, progressCount, ...fields } = row
  if (row.counter) fields.counter = { mode: row.counter.mode, target: row.counter.target }
  return JSON.stringify(fields)
}

function newer(first, second) {
  return timestamp(first.updatedAt) - timestamp(second.updatedAt)
    || compare(first.deletedAt !== null, second.deletedAt !== null)
    || compare(scalarKey(first), scalarKey(second))
}

function combined(first, second) {
  const winner = { ...(newer(first, second) > 0 ? first : second) }
  for (const key of ledgers) {
    if (first[key] || second[key]) {
      winner[key] = mergeRows(first[key] ?? [], second[key] ?? [])
    }
  }
  if (winner.progressLogs) winner.progressCount = winner.progressLogs.filter(log => log.deletedAt === null).length
  if (winner.counter) winner.counter = counterWithLogs(winner.counter, winner.progressLogs)
  return winner
}

function mergeRows(local, remote) {
  const records = new Map(local.map(row => [row.id, row]))
  for (const row of remote) {
    const previous = records.get(row.id)
    records.set(row.id, previous ? combined(row, previous) : row)
  }
  return [...records.values()].sort((first, second) => compare(first.id, second.id))
}

export function mergeSnapshots(local, remote) {
  const left = validateSnapshot(local)
  const right = validateSnapshot(remote)
  return {
    directions: mergeRows(left.directions, right.directions),
    mainlines: mergeRows(left.mainlines, right.mainlines),
    tasks: mergeRows(left.tasks, right.tasks),
    valueTiers: mergeRows(left.valueTiers, right.valueTiers)
  }
}

export function exportSnapshot(snapshot) {
  return JSON.stringify(validateSnapshot(snapshot), (key, value) =>
    typeof value === 'number' && key.endsWith('At') ? new Date(value).toISOString() : value, 2)
}

export function importSnapshot(local, text) {
  const merged = mergeSnapshots(local, JSON.parse(text))
  merged.valueTiers = mergeRows(defaults, merged.valueTiers)
  const ids = new Set(merged.mainlines.map(line => line.id))
  requireValid(merged.tasks.every(task => ids.has(task.mainlineId)))
  return merged
}

export function deltaSince(snapshot, other) {
  const source = validateSnapshot(snapshot)
  const target = validateSnapshot(other)
  function changes(rows, known) {
    const existing = new Map(known.map(row => [row.id, row]))
    return rows.filter(row => {
      const previous = existing.get(row.id)
      return !previous || JSON.stringify(combined(row, previous)) !== JSON.stringify(previous)
    })
  }
  return {
    directions: changes(source.directions, target.directions),
    tasks: changes(source.tasks, target.tasks),
    mainlines: changes(source.mainlines, target.mainlines),
    valueTiers: changes(source.valueTiers, target.valueTiers)
  }
}
