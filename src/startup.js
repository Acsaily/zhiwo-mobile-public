import { blankBoard } from './domain/board.js'
import { readFixedIds } from './domain/backup.js'
import { sampleDemo } from './domain/demo.js'
import { blankNotes, validateNotes } from './domain/notes.js'
import { importSnapshot, validateSnapshot } from './domain/snapshot.js'

export function demoAllowed(native, search) {
  return !native && new URLSearchParams(search).get('demo') === '1'
}

export function initialState({ stored = null, meta = null, savedNotes = null, native = true, demo = false, now = Date.now() } = {}) {
  if (!native && demo && stored === null && meta === null && savedNotes === null) {
    const { board, fixedIds, notes } = sampleDemo(now)
    return { board: validateSnapshot(board), fixedIds, notes: validateNotes(notes) }
  }
  return {
    board: stored === null ? validateSnapshot(blankBoard()) : importSnapshot({ mainlines: [], tasks: [] }, stored),
    fixedIds: meta === null ? new Set() : readFixedIds(JSON.parse(meta)),
    notes: savedNotes === null ? blankNotes() : validateNotes(JSON.parse(savedNotes))
  }
}

export function initialBoard(options) {
  return initialState(options).board
}
