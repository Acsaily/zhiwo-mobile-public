import { live, millis, undoMs } from './board.js'

export function blankNotes() {
  return { messages: [], memos: [] }
}

function timestamp(row, now) {
  return new Date(row ? Math.max(now, millis(row.updatedAt) + 1) : now).toISOString()
}

function content(text, title = '') {
  if (typeof text !== 'string' || (!text.trim() && !title.trim())) throw new Error('请填写正文')
  return text
}

function createRow(text, now, id, title) {
  const createdAt = timestamp(null, now)
  return { id, text: content(text, title), createdAt, updatedAt: createdAt, deletedAt: null }
}

export function sendMessage(notes, text, now = Date.now(), id = crypto.randomUUID()) {
  const message = { ...createRow(text.trim(), now, id), converted: false }
  return { ...notes, messages: [...notes.messages, message] }
}

export function messagesInOrder(notes) {
  return notes.messages.filter(live).sort((first, second) => millis(first.createdAt) - millis(second.createdAt))
}

export function latestMemos(notes) {
  return notes.memos.filter(live).sort((first, second) => millis(second.updatedAt) - millis(first.updatedAt))
}

export function selectedText(notes, ids) {
  const rows = messagesInOrder(notes).filter(row => ids.has(row.id))
  if (!rows.length || rows.length !== ids.size) throw new Error('请重新选择速记')
  return rows.map(row => row.text).join('\n')
}

export function saveMemo(notes, title, text, editing = null, now = Date.now()) {
  title = title.trim()
  if (!editing) {
    const row = { ...createRow(text, now, crypto.randomUUID(), title), title }
    return { ...notes, memos: [row, ...notes.memos] }
  }
  const current = notes.memos.find(row => live(row) && row.id === editing.id)
  if (!current || current.updatedAt !== editing.updatedAt) throw new Error('便签已变更，请重新打开')
  const next = { ...current, title, text: content(text, title), updatedAt: timestamp(current, now) }
  return { ...notes, memos: notes.memos.map(row => row === current ? next : row) }
}

export function convertMessages(notes, ids, now = Date.now()) {
  const next = saveMemo(notes, '', selectedText(notes, ids), null, now)
  next.messages = notes.messages.map(row => ids.has(row.id) && !row.converted
    ? { ...row, converted: true, updatedAt: timestamp(row, now) } : row)
  return next
}

export function deleteNotes(notes, collection, ids, started = Date.now()) {
  const versions = new Map()
  const rows = notes[collection].map(row => {
    if (!live(row) || !ids.has(row.id)) return row
    const updatedAt = timestamp(row, started)
    versions.set(row.id, updatedAt)
    return { ...row, updatedAt, deletedAt: updatedAt }
  })
  if (!versions.size || versions.size !== ids.size) throw new Error('内容已变更，请重新选择')
  return {
    next: { ...notes, [collection]: rows },
    undo(current, now = Date.now()) {
      if (now - started >= undoMs) throw new Error('撤销已超时')
      const restored = current[collection].map(row => {
        if (!versions.has(row.id)) return row
        if (row.deletedAt !== versions.get(row.id)) throw new Error('内容已变更，无法恢复')
        return { ...row, updatedAt: timestamp(row, now), deletedAt: null }
      })
      return { ...current, [collection]: restored }
    }
  }
}

function validTime(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
}

export function validateNotes(notes) {
  const result = blankNotes()
  for (const key of Object.keys(result)) {
    const ids = new Set()
    if (!Array.isArray(notes?.[key])) throw new Error('便签格式有误')
    result[key] = notes[key].map(({ id, text, createdAt, updatedAt, deletedAt, title, converted }) => {
      if (typeof id !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(id) || ids.has(id)
        || !validTime(createdAt) || !validTime(updatedAt) || createdAt > updatedAt
        || (deletedAt !== null && deletedAt !== updatedAt)
        || (key === 'messages' ? typeof converted !== 'boolean' : typeof title !== 'string')) throw new Error('便签格式有误')
      ids.add(id)
      const body = content(text, key === 'memos' ? title : '')
      return { id, text: body, createdAt, updatedAt, deletedAt, ...(key === 'messages' ? { converted } : { title }) }
    })
  }
  return result
}

export function mergeNotes(local, incoming) {
  const result = blankNotes()
  for (const key of Object.keys(result)) {
    const rows = new Map(local[key].map(row => [row.id, row]))
    for (const row of incoming[key]) {
      const current = rows.get(row.id)
      if (!current || row.updatedAt > current.updatedAt || (row.updatedAt === current.updatedAt && !live(row))) rows.set(row.id, row)
    }
    result[key] = [...rows.values()]
  }
  return result
}
