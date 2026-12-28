import {
  addDirection, archiveDirection, editDirection, moveDirection,
  activeTaskCount, addLine, addTask, boardView, deleteLine, deleteTask, editTask, moveTask,
  deleteDirection, mergeTier, restoreTier, undoDelete, activity,
  archiveLine, archiveTask, disableTier, editLine, incrementTask, saveTier, taskState, toggleTask, undoMs, undoToggle, workOrders
} from './domain/board.js'
import { mergeSnapshots, validateSnapshot } from './domain/snapshot.js'
import { exportBackup, importBackup, readFixedIds, writeLocal } from './domain/backup.js'
import { blankNotes, validateNotes } from './domain/notes.js'
import { createNotesPage } from './notes.js'
import { bucketOn, dates, filters, localDate, moveMonth, shift } from './domain/calendar.js'
import { calendarDays } from './domain/insights.js'
import { parseVoice } from './domain/voice-parser.js'
import { simulateMerge } from './domain/demo.js'
import { backupSheet, directionSheet, directionsSheet, escapeText, heading, icon, lineCard, lineSheet, overdueBar, removalSheet, scheduleSheet, taskRow, taskSheet, voiceSheet, wavePaths } from './ui.js'
import { calendarPage, statsPage } from './reports.js'
import { configure, readBuilder, refreshBuilder } from './builder.js'
import { attachNativeVoice, bindHold, startVoice } from './voice.js'
import { demoAllowed, initialState } from './startup.js'

const select = selector => document.querySelector(selector)
attachNativeVoice(window)
const native = window.Capacitor?.isNativePlatform?.() === true
const demo = demoAllowed(native, location.search)
const storageKey = demo ? 'zhiwo.mobile.demo.v1' : 'zhiwo.mobile.v1'
const themeKey = `${storageKey}.theme`
const foldKey = `${storageKey}.folded`
const metaKey = `${storageKey}.meta`
const notesKey = `${storageKey}.notes`
let fixedIds = new Set()
let notes = blankNotes()
let overdueOpen = false
let folded = new Set()
try { folded = new Set(JSON.parse(localStorage.getItem(foldKey) || '[]')) } catch {}
function rememberFolds() {
  try { localStorage.setItem(foldKey, JSON.stringify([...folded])) } catch { notify('折叠偏好未保存，请检查存储空间') }
}
const dialog = select('dialog')
const sheet = select('#sheet')
const voice = select('#voice')
const toast = select('#toast')
let board
let view
let page = 'today'
let filter = 'today'
let expanded = null
let editing = null
let timer
let locked = null
let managing = null
let directionDraft = null
let farOpen = false
let focusedTier = null
let pending
let calendarScroll = 0
const titles = { today: '工单', lines: '主线', calendar: '日历', stats: '统计', notes: '便签' }
const notesPage = createNotesPage({
  read: () => notes, notify, attempt,
  write(next) {
    localStorage.setItem(notesKey, JSON.stringify(next))
    notes = next
  }
})
const periods = {
  calendar: { mode: 'month', cursor: localDate(Date.now()) },
  stats: { mode: 'week', cursor: localDate(Date.now()) }
}

function notify(message, undo, keep, keepLabel = '留在今日') {
  clearTimeout(timer)
  toast.textContent = message
  for (const [label, action] of [[keepLabel, keep], ['撤销', undo]]) {
    if (!action) continue
    const button = document.createElement('button')
    button.textContent = label
    button.dataset.action = action === keep ? 'keep' : 'undo'
    button.onclick = () => attempt(() => {
      action()
      toast.hidden = true
    })
    toast.append(button)
  }
  toast.hidden = false
  timer = setTimeout(() => { toast.hidden = true }, undoMs)
}

function attempt(action) {
  try {
    action()
  } catch (error) {
    const message = error instanceof DOMException ? '本地保存失败，请检查浏览器存储空间' : error.message
    if (voice.open) select('#listening').textContent = message
    else if (dialog.open) showError(message)
    else notify(message)
  }
}

function showError(message) {
  const error = select('#error')
  error.textContent = message
  sheet.querySelector('.sheet-body').scrollTop = 0
  error.scrollIntoView({ block: 'nearest', behavior: 'instant' })
}

function theme(value) {
  const light = value === 'light'
  document.documentElement.dataset.theme = light ? 'light' : 'dark'
  select('meta[name=theme-color]').content = light ? '#e2e9f1' : '#091326'
  select('#theme').innerHTML = icon(light ? 'moon' : 'sun')
  select('#theme').ariaLabel = light ? '切换为深海电弧' : '切换为白瓷钴蓝'
}

function render() {
  view = boardView(board, localDate(Date.now()), fixedIds)
  for (const dir of board.directions) if (dir.deletedAt != null && folded.delete(dir.id)) rememberFolds()
  const today = page === 'today'
  const enteringNotes = select('#notes').hidden
  const title = titles[page]
  document.title = `知我手机版 · ${title}`
  select('h1').textContent = title
  for (const section of document.querySelectorAll('main > section')) {
    section.hidden = section.id !== page
    if (section.hidden && !['today', 'notes'].includes(section.id)) section.replaceChildren()
  }
  if (!today) select('#tasks').replaceChildren()
  for (const button of document.querySelectorAll('[data-page]')) {
    button.setAttribute('aria-current', button.dataset.page === page ? 'page' : 'false')
  }
  select('#create').toggleAttribute('data-voice', today)
  select('#create').hidden = !!periods[page] || page === 'notes'
  if (page === 'notes') return notesPage.render(enteringNotes)
  select('#create').innerHTML = icon('plus') + (today ? `新建工单<span>${icon('mic')}短按打字 · 长按说话</span>` : '新建主线')
  if (page === 'lines') {
    const active = view.active
    const archived = view.lines.filter(line => line.archivedAt != null)
    const card = line => lineCard(line, expanded === line.id, view.date)
    select('#caption').innerHTML = `${active.length} 条在推<button data-directions>管理方向</button>`
    const grouped = view.groups.map(group => {
      const lines = group.lines.filter(line => line.archivedAt == null)
      if (!lines.length && !group.id) return ''
      const id = group.id ?? ''
      const open = !folded.has(id)
      return `<h2 class="direction" style="--tone:${group.color}"><button data-fold="${id}" aria-expanded="${open}">${escapeText(group.title)}<small>${lines.length} 条主线</small>${open ? '▾' : '▸'}</button></h2>
        <div class="fold-lines" ${open ? '' : 'inert'}><div>${lines.map(card).join('') ||
          `<button data-parent="${id}">＋ 在此方向下加主线</button>`}</div></div>`
    }).join('')
    const waiting = view.unassigned.length ? `<article><h2>待归属 · ${view.unassigned.length}</h2>${view.unassigned.map(task =>
      `<button data-reassign="${task.id}">${escapeText(task.title)} · 改派 ›</button>`).join('')}</article>` : ''
    select('#lines').innerHTML = waiting + grouped + (archived.length
      ? `<details ${archived.some(line => line.id === expanded) ? 'open' : ''}><summary>已归档（${archived.length}）</summary>${archived.map(card).join('')}</details>` : '')
    return
  }
  const date = new Date()
  select('#caption').innerHTML = `${icon('calendar')}${date.getMonth() + 1}月${date.getDate()}日&ensp;星期${'日一二三四五六'[date.getDay()]}`
  if (periods[page]) {
    const { mode, cursor } = periods[page]
    if (![...view.tiers, ...view.disabled].some(tier => tier.id === focusedTier)) focusedTier = null
    select(`#${page}`).innerHTML = page === 'calendar' ? calendarPage(view, mode, cursor) : statsPage(view, mode, cursor, focusedTier)
    return
  }
  const done = calendarDays(view, [view.date]).get(view.date).filter(entry => entry.completed).length
  const total = done + workOrders(view, 'today').length
  const percent = total ? Math.round(done * 100 / total) : 0
  select('#percent').innerHTML = `${percent}<small>%</small>`
  select('#counts').textContent = `已完成 ${done} / 共 ${total} 项`
  select('.summary .track').setAttribute('aria-valuenow', percent)
  select('.summary .track i').style.width = `${percent}%`
  select('#filters').innerHTML = filters.map((key, index) =>
    `<button data-filter="${key}" aria-pressed="${filter === key}">${dates[index]}<small>${workOrders(view, key).length}</small></button>`).join('')
  const row = task => taskRow(task, filter === 'tomorrow' ? shift(view.date, 1) : view.date, false, filter === 'tomorrow')
  const far = workOrders(view, 'scheduled').sort((first, second) => first.scheduledDate.localeCompare(second.scheduledDate))
  const late = filter === 'today' ? overdueBar(view.overdue, overdueOpen) : ''
  const orders = workOrders(view, filter).map(row).join('')
  select('#tasks').innerHTML = late + (orders || `<div class="empty">${icon('folder')}${late ? '今天暂无其他工单' : '暂无工单'}</div>`)
  if (filter === 'backlog' && far.length) {
    select('#tasks').insertAdjacentHTML('beforeend', `<details ${farOpen ? 'open' : ''}><summary>已预约远期（${far.length} 项）</summary>${far.map(row).join('')}</details>`)
    select('#tasks details').ontoggle = event => { farOpen = event.target.open }
  }
}

function save(next, extras = {}) {
  const current = localStorage.getItem(storageKey)
  const merged = current ? mergeSnapshots(next, JSON.parse(current)) : validateSnapshot(next)
  const serialized = JSON.stringify(merged)
  const entries = []
  if (extras.fixedIds) entries.push([metaKey, JSON.stringify({ fixedIds: [...extras.fixedIds] })])
  if (extras.notes) entries.push([notesKey, JSON.stringify(extras.notes)])
  entries.push([storageKey, serialized])
  writeLocal(localStorage, entries)
  fixedIds = extras.fixedIds ?? fixedIds
  notes = extras.notes ?? notes
  board = merged
  render()
}

function openSheet(content, kind, creating = false) {
  toast.hidden = true
  sheet.innerHTML = `<div role="alert" id="error"></div><div class="sheet-body">${content}</div>`
  const body = sheet.querySelector('.sheet-body')
  const actions = body.querySelector(':scope > .actions')
  if (actions) sheet.append(actions)
  sheet.noValidate = true
  sheet.dataset.kind = kind
  delete sheet.dataset.rescheduled
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
  select(creating ? '#title' : '#sheet-title').focus({ preventScroll: true })
}

function fitDialog() {
  const viewport = window.visualViewport
  if (!viewport) return
  document.documentElement.style.setProperty('--visible-height', `${viewport.height}px`)
  document.documentElement.style.setProperty('--keyboard', `${Math.max(0, innerHeight - viewport.height - viewport.offsetTop)}px`)
}
window.visualViewport?.addEventListener('resize', fitDialog)
window.visualViewport?.addEventListener('scroll', fitDialog)
fitDialog()

function openTask(lineId, task = null, draft = task, date = null) {
  editing = task
  locked = date
  openSheet(taskSheet(view, lineId ?? view.active[0]?.id, draft, editing, locked), 'task', !editing)
  refreshBuilder()
}

function toggle(id, push = false) {
  const before = view.tasks.find(task => task.id === id)
  if (page === 'today' && filter === 'tomorrow' && before.recurrence) throw new Error('明日周期仅可预览或调整排期')
  const started = Date.now()
  const next = push ? incrementTask(board, id, started, undefined, before.fixed) : toggleTask(board, id, started, before.fixed)
  const changed = next.tasks.find(task => task.id === id)
  save(next)
  const state = taskState(changed, view.date)
  let message = state.done ? '已完成工单' : '已取消完成'
  if (before.recurrence) message = state.done ? '今日已打卡' : '已取消打卡'
  if (push) message = before.recurrence ? (state.done ? '今日已达标，已打卡' : `今日已推进 ${state.count} 次`)
    : `已推进 +1，已回待排${state.reached ? '，达标可结项' : ''}`
  if (before.fixed && !before.recurrence) {
    if (push) message = '已推进 +1，保留固定日期'
    else if (state.done && before.scheduledDate < view.date) message = `已记回 ${before.scheduledDate}`
  }
  notify(message, () => save(undoToggle(board, before, changed.updatedAt, started, Date.now(), changed)), push && !before.recurrence && !before.fixed && (() => {
    if (view.tasks.find(task => task.id === id)?.updatedAt !== changed.updatedAt || Date.now() - started >= undoMs) throw new Error('已超时或工单已变更')
    filter = 'today'
    save(editTask(board, id, { bucket: 'today' }))
  }))
}

function withNewLine() {
  if (!sheet.elements.newLine.value.trim()) throw new Error('请填写新主线名称')
  return addLine(board, sheet.elements.newLine.value, view.tiers.find(row => row.id === 'daily')?.id ?? view.tiers[0].id)
}

function saveTask(fields) {
  if (editing) checkVersion()
  fields.fixed ??= editing?.fixed ?? false
  let source = board
  if (!editing && !fields.mainlineId && dialog.open && sheet.elements.newLine) {
    source = withNewLine()
    fields.mainlineId = source.mainlines[0].id
  }
  const next = editing ? editTask(source, editing.id, fields) : addTask(source, fields)
  const task = editing ? next.tasks.find(row => row.id === editing.id) : next.tasks[0]
  const ids = new Set(fixedIds)
  if (fields.fixed) ids.add(task.id)
  else ids.delete(task.id)
  if (page === 'today') {
    const bucket = bucketOn(task, view.date)
    filter = bucket === 'scheduled' ? 'backlog' : bucket
    farOpen = bucket === 'scheduled'
  }
  if (page === 'lines' && fields.mainlineId) expanded = fields.mainlineId
  save(next, { fixedIds: ids })
  if (page === 'calendar' && editing) window.scrollTo(0, calendarScroll)
  if (!editing && page === 'today') window.scrollTo(0, 0)
}

function manageDirections() {
  openSheet(directionsSheet(view, board.directions.filter(row => row.deletedAt == null && row.archivedAt != null)), 'directions')
}

function submit() {
  if (sheet.dataset.kind === 'direction') {
    const title = select('#title').value
    const color = sheet.elements.color.value
    if (directionDraft && directionDraft.updatedAt !== view.directions.find(row => row.id === directionDraft.id)?.updatedAt) {
      throw new Error('方向已变更，请重新打开')
    }
    save(directionDraft ? editDirection(board, directionDraft.id, title, color) : addDirection(board, title, color))
    return manageDirections()
  }
  if (sheet.dataset.kind === 'line') {
    const title = select('#title').value
    const fields = new FormData(sheet)
    const tier = fields.get('tier') ?? managing?.valueTierId
    if (managing && managing.updatedAt !== view.byId.get(managing.id)?.updatedAt) throw new Error('主线已变更，请重新打开')
    const selected = fields.has('direction') ? fields.get('direction') || null : undefined
    const direction = selected === managing?.directionId ? undefined : selected
    const next = managing ? editLine(board, managing.id, title, tier, Date.now(), direction)
      : addLine(board, title, tier, Date.now(), undefined, direction)
    const moved = managing && direction !== undefined && direction !== managing.directionId
    if (!moved) expanded = null
    save(next)
    if (moved) {
      dialog.close()
      select(`[data-expand="${managing.id}"]`)?.scrollIntoView({ block: 'nearest' })
      const name = view.directions.find(row => row.id === direction)?.title ?? '未归类方向'
      notify(`已迁至「${name}」（含 ${activeTaskCount(view.byId.get(managing.id))} 条工单）`)
      return
    }
    window.scrollTo(0, 0)
  } else if (sheet.dataset.kind === 'task') {
    const fields = readBuilder(sheet, editing)
    if (editing && fields.valueTierId === editing.tier.id) delete fields.valueTierId
    saveTask(fields)
    if (editing && fields.mainlineId && fields.mainlineId !== editing.mainlineId) notify(`已挪至「${view.byId.get(fields.mainlineId).title}」`)
  } else return
  dialog.close()
}

let session
let confirmTimer
let voiceChoice
function previewVoice() {
  const parsed = parseVoice(select('#spoken').value, view.lines, view.date, view.tiers)
  const tags = parsed.matchedTags.map(tag => `<span>${escapeText(tag)}</span>`).join('')
  const retired = parsed.archived.length > 0
  const needsChoice = retired || parsed.choices.length > 0
  const options = retired ? view.active : view.active.filter(line => parsed.choices.includes(line.id))
  if (needsChoice && options.some(row => row.id === voiceChoice)) parsed.lineId = voiceChoice
  const label = line => {
    const dir = board.directions.find(row => row.id === line.directionId && row.deletedAt == null)
    return `${escapeText(dir?.title ?? '未归类')} / ${escapeText(line.title)} / ${line.tasks.length} 单`
  }
  const choices = needsChoice ? `<section class="voice-choices"><strong>${retired ? '原主线已归档，请恢复或改派' : '同名主线，请选择归属'}</strong>
    ${parsed.archived.map(id => `<button data-revive="${id}">恢复 · ${label(view.byId.get(id))}</button>`).join('')}
    ${options.map(line => `<button data-voice-line="${line.id}" aria-pressed="${line.id === parsed.lineId}">${label(line)}</button>`).join('')}
    ${!options.length ? '<button data-voice-new>新建主线并改派</button>' : ''}</section>` : ''
  select('#parsed').innerHTML = `<small>工单预览</small><strong>${escapeText(parsed.title) || '等待一句话…'}</strong><div>${tags}</div>${choices}`
  select('[data-adjust]').disabled = select('[data-accept]').disabled = !parsed.title || parsed.title.length > 120 || (needsChoice && !parsed.lineId)
  return parsed
}

function finishVoice(failed = false, reason) {
  session = null
  voice.classList.remove('recording')
  const parsed = previewVoice()
  const fallback = `${reason ? `${reason} · ` : ''}口语速试 · 离线解析，可用键盘语音输入或点选示例`
  select('#listening').textContent = failed || !parsed.title ? fallback : '识别完成 · 请确认工单'
  clearTimeout(confirmTimer)
  if (parsed.title && !failed) {
    voice.classList.add('confirming')
    confirmTimer = setTimeout(() => {
      voice.classList.remove('confirming')
      select('#listening').textContent = '可直接记下，也可微调积木'
    }, 1000)
  }
}

function listen() {
  if (session) {
    session.stop()
    return
  }
  voice.classList.add('recording')
  select('#listening').textContent = '正在听写 · 松手或点麦克风停止，上滑取消'
  session = startVoice(text => {
    voiceChoice = null
    select('#spoken').value = text
    previewVoice()
  }, finishVoice)
}

function openVoice() {
  voiceChoice = null
  if (!dialog.open) editing = locked = null
  toast.hidden = true
  voice.innerHTML = voiceSheet()
  select('#spoken').oninput = () => {
    voiceChoice = null
    session?.cancel()
    session = null
    voice.classList.remove('recording')
    previewVoice()
  }
  if (editing) select('[data-accept]').textContent = '保存修改'
  voice.showModal()
  previewVoice()
  listen()
}

function closeVoice() {
  clearTimeout(confirmTimer)
  session?.cancel()
  session = null
  voice.classList.remove('recording', 'confirming')
  voice.close()
}

function useVoice(adjust, createLine = false) {
  const parsed = previewVoice()
  if (!createLine && (parsed.choices.length || parsed.archived.length) && !parsed.lineId) throw new Error('请先选择主线')
  const fields = dialog.open ? readBuilder(sheet, editing) : { mainlineId: view.active[0]?.id, bucket: 'today' }
  fields.title = parsed.title
  if (parsed.lineId) {
    fields.mainlineId = parsed.lineId
    if (!editing) fields.valueTierId = view.byId.get(parsed.lineId).tier.id
  }
  if (parsed.valueTierId) fields.valueTierId = parsed.valueTierId
  if (!locked && (parsed.bucket !== 'today' || parsed.matchedTags.includes('今天') || parsed.matchedTags.includes(view.date))) {
    fields.bucket = parsed.bucket
    fields.scheduledDate = parsed.scheduledDate
  }
  for (const key of ['slot', 'recurrence', 'counter']) if (parsed[key]) fields[key] = parsed[key]
  const newLine = dialog.open && sheet.elements.newLine?.value
  if (!editing && !view.active.length && !newLine) adjust = true
  if (!adjust) saveTask(fields)
  closeVoice()
  if (adjust) {
    openTask(fields.mainlineId, editing, fields, locked)
    if (newLine && sheet.elements.newLine) sheet.elements.newLine.value = newLine
  }
  else dialog.close()
}

voice.oncancel = closeVoice
bindHold(select('#create'), openVoice, () => {
  if (voice.open && session) session.stop()
}, closeVoice)

function checkVersion() {
  if (view.tasks.find(task => task.id === editing.id)?.updatedAt !== editing.updatedAt) {
    throw new Error('工单已变更，请重新打开')
  }
}

function previewChange(item, direction = false) {
  pending = { item, direction, snapshot: JSON.stringify(board), stored: localStorage.getItem(storageKey) }
}

function checkPreview() {
  if (pending.snapshot !== JSON.stringify(board) || pending.stored !== localStorage.getItem(storageKey)) {
    throw new Error('数据已变更，请重新打开核对数量')
  }
}

function removeOne(collection, id, message) {
  const started = Date.now()
  const task = collection === 'tasks'
  const next = task ? deleteTask(board, id, started) : deleteLine(board, id, started)
  const version = next[collection].find(row => row.id === id).updatedAt
  save(next)
  dialog.close()
  notify(message ?? (task ? '已删除工单' : '已删除空主线'), () => {
    const current = localStorage.getItem(storageKey)
    const latest = current ? mergeSnapshots(board, JSON.parse(current)) : board
    save(undoDelete(latest, collection, id, version, started))
  })
}

function startRemoval(id, direction) {
  const item = direction ? board.directions.find(row => row.id === id && row.deletedAt == null) : view.byId.get(id)
  const draft = direction ? directionDraft : managing
  if (!item || (['line', 'direction'].includes(sheet.dataset.kind) && dialog.open && draft?.updatedAt !== item.updatedAt)) {
    throw new Error('记录已变更，请重新打开')
  }
  if (!direction && !item.tasks.length) return removeOne('mainlines', id)
  previewChange(item, direction)
  openSheet(removalSheet(view, item, direction), 'remove')
}

function finishRemoval(cascade) {
  checkPreview()
  const { item, direction } = pending
  let next
  if (direction) next = deleteDirection(board, item.id, cascade)
  else {
    const create = !cascade && sheet.elements.newLine
    const source = create ? withNewLine() : board
    const target = create ? source.mainlines[0].id : new FormData(sheet).get('targetLine')
    next = deleteLine(source, item.id, Date.now(), { cascade, target })
  }
  save(next)
  dialog.close()
  notify(cascade ? '已删除所列内容' : direction ? '主线已移至未归类' : '工单已迁移，原主线已删除')
}

function showMerge(id) {
  const source = board.valueTiers.find(row => row.id === id)
  const lines = view.lines.filter(line => line.valueTierId === id)
  const tasks = view.tasks.filter(task => task.valueTierId === id)
  const outputs = tasks.reduce((sum, task) => {
    const { datesDone, total } = activity(task, view.date)
    return sum + datesDone.size + total
  }, 0)
  previewChange(source)
  openSheet(`${heading('合并历史')}<p>将停用「${escapeText(source.title)}」，以下记录会改用目标档位的名称和颜色。</p>
    <p>${lines.length} 条主线 · ${tasks.length} 条工单 · ${outputs} 次历史产出</p>
    <label>合并到<select name="mergeTarget">${view.tiers.filter(row => row.id !== id).map(row =>
      `<option value="${row.id}">${escapeText(row.title)}</option>`).join('')}</select></label>
    <button type="button" class="primary" data-confirm-merge>确认合并历史</button>`, 'merge')
}

function download() {
  const text = exportBackup(board, fixedIds, notes)
  if (native) {
    window.Capacitor.Plugins.LocalFile.save({ text })
      .then(() => notify('JSON 已保存')).catch(() => showError('未保存，请检查文件位置或可用空间'))
    return
  }
  const link = document.createElement('a')
  link.download = 'zhiwo-mobile.json'
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function demonstrate() {
  const { up, down, conflicts, left, right } = simulateMerge()
  if (JSON.stringify(left) !== JSON.stringify(right)) throw new Error('演练未收敛')
  select('#receipt').textContent = `两份样例分别有 ${up} 条和 ${down} 条变更，处理了 ${conflicts} 条冲突。合并结果一致。`
}

function click(button) {
  const data = button.dataset
  if (page === 'notes' && button.closest('#notes, #caption, #memo-editor')) return notesPage.click(data)
  if (button.id === 'theme') {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    localStorage.setItem(themeKey, next)
    theme(next)
  } else if (button.id === 'backup' || data.settings) {
    openSheet(backupSheet(view.tiers, data.settings === 'value', view.disabled), 'backup')
  } else if (data.mergeTier) showMerge(data.mergeTier)
  else if ('confirmMerge' in data || data.restoreTier) {
    if (!data.restoreTier) checkPreview()
    save(data.restoreTier ? restoreTier(board, data.restoreTier) : mergeTier(board, pending.item.id, sheet.elements.mergeTarget.value))
    openSheet(backupSheet(view.tiers, true, view.disabled), 'backup')
  } else if ('saveTier' in data || data.disable) {
    const [color, title] = button.parentElement.querySelectorAll('input')
    save(data.disable ? disableTier(board, data.disable) : saveTier(board, title.value, color.value, Date.now(), data.saveTier || undefined))
    openSheet(backupSheet(view.tiers, true, view.disabled), 'backup')
  } else if ('directions' in data) manageDirections()
  else if ('directionEdit' in data) {
    directionDraft = view.directions.find(row => row.id === data.directionEdit)
    openSheet(directionSheet(directionDraft), 'direction', !directionDraft)
  } else if (data.sort || data.directionArchive) {
    if (data.directionArchive && sheet.dataset.kind === 'direction' &&
      directionDraft.updatedAt !== view.directions.find(row => row.id === data.directionArchive)?.updatedAt) throw new Error('方向已变更，请重新打开')
    save(data.sort ? moveDirection(board, data.sort, Number(data.delta)) : archiveDirection(board, data.directionArchive))
    manageDirections()
  } else if (button.id === 'create' || data.parent) {
    if (page === 'today') openTask()
    else {
      managing = null
      openSheet(lineSheet(view, null, data.parent), 'line', true)
    }
  } else if (data.page) {
    toast.hidden = true
    if (page === 'notes') notesPage.leave()
    overdueOpen = false
    page = data.page
    render()
    window.scrollTo(0, 0)
  } else if (data.filter) {
    overdueOpen = false
    filter = data.filter
    render()
  } else if ('overdue' in data) {
    overdueOpen = !overdueOpen
    render()
  } else if (data.late || data.abandon) {
    const task = view.overdue.find(row => row.id === (data.id || data.abandon))
    if (!task) throw new Error('工单已变更')
    if (data.abandon) return removeOne('tasks', task.id, task.fixed ? '已取消事件' : '已放弃工单')
    if (task.fixed) throw new Error('请为固定日期事件改期')
    save(editTask(board, task.id, { bucket: data.late }))
    notify(data.late === 'today' ? '已顺延到今天' : '已退回待排')
  } else if (data.mode || data.step || data.date || 'reset' in data) {
    const period = periods[page]
    if (data.mode) {
      period.mode = data.mode
      if (page === 'stats') period.cursor = view.date
    } else if (data.step) period.cursor = period.mode === 'month'
      ? moveMonth(period.cursor, Number(data.step)) : shift(period.cursor, 7 * Number(data.step))
    else period.cursor = data.date ?? view.date
    render()
  } else if (data.reserve) openTask(undefined, null, null, data.reserve)
  else if (data.tier || 'overview' in data) {
    focusedTier = data.tier && data.tier !== focusedTier ? data.tier : null
    render()
  } else if ('mic' in data) openVoice()
  else if ('listen' in data) listen()
  else if ('cancel' in data) closeVoice()
  else if (data.voiceLine || data.revive) {
    if (data.revive && view.byId.get(data.revive)?.archivedAt != null) save(archiveLine(board, data.revive))
    voiceChoice = data.voiceLine || data.revive
    previewVoice()
  } else if ('voiceNew' in data) useVoice(true, true)
  else if ('example' in data) {
    voiceChoice = null
    session?.cancel()
    select('#spoken').value = button.textContent
    finishVoice()
  } else if ('accept' in data || 'adjust' in data) useVoice('adjust' in data)
  else if (data.block || data.pattern || data.day) configure(button)
  else if ('archive' in data) {
    checkVersion()
    save(archiveTask(board, editing.id))
    dialog.close()
  } else if (data.push) toggle(data.push, true)
  else if (data.toggle) {
    toggle(data.toggle)
  } else if (data.edit || data.reassign) {
    calendarScroll = window.scrollY
    editing = view.tasks.find(row => row.id === (data.edit || data.reassign))
    openSheet(scheduleSheet(editing, view), 'schedule')
    if (data.reassign) click(select('[data-move-picker]'))
  } else if ('movePicker' in data) {
    const targets = select('#move-targets')
    targets.hidden = !targets.hidden
    button.ariaExpanded = String(!targets.hidden)
    if (!targets.hidden) targets.scrollIntoView({ block: 'nearest' })
  } else if (data.move || 'createTarget' in data) {
    checkVersion()
    const source = data.move ? board : withNewLine()
    const target = data.move || source.mainlines[0].id
    const next = moveTask(source, editing.id, target, sheet.elements.inheritTier.checked)
    if (page === 'lines') expanded = target
    save(next)
    dialog.close()
    if (page === 'lines') select(`[data-expand="${target}"]`)?.scrollIntoView({ block: 'nearest' })
    notify(`已挪至「${view.byId.get(target).title}」`)
  } else if ('details' in data) openTask(editing.mainlineId, editing)
  else if ('specific' in data) select('#sheet [name=date]').showPicker()
  else if ('when' in data || 'book' in data) {
    const form = new FormData(sheet)
    const date = data.when ?? form.get('date')
    if ('book' in data && !date) throw new Error('请选择预约日期')
    saveTask({ scheduledDate: date || null, slot: form.get('slot') || null })
    dialog.close()
  } else if (data.manage) {
    managing = view.byId.get(data.manage)
    openSheet(lineSheet(view, managing), 'line')
  } else if ('file' in data || data.restoreLine) {
    if (!data.restoreLine && managing.updatedAt !== view.byId.get(managing.id)?.updatedAt) throw new Error('主线已变更，请重新打开')
    save(archiveLine(board, data.restoreLine || managing.id))
    dialog.close()
  } else if ('fold' in data) {
    const open = folded.delete(data.fold)
    if (!open) folded.add(data.fold)
    rememberFolds()
    button.ariaExpanded = String(open)
    button.lastChild.textContent = open ? '▾' : '▸'
    button.closest('h2').nextElementSibling.inert = !open
  } else if (data.expand) {
    expanded = expanded === data.expand ? null : data.expand
    render()
  } else if (data.add) {
    openTask(data.add)
  } else if (data.remove || data.dropDir) startRemoval(data.remove || data.dropDir, !!data.dropDir)
  else if ('cascade' in data) {
    checkPreview()
    openSheet(`${heading('再次确认删除')}<p>「${escapeText(pending.item.title)}」及刚才列出的全部子项都将删除，历史统计也会改变。此操作无法撤销。</p>
      <div class="actions"><button type="button" data-close>取消</button><button type="button" class="danger" data-confirm-drop>确认全部删除</button></div>`, 'cascade')
  } else if ('preserve' in data || 'confirmDrop' in data) finishRemoval('confirmDrop' in data)
  else if ('confirmTask' in data) {
    checkVersion()
    removeOne('tasks', editing.id)
  } else if ('delete' in data) {
    checkVersion()
    const count = editing.recurrence && taskState(editing, view.date).totalCount
    if (!count) return removeOne('tasks', editing.id)
    openSheet(`${heading('删除周期工单')}<p>已打卡 ${count} 次。删除会移除历史统计，建议暂停以保留记录。</p>
      <div class="actions"><button type="button" ${editing.archivedAt == null ? 'data-archive>暂停周期' : 'data-close>保留暂停'}</button>
      <button type="button" data-confirm-task class="danger">仍然删除</button></div>`, 'cycle')
  } else if ('close' in data) dialog.close()
  else if ('demo' in data) demonstrate()
  else if ('export' in data) download()
  else if ('import' in data) select('input[type=file]').click()
}

sheet.onsubmit = event => {
  event.preventDefault()
  attempt(submit)
}
sheet.onchange = async event => {
  if (event.target.name === 'type') {
    if (event.target.value === 'fixed') select('[data-block=time]').ariaPressed = 'true'
    refreshBuilder()
  }
  if (event.target.name === 'bucket' || event.target.name === 'date') {
    sheet.dataset.rescheduled = 'true'
    if (event.target.name === 'bucket') refreshBuilder()
  }
  if (event.target.name === 'line' && !editing) {
    const tier = view.byId.get(event.target.value).tier
    for (const input of sheet.querySelectorAll('[name=tier]')) input.checked = input.value === tier.id
  }
  const file = event.target.files?.[0]
  if (!file) return
  const picker = event.target
  try {
    const text = await file.text()
    if (!picker.isConnected || !dialog.open) return
    const next = importBackup(board, text, fixedIds, notes)
    save(next.board, next)
    dialog.close()
    notify('已增量合并到本地')
  } catch {
    if (picker.isConnected) showError('导入失败，请检查备份文件或存储空间。原数据已保留。')
  } finally {
    picker.value = ''
  }
}
document.onclick = event => {
  if (event.target.dataset.point) select('#trend-detail').textContent = event.target.dataset.point
  const button = event.target.closest('button')
  if (button) attempt(() => click(button))
  if (event.target === dialog) dialog.close()
  if (event.target === voice) closeVoice()
}
document.addEventListener('keydown', event => {
  if (event.target.dataset?.point && ['Enter', ' '].includes(event.key)) {
    event.preventDefault()
    select('#trend-detail').textContent = event.target.dataset.point
  }
})
function refreshDay() {
  const today = localDate(Date.now())
  if (view && view.date !== today) {
    overdueOpen = false
    for (const period of Object.values(periods)) if (period.cursor === view.date) period.cursor = today
    render()
  }
}
document.addEventListener('visibilitychange', refreshDay)
setInterval(refreshDay, 15000)
window.addEventListener('storage', event => {
  if (event.key === themeKey) theme(event.newValue)
  if (event.key === metaKey || event.key === notesKey) attempt(() => {
    if (event.key === metaKey) fixedIds = event.newValue ? readFixedIds(JSON.parse(event.newValue)) : new Set()
    else notes = event.newValue ? validateNotes(JSON.parse(event.newValue)) : blankNotes()
    render()
  })
  if (event.key === storageKey && event.newValue) attempt(() => {
    const next = mergeSnapshots(board, JSON.parse(event.newValue))
    if (JSON.stringify(next) !== event.newValue) save(next)
    else {
      board = next
      render()
    }
  })
})

for (const node of document.querySelectorAll('[data-icon]')) node.innerHTML = icon(node.dataset.icon)
select('.wave g').innerHTML = wavePaths()
try {
  theme(localStorage.getItem(themeKey))
  const stored = localStorage.getItem(storageKey)
  const state = initialState({ stored, native, demo, meta: localStorage.getItem(metaKey), savedNotes: localStorage.getItem(notesKey) })
  board = state.board
  fixedIds = state.fixedIds
  notes = state.notes
  if (stored) render()
  else save(board, demo ? state : {})
} catch {
  select('main').textContent = '本地数据暂时无法读取，未覆盖原存档。请检查浏览器存储权限与可用空间。'
  select('footer').hidden = true
  select('#backup').disabled = true
}

if (!native && 'serviceWorker' in navigator && ['localhost', '127.0.0.1'].includes(location.hostname)) {
  navigator.serviceWorker.register('./sw.js').catch(() => notify('本机预览缓存不可用'))
}
