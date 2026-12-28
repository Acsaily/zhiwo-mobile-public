import { addLine, addTask, editTask, inboxId, incrementTask, toggleTask } from './board.js'
import { localDate, matches, shift } from './calendar.js'
import { blankNotes, convertMessages, saveMemo, sendMessage } from './notes.js'
import { deltaSince, mergeSnapshots } from './snapshot.js'

export function sampleBoard(now = Date.now()) {
  const ago = minutes => now - minutes * 60000
  const today = localDate(now)
  const time = new Date(ago(41000)).toISOString()
  const directions = [
    { id: 'craft', title: '创作与成长', color: '#49c7f8' },
    { id: 'life', title: '健康生活', color: '#54d9ae' }
  ].map((row, order) => ({ ...row, order, archivedAt: null, vaultRef: null, createdAt: time, updatedAt: time, deletedAt: null }))
  let board = { tasks: [], mainlines: [], directions }
  for (const [id, title, tier, direction] of [
    [inboxId, '临时杂项', 'daily'], ['health', '活力计划', 'leisure', 'life'],
    ['learn', '持续学习', 'growth', 'craft'], ['studio', '产品设计', 'high', 'craft']
  ]) {
    board = addLine(board, title, tier, ago(40000 - board.mainlines.length), id, direction)
  }
  const entries = [
    ['修订组件命名规则', 'studio', 'backlog', null, { shortLabel: '组件命名' }],
    ['整理读书笔记', 'learn', 'tomorrow'],
    ['完成一组拉伸', 'health', 'today', 0],
    ['收集界面设计参考', 'studio', 'today', 0],
    ['睡前拉伸', 'health', 'today', null, { slot: '晚上', recurrence: { kind: 'daily' }, valueTierId: 'daily', shortLabel: '拉伸' }],
    ['精读设计案例', 'learn', 'today', null, { counter: { mode: 'target', target: 5 }, shortLabel: '读案例' }],
    ['完善首页交互细节', 'studio', 'today', null, { slot: '下午', shortLabel: '交互稿' }],
    ['测试小屏布局', 'studio', 'tomorrow'],
    ['清理临时文件', inboxId, 'backlog'],
    ['复盘设计方案', 'studio', 'today', null, { recurrence: { kind: 'weekly', weekdays: [2, 4, 6] }, shortLabel: '复盘' }],
    ['骑行路线规划', 'health', 'today', null, { slot: '上午' }],
    ['参加设计工作坊', 'learn', 'scheduled', null, { scheduledDate: shift(today, 8), shortLabel: '工作坊' }]
  ]
  entries.forEach(([title, mainlineId, bucket, done, modules], index) => {
    const id = `sample-${index}`
    const date = modules?.recurrence ? shift(today, -12) : bucket === 'backlog' ? null : shift(today, Number(bucket === 'tomorrow'))
    board = addTask(board, { title, mainlineId, scheduledDate: date, ...modules }, ago(30000 - index * 14), id)
    if (done != null) board = toggleTask(board, id, now - 10)
    if (index === 5 || index === 6) {
      const count = index === 5 ? 2 : 3
      for (let step = 0; step < count; step++) board = incrementTask(board, id, now - 8 + step, `${id}-${step}`)
      board = editTask(board, id, { scheduledDate: today }, now - 4)
    }
    if (modules?.recurrence) {
      for (let days = 12; days >= 1; days--) {
        const day = shift(today, -days)
        if (!matches(modules.recurrence, day)) continue
        const time = new Date(`${day}T12:00:00`).getTime()
        for (let step = 0; step < days % 4; step++) board = incrementTask(board, id, time + step)
        board = toggleTask(board, id, time + 4)
      }
    }
  })
  return board
}

export function sampleDemo(now = Date.now()) {
  const today = localDate(now)
  const ago = minutes => now - minutes * 60000
  let board = sampleBoard(now)
  const fixedIds = new Set()
  for (const [id, title, mainlineId, days, fixed] of [
    ['sample-outline', '整理读书分享提纲', 'learn', -2, false],
    ['sample-review', '参加原型评审', 'studio', -1, true],
    ['sample-class', '参加陶艺体验课', 'learn', 0, true]
  ]) {
    board = addTask(board, { title, mainlineId, scheduledDate: shift(today, days), fixed }, ago(3600), id)
    if (fixed) fixedIds.add(id)
  }
  let notes = blankNotes()
  for (const [id, title, text, minutes] of [
    ['sample-ride', '周末骑行清单', '出发前检查胎压和车灯，带上水壶、雨衣和补胎工具。', 95],
    ['sample-glaze', '陶艺课灵感', '试做一只浅口杯，外壁留出指痕，内侧刷一层海蓝釉。', 45]
  ]) {
    notes = sendMessage(notes, text, ago(minutes), id)
    notes = convertMessages(notes, new Set([id]), ago(minutes - 1))
    notes = saveMemo(notes, title, text, notes.memos[0], ago(minutes - 2))
  }
  notes = sendMessage(notes, '下次读书分享，从一个最喜欢的片段讲起。', ago(5), 'sample-reading')
  return { board, fixedIds, notes }
}

export function simulateMerge() {
  const now = new Date(2026, 0, 1, 12).getTime()
  const base = sampleBoard(now)
  let phone = base
  let desktop = base
  for (let index = 1; index <= 3; index++) {
    phone = addTask(phone, { title: `随记 ${index}` }, now + index, `phone-${index}`)
  }
  for (const task of base.tasks.slice(1, 3)) {
    desktop = editTask(desktop, task.id, { ...task, title: `复核 · ${task.title}` }, now + 6)
  }
  phone = toggleTask(phone, 'sample-6', now + 7)
  phone = incrementTask(phone, 'phone-1', now + 9, 'phone-push')
  desktop = toggleTask(desktop, 'sample-5', now + 8)
  const time = new Date(now + 10).toISOString()
  const direction = { id: 'explore', title: '探索', color: '#49c7f8', order: 2, archivedAt: null,
    createdAt: time, updatedAt: time, deletedAt: null, vaultRef: null }
  desktop = addLine({ ...desktop, directions: [...desktop.directions, direction] },
    '调研', 'growth', now + 11, 'research', direction.id)
  const up = deltaSince(phone, desktop)
  const down = deltaSince(desktop, phone)
  const count = delta => Object.values(delta).flat().length
  const left = mergeSnapshots(phone, down)
  const right = mergeSnapshots(desktop, up)
  const localChanges = deltaSince(phone, base).tasks
  const remoteChanges = deltaSince(desktop, base).tasks
  const conflicts = localChanges.filter(task => remoteChanges.some(row => row.id === task.id)).length
  return { up: count(up), down: count(down), conflicts, left, right }
}
