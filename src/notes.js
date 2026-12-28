import { localDate } from './domain/calendar.js'
import { convertMessages, deleteNotes, latestMemos, messagesInOrder, saveMemo, selectedText, sendMessage } from './domain/notes.js'
import { escapeText, icon } from './ui.js'

export async function copyText(text, clipboard, host = document) {
  try {
    const target = clipboard === undefined ? navigator.clipboard : clipboard
    await target.writeText(text)
    return true
  } catch {
    const field = host.createElement('textarea')
    field.value = text
    field.readOnly = true
    field.style.cssText = 'position:fixed;left:0;top:0;opacity:0;pointer-events:none'
    const previous = host.activeElement
    host.body.append(field)
    try {
      field.select()
      return host.execCommand('copy')
    } catch {
      return false
    } finally {
      field.remove()
      previous?.focus({ preventScroll: true })
    }
  }
}

function timeLabel(value, showToday = false) {
  const time = new Date(value)
  const day = localDate(time.getTime())
  const today = localDate(Date.now())
  const prefix = day === today ? (showToday ? '今天 ' : '') : `${day.slice(day.slice(0, 4) === today.slice(0, 4) ? 5 : 0)} `
  return `<time datetime="${value}">${prefix}${time.toTimeString().slice(0, 5)}</time>`
}

export function bubble(row, selection) {
  const checked = selection?.has(row.id)
  return `<button class="bubble" data-message="${row.id}" ${selection ? `aria-pressed="${checked}"` : ''}>
    ${selection ? `<span class="tick">${checked ? icon('check') : ''}</span>` : ''}
    <span class="bubble-body"><small>${row.converted ? '已转便签 · ' : ''}${timeLabel(row.createdAt)}</small>
      <span>${escapeText(row.text)}</span></span></button>`
}

export function memoCard(row) {
  return `<article class="memo">
    <button data-open-memo="${row.id}" aria-label="打开便签 ${escapeText(row.title || row.text.slice(0, 40))}"></button>
    <div>${timeLabel(row.updatedAt)}<button class="memo-copy" data-copy-memo="${row.id}">${icon('copy')}一键复制</button></div>
    ${row.title ? `<h2>${escapeText(row.title)}</h2>` : ''}${row.text ? `<p>${escapeText(row.text)}</p>` : ''}
    <button class="danger" data-delete-memo="${row.id}">${icon('trash')}删除</button>
  </article>`
}

export function memoInfo(updatedAt, text) {
  return `${timeLabel(updatedAt, true)} · ${[...text.replace(/\s/g, '')].length} 字`
}

export function createNotesPage({ read, write, notify, attempt, host = document }) {
  const root = host.querySelector('#notes')
  const find = selector => root.querySelector(selector)
  const list = find('#note-list')
  const input = find('#composer textarea')
  const editor = host.querySelector('#memo-editor')
  const title = editor.querySelector('#memo-title')
  const body = editor.querySelector('#memo-body')
  const info = editor.querySelector('#memo-info')
  const copyDraft = editor.querySelector('[data-copy-draft]')
  const discard = editor.querySelector('[data-delete-memo]')
  let tab = 'messages'
  let selection = null
  let editing
  let creating
  let openedAt
  let saveTimer
  let press
  let held = false

  function render(reset = false) {
    const notes = read()
    const messages = messagesInOrder(notes)
    const memos = latestMemos(notes)
    const chat = tab === 'messages'
    if (selection) selection = new Set(messages.filter(row => selection.has(row.id)).map(row => row.id))
    const caption = host.querySelector('#caption')
    caption.innerHTML = chat ? `<button data-select-messages ${messages.length ? '' : 'disabled'}>${selection ? '取消多选' : '多选'}</button>`
      : '<button data-new-memo>＋ 新建便签</button>'
    for (const button of root.querySelectorAll('[data-notes-tab]')) button.ariaPressed = String(button.dataset.notesTab === tab)
    find('[data-notes-tab=memos]').textContent = `便签柜 (${memos.length})`
    find('#composer').hidden = !chat || !!selection
    find('#selection').hidden = !selection
    for (const button of root.querySelectorAll('#selection button')) button.disabled = !selection?.size
    find('[data-convert]').textContent = `转为便签 (${selection?.size ?? 0})`
    const offset = list.scrollTop
    list.innerHTML = chat
      ? messages.map(row => bubble(row, selection)).join('') || `<div class="empty">${icon('chat')}发给自己，随手记下灵感<small>长按消息可多选、合并为便签</small></div>`
      : memos.map(memoCard).join('') || `<div class="empty">${icon('notes')}还没有便签<small>新建一张，或从速记流多选转入</small></div>`
    list.scrollTop = reset ? (chat ? list.scrollHeight : 0) : offset
  }

  function switchTab(next) {
    tab = next
    selection = null
    render(true)
  }

  function send() {
    if (!input.value.trim()) return
    write(sendMessage(read(), input.value))
    input.value = ''
    render(true)
    input.focus({ preventScroll: true })
  }

  function refreshEditor() {
    info.innerHTML = memoInfo(editing?.updatedAt ?? openedAt, body.value)
    discard.hidden = !editing
    copyDraft.disabled = !body.value.trim() && !title.value.trim()
  }

  function openEditor(row) {
    host.querySelector('#toast').hidden = true
    editing = row
    creating = !row
    openedAt = new Date().toISOString()
    title.value = row?.title ?? ''
    body.value = row?.text ?? ''
    refreshEditor()
    editor.hidden = false
    body.setSelectionRange(0, 0)
    body.scrollTop = 0
    body.focus({ preventScroll: true })
  }

  function flush() {
    clearTimeout(saveTimer)
    if (editor.hidden || (!title.value.trim() && !body.value.trim())) return
    if (editing && editing.title === title.value.trim() && editing.text === body.value) return
    const next = saveMemo(read(), title.value, body.value, editing)
    write(next)
    editing = editing ? next.memos.find(row => row.id === editing.id) : next.memos[0]
    refreshEditor()
  }

  function closeEditor() {
    clearTimeout(saveTimer)
    editor.hidden = true
    editing = null
    title.value = body.value = ''
  }

  function deleteCurrent() {
    const notes = read()
    const current = notes.memos.find(row => row.id === editing.id)
    if (current?.updatedAt !== editing.updatedAt) throw new Error('便签已变更，请重新打开')
    return deleteNotes(notes, 'memos', new Set([editing.id]))
  }

  function back() {
    flush()
    if (editing && !title.value.trim() && !body.value.trim()) {
      if (creating) write(deleteCurrent().next)
      else notify('已保留上次保存的内容，如需移除请点删除')
    }
    closeEditor()
    render(true)
  }

  editor.oninput = editor.oncompositionend = event => {
    refreshEditor()
    clearTimeout(saveTimer)
    if (!event.isComposing) saveTimer = setTimeout(() => attempt(flush), 400)
  }
  host.defaultView.addEventListener('pagehide', () => attempt(flush))
  host.addEventListener('visibilitychange', () => {
    if (host.hidden) attempt(flush)
  })

  function remove({ next, undo }, message) {
    write(next)
    if (!editor.hidden) closeEditor()
    selection = null
    render()
    notify(message, () => {
      write(undo(read()))
      render()
    })
  }

  async function copy(text) {
    const fromList = editor.hidden
    const copied = await copyText(text, undefined, host)
    if (editor.hidden !== fromList) return
    notify(copied ? '已复制到剪贴板' : '复制失败，请检查剪贴板权限')
  }

  list.onclick = event => {
    const button = event.target.closest('[data-copy-memo]')
    if (!button) return
    event.stopPropagation()
    const row = read().memos.find(item => item.id === button.dataset.copyMemo)
    if (row) copy(row.text.trim() ? row.text : row.title)
  }

  function click(data) {
    if (data.notesTab) switchTab(data.notesTab)
    else if ('send' in data) send()
    else if ('selectMessages' in data) {
      selection = selection ? null : new Set()
      render()
    } else if (data.message && selection && !held) {
      if (!selection.delete(data.message)) selection.add(data.message)
      render()
    } else if ('convert' in data) {
      write(convertMessages(read(), selection))
      selection = null
      render()
      notify('已转为便签', null, () => switchTab('memos'), '去查看')
    } else if ('copySelected' in data) copy(selectedText(read(), selection))
    else if ('deleteSelected' in data) remove(deleteNotes(read(), 'messages', selection), `已删除 ${selection.size} 条速记`)
    else if ('newMemo' in data) openEditor()
    else if (data.openMemo) openEditor(read().memos.find(row => row.id === data.openMemo))
    else if ('memoBack' in data) back()
    else if ('copyDraft' in data) copy(body.value.trim() ? body.value : title.value.trim())
    else if (data.deleteMemo) remove(deleteNotes(read(), 'memos', new Set([data.deleteMemo])), '已删除便签')
    else if ('deleteMemo' in data && editing) {
      flush()
      remove(deleteCurrent(), '已删除便签')
    }
  }

  input.onkeydown = event => {
    if (!event.isComposing && event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      attempt(send)
    }
  }
  list.oncontextmenu = event => {
    if (event.target.closest('[data-message]')) event.preventDefault()
  }
  function stopPress() {
    clearTimeout(press?.timer)
    press = null
  }
  list.onpointerdown = event => {
    held = false
    const button = event.target.closest('[data-message]')
    if (!button || selection || !event.isPrimary || event.button !== 0) return
    button.setPointerCapture(event.pointerId)
    press = { left: event.clientX, top: event.clientY, timer: setTimeout(() => {
      if (!button.isConnected || root.hidden) return
      held = true
      selection = new Set([button.dataset.message])
      render()
    }, 450) }
  }
  list.onpointermove = event => {
    if (press && Math.hypot(event.clientX - press.left, event.clientY - press.top) > 10) stopPress()
  }
  list.onpointercancel = list.onpointerup = list.onlostpointercapture = stopPress
  return { render, click, leave() { stopPress(); selection = null } }
}
