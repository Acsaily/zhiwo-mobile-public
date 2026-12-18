import { blankBoard } from './domain/board.js'
import { sampleBoard } from './domain/demo.js'
import { importSnapshot, validateSnapshot } from './domain/snapshot.js'

export function demoAllowed(native, search) {
  return !native && new URLSearchParams(search).get('demo') === '1'
}

export function initialBoard({ stored = null, native = true, demo = false, now = Date.now() } = {}) {
  if (stored) return importSnapshot({ mainlines: [], tasks: [] }, stored)
  if (demo && !native) return validateSnapshot(sampleBoard(now))
  return validateSnapshot(blankBoard())
}
