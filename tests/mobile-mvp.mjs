import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  addDirection, editDirection, moveDirection, archiveDirection, deleteDirection, undoDelete, restoreTier, mergeTier,
  addLine, addTask, blankBoard, boardView, deleteLine, deleteTask, editTask, inboxId,
  activeTaskCount, archiveLine, disableTier, editLine, moveTask, saveTier, workOrders,
  archiveTask, incrementTask, progress, taskState, toggleTask, undoToggle
} from '../src/domain/board.js'
import { bucketOn, dueOn, filters, localDate, matches, shift, shortLabel } from '../src/domain/calendar.js'
import { calendarDays, statistics } from '../src/domain/insights.js'
import { parseVoice } from '../src/domain/voice-parser.js'
import { startVoice } from '../src/voice.js'
import { deltaSince, exportSnapshot, importSnapshot, mergeSnapshots, validateSnapshot } from '../src/domain/snapshot.js'
import { sampleBoard, simulateMerge } from '../src/domain/demo.js'
import { calendarPage, statsPage } from '../src/reports.js'
import { lineSheet, overdueBar, removalSheet, scheduleSheet, taskRow, taskSheet } from '../src/ui.js'
import { exportBackup, importBackup, readFixedIds, writeLocal } from '../src/domain/backup.js'
import { blankNotes, convertMessages, deleteNotes, latestMemos, messagesInOrder, saveMemo, selectedText, sendMessage } from '../src/domain/notes.js'
import { bubble, copyText, createNotesPage, memoCard, memoInfo } from '../src/notes.js'
import { demoAllowed, initialBoard, initialState } from '../src/startup.js'

const now = Date.UTC(2026, 0, 1)
const empty = { directions: [], mainlines: [], tasks: [], valueTiers: [] }
const base = addLine({ mainlines: [], tasks: [] }, '临时杂项', 'daily', now, inboxId)
const initial = addTask(base, { title: '草稿' }, now, 'first')
const initialTask = initial.tasks[0]
const iso = offset => new Date(now + offset).toISOString()

test('方向排序、改名改色、归档恢复及空组，不改动主线和工单', () => {
  let board = addDirection(sampleBoard(now), ' 新方向 ', '#abc123', now, 'new')
  const last = boardView(board).groups.at(-2)
  assert.equal(last.title, '新方向')
  assert.deepEqual(last.lines, [])
  assert.throws(() => editDirection(board, 'new', '名称', 'red'))
  board = editDirection(board, 'new', '调整', '#143cab', now)
  board = moveDirection(board, 'new', -1, now)
  assert.equal(boardView(board).directions[1].title, '调整')
  assert.equal(boardView(board).directions[1].color, '#143cab')
  const archived = archiveDirection(board, 'life', now)
  assert(boardView(archived).groups.at(-1).lines.some(row => row.id === 'health'))
  assert.equal(archived.tasks, board.tasks)
  assert.equal(archived.mainlines, board.mainlines)
  assert.equal(validateSnapshot(archiveDirection(archived, 'life', now)).directions.find(row => row.id === 'life').archivedAt, null)
})

test('主线迁移保留工单关联，提示排除暂停和已删工单，支持未归类与空组', () => {
  let board = sampleBoard(now)
  board = archiveTask(board, 'sample-4', now + 1)
  board = deleteTask(board, 'sample-2', now + 2)
  const before = boardView(board).byId.get('health')
  assert.equal(activeTaskCount(before), 1)
  assert.match(lineSheet(boardView(board), before), /1 条活跃工单/)
  const next = editLine(board, 'health', before.title, before.valueTierId, now + 3, 'craft')
  const view = boardView(next)
  assert.equal(view.groups.find(group => group.id === 'life').lines.length, 0)
  assert.equal(view.groups.find(group => group.id === 'craft').lines.find(line => line.id === 'health').tasks.length, 2)
  assert.equal(next.tasks, board.tasks)
  const reset = editLine(next, 'health', before.title, before.valueTierId, now + 4, null)
  assert(boardView(reset).groups.at(-1).lines.some(line => line.id === 'health'))
})

test('快捷挪主线和详情默认保留价值度，继承只改档位，完整保留打卡、推进、周期和排期', () => {
  const board = sampleBoard(now)
  const task = board.tasks.find(row => row.id === 'sample-4')
  assert(task.completions.length && task.progressLogs.length && task.recurrence)
  const moved = moveTask(board, task.id, 'studio', false, now + 1)
  const expected = { ...task, mainlineId: 'studio', updatedAt: iso(1) }
  assert.deepEqual(moved.tasks.find(row => row.id === task.id), expected)
  assert.deepEqual(editTask(board, task.id, { mainlineId: 'studio' }, now + 1).tasks.find(row => row.id === task.id), expected)
  const inherited = moveTask(board, task.id, 'studio', true, now + 2)
  assert.deepEqual(inherited.tasks.find(row => row.id === task.id), { ...expected, valueTierId: 'high', updatedAt: iso(2) })
  const archived = archiveLine(inherited, 'learn', now + 3)
  const view = boardView(archived)
  const html = scheduleSheet(view.tasks.find(row => row.id === task.id), view)
  assert.match(html, /创作与成长.*data-move="studio" aria-pressed="true".*健康生活.*data-move="inbox"/s)
  assert.doesNotMatch(html, /data-move="learn"|name="inheritTier" checked/)
  assert.throws(() => moveTask(archived, task.id, 'learn'))
  assert.throws(() => moveTask(archived, task.id, 'missing'))
})

test('3 秒快建只需标题，默认今日、临时杂项、未完成，拒绝空白和重复编号', () => {
  const start = performance.now()
  const board = addTask(base, { title: '  检查布局  ' })
  assert.ok(performance.now() - start < 100)
  const [task] = board.tasks
  assert.ok(task.id)
  assert.deepEqual(task, {
    id: task.id, title: '检查布局', bucket: 'today', mainlineId: inboxId, vaultRef: null,
    valueTierId: 'daily', scheduledDate: localDate(Date.parse(task.createdAt)), progressLogs: [], progressCount: 0, completions: [],
    done: false, doneAt: null, deletedAt: null, createdAt: task.createdAt, updatedAt: task.createdAt
  })
  assert.throws(() => addTask(base, { title: '  ' }))
  assert.throws(() => addTask(initial, { title: '重复' }, now, 'first'))
  assert.throws(() => addTask(base, { title: '无效', bucket: 'later' }))
  assert.throws(() => addTask(base, { title: '无效', mainlineId: 'missing' }))
  assert.equal(base.tasks.length, 0)
})

test('勾选即时联动主线，3 秒内撤销，逆向撤销恢复原完成时间', () => {
  const checked = toggleTask(initial, 'first', now)
  assert.equal(checked.tasks[0].doneAt, iso(1))
  assert.deepEqual(boardView(checked).lines[0].progress, { done: 1, total: 1, percent: 100 })
  const restored = undoToggle(checked, initialTask, iso(1), now, now + 2999)
  assert.equal(restored.tasks[0].doneAt, null)
  assert.equal(boardView(restored).lines[0].progress.percent, 0)
  assert.throws(() => undoToggle(checked, initialTask, iso(1), now, now + 3000))
  assert.throws(() => undoToggle(restored, initialTask, iso(1), now, now + 2999))
  const undone = toggleTask(checked, 'first', now + 2)
  const redone = undoToggle(undone, checked.tasks[0], iso(2), now + 2, now + 3)
  assert.equal(redone.tasks[0].doneAt, iso(1))
  assert.equal(redone.tasks[0].updatedAt, iso(3))
})

test('主线、改标题与今天、明天、待排切换重算数量和更新时间', () => {
  let board = addLine(initial, '新主线', 'growth', now, 'new')
  assert.throws(() => addLine(board, '  ', 'daily'))
  assert.throws(() => addLine(board, '新主线', 'invalid'))
  for (const bucket of ['tomorrow', 'backlog', 'today']) {
    board = editTask(board, 'first', { bucket, mainlineId: 'new', title: '修改标题' }, now)
    assert.equal(board.tasks[0].bucket, bucket)
    assert.equal(board.tasks[0].title, '修改标题')
    assert.equal(boardView(board).byId.get(inboxId).progress.total, 0)
  }
  const view = boardView(toggleTask(board, 'first', now + 10))
  assert.equal(view.byId.get('new').progress.percent, 100)
  assert.equal(view.byId.get('new').recent, now + 10)
  assert.deepEqual(progress([]), { done: 0, total: 0, percent: 0 })
})

test('内置空线可删，有单时须显式迁移或级联，墓碑不计入进度', () => {
  const line = addLine(base, '待清理', 'high', now, 'old')
  const board = addTask(line, { title: '检查', mainlineId: 'old' }, now, 'check')
  assert.ok(deleteLine(board, inboxId).mainlines.find(line => line.id === inboxId).deletedAt)
  assert.throws(() => deleteLine(board, 'old'))
  assert.throws(() => deleteLine(toggleTask(board, 'check'), 'old'))
  const removed = deleteTask(board, 'check', now + 1)
  assert.equal(removed.tasks[0].deletedAt, iso(1))
  assert.equal(progress(removed.tasks).total, 0)
  assert.throws(() => toggleTask(removed, 'check'))
  const cleared = deleteLine(removed, 'old', now + 2)
  assert.equal(boardView(cleared).lines.length, 1)
  assert.equal(cleared.mainlines[0].deletedAt, iso(2))
  assert.throws(() => addTask(cleared, { title: '无效', mainlineId: 'old' }))
})

test('演练保留手机 3 条新增、桌面 2 条改名、两端分别勾选，互传差量后完全一致', () => {
  const { left, right, up, down, conflicts } = simulateMerge()
  assert.deepEqual({ up, down, conflicts }, { up: 4, down: 5, conflicts: 0 })
  assert.equal(left.mainlines.find(row => row.id === 'research').directionId, 'explore')
  assert.equal(left.directions.find(row => row.id === 'explore').title, '探索')
  assert.equal(right.tasks.find(row => row.id === 'phone-1').progressCount, 1)
  assert.deepEqual(left, right)
  assert.equal(left.tasks.length, sampleBoard(now).tasks.length + 3)
  assert.equal(left.tasks.filter(task => task.title.startsWith('复核')).length, 2)
  assert.equal(left.tasks.filter(task => task.done).length, 4)
  assert.deepEqual(deltaSince(left, right), empty)
})

test('方向独立差量、同刻删除优先、归档保留关联，失活方向不能新挂靠', () => {
  const board = sampleBoard(now)
  const direction = { ...board.directions[0], title: '<更新>', updatedAt: iso(1) }
  const newer = mergeSnapshots(board, { ...empty, directions: [direction] })
  assert.deepEqual(deltaSince(newer, board), { ...empty, directions: [direction] })
  assert.match(lineSheet(boardView(newer)), /&lt;更新&gt;/)
  const added = addLine(newer, '测试', 'growth', now, 'new', 'craft')
  assert.equal(editLine(added, 'new', '调整', 'growth', now, null).mainlines[0].directionId, null)
  for (const field of ['deletedAt', 'archivedAt']) {
    const changed = { ...direction, [field]: iso(1), updatedAt: field === 'archivedAt' ? iso(2) : iso(1) }
    const remote = { ...empty, directions: [changed] }
    const merged = mergeSnapshots(added, remote)
    assert.deepEqual(merged, mergeSnapshots(remote, added))
    assert.equal(boardView(merged).directions.length, 1)
    assert.equal(boardView(merged).groups.at(-1).lines[0].directionId, direction.id)
    assert.throws(() => addLine(merged, '新建', 'daily', now, 'bad', direction.id))
    assert.throws(() => editLine(merged, 'health', '变更', 'daily', now, direction.id))
    assert.deepEqual(importSnapshot(empty, exportSnapshot(merged)), merged)
  }
  for (const patch of [{ order: 0.5 }, { color: 'red' }, { vaultRef: 'bad' }, { archivedAt: iso(2) }]) {
    assert.throws(() => validateSnapshot({ ...empty, directions: [{ ...direction, ...patch }] }))
  }
  assert.throws(() => validateSnapshot({ ...empty, directions: [direction, direction] }))
  assert.throws(() => validateSnapshot({ ...initial, mainlines: [{ ...base.mainlines[0], directionId: '!' }] }))
  assert.throws(() => validateSnapshot({ ...initial, tasks: [{ ...initialTask, vaultRef: {} }] }))
})

test('旧包补空并往返，缺方向或缺产出不渲染摘要', () => {
  const legacy = structuredClone(initial)
  delete legacy.directions
  delete legacy.mainlines[0].directionId
  for (const row of [...legacy.mainlines, ...legacy.tasks]) delete row.vaultRef
  const board = importSnapshot(empty, JSON.stringify(legacy))
  assert.deepEqual(board.directions, [])
  assert.equal(board.mainlines[0].directionId, null)
  assert.doesNotMatch(lineSheet(boardView(board)), /所属方向/)
  const current = sampleBoard(now)
  const roundTrip = importSnapshot(empty, exportSnapshot(current))
  for (const data of [board, roundTrip]) {
    for (const row of [...data.directions, ...data.mainlines, ...data.tasks]) assert.equal(row.vaultRef, null)
  }
  assert.doesNotMatch(statsPage(boardView({ ...current, directions: [] }), 'all'), /方向分布/)
  assert.doesNotMatch(statsPage(boardView({ ...board, directions: current.directions }), 'all'), /方向分布/)
  assert.match(statsPage(boardView(current), 'all'), /方向分布.*创作与成长/)
})

test('两端独立新增，按集合和 ID 增量合并，不改变输入，不共享行对象', () => {
  const left = addTask(initial, { title: '手机' }, now, 'phone')
  const right = addLine(addTask(initial, { title: '桌面' }, now, 'desktop'), '第二条', 'daily', now, 'first')
  const backup = structuredClone([left, right])
  const result = mergeSnapshots(left, right)
  assert.deepEqual(result, mergeSnapshots(right, left))
  assert.equal(result.tasks.length, 3)
  assert.equal(result.mainlines.length, 2)
  result.tasks[0].title = '变更输出'
  assert.deepEqual([left, right], backup)
})

test('同条记录较新时间胜出，毫秒与 UTC 可互比，同刻改名双向稳定', () => {
  const older = editTask(initial, 'first', { ...initialTask, title: '旧' }, now + 1)
  const latest = editTask(initial, 'first', { ...initialTask, title: '新' }, now + 2)
  latest.tasks[0].updatedAt = now + 2
  assert.equal(JSON.parse(exportSnapshot(latest)).tasks[0].updatedAt, iso(2))
  assert.deepEqual(mergeSnapshots(latest, older).tasks, latest.tasks)
  assert.deepEqual(mergeSnapshots(older, latest).tasks, latest.tasks)
  const simultaneous = toggleTask(initial, 'first', now + 1)
  assert.deepEqual(mergeSnapshots(simultaneous, older), mergeSnapshots(older, simultaneous))
  const renamed = { mainlines: [{ ...base.mainlines[0], title: '新标题', updatedAt: iso(3) }], tasks: [] }
  assert.equal(mergeSnapshots(latest, renamed).mainlines[0].title, '新标题')
})

test('同刻删除优先，迟到旧包不会复活记录，主线墓碑双向传播', () => {
  const deleted = deleteTask(initial, 'first', now + 2)
  const simultaneous = toggleTask(initial, 'first', now + 2)
  for (const other of [initial, simultaneous]) {
    const merged = mergeSnapshots(other, deleted)
    assert.equal(merged.tasks[0].deletedAt, iso(2))
    assert.deepEqual(merged.tasks[0].completions, other.tasks[0].completions)
    assert.deepEqual(merged, mergeSnapshots(deleted, other))
  }
  const board = addLine(base, '测试', 'high', now, 'drop')
  const removed = deleteLine(board, 'drop', now + 1)
  const concurrentlyAdded = addTask(board, { title: '离线新增', mainlineId: 'drop' }, now + 2, 'offline')
  const merged = mergeSnapshots(removed, concurrentlyAdded)
  assert.deepEqual(merged, mergeSnapshots(concurrentlyAdded, removed))
  assert.equal(boardView(merged).unassigned[0].id, 'offline')
  assert.equal(merged.tasks[0].mainlineId, 'drop')
})

test('合并满足幂等、交换、结合律，只有变更行进入下一次互传', () => {
  const phone = toggleTask(initial, 'first', now + 1)
  const desktop = deleteTask(initial, 'first', now + 2)
  const third = addTask(initial, { title: '第三端' }, now, 'third')
  const result = mergeSnapshots(mergeSnapshots(phone, desktop), third)
  assert.deepEqual(result, mergeSnapshots(phone, mergeSnapshots(third, desktop)))
  assert.deepEqual(result, mergeSnapshots(result, result))
  assert.deepEqual(mergeSnapshots(phone, deltaSince(result, phone)), result)
  assert.deepEqual(deltaSince(result, desktop).tasks.map(task => task.id), ['first', 'third'])
  assert.equal(deltaSince(result, desktop).mainlines.length, 0)
})

test('JSON 完整往返及部分包导入，缺行不暗示删除', () => {
  const board = sampleBoard(now)
  const canonical = mergeSnapshots(empty, board)
  assert.deepEqual(importSnapshot(empty, exportSnapshot(board)), canonical)
  assert.deepEqual(importSnapshot(board, exportSnapshot(empty)), canonical)
  const delta = deltaSince(toggleTask(initial, 'first', now + 1), initial)
  assert.equal(importSnapshot(initial, exportSnapshot(delta)).tasks[0].done, true)
})

test('拦截非法 JSON、重复 ID、无效字段、孤立引用、非法时间、样式注入和损坏包', () => {
  const before = structuredClone(initial)
  for (const text of ['{', 'null', '[]', '{}', '{"tasks":[]}', '{"mainlines":[],"tasks":{},"extra":1}']) {
    assert.throws(() => importSnapshot(initial, text))
  }
  const invalid = [
    { id: '' }, { id: '" onfocus=' }, { updatedAt: null }, { updatedAt: now - 1 },
    { createdAt: '2026-02-30T01:02:03Z' }, { deletedAt: 'bad' }, { title: ' ' },
    { title: null }, { done: 1 }, { done: true }, { doneAt: iso(0) }, { deletedAt: iso(1) },
    { mainlineId: 'unknown' }, { bucket: 'soon' }, { extra: 'invalid' }
  ]
  for (const patch of invalid) {
    const data = { mainlines: [], tasks: [{ ...initialTask, id: 'delta', ...patch }] }
    assert.throws(() => importSnapshot(initial, JSON.stringify(data)))
  }
  assert.throws(() => validateSnapshot({ ...base, mainlines: [{ ...base.mainlines[0], color: 'url(bad)' }] }))
  assert.throws(() => validateSnapshot({ ...base, tasks: [initialTask, initialTask] }))
  assert.throws(() => mergeSnapshots(initial, { ...base, tasks: [null] }))
  assert.deepEqual(initial, before)
})

const tuesday = new Date(2026, 11, 15, 12).getTime()
const date = '2026-12-15'
const weekly = { kind: 'weekly', weekdays: [2, 4, 6] }
const routine = addTask(base, { title: '周期', recurrence: weekly }, tuesday, 'weekly')
const project = addTask(base, { title: '攻坚', counter: { mode: 'open' } }, tuesday, 'work')
const habit = addTask(base, { title: '习惯', recurrence: { kind: 'daily' }, counter: { mode: 'target', target: 3 } }, tuesday, 'habit')

test('周二四六命中，跨期连胜只数应打卡日，暂停、恢复、撤销均保留历史', () => {
  assert.equal(localDate(tuesday), date)
  assert.deepEqual(Array.from({ length: 7 }, (_, offset) => dueOn(routine.tasks[0], shift(date, offset))),
    [true, false, true, false, true, false, false])
  const first = toggleTask(routine, 'weekly', tuesday)
  assert.equal(first.tasks[0].done, false)
  assert.equal(first.tasks[0].doneAt, null)
  assert.equal(taskState(first.tasks[0], date).done, true)
  assert.equal(taskState(first.tasks[0], '2026-12-17').done, false)
  assert.throws(() => toggleTask(first, 'weekly', tuesday + 86400000))
  const undone = undoToggle(first, routine.tasks[0], first.tasks[0].updatedAt, tuesday, tuesday + 2999)
  assert.equal(taskState(mergeSnapshots(first, undone).tasks[0], date).totalCount, 0)
  const second = toggleTask(first, 'weekly', tuesday + 2 * 86400000)
  const paused = archiveTask(second, 'weekly', tuesday + 3 * 86400000)
  assert.equal(dueOn(paused.tasks[0], '2026-12-19'), false)
  const resumed = archiveTask(paused, 'weekly', tuesday + 4 * 86400000)
  assert.ok(dueOn(resumed.tasks[0], '2026-12-19'))
  assert.equal(taskState(resumed.tasks[0], '2026-12-19').streak, 2)
  assert.equal(taskState(resumed.tasks[0], '2026-12-22').streak, 0)
  assert.equal(taskState(resumed.tasks[0], '2026-12-22').totalCount, 2)
})

test('日期随本地日历推进，明日开始的间隔任务可改派、待排、拔掉积木', () => {
  const recurrence = { kind: 'interval', everyDays: 3, anchorDate: '2026-12-16' }
  const lines = addLine(base, '挂靠', 'high', tuesday, 'active')
  const board = addTask(lines, {
    title: '组合', lineId: 'active', slot: '下午', bucket: 'tomorrow', recurrence, counter: { mode: 'open' }
  }, tuesday, 'combined')
  const [task] = board.tasks
  assert.equal(task.mainlineId, 'active')
  assert.equal(bucketOn(task, date), 'tomorrow')
  assert.equal(bucketOn(task, '2026-12-16'), 'today')
  const rescheduled = editTask(board, task.id, { bucket: 'tomorrow' }, tuesday + 86400000)
  assert.equal(rescheduled.tasks[0].scheduledDate, '2026-12-17')
  assert.equal(dueOn(task, date), false)
  assert.equal(dueOn(task, '2026-12-19'), true)
  assert.equal(matches(recurrence, '2026-12-18'), false)
  const later = editTask(board, task.id, { bucket: 'backlog', mainlineId: inboxId }, tuesday)
  assert.equal(dueOn(later.tasks[0], '2026-12-19'), false)
  const plain = editTask(later, task.id, { scheduledDate: '2026-12-17', recurrence: null, counter: null, slot: null }, tuesday)
  assert.equal(plain.tasks[0].scheduledDate, '2026-12-17')
  assert.equal(bucketOn(plain.tasks[0], '2026-12-16'), 'tomorrow')
  assert.deepEqual(importSnapshot(empty, exportSnapshot(plain)), mergeSnapshots(empty, plain))
})

test('无上限推进独立于结项，主线计数、撤销时限及旧包重放', () => {
  const next = incrementTask(project, 'work', tuesday)
  const [task] = next.tasks
  assert.equal(task.done, false)
  assert.equal(task.counter.count, 1)
  assert.equal(boardView(next, date).lines[0].pushes, 1)
  assert.throws(() => undoToggle(next, project.tasks[0], task.updatedAt, tuesday, tuesday + 3000))
  const undone = undoToggle(next, project.tasks[0], task.updatedAt, tuesday, tuesday + 2999)
  assert.equal(mergeSnapshots(undone, next).tasks[0].counter.count, 0)
  const closed = toggleTask(next, 'work', tuesday + 2)
  assert.equal(closed.tasks[0].done, true)
  assert.equal(closed.tasks[0].counter.count, 1)
  assert.throws(() => incrementTask(closed, 'work'))
  const unmounted = editTask(next, 'work', { counter: null }, tuesday + 3)
  assert.equal(editTask(unmounted, 'work', { counter: { mode: 'open' } }, tuesday + 4).tasks[0].counter.count, 1)
})

test('单次目标提示结项，周期目标满 3 次自动打卡且次日清零，撤销一并回退', () => {
  const single = editTask(project, 'work', { counter: { mode: 'target', target: 1 } }, tuesday)
  const [task] = incrementTask(single, 'work', tuesday).tasks
  assert.ok(taskState(task, date).reached)
  assert.equal(task.done, false)
  const twice = incrementTask(incrementTask(habit, 'habit', tuesday), 'habit', tuesday + 2)
  const met = incrementTask(twice, 'habit', tuesday + 3)
  const [daily] = met.tasks
  assert.equal(daily.done, false)
  assert.equal(daily.completions.length, 1)
  assert.equal(taskState(daily, date).done, true)
  assert.equal(taskState(daily, '2026-12-16').count, 0)
  assert.equal(boardView(met, '2026-12-16').lines[0].pushes, 3)
  const reverted = undoToggle(met, twice.tasks[0], daily.updatedAt, tuesday + 3, tuesday + 4)
  const state = taskState(mergeSnapshots(met, reverted).tasks[0], date)
  assert.equal(state.count, 2)
  assert.equal(state.done, false)
})

test('并发推进和同日打卡均按记录 ID 并集，较旧行仍传差量，重复导入收敛', () => {
  for (const [source, action, key] of [[project, incrementTask, 'progressLogs'], [routine, toggleTask, 'completions']]) {
    const id = source.tasks[0].id
    const left = action(source, id, tuesday + 1)
    const right = action(source, id, tuesday + 2)
    const merged = mergeSnapshots(left, right)
    assert.equal(merged.tasks[0][key].length, 2)
    assert.deepEqual(mergeSnapshots(right, deltaSince(left, right)), merged)
    assert.deepEqual(mergeSnapshots(left, deltaSince(right, left)), merged)
    assert.deepEqual(mergeSnapshots(merged, left), merged)
    assert.deepEqual(deltaSince(left, merged), empty)
    if (key === 'progressLogs') assert.equal(merged.tasks[0].counter.count, 2)
    else assert.equal(taskState(merged.tasks[0], date).totalCount, 1)
    const undone = undoToggle(left, source.tasks[0], left.tasks[0].updatedAt, tuesday, tuesday + 3)
    const result = mergeSnapshots(merged, undone)
    assert.deepEqual(result, mergeSnapshots(left, mergeSnapshots(undone, right)))
    assert.equal(result.tasks[0][key].filter(log => !log.deletedAt).length, 1)
    const deleted = deleteTask(source, id, tuesday + 2)
    const tombstone = mergeSnapshots(merged, deleted).tasks[0]
    assert.ok(tombstone.deletedAt)
    assert.equal(tombstone[key].length, 2)
  }
})

test('两端合计达标，同刻并发撤销只撤本机推进，v1 包兼容且不丢账本', () => {
  const first = incrementTask(habit, 'habit', tuesday + 1)
  const left = incrementTask(first, 'habit', tuesday + 2)
  const right = incrementTask(first, 'habit', tuesday + 2)
  const joined = mergeSnapshots(left, right)
  assert.ok(taskState(joined.tasks[0], date).done)
  const later = editTask(joined, 'habit', { counter: { mode: 'target', target: 8 } }, tuesday + 86400000)
  assert.equal(taskState(later.tasks[0], '2026-12-16').totalCount, 1)
  const undone = undoToggle(joined, first.tasks[0], left.tasks[0].updatedAt, tuesday, tuesday + 3, left.tasks[0])
  assert.equal(undone.tasks[0].counter.count, 2)
  const legacy = addTask(base, { title: '旧版修改' }, tuesday + 5, 'habit')
  const result = importSnapshot(joined, exportSnapshot(legacy))
  assert.equal(result.tasks[0].title, '旧版修改')
  assert.equal(result.tasks[0].progressLogs.length, 3)
  assert.deepEqual(mergeSnapshots(joined, legacy), mergeSnapshots(legacy, joined))
})

test('拒绝坏周期、越界计数、非法时段及损坏或重复日志', () => {
  const [task] = incrementTask(habit, 'habit', tuesday).tasks
  const [log] = task.progressLogs
  for (const patch of [
    { recurrence: { kind: 'weekly', weekdays: [0, 7] } }, { recurrence: { kind: 'weekly', weekdays: [] } },
    { recurrence: { kind: 'interval', everyDays: 0, anchorDate: date } }, { dueDate: '2026-02-30' },
    { slot: '<img>' }, { counter: { mode: 'target', target: -1 } }, { progressLogs: [log, log] },
    { completions: [{ ...log, date: 'x' }] }, { completions: [{ ...log, id: 'bad id' }] },
    { completions: [log, log] }, { progressLogs: null }, { counter: { mode: 'open', logs: [] } },
    { scheduledDate: '2027-02-29' }, { shortLabel: '超过四个字' }, { valueTierId: '<script>' }
  ]) assert.throws(() => validateSnapshot({ ...base, tasks: [{ ...task, ...patch }] }))
})

test('离线中文口语拆出周期、日期、时段、目标、主线和动作，边界不生成空工单', () => {
  const { mainlines } = sampleBoard(tuesday)
  const examples = [
    ['每周二四六晚上去健身', '去健身', { recurrence: weekly, slot: '晚上' }],
    ['明天下午推进公差分析，加一计数', '公差分析', { bucket: 'tomorrow', slot: '下午', counter: { mode: 'open' } }],
    ['每天背单词，目标3次', '背单词', { recurrence: { kind: 'daily' }, counter: { mode: 'target', target: 3 } }],
    ['请帮我明天推一下公差分析，推进计数', '公差分析', { bucket: 'tomorrow', counter: { mode: 'open' } }],
    ['每隔3天早上浇花', '浇花', { slot: '上午', recurrence: { kind: 'interval', everyDays: 3, anchorDate: date } }],
    ['明天开始每两天读3篇论文', '读论文', { recurrence: { kind: 'interval', everyDays: 2, anchorDate: '2026-12-16' }, counter: { mode: 'target', target: 3 } }],
    ['周一三五慢跑', '慢跑', { recurrence: { kind: 'weekly', weekdays: [1, 3, 5] } }],
    ['每周末活力计划去爬山', '去爬山', { lineId: 'health', recurrence: { kind: 'weekly', weekdays: [6, 7] } }],
    ['工作日持续学习刷10讲课程', '刷课程', { lineId: 'learn', recurrence: { kind: 'weekly', weekdays: [1, 2, 3, 4, 5] }, counter: { mode: 'target', target: 10 } }],
    ['后天上午产品设计，做5次测试', '做测试', { bucket: 'scheduled', scheduledDate: '2026-12-17', lineId: 'studio', counter: { mode: 'target', target: 5 } }],
    ['今晚整理材料 +1', '整理材料', { slot: '晚上', counter: { mode: 'open' } }],
    ['以后再说整理产品草图', '整理产品草图', { bucket: 'backlog', lineId: 'studio' }],
    ['待排修订清单，记录次数', '修订清单', { bucket: 'backlog', counter: { mode: 'open' } }],
    ['每日参加一次活动', '参加一次活动', { counter: null, recurrence: { kind: 'daily' } }]
  ]
  for (const [phrase, title, expected] of examples) {
    const result = parseVoice(phrase, mainlines, date)
    assert.equal(result.title, title, phrase)
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(result[key], value, phrase)
    assert.ok(result.matchedTags.length)
  }
  for (const phrase of [null, ' ', '今天，+1', '请帮我每天晚上']) {
    const result = parseVoice(phrase, mainlines, date)
    assert.equal(result.title, '')
    assert.throws(() => addTask(base, result))
  }
})

test('语音仅用设备端识别，断网及缺少本地引擎降级，安卓桥可接管与取消', () => {
  let ended
  let text
  let engine
  const start = host => startVoice(value => { text = value }, failed => { ended = failed }, host)
  class Recognition {
    processLocally = false
    start() { engine = this }
    stop() { this.onend() }
  }
  start({ navigator: { onLine: false }, SpeechRecognition: Recognition })
  assert.equal(ended, true)
  assert.equal(engine, undefined)
  assert.equal(start({ navigator: { onLine: true }, SpeechRecognition: class {} }), undefined)
  const session = start({ navigator: { onLine: true }, webkitSpeechRecognition: Recognition })
  assert.equal(engine.lang, 'zh-CN')
  assert.equal(engine.interimResults && engine.processLocally, true)
  engine.onresult({ results: [[{ transcript: '今天' }], [{ transcript: '阅读' }]] })
  assert.equal(text, '今天阅读')
  session.stop()
  assert.equal(ended, false)
  const native = start({ ZhiwoNativeVoice: { start(options) { engine = options }, cancel() {} } })
  engine.onResult('原生')
  native.cancel()
  engine.onResult('迟到回调')
  assert.equal(text, '原生')
})

test('Capacitor 自动挂载，部分结果与最终结果只回调一次，服务缺失给出原因', () => {
  let callback
  const plugin = { start(options, receive) { callback = receive }, stop() { callback({ text: '完整' }) } }
  const host = { Capacitor: { Plugins: { ZhiwoVoice: plugin } } }
  const events = []
  const record = (...args) => events.push(args)
  const session = startVoice(record, record, host)
  callback({ text: '部分', partial: true })
  session.stop()
  callback({ text: '迟到' })
  startVoice(record, record, host)
  callback({ reason: '未安装系统语音服务' })
  assert.deepEqual(events, [['部分'], ['完整'], [false, undefined], [true, '未安装系统语音服务']])
})

test('三栏与远期分组逐日流转，默认推进回待排，留在今日或撤销恢复预约', () => {
  assert.deepEqual(filters, ['today', 'tomorrow', 'backlog'])
  const board = addTask(base, { title: '去体检', scheduledDate: '2027-01-15' }, tuesday, 'visit')
  for (const [day, bucket] of [[date, 'scheduled'], ['2027-01-14', 'tomorrow'], ['2027-01-15', 'today']]) {
    const view = boardView(board, day)
    assert.deepEqual([...filters, 'scheduled'].filter(key => workOrders(view, key).length), [bucket])
  }
  const next = incrementTask(board, 'visit', tuesday)
  const task = next.tasks[0]
  assert.deepEqual([task.bucket, task.scheduledDate, task.progressCount, task.progressLogs[0].date], ['backlog', null, 1, date])
  const kept = editTask(next, 'visit', { bucket: 'today' }, tuesday + 5)
  assert.equal(kept.tasks[0].scheduledDate, date)
  assert.equal(kept.tasks[0].progressCount, 1)
  const undone = undoToggle(next, board.tasks[0], task.updatedAt, tuesday, tuesday + 2999)
  assert.equal(undone.tasks[0].scheduledDate, '2027-01-15')
  assert.equal(mergeSnapshots(next, undone).tasks[0].progressCount, 0)
  assert.equal(shortLabel(task), '体检')
  assert.equal(shortLabel({ ...task, shortLabel: '常规检查' }), '常规检查')
  const closed = toggleTask(kept, 'visit', tuesday + 10)
  assert.equal(workOrders(boardView(closed, date), 'today').length, 0)
  assert.equal(calendarDays(boardView(closed, date), [date]).get(date)[0].completed, true)
  const restored = undoToggle(closed, kept.tasks[0], closed.tasks[0].updatedAt, tuesday + 10, tuesday + 11)
  const replay = statistics(boardView(mergeSnapshots(restored, closed), date), 'week', date)
  assert.deepEqual([replay.done, replay.pushes], [0, 1])
})

test('价值度增改停用、主线继承和归档、旧引用保留与配置差量', () => {
  let board = saveTier(base, '创作', '#8765ef', now, 'custom')
  board = addLine(board, '作品', 'custom', now, 'art')
  board = addTask(board, { title: '练习', mainlineId: 'art' }, now, 'draw')
  assert.equal(board.tasks[0].valueTierId, 'custom')
  const changed = saveTier(board, '创意', '#aa0099', now + 1, 'custom')
  const merged = mergeSnapshots(board, deltaSince(changed, board))
  assert.equal(boardView(merged).tasks[0].tier.title, '创意')
  assert.equal(boardView(merged).byId.get('art').tier.color, '#aa0099')
  board = disableTier(changed, 'custom', now + 2)
  assert.equal(boardView(mergeSnapshots(board, changed)).tasks[0].tier.id, 'custom')
  board = archiveLine(editLine(board, 'art', '作品集', 'growth'), 'art')
  assert.ok(boardView(board).byId.get('art').archivedAt)
  for (const id of ['growth', 'high', 'leisure']) board = disableTier(board, id)
  assert.throws(() => disableTier(board, 'daily'))
  assert.throws(() => saveTier(board, '测试', 'url(x)'))
  assert.ok(boardView(archiveLine(board, inboxId)).byId.get(inboxId).archivedAt)
})

test('Z01 零主线、无 inbox、并发新单保留原引用并就地改派，默认按方向、时间和编号选线', () => {
  const zero = deleteLine(blankBoard(), inboxId, now)
  assert.equal(boardView(importSnapshot(empty, exportSnapshot(zero))).lines.length, 0)
  assert.throws(() => addTask(zero, { title: '草稿' }), /主线/)
  assert.match(taskSheet(boardView(zero), null, { title: '草稿' }), /草稿.*新主线名称/s)
  const orphan = mergeSnapshots(zero, initial)
  assert.equal(boardView(orphan).unassigned[0].mainlineId, inboxId)
  assert.doesNotThrow(() => statistics(boardView(orphan), 'all'))
  let board = addDirection(orphan, '优先', '#123456', now, 'dir')
  board = addLine(board, '末尾', 'daily', now + 2, 'other')
  for (const id of ['second', 'first']) board = addLine(board, id, 'daily', now, id, 'dir')
  assert.equal(addTask(board, { title: '默认' }).tasks[0].mainlineId, 'first')
  assert.equal(addTask(archiveLine(board, 'first'), { title: '默认' }).tasks[0].mainlineId, 'second')
  assert.equal(boardView(moveTask(board, 'first', 'second')).unassigned.length, 0)
})

test('Z02 两种删除策略覆盖待办、暂停、完成，拒绝失效目标且不改原账', () => {
  let board = addLine(initial, '去处', 'high', now, 'target')
  board = addTask(board, { title: '已完成', mainlineId: inboxId }, now, 'done')
  board = toggleTask(board, 'done', now + 1)
  board = addTask(board, { title: '周期', mainlineId: inboxId, recurrence: { kind: 'daily' } }, now, 'cycle')
  board = archiveTask(incrementTask(board, 'cycle', now + 2), 'cycle', now + 3)
  board = archiveLine(board, inboxId, now + 4)
  const view = boardView(board)
  assert.match(removalSheet(view, view.byId.get(inboxId), false), /待办 1 .*已完成 1 .*暂停 1/)
  const before = exportSnapshot(board)
  for (const target of [inboxId, 'missing']) assert.throws(() => deleteLine(board, inboxId, now + 5, { target }))
  const moved = deleteLine(board, inboxId, now + 5, { target: 'target' })
  assert.deepEqual(moved.tasks, board.tasks.map(task => ({ ...task, mainlineId: 'target', updatedAt: iso(5) })))
  assert.equal(boardView(deleteLine(board, inboxId, now + 5, { cascade: true })).tasks.length, 0)
  assert.equal(exportSnapshot(board), before)
})

test('Z03 Z04 方向归档改名保留，显式移出不回队，整组删除包含已归档主线', () => {
  let board = addDirection(initial, '方向', '#334455', now, 'dir')
  board = editLine(board, inboxId, '日常', 'growth', now + 1, 'dir')
  board = archiveDirection(board, 'dir', now + 2)
  assert.match(lineSheet(boardView(board), boardView(board).byId.get(inboxId)), /原方向已归档/)
  board = editLine(board, inboxId, '只改名', 'growth', now + 3)
  board = editLine(board, inboxId, '只改名', 'high', now + 4)
  const moved = editLine(board, inboxId, '主动移出', 'daily', now + 5, null)
  assert.equal(boardView(archiveDirection(moved, 'dir')).groups[0].lines.length, 0)
  assert.equal(boardView(archiveDirection(board, 'dir')).groups[0].lines[0].id, inboxId)
  board = archiveLine(board, inboxId)
  assert.equal(deleteDirection(board, 'dir').mainlines[0].directionId, null)
  assert.deepEqual(deleteDirection(board, 'dir').tasks, board.tasks)
  const deleted = deleteDirection(board, 'dir', true)
  assert.ok(deleted.tasks[0].deletedAt && deleted.mainlines[0].deletedAt)
  assert.equal(boardView(mergeSnapshots(board, deleted)).tasks.length, 0)
})

test('Z05 Z11 跨月明日与月周日历一致，周期预览不提供提前推进或打卡', () => {
  let board = base
  const today = '2026-01-31', tomorrow = '2026-02-01'
  for (const recurrence of [{ kind: 'daily' }, { kind: 'weekly', weekdays: [7] },
    { kind: 'interval', everyDays: 2, anchorDate: '2026-01-30' }, null]) {
    board = addTask(board, { title: '预约', scheduledDate: recurrence ? '2026-01-30' : tomorrow, recurrence }, now)
  }
  const view = boardView(board, today)
  const tasks = workOrders(view, 'tomorrow')
  assert.equal(new Set(tasks.map(task => task.id)).size, 4)
  assert.deepEqual(tasks, calendarDays(view, [tomorrow]).get(tomorrow).map(row => row.task))
  for (const task of tasks.filter(row => row.recurrence)) {
    const html = taskRow(task, tomorrow, false, true)
    assert.match(html, /disabled.*明日预览/s)
    assert.doesNotMatch(html, /data-push/)
  }
  for (const mode of ['week', 'month']) assert.match(calendarPage(view, mode, tomorrow), /class="entry" data-edit=/)
})

test('Z06 Z07 分组使用独立编号和未归类组，编辑标题栏可聚焦且无输入框抢焦点', () => {
  const view = boardView(sampleBoard(now))
  assert.deepEqual(view.groups.map(group => group.id), ['craft', 'life', null])
  const task = view.tasks[0]
  for (const html of [lineSheet(view, view.byId.get(inboxId)), taskSheet(view, task.mainlineId, task, task), scheduleSheet(task, view)]) {
    assert.match(html, /id="sheet-title" tabindex="-1"/)
    assert.doesNotMatch(html, /autofocus/)
  }
})

test('Z08 同名须选择，停用不匹配，唯一活跃命中和无指定分别处理', () => {
  const active = { id: 'one', title: '资料清点', deletedAt: null }
  const other = { ...active, id: 'two' }, archived = { ...active, archivedAt: iso(1) }
  const parse = lines => parseVoice('资料清点 明天 复核清单', lines, date)
  assert.equal(parse([active, other]).lineId, null)
  assert.deepEqual(parse([active, other]).choices, ['one', 'two'])
  assert.equal(parse([archived, other]).lineId, 'two')
  assert.deepEqual(parse([archived]).archived, ['one'])
  assert.equal(parse([archived]).lineId, null)
  assert.equal(parse([]).lineId, null)
})

test('Z09 原 ID 撤销严格限时，保留日志，拒绝覆盖新版本', () => {
  const before = incrementTask(initial, 'first', now + 1)
  for (const [source, key, id, remove] of [[before, 'tasks', 'first', deleteTask], [base, 'mainlines', inboxId, deleteLine]]) {
    const removed = remove(source, id, now + 2)
    const undo = (board, delay) => undoDelete(board, key, id, iso(2), now + 2, now + 2 + delay)
    assert.throws(() => undo(removed, 3000))
    assert.throws(() => undo(remove(source, id, now + 3), 10))
    const result = mergeSnapshots(removed, undo(removed, 0))
    assert.deepEqual(result[key][0], { ...source[key][0], updatedAt: iso(3) })
  }
})

test('Z10 Z13 停用不改历史，恢复保留原色，合并重分配，趋势按年分段', () => {
  let board = saveTier(base, '重点', '#123abc', now, 'mark')
  board = editLine(board, inboxId, '随手', 'mark', now + 1)
  board = toggleTask(addTask(board, { title: '练习' }, now + 2, 'practice'), 'practice', now + 3)
  const disabled = disableTier(board, 'mark', now + 4)
  const view = boardView(disabled, '2027-01-01')
  assert.ok(!view.tiers.some(row => row.id === 'mark'))
  assert.equal(statistics(view, 'all').tiers.find(row => row.id === 'mark').share, 1)
  assert.match(statsPage(view, 'all'), /26\/01.*27\/01.*data-point=/s)
  assert.equal(boardView(restoreTier(disabled, 'mark')).tasks[0].tier.color, '#123abc')
  const merged = mergeTier(disabled, 'mark', 'growth')
  assert.equal(merged.tasks[0].valueTierId, 'growth')
  assert.equal(merged.mainlines[0].valueTierId, 'growth')
  assert.deepEqual(merged.tasks[0].completions, board.tasks[0].completions)
})

test('口语跨年、下个月、同日与价值关键词', () => {
  for (const [phrase, expected, tier] of [
    ['1月15号去体检', '2027-01-15', undefined], ['日常下个月5号交报告', '2027-01-05', 'daily'],
    ['高价值一月十五日去体检', '2027-01-15', 'high'], ['成长12月15日读书', date, 'growth'],
    ['休闲12月14日散步', '2027-12-14', 'leisure']
  ]) {
    const parsed = parseVoice(phrase, [], date)
    assert.equal(parsed.scheduledDate, expected)
    assert.equal(parsed.valueTierId, tier)
    if (phrase.endsWith('体检')) assert.equal(parsed.title, '去体检')
  }
})

test('v1 完成与 v2 预约、计数和打卡迁移可重复导入', () => {
  const legacy = { id: 'old', title: '旧单', mainlineId: inboxId, bucket: 'today', done: true,
    doneAt: iso(1), createdAt: iso(0), updatedAt: iso(2), deletedAt: null }
  const log = { id: 'entry', date: localDate(now), updatedAt: iso(1), deletedAt: null }
  const second = { ...legacy, id: 'v2', done: false, doneAt: null, bucket: 'afterTomorrow', dueDate: '2026-01-03',
    recurrence: { kind: 'daily' }, counterLogs: [log], counter: { mode: 'open', logs: [log], count: 1 }, occurrenceDone: [log] }
  const data = JSON.stringify({ mainlines: [], tasks: [legacy, second] })
  const merged = importSnapshot(base, data)
  assert.deepEqual(importSnapshot(merged, data), merged)
  assert.equal(merged.tasks[0].completions.length, 1)
  assert.equal(merged.tasks[1].scheduledDate, second.dueDate)
  assert.deepEqual(merged.tasks[1].progressLogs, [log])
  assert.deepEqual(merged.tasks[1].completions, [log])
})

test('周月全部双轨统计与日历共享周期打卡、推进和按价值过滤的曲线', () => {
  const interval = { kind: 'interval', everyDays: 3, anchorDate: date }
  let board = addTask(routine, { title: '间隔', recurrence: interval, valueTierId: 'high' }, tuesday, 'interval')
  board = toggleTask(incrementTask(board, 'weekly', tuesday), 'weekly', tuesday + 1)
  board = toggleTask(board, 'interval', tuesday + 2)
  board = incrementTask(board, 'interval', tuesday + 6 * 86400000)
  board = toggleTask(board, 'interval', tuesday + 18 * 86400000)
  const view = boardView(board, date)
  const days = calendarDays(view, [date, shift(date, 3), shift(date, 1)])
  assert.equal(days.get(date).filter(entry => entry.completed).length, 2)
  assert.equal(days.get(date).find(entry => entry.task.id === 'weekly').pushes, 1)
  assert.equal(days.get(shift(date, 3))[0].task.id, 'interval')
  assert.equal(days.get(shift(date, 1)).length, 0)
  for (const [range, done, pushes] of [['week', 2, 1], ['month', 2, 2], ['all', 3, 2]]) {
    const report = statistics(view, range, date)
    assert.deepEqual([report.done, report.pushes], [done, pushes])
    for (const key of ['done', 'pushes']) assert.equal(report.trend.reduce((sum, row) => sum + row[key], 0), report[key])
  }
  const weekly = statistics(view, 'week', date, 'high')
  assert.equal(weekly.high, 1 / 3)
  assert.deepEqual(weekly.trend[1], { date, done: 1, pushes: 0 })
  assert.equal(weekly.lines[0].pushes, 1)
})

test('今天仅折叠未完成的非周期逾期工单，按原日排序，收起与空状态不展示操作', () => {
  const today = localDate(now)
  const yesterday = shift(today, -1)
  let board = initial
  for (const id of ['late', 'fixed', 'closed', 'removed', 'repeat', 'paused']) {
    board = addTask(board, {
      title: `<${id}>`, scheduledDate: id === 'fixed' ? shift(today, -2) : yesterday,
      recurrence: ['repeat', 'paused'].includes(id) ? { kind: 'daily' } : null
    }, now, id)
  }
  board = archiveTask(deleteTask(toggleTask(board, 'closed', now), 'removed', now), 'paused', now)
  board = addTask(board, { title: '待排', bucket: 'backlog' }, now, 'waiting')
  const view = boardView(board, today, new Set(['fixed']))
  assert.deepEqual(view.overdue.map(row => row.id), ['fixed', 'late'])
  assert.deepEqual(workOrders(view, 'today').map(row => row.id).sort(), ['first', 'repeat'])
  assert.deepEqual(workOrders(view, 'backlog').map(row => row.id), ['waiting'])
  assert.equal(overdueBar([]), '')
  const closed = overdueBar(view.overdue)
  assert.match(closed, /aria-expanded="false".*逾期未处理 \(2\)/)
  assert.doesNotMatch(closed, /<article>|记回原日/)
  const expanded = overdueBar(view.overdue, true)
  assert.match(expanded, /aria-expanded="true".*固定日期.*&lt;fixed&gt;.*已按时完成·记回原日.*改期.*取消.*弹性工单.*顺延到今天.*退回待排.*放弃/s)
  assert.equal(overdueBar(view.overdue, false), closed)
})

test('弹性工单可顺延、退回待排或放弃，固定事件取消同样可在三秒内恢复', () => {
  const today = localDate(now)
  const board = addTask(base, { title: '逾期', scheduledDate: shift(today, -1) }, now, 'late')
  for (const [bucket, day] of [['today', today], ['backlog', null]]) {
    const next = editTask(board, 'late', { bucket }, now)
    assert.deepEqual([next.tasks[0].scheduledDate, next.tasks[0].bucket], [day, bucket])
    assert.equal(boardView(next, today).overdue.length, 0)
  }
  const removed = deleteTask(board, 'late', now)
  const version = removed.tasks[0].updatedAt
  const restored = undoDelete(removed, 'tasks', 'late', version, now, now + 2999)
  for (const ids of [new Set(), new Set(['late'])]) {
    assert.equal(boardView(removed, today, ids).overdue.length, 0)
    assert.equal(boardView(restored, today, ids).overdue[0].fixed, ids.has('late'))
  }
  assert.throws(() => undoDelete(removed, 'tasks', 'late', version, now, now + 3000))
})

test('固定日期必须有排期，编辑和快捷改期保留类型，推进不会退回待排', () => {
  const today = localDate(now)
  const ids = new Set(['first'])
  const view = boardView(initial, today, ids)
  const row = view.tasks[0]
  assert.match(taskSheet(view, inboxId), /name="type" value="flexible" checked/)
  assert.match(taskSheet(view, inboxId, row, row), /name="type" value="fixed" checked/)
  assert.match(taskRow(row, today), /固定日期/)
  assert.doesNotMatch(scheduleSheet(row, view), /data-when=""/)
  assert.throws(() => addTask(base, { title: '无日期', fixed: true, bucket: 'backlog' }, now), /具体日期/)
  assert.throws(() => editTask(initial, 'first', { fixed: true, scheduledDate: null }, now), /具体日期/)
  const pushed = incrementTask(initial, 'first', now, 'log', true)
  assert.equal(pushed.tasks[0].scheduledDate, today)
  const tomorrow = shift(today, 1)
  const moved = editTask(pushed, 'first', { fixed: true, scheduledDate: tomorrow }, now)
  assert.equal(workOrders(boardView(moved, today, ids), 'tomorrow')[0].fixed, true)
  assert.equal(Object.hasOwn(validateSnapshot(moved).tasks[0], 'fixed'), false)
})

test('固定事件跨日补记归原日，doneAt 不早于建单，本机校验、合并、撤销与取消完成均正确', () => {
  const today = localDate(now)
  const original = shift(`${today.slice(0, 7)}-01`, -1)
  const board = addTask(base, { title: '历史事件', scheduledDate: original, fixed: true }, now, 'event')
  const ids = new Set(['event'])
  const view = boardView(board, today, ids)
  assert.equal(workOrders(view, 'today').length, 0)
  assert.equal(workOrders(boardView(board, original, ids), 'today')[0].fixed, true)
  const next = toggleTask(board, 'event', now + 1, true)
  const merged = validateSnapshot(mergeSnapshots(board, next))
  const [task] = merged.tasks
  assert.equal(task.doneAt, iso(1))
  assert.deepEqual(task.completions, [{ id: task.completions[0].id, date: original, updatedAt: iso(1), deletedAt: null }])
  const result = boardView(merged, today, ids)
  const days = calendarDays(result, [original, today])
  assert.equal(days.get(original)[0].completed, true)
  assert.equal(days.get(today).length, 0)
  assert.equal(statistics(result, 'month', original).done, 1)
  assert.equal(statistics(result, 'month', today).done, 0)
  for (const reverted of [undoToggle(merged, view.overdue[0], task.updatedAt, now, now + 2, task), toggleTask(merged, 'event', now + 2)]) {
    const undone = mergeSnapshots(reverted, merged)
    assert.equal(boardView(undone, today, ids).overdue.length, 1)
    assert.ok(undone.tasks[0].completions[0].deletedAt)
    assert.equal(statistics(boardView(undone, today), 'all', today).done, 0)
  }
})

test('补记后取消、撤销再取消，原日统计不残留完成记录', () => {
  const today = localDate(now)
  const original = shift(today, -2)
  const ids = new Set(['event'])
  const board = addTask(base, { title: '原日事件', scheduledDate: original, fixed: true }, now, 'event')
  const done = toggleTask(board, 'event', now + 1, true)
  const cleared = toggleTask(done, 'event', now + 2, true)
  const restored = undoToggle(cleared, done.tasks[0], iso(2), now + 2, now + 3, cleared.tasks[0])
  const saved = importBackup(empty, exportBackup(restored, ids, blankNotes()))
  assert.equal(saved.board.tasks[0].doneAt, iso(1))
  assert.ok(calendarDays(boardView(saved.board, today, ids), [original]).get(original)[0].completed)
  const reopened = toggleTask(saved.board, 'event', now + 4, true)
  const view = boardView(mergeSnapshots(reopened, saved.board), today, saved.fixedIds)
  assert.equal(view.overdue[0].fixed, true)
  assert.equal(statistics(view, 'all', today).done, 0)
})

test('速记发送、多选按时间合并，保留原气泡并标记，正文和标题安全转义', () => {
  assert.throws(() => sendMessage(blankNotes(), '  '))
  let notes = sendMessage(blankNotes(), ' 第二条 ', now + 2, 'later')
  notes = sendMessage(notes, '<第一条>', now, 'earlier')
  notes = sendMessage(notes, '未选择', now + 1, 'other')
  const ids = new Set(['later', 'earlier'])
  assert.equal(selectedText(notes, ids), '<第一条>\n第二条')
  const next = convertMessages(notes, ids, now + 3)
  const [memo] = latestMemos(next)
  assert.equal(memo.title, '')
  assert.equal(memo.text, selectedText(notes, ids))
  assert.equal(next.messages.length, 3)
  assert.deepEqual(messagesInOrder(next).map(row => [row.text, row.converted]), [['<第一条>', true], ['未选择', false], ['第二条', true]])
  assert.match(bubble(next.messages[1], ids), /aria-pressed="true".*已转便签.*&lt;第一条&gt;/s)
  assert.doesNotMatch(memoCard({ ...memo, title: '<script>' }), /<script>|<第一条>/)
  assert.throws(() => convertMessages(notes, new Set()))
})

test('便签可无标题创建、编辑后置顶，批量删速记与删便签均可限时撤销且保留后续新内容', () => {
  let notes = sendMessage(sendMessage(blankNotes(), '一', now, 'one'), '二', now + 1, 'two')
  notes = saveMemo(notes, '', '正文', null, now)
  const first = notes.memos[0]
  notes = saveMemo(notes, '标题', '另一条', null, now + 1)
  assert.equal(latestMemos(notes)[0].title, '标题')
  notes = saveMemo(notes, '新标题', '修改正文', first, now + 2)
  assert.equal(latestMemos(notes)[0].text, '修改正文')
  const card = memoCard(latestMemos(notes)[0])
  assert.match(card, /data-open-memo=.*<time .*data-copy-memo=.*一键复制.*新标题.*修改正文/s)
  assert.doesNotMatch(card, /data-edit-memo|编辑/)
  assert.throws(() => saveMemo(notes, '', '旧版本', first))
  assert.throws(() => saveMemo(notes, '', '  '))
  for (const [key, ids, visible] of [['messages', ['one', 'two'], messagesInOrder], ['memos', [first.id], latestMemos]]) {
    const { next, undo } = deleteNotes(notes, key, new Set(ids), now + 3)
    assert.equal(visible(next).length, 2 - ids.length)
    const restored = undo(sendMessage(next, '新增', now + 4, 'third'), now + 3002)
    assert.equal(messagesInOrder(restored).length, 3)
    assert.equal(latestMemos(restored).length, 2)
    assert.throws(() => undo(next, now + 3003), /超时/)
  }
})

test('便签可只填标题，续写沿用同一条记录，字数忽略空白且不拆分非 BMP 字符', () => {
  const notes = saveMemo(blankNotes(), '  灵感  ', '', null, now)
  const restored = importBackup(empty, exportBackup(initial, new Set(), notes)).notes
  assert.deepEqual(restored, notes)
  const draft = saveMemo(restored, '', '第一行\n  第二行🌱', restored.memos[0], now + 1)
  assert.equal(draft.memos.length, 1)
  assert.equal(draft.memos[0].id, notes.memos[0].id)
  assert.match(memoInfo(iso(1), draft.memos[0].text), / · 7 字$/)
  assert.throws(() => saveMemo(notes, '  ', '\n', notes.memos[0]))
  assert.throws(() => sendMessage(blankNotes(), ' '))
})

function notesHost() {
  const nodes = new Map()
  function querySelector(key) {
    if (!nodes.has(key)) nodes.set(key, { querySelector, querySelectorAll: () => [], focus() {}, setSelectionRange() {} })
    return nodes.get(key)
  }
  querySelector('#memo-editor').hidden = true
  return Object.assign(new EventTarget(), { querySelector, defaultView: new EventTarget() })
}

test('便签柜卡片直接删除指定便签，不打开正文，3 秒内可撤销', context => {
  context.mock.timers.enable({ apis: ['Date'], now })
  const host = notesHost()
  let notes = saveMemo(blankNotes(), '标题', '待删除', null, now - 2)
  const target = notes.memos[0]
  notes = saveMemo(notes, '', '保留', null, now - 1)
  let undo
  const page = createNotesPage({
    host, read: () => notes, write(next) { notes = next },
    notify(message, action) {
      assert.equal(message, '已删除便签')
      undo = action
    }
  })
  page.click({ notesTab: 'memos' })
  const list = host.querySelector('#note-list')
  const buttons = [...list.innerHTML.matchAll(/data-delete-memo="([^"]+)">.*?删除<\/button>/gs)]
  assert.deepEqual(buttons.map(match => match[1]), latestMemos(notes).map(row => row.id))
  page.click({ deleteMemo: buttons[1][1] })
  assert.ok(host.querySelector('#memo-editor').hidden)
  assert.doesNotMatch(list.innerHTML, /待删除/)
  assert.deepEqual(latestMemos(notes).map(row => row.text), ['保留'])
  context.mock.timers.tick(2999)
  undo()
  assert.equal(latestMemos(notes)[0].id, target.id)
  assert.match(list.innerHTML, /标题.*待删除/s)
  page.click({ deleteMemo: target.id })
  context.mock.timers.tick(3000)
  assert.throws(undo, /超时/)
})

test('全屏便签跳过空白及组词，连续输入合并保存，返回和删除前保存最后一笔', context => {
  context.mock.timers.enable({ apis: ['Date', 'setTimeout'], now })
  const host = notesHost()
  const { querySelector } = host
  const editor = querySelector('#memo-editor')
  const body = querySelector('#memo-body')
  let notes = blankNotes()
  let undo
  let writes = 0
  const page = createNotesPage({
    host, read: () => notes, attempt: action => action(),
    write(next) { notes = next; writes++ },
    notify(message, action) { undo = action }
  })
  page.click({ notesTab: 'memos' })
  page.click({ newMemo: '' })
  page.click({ memoBack: '' })
  assert.equal(writes, 0)
  page.click({ newMemo: '' })
  body.value = '初稿'
  editor.oninput({ isComposing: true })
  context.mock.timers.tick(500)
  editor.oncompositionend({})
  context.mock.timers.tick(399)
  querySelector('#memo-title').value = '标题'
  editor.oninput({})
  context.mock.timers.tick(399)
  assert.equal(writes, 0)
  context.mock.timers.tick(1)
  assert.equal(writes, 1)
  assert.equal(notes.memos[0].title, '标题')
  body.value = '返回前修改'
  editor.oninput({})
  page.click({ memoBack: '' })
  context.mock.timers.tick(500)
  assert.equal(writes, 2)
  page.click({ openMemo: notes.memos[0].id })
  assert.equal(body.value, '返回前修改')
  body.value = '切到后台'
  editor.oninput({})
  host.defaultView.dispatchEvent(new Event('pagehide'))
  assert.equal(notes.memos[0].text, '切到后台')
  body.value = '删除前修改'
  editor.oninput({})
  page.click({ deleteMemo: '' })
  assert.ok(editor.hidden)
  context.mock.timers.tick(2999)
  assert.equal(latestMemos(notes).length, 0)
  undo()
  assert.deepEqual(latestMemos(notes).map(row => row.text), ['删除前修改'])
})

test('复制优先系统剪贴板，拒绝或缺失时降级并清理临时文本框，失败不误报', async () => {
  const calls = []
  const host = {
    body: { append(field) { calls.push(field.value) } },
    createElement: () => ({ style: {}, select() { calls.push('select') }, remove() { calls.push('remove') } }),
    execCommand(command) { calls.push(command); return true }
  }
  assert.equal(await copyText('正文', { writeText: async text => calls.push(text) }, host), true)
  assert.deepEqual(calls, ['正文'])
  assert.equal(await copyText('一\n二', { writeText: async () => { throw new Error() } }, host), true)
  assert.deepEqual(calls.slice(1), ['一\n二', 'select', 'copy', 'remove'])
  host.execCommand = () => false
  assert.equal(await copyText('正文', null, host), false)
  assert.equal(calls.at(-1), 'remove')
})

test('本机备份往返可增量合并，旧包不清空本地标记和便签', () => {
  const ids = new Set(['first'])
  const notes = convertMessages(sendMessage(blankNotes(), '本地速记', now, 'one'), new Set(['one']), now + 1)
  const text = exportBackup(initial, ids, notes)
  const restored = importBackup(empty, text)
  assert.deepEqual(restored.fixedIds, ids)
  assert.deepEqual(restored.notes, notes)
  assert.deepEqual(importBackup(restored.board, text, ids, notes), restored)
  const old = exportSnapshot(initial)
  assert.deepEqual(importBackup(empty, old).notes, blankNotes())
  assert.deepEqual(importBackup(restored.board, old, ids, notes), restored)
  assert.throws(() => importBackup(empty, text.replace('"converted": true', '"converted": 1')))
  assert.throws(() => readFixedIds({ fixedIds: ['<bad>'] }))
  assert.throws(() => validateSnapshot(JSON.parse(text)))
  const changed = editTask(initial, 'first', { title: '导入后的工单' }, now + 2)
  const updated = importBackup(restored.board, exportSnapshot(changed), restored.fixedIds, restored.notes)
  assert.equal(boardView(updated.board, localDate(now), updated.fixedIds).tasks[0].fixed, true)
  assert.equal(updated.board.tasks[0].title, '导入后的工单')
  assert.deepEqual(updated.notes, notes)
})

test('旧备份不会复活已删除的便签，写入空间不足时回滚多键存储', () => {
  const notes = saveMemo(blankNotes(), '', '样例正文', null, now)
  const { next } = deleteNotes(notes, 'memos', new Set([notes.memos[0].id]), now + 1)
  const restored = importBackup(initial, exportBackup(initial, new Set(), notes), new Set(), next)
  assert.equal(latestMemos(restored.notes).length, 0)
  const values = new Map([['meta', '原值']])
  const storage = {
    getItem: key => values.get(key) ?? null,
    removeItem: key => values.delete(key),
    setItem(key, value) {
      if (key === 'board') throw new Error('空间不足')
      values.set(key, value)
    }
  }
  assert.throws(() => writeLocal(storage, [['meta', '新值'], ['notes', '新值'], ['board', '新值']]))
  assert.deepEqual([...values], [['meta', '原值']])
})

const patterns = {
  email: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/i,
  phone: /(?<!\d)(?:\+?86[- ]?)?1[3-9]\d(?:[- ]?\d{4}){2}(?!\d)/,
  identity: /(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:[0-2]\d|3[01])\d{3}[\dxX](?!\d)/,
  account: /(?<!\d)[1-9]\d{15,18}(?!\d)/,
  home: /(?:[a-z]:[\\/]+users[\\/]+|\/(?:home|Users)\/)[\w.-]+/i,
  privateKey: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:sk-|ghp_)[a-zA-Z0-9_-]{20,}/,
  personalFields: /(?:真实姓名|身份证号|家庭住址|收件地址|紧急联系人|手机号)\s*["']?\s*[:：=]\s*["']?\S+/
}

test('默认与原生空库启动为纯净空白账本，仅非原生 ?demo=1 载入合成样例', () => {
  const native = initialBoard({ native: true, demo: true, now })
  assert.equal(native.tasks.length, 0)
  assert.equal(native.directions.length, 0)
  assert.equal(native.mainlines.length, 1)
  assert.equal(native.mainlines[0].id, inboxId)
  assert.deepEqual(native.valueTiers.map(row => row.id), ['high', 'growth', 'daily', 'leisure'])
  assert.deepEqual(initialBoard({ native: false, demo: false, now }), native)
  assert.deepEqual(blankBoard(), native)
  assert.ok(!JSON.stringify(native).match(/sample-|craft|health|studio|deletedAt":"(?!null)/))
  assert.equal(demoAllowed(false, '?demo=1'), true)
  assert.equal(demoAllowed(true, '?demo=1'), false)
  assert.equal(demoAllowed(false, '?demo=0'), false)
  assert.equal(demoAllowed(false, ''), false)
  for (const [nativeMode, search] of [[false, ''], [true, ''], [true, '?demo=1']]) {
    const state = initialState({ native: nativeMode, demo: demoAllowed(nativeMode, search), now })
    assert.deepEqual(state, { board: blankBoard(), fixedIds: new Set(), notes: blankNotes() })
  }
  const preview = initialBoard({ native: false, demo: true, now })
  assert.equal(preview.tasks.length, 15)
  assert.deepEqual(preview.directions.map(row => row.id), ['craft', 'life'])
  assert.deepEqual(preview.valueTiers.map(row => row.id), ['high', 'growth', 'daily', 'leisure'])
  const saved = JSON.stringify(preview)
  const restored = initialBoard({ stored: saved, native: true, demo: true, now })
  assert.deepEqual(restored.tasks.map(row => row.id).sort(), preview.tasks.map(row => row.id).sort())
  assert.deepEqual(restored.directions.map(row => row.id).sort(), preview.directions.map(row => row.id).sort())
  assert.equal(JSON.stringify(restored).includes('sample-'), true)
})

test('网页演示首屏有两条不同类型的逾期和今日固定事件，三条速记中两条已转便签，样例不含个人信息', () => {
  const { board, fixedIds, notes } = initialState({ native: false, demo: true, now })
  const today = localDate(now)
  const view = boardView(board, today, fixedIds)
  assert.deepEqual(view.overdue.map(row => [row.scheduledDate, row.fixed]), [[shift(today, -2), false], [shift(today, -1), true]])
  assert.match(overdueBar(view.overdue), /aria-expanded="false".*逾期未处理 \(2\)/)
  const [first] = workOrders(view, 'today')
  assert.equal(first.scheduledDate, today)
  assert.deepEqual(fixedIds, new Set([first.id, view.overdue[1].id]))
  assert.match(taskRow(first, today), /固定日期/)
  assert.deepEqual(messagesInOrder(notes).map(row => row.converted), [true, true, false])
  assert.deepEqual(latestMemos(notes).map(row => row.text), messagesInOrder(notes).slice(0, 2).reverse().map(row => row.text))
  const json = exportBackup(board, fixedIds, notes)
  for (const [type, pattern] of Object.entries(patterns)) assert.ok(!pattern.test(json), type)
})

test('网页演示重载不重置已有标记、不复活删除内容，部分存档也不补种样例', () => {
  const options = { native: false, demo: true, now }
  const { board, notes } = initialState(options)
  const { next } = deleteNotes(notes, 'memos', new Set([notes.memos[0].id]), now + 1)
  const savedNotes = JSON.stringify(next)
  const stored = JSON.stringify(board)
  const restored = initialState({ ...options, stored, meta: '{"fixedIds":[]}', savedNotes, now: now + 86400000 })
  assert.deepEqual(restored.fixedIds, new Set())
  assert.deepEqual(restored.notes, next)
  assert.equal(latestMemos(restored.notes).length, 1)
  assert.deepEqual(initialState({ ...options, stored }).notes, blankNotes())
  assert.deepEqual(initialState({ ...options, savedNotes }), { board: blankBoard(), notes: next, fixedIds: new Set() })
  assert.throws(() => initialState({ ...options, savedNotes: '损坏' }))
})

test('离线版仅申请录音权限，页面禁止连接，缓存清单覆盖全部本地前端模块', async () => {
  const root = new URL('../', import.meta.url)
  const read = path => readFile(new URL(path, root), 'utf8')
  const manifest = await read('android/app/src/main/AndroidManifest.xml')
  const permissions = [...manifest.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)]
  assert.deepEqual(permissions.map(match => match[1]), ['android.permission.RECORD_AUDIO'])
  assert.match(manifest, /android:usesCleartextTraffic="false"/)
  const html = await read('index.html')
  assert.match(html, /Content-Security-Policy[^>]*connect-src 'none'/)
  assert.deepEqual([...html.matchAll(/data-page="(\w+)"/g)].map(match => match[1]), ['today', 'lines', 'calendar', 'stats', 'notes'])
  const files = await readdir(new URL('src/', root), { recursive: true, withFileTypes: true })
  const assets = ['./index.html']
  for (const entry of files.filter(entry => entry.isFile())) {
    const path = './' + relative(fileURLToPath(root), join(entry.parentPath, entry.name)).replaceAll('\\', '/')
    assets.push(path)
    assert.doesNotMatch(await read(path), /(?:https?|wss?):\/\/|\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon)\s*\(/i, path)
  }
  const worker = await read('sw.js')
  assert.doesNotMatch(html + worker, /(?:https?|wss?):\/\//i)
  assert.deepEqual([...worker.matchAll(/'(\.\/[^']+)'/g)].map(match => match[1]).sort(), assets.sort())
  assert.ok(worker.includes(JSON.parse(await read('package.json')).version))
})

test('全仓 0 PII 扫描，含未跟踪文件、路径及 PNG 元数据检查', async context => {
  const root = fileURLToPath(new URL('../', import.meta.url))
  let scanned = 0
  async function scan(folder) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const file = join(folder, entry.name)
      const name = relative(root, file)
      assert.ok(!entry.isSymbolicLink(), name)
      if (entry.isDirectory()) {
        if (['.git', '.lab', 'node_modules', 'www', 'android/.gradle', 'android/build', 'android/app/build',
          'android/capacitor-cordova-android-plugins', 'android/app/src/main/assets'].includes(name.replaceAll('\\', '/'))) continue
        await scan(file)
        continue
      }
      const contents = await readFile(file)
      let text = name + '\n'
      if (/\.png$/i.test(name)) {
        assert.equal(contents.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
        if (name.includes('stage1-v3-screens') || name.includes('stage2-mumu-screens')) {
          const native = name.includes('stage2-mumu-screens')
          assert.equal(contents.readUInt32BE(16), native ? 1080 : 375)
          assert.equal(contents.readUInt32BE(20), native ? 1920 : 812)
        }
        assert.equal(contents.toString('ascii', 12, 16), 'IHDR')
        assert.equal(contents.toString('ascii', -8 + contents.length, -4 + contents.length), 'IEND')
        let offset = 8
        while (offset < contents.length) {
          const kind = contents.toString('ascii', offset + 4, offset + 8)
          const size = contents.readUInt32BE(offset)
          const lengths = { IHDR: 13, IEND: 0, sRGB: 1, gAMA: 4, pHYs: 9, cHRM: 32 }
          if (kind === 'sBIT' && name.includes('stage2-mumu-screens')) {
            lengths.sBIT = 4
            assert.equal(contents.readUInt32BE(offset + 8), 0x08080808)
          }
          assert.ok(kind === 'IDAT' || Object.hasOwn(lengths, kind), `${name} ${kind}`)
          if (kind !== 'IDAT') assert.equal(size, lengths[kind])
          offset += size + 12
        }
        assert.equal(offset, contents.length)
      } else {
        assert.ok(!contents.includes(0), `非文本文件 ${name}`)
        text += new TextDecoder('utf-8', { fatal: true }).decode(contents)
      }
      for (const [type, pattern] of Object.entries(patterns)) assert.ok(!pattern.test(text), `${name} ${type}`)
      scanned++
    }
  }
  await scan(root)
  context.diagnostic(`工作树 ${scanned} 个文件，PII 规则命中 0`)
})
