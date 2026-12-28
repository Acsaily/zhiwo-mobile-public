import { millis } from './board.js'
import { blankNotes, mergeNotes, validateNotes } from './notes.js'
import { exportSnapshot, importSnapshot } from './snapshot.js'

export function readFixedIds(meta) {
  if (!Array.isArray(meta?.fixedIds) || meta.fixedIds.some(id => typeof id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(id))) {
    throw new Error('固定日期标记格式有误')
  }
  return new Set(meta.fixedIds)
}

export function exportBackup(board, fixedIds, notes) {
  return JSON.stringify({ ...JSON.parse(exportSnapshot(board)), meta: { fixedIds: [...fixedIds] }, notes }, null, 2)
}

export function importBackup(board, text, fixedIds = new Set(), notes = blankNotes()) {
  const { meta, notes: incoming, ...snapshot } = JSON.parse(text)
  const merged = importSnapshot(board, JSON.stringify(snapshot))
  const nextIds = new Set(fixedIds)
  if (meta !== undefined) {
    const supplied = readFixedIds(meta)
    const versions = new Map(merged.tasks.map(task => [task.id, millis(task.updatedAt)]))
    for (const task of snapshot.tasks) {
      if (versions.get(task.id) !== millis(task.updatedAt)) continue
      if (supplied.has(task.id)) nextIds.add(task.id)
      else nextIds.delete(task.id)
    }
  }
  return { board: merged, fixedIds: nextIds, notes: incoming === undefined ? notes : mergeNotes(notes, validateNotes(incoming)) }
}

export function writeLocal(storage, entries) {
  const changed = []
  try {
    for (const [key, value] of entries) {
      const previous = storage.getItem(key)
      if (value === previous) continue
      storage.setItem(key, value)
      changed.push([key, previous])
    }
  } catch (error) {
    for (const [key, previous] of changed.reverse()) {
      if (previous === null) storage.removeItem(key)
      else storage.setItem(key, previous)
    }
    throw error
  }
}
