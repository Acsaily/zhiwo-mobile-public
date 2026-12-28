import { counterWithLogs, validateRule } from './snapshot.js'
import { buckets, bucketOn, dateOnly, dueOn, localDate, scheduledDate, shift, slots, streakOf } from './calendar.js'
import { activeTiers, defaults, resolveTier, tierFields } from './tiers.js'

export const inboxId = 'inbox'
export const undoMs = 3000
export const live = row => row.deletedAt === null
export const millis = value => typeof value === 'number' ? value : Date.parse(value)

export function blankBoard() {
  const inbox = {
    id: inboxId, title: '临时杂项', color: '#4ddab2', valueTierId: 'daily', directionId: null, archivedAt: null, vaultRef: null,
    createdAt: '1970-01-01T00:00:00.000Z', updatedAt: '1970-01-01T00:00:00.000Z', deletedAt: null
  }
  return {
    directions: [],
    mainlines: [inbox],
    tasks: [],
    valueTiers: defaults.map(row => ({ ...row }))
  }
}

function titleOf(value) {
  const title = value.trim()
  if (!title || title.length > 120) throw new Error('请填写 1 至 120 个字的标题')
  return title
}

function record(title, now, id) {
  const time = new Date(now).toISOString()
  return { id, title: titleOf(title), createdAt: time, updatedAt: time, deletedAt: null }
}

function append(board, collection, item) {
  if (board[collection].some(row => row.id === item.id)) throw new Error('编号重复')
  return { ...board, [collection]: [item, ...board[collection]] }
}

export function saveTier(board, title, color, now = Date.now(), id = crypto.randomUUID()) {
  const fields = tierFields(title, color)
  if (board.valueTiers.some(row => row.id === id)) return revise(board, 'valueTiers', id, now, () => fields)
  return append(board, 'valueTiers', { ...record(title, now, id), ...fields })
}

export function disableTier(board, id, now = Date.now()) {
  if (activeTiers(board).length <= 1) throw new Error('至少保留一个档位')
  return revise(board, 'valueTiers', id, now, (row, time) => ({ deletedAt: time }))
}

function restore(board, collection, id, now, version) {
  const current = board[collection].find(row => row.id === id)
  if (!current || live(current) || (version && current.updatedAt !== version)) throw new Error('记录已变更，无法恢复，请检查合并结果')
  const updatedAt = new Date(Math.max(now, millis(current.updatedAt) + 1)).toISOString()
  return { ...board, [collection]: board[collection].map(row => row === current ? { ...row, deletedAt: null, updatedAt } : row) }
}

export function undoDelete(board, collection, id, version, started, now = Date.now()) {
  if (now - started >= undoMs || !version || !['tasks', 'mainlines'].includes(collection)) throw new Error('撤销已超时')
  return restore(board, collection, id, now, version)
}

export function restoreTier(board, id, now = Date.now()) {
  return restore(board, 'valueTiers', id, now)
}

function changeRows(board, key, matches, changes, now) {
  return { ...board, [key]: board[key].map(row => {
    if (!live(row) || !matches(row)) return row
    const updatedAt = new Date(Math.max(now, millis(row.updatedAt) + 1)).toISOString()
    return { ...row, ...changes(updatedAt), updatedAt }
  }) }
}

export function mergeTier(board, id, target, now = Date.now()) {
  const source = board.valueTiers.find(row => row.id === id)
  if (!source || id === target) throw new Error('请选择其他可用档位')
  const fields = lineTier(board, target)
  const matches = row => row.valueTierId === id
  const next = live(source) ? disableTier(board, id, now) : board
  const moved = changeRows(next, 'mainlines', matches, () => fields, now)
  return changeRows(moved, 'tasks', matches, () => ({ valueTierId: target }), now)
}

function lineTier(board, valueTierId) {
  const tier = activeTiers(board).find(row => row.id === valueTierId)
  if (!tier) throw new Error('请选择价值度')
  return { valueTierId, color: tier.color }
}

function activeDirections(board) {
  return (board.directions ?? []).filter(row => live(row) && row.archivedAt == null)
    .sort((first, second) => first.order - second.order || Number(first.id > second.id) - Number(first.id < second.id))
}

function directionFields(title, color) {
  if (typeof color !== 'string' || !/^#[\da-f]{6}$/i.test(color)) throw new Error('请选择方向颜色')
  return { title: titleOf(title), color }
}

export function addDirection(board, title, color, now = Date.now(), id = crypto.randomUUID()) {
  const order = (activeDirections(board).at(-1)?.order ?? -1) + 1
  return append(board, 'directions', {
    ...record(title, now, id), ...directionFields(title, color), order, archivedAt: null, vaultRef: null
  })
}

export function editDirection(board, id, title, color, now = Date.now()) {
  return revise(board, 'directions', id, now, () => directionFields(title, color))
}

export function moveDirection(board, id, delta, now = Date.now()) {
  const rows = activeDirections(board)
  const index = rows.findIndex(row => row.id === id)
  if (index < 0 || ![-1, 1].includes(delta) || !rows[index + delta]) return board
  rows.splice(index + delta, 0, ...rows.splice(index, 1))
  return rows.reduce((next, row, order) => row.order === order ? next
    : revise(next, 'directions', row.id, now, () => ({ order })), board)
}

export function archiveDirection(board, id, now = Date.now()) {
  return revise(board, 'directions', id, now, (row, time) => ({ archivedAt: row.archivedAt == null ? time : null }))
}

function directionOf(board, id) {
  if (id !== null && !activeDirections(board).some(row => row.id === id)) throw new Error('请选择活跃方向')
  return id
}

export function addLine(board, title, valueTierId, now = Date.now(), id = crypto.randomUUID(), directionId = null) {
  return append({ directions: [], ...board, valueTiers: board.valueTiers?.length ? board.valueTiers : defaults }, 'mainlines',
    { ...record(title, now, id), ...lineTier(board, valueTierId), directionId: directionOf(board, directionId), vaultRef: null })
}

export function editLine(board, id, title, valueTierId, now = Date.now(), directionId) {
  return revise(board, 'mainlines', id, now, line => ({
    title: titleOf(title), ...(line.valueTierId === valueTierId ? {} : lineTier(board, valueTierId)), vaultRef: null,
    directionId: directionId === undefined || directionId === line.directionId ? line.directionId ?? null : directionOf(board, directionId)
  }))
}

export function archiveLine(board, id, now = Date.now()) {
  return revise(board, 'mainlines', id, now, (row, time) => ({ archivedAt: row.archivedAt == null ? time : null }))
}

function orderedLines(board) {
  const order = new Map(activeDirections(board).map((row, index) => [row.id, index]))
  const rank = row => order.get(row.directionId) ?? order.size
  return board.mainlines.filter(live).sort((first, second) => rank(first) - rank(second)
    || millis(second.createdAt) - millis(first.createdAt) || (first.id < second.id ? -1 : 1))
}

function taskFields(board, fields, now, current = {}) {
  const mainlineId = fields.lineId ?? fields.mainlineId ?? current.mainlineId ?? orderedLines(board).find(row => row.archivedAt == null)?.id
  const line = board.mainlines.find(line => live(line) && line.id === mainlineId)
  if (!mainlineId || ((!line || line.archivedAt != null) && current.mainlineId !== mainlineId)) throw new Error('请选择有效主线')
  const today = localDate(now)
  const bucket = fields.bucket ?? (fields.scheduledDate ? 'scheduled' : current.bucket ?? 'today')
  if (!buckets.includes(bucket)) throw new Error('请选择日期')
  const date = 'scheduledDate' in fields ? fields.scheduledDate
    : current.id && !fields.bucket ? current.scheduledDate : scheduledDate(bucket, today)
  if (fields.fixed && (!date || bucket === 'backlog')) throw new Error('固定日期事件必须选择具体日期')
  if (date !== null && !dateOnly(date)) throw new Error('请选择有效日期')
  const valueTierId = fields.valueTierId ?? current.valueTierId ?? line?.valueTierId
  const result = { mainlineId, scheduledDate: date, bucket: current.id && date === current.scheduledDate ? current.bucket : bucketOn({ scheduledDate: date }, today),
    valueTierId: current.valueTierId && (!fields.valueTierId || fields.valueTierId === current.valueTierId) ? current.valueTierId : resolveTier(activeTiers(board), valueTierId).id }
  if ('shortLabel' in fields) {
    result.shortLabel = fields.shortLabel.trim()
    if ([...result.shortLabel].length > 4) throw new Error('日历简写最多 4 字')
  }
  if ('slot' in fields && (fields.slot !== null || current.slot)) {
    if (fields.slot !== null && !slots.includes(fields.slot)) throw new Error('请选择时段')
    result.slot = fields.slot
  }
  if ('recurrence' in fields && (fields.recurrence !== null || current.recurrence)) {
    result.recurrence = validateRule(fields.recurrence)
    if (result.recurrence) {
      result.done = false
      result.doneAt = null
    } else if (current.archivedAt != null) result.archivedAt = null
  }
  if (date && current.id && date !== current.scheduledDate && (result.recurrence ?? current.recurrence)?.kind === 'interval'
    && result.recurrence !== null) {
    result.recurrence = { ...(result.recurrence ?? current.recurrence), anchorDate: date }
  }
  if ('counter' in fields && (fields.counter !== null || current.counter)) {
    result.counter = counterWithLogs(fields.counter, current.progressLogs ?? [])
  }
  return result
}

export function addTask(board, fields, now = Date.now(), id = crypto.randomUUID()) {
  return append(board, 'tasks', {
    ...record(fields.title, now, id), ...taskFields(board, fields, now), done: false, doneAt: null,
    progressCount: 0, progressLogs: [], completions: [], vaultRef: null
  })
}

function revise(board, collection, id, now, changes) {
  const current = board[collection].find(row => row.id === id && live(row))
  if (!current) throw new Error('记录已删除或不存在')
  const updatedAt = new Date(Math.max(now, millis(current.updatedAt) + 1)).toISOString()
  const next = { ...current, ...changes(current, updatedAt), updatedAt }
  return { ...board, [collection]: board[collection].map(row => row === current ? next : row) }
}

export function editTask(board, id, fields, now = Date.now()) {
  return revise(board, 'tasks', id, now, task => ({
    title: titleOf(fields.title ?? task.title), ...taskFields(board, fields, now, task)
  }))
}

export function moveTask(board, id, mainlineId, inheritTier = false, now = Date.now()) {
  const line = board.mainlines.find(row => row.id === mainlineId && live(row) && row.archivedAt == null)
  if (!line) throw new Error('请选择活跃主线')
  return revise(board, 'tasks', id, now, () => inheritTier
    ? { mainlineId, valueTierId: resolveTier(activeTiers(board), line.valueTierId).id }
    : { mainlineId })
}

export function activeTaskCount(line) {
  return line.tasks.filter(task => live(task) && task.archivedAt == null && task.mainlineId === line.id).length
}

function eventOn(date, time, id = crypto.randomUUID()) {
  return { id, date, updatedAt: time, deletedAt: null }
}

export function activity(task, date) {
  const logs = task.progressLogs.filter(live)
  const target = task.counter?.target
  const byDay = new Map()
  for (const log of logs) {
    const day = byDay.get(log.date) ?? { count: 0 }
    day.count++
    if (log.goal && (!day.latest || millis(log.updatedAt) > millis(day.latest.updatedAt)
      || (millis(log.updatedAt) === millis(day.latest.updatedAt) && log.id > day.latest.id))) day.latest = log
    byDay.set(log.date, day)
  }
  const datesDone = new Set(task.completions.filter(live).map(log => log.date))
  if (task.recurrence) for (const [day, pushes] of byDay) {
    const goal = day === date && target ? target : pushes.latest?.goal
    if (pushes.count >= goal) datesDone.add(day)
  }
  return { datesDone, byDay, total: logs.length }
}

export function taskState(task, date) {
  const { datesDone, byDay, total } = activity(task, date)
  const target = task.counter?.target
  if (!task.recurrence) return { done: task.done, count: total, total, reached: total >= target }
  const count = byDay.get(date)?.count ?? 0
  return {
    done: datesDone.has(date), count, total, reached: count >= target,
    totalCount: datesDone.size, streak: streakOf(task.recurrence, datesDone, date)
  }
}

export function archiveTask(board, id, now = Date.now()) {
  return revise(board, 'tasks', id, now, (task, time) => {
    if (!task.recurrence) throw new Error('仅周期工单可暂停')
    return { archivedAt: task.archivedAt == null ? time : null }
  })
}

export function isOverdue(task, today) {
  return live(task) && !task.done && task.archivedAt == null && !task.recurrence
    && !!task.scheduledDate && task.scheduledDate < today
}

export function toggleTask(board, id, now = Date.now(), fixed = false) {
  return revise(board, 'tasks', id, now, (task, time) => {
    const date = localDate(now)
    if (!task.recurrence) {
      if (!task.done) {
        const day = fixed && isOverdue(task, date) ? task.scheduledDate : date
        return { done: true, doneAt: time, completions: [...task.completions, eventOn(day, time)] }
      }
      const doneAt = millis(task.doneAt)
      const completion = task.completions.find(log => live(log) && millis(log.updatedAt) === doneAt)
        ?? task.completions.find(log => live(log) && millis(log.updatedAt) > doneAt)
      const day = completion?.date ?? localDate(doneAt)
      return { done: false, doneAt: null, completions: task.completions.map(log =>
        live(log) && log.date === day ? { ...log, updatedAt: time, deletedAt: time } : log) }
    }
    if (!dueOn(task, date)) throw new Error('仅可在当期打卡')
    const state = taskState(task, date)
    if (state.reached) throw new Error('今日已计满目标')
    const logs = task.completions
    return { completions: state.done
      ? logs.map(log => live(log) && log.date === date ? { ...log, updatedAt: time, deletedAt: time } : log)
      : [...logs, eventOn(date, time)] }
  })
}

export function incrementTask(board, id, now = Date.now(), logId = crypto.randomUUID(), fixed = false) {
  return revise(board, 'tasks', id, now, (task, time) => {
    const date = localDate(now)
    const state = taskState(task, date)
    if (state.done || task.archivedAt != null) throw new Error('当前无法推进')
    if (task.progressLogs.some(log => log.id === logId)) throw new Error('重复推进')
    const log = eventOn(date, time, logId)
    if (task.recurrence && task.counter?.target) log.goal = task.counter.target
    const progressLogs = [...task.progressLogs, log]
    const changes = { progressLogs, progressCount: state.total + 1 }
    if (task.counter) changes.counter = counterWithLogs(task.counter, progressLogs)
    if (!task.recurrence && !fixed) Object.assign(changes, { bucket: 'backlog', scheduledDate: null })
    if (task.recurrence && state.count + 1 === task.counter?.target) {
      changes.completions = [...task.completions, eventOn(date, time)]
    }
    return changes
  })
}

export function undoToggle(board, previous, version, started, now = Date.now(), changed) {
  if (now - started >= undoMs || !board.tasks.some(task => live(task) && task.id === previous.id && task.updatedAt === version)) {
    throw new Error('已超时或工单已变更')
  }
  return revise(board, 'tasks', previous.id, now, (task, time) => {
    const changes = { done: previous.done, doneAt: previous.doneAt, bucket: previous.bucket, scheduledDate: previous.scheduledDate }
    for (const key of ['completions', 'progressLogs']) {
      if (!task[key]) continue
      const before = new Map((previous[key] ?? []).map(log => [log.id, log]))
      const actionIds = changed && new Set((changed[key] ?? []).map(log => log.id))
      changes[key] = task[key].map(log => {
        if (log.updatedAt !== version || (actionIds && !actionIds.has(log.id))) return log
        const prior = before.get(log.id)
        if (prior && live(prior) === live(log)) return log
        return { ...log, updatedAt: time, deletedAt: prior && live(prior) ? null : time }
      })
    }
    changes.progressCount = changes.progressLogs.filter(live).length
    if (task.counter) changes.counter = counterWithLogs(task.counter, changes.progressLogs)
    return changes
  })
}

export function deleteTask(board, id, now = Date.now()) {
  return revise(board, 'tasks', id, now, (task, time) => ({ deletedAt: time }))
}

const tombstone = deletedAt => ({ deletedAt })

export function deleteLine(board, id, now = Date.now(), { target, cascade = false } = {}) {
  const belongs = task => task.mainlineId === id
  if (!cascade && board.tasks.some(task => live(task) && belongs(task)) &&
    (target === id || !board.mainlines.some(row => row.id === target && live(row) && row.archivedAt == null))) {
    throw new Error('请先选择或新建一条活跃主线')
  }
  const next = revise(board, 'mainlines', id, now, (line, time) => tombstone(time))
  return changeRows(next, 'tasks', belongs, cascade ? tombstone : () => ({ mainlineId: target }), now)
}

export function deleteDirection(board, id, cascade = false, now = Date.now()) {
  const belongs = line => line.directionId === id
  const lines = new Set(board.mainlines.filter(line => live(line) && belongs(line)).map(line => line.id))
  const next = revise(board, 'directions', id, now, (row, time) => tombstone(time))
  const moved = changeRows(next, 'mainlines', belongs, cascade ? tombstone : () => ({ directionId: null }), now)
  return cascade ? changeRows(moved, 'tasks', task => lines.has(task.mainlineId), tombstone, now) : moved
}

export function progress(tasks, date = localDate(Date.now())) {
  const active = tasks.filter(live)
  const done = active.filter(task => taskState(task, date).done).length
  return { done, total: active.length, percent: active.length ? Math.round(100 * done / active.length) : 0 }
}

export function boardView(board, date = localDate(Date.now()), fixedIds = new Set()) {
  const tiers = activeTiers(board)
  const lines = orderedLines(board)
  const disabled = (board.valueTiers ?? []).filter(row => !live(row))
  const history = [...tiers, ...disabled]
  const byId = new Map(lines.map(line => [line.id, { ...line, tier: resolveTier(history, line.valueTierId), tasks: [], recent: millis(line.updatedAt) }]))
  const unassigned = { title: '待归属', tasks: [], recent: 0 }
  const tasks = []
  for (const task of [...board.tasks].sort((first, second) => millis(second.createdAt) - millis(first.createdAt))) {
    const line = byId.get(task.mainlineId) ?? unassigned
    line.recent = Math.max(line.recent, millis(task.updatedAt))
    if (!live(task)) continue
    const item = { ...task, fixed: fixedIds.has(task.id), bucket: bucketOn(task, date), tier: resolveTier(history, task.valueTierId), lineTitle: line.title }
    tasks.push(item)
    line.tasks.push(item)
  }
  for (const line of byId.values()) {
    line.progress = progress(line.tasks, date)
    line.pushes = line.tasks.reduce((sum, task) => sum + task.progressCount, 0)
  }
  const directions = activeDirections(board)
  const groups = new Map(directions.map(row => [row.id, { ...row, lines: [] }]))
  groups.set(null, { id: null, title: '未归类方向', color: '#8297b5', lines: [] })
  for (const line of byId.values()) (groups.get(line.directionId) ?? groups.get(null)).lines.push(line)
  const active = [...byId.values()].filter(row => row.archivedAt == null)
  const overdue = tasks.filter(task => isOverdue(task, date)).sort((first, second) => first.scheduledDate.localeCompare(second.scheduledDate))
  return { tasks, overdue, byId, lines: [...byId.values()], active, unassigned: unassigned.tasks, date, tiers, disabled, directions, groups: [...groups.values()] }
}

export function workOrders(view, filter) {
  const date = filter === 'tomorrow' ? shift(view.date, 1) : view.date
  return view.tasks.filter(task => {
    if (task.archivedAt != null || taskState(task, date).done) return false
    if (task.recurrence && ['today', 'tomorrow'].includes(filter)) {
      return dueOn(task, date)
    }
    return task.bucket === filter && !isOverdue(task, view.date)
  })
}
