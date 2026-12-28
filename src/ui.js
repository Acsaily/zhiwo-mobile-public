import { buckets, bucketOn, dates, dueOn, monday, recurrenceLabel, shift, slots, weekdays } from './domain/calendar.js'
import { activeTaskCount, taskState } from './domain/board.js'
import { resolveTier } from './domain/tiers.js'

const paths = {
  back: 'M20 12H4m7-7-7 7 7 7',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  chat: 'M5 4h14q2 0 2 2v10q0 2-2 2h-9l-6 3v-3q-1 0-1-2V6q0-2 2-2ZM8 9h8M8 13h5',
  copy: 'M9 8h11v13H9zM5 16H4V3h11v1',
  notes: 'M5 3h14a1 1 0 0 1 1 1v11l-6 6H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM14 21v-6h6M8 8h8M8 12h5',
  chart: 'M4 20V12h3v8zM11 20V4h3v16zM18 20V9h3v11z',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-3 0h6',
  repeat: 'M4 11V9a3 3 0 0 1 3-3h13l-3-3m3 3-3 3M20 13v2a3 3 0 0 1-3 3H4l3 3m-3-3 3-3',
  backup: 'M20 10a8 8 0 0 0-14-4L3 9m0-6v6h6m-5 5a8 8 0 0 0 14 4l3-3m0 6v-6h-6',
  sun: 'M12 7a5 5 0 1 0 0 10 5 5 0 1 0 0-10M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',
  moon: 'M20.7 14.5A9 9 0 0 1 9.5 3.3a9 9 0 1 0 11.2 11.2Z',
  calendar: 'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM8 3v4m8-4v4M3 10h18m-13 5h2m4 0h2',
  pulse: 'M2 12h5l3-8 4 16 3-8h5',
  checklist: 'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3ZM7.5 12l3 3 6-6',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  check: 'M5 12l4.5 4.5L19 7',
  plus: 'M5 12h14M12 5v14',
  down: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M18 6 6 18',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 7v5l3 2',
  folder: 'M3 7q0-2 2-2h5l2 3h7q2 0 2 2v8q0 2-2 2H5q-2 0-2-2Z',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  download: 'M12 3v13m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4'
}

export const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
export const escapeText = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')

export function wavePaths() {
  return Array.from({ length: 34 }, (_, index) => {
    const offset = index * 1.5
    return `<path opacity="${0.75 - index * 0.014}" d="M100 ${75 + offset} C175 ${8 + offset}, 204 ${151 - offset}, 267 ${55 + offset * 0.38} S335 ${28 + offset}, 385 ${7 + offset * 1.6}"/>`
  }).join('')
}

function tag(tier) {
  return `<span class="tag" style="--tone:${tier.color}"><i></i><span>${escapeText(tier.title)}</span></span>`
}

const fixedBadge = '<span class="fixed-badge">固定日期</span>'

export function overdueBar(tasks, open = false) {
  if (!tasks.length) return ''
  const rows = open ? tasks.map(task => `<article>
    <div class="late-info"><time>${task.scheduledDate}</time>${task.fixed ? fixedBadge : '弹性工单'}</div>
    <strong>${escapeText(task.title)}</strong>
    <div class="late-actions">${task.fixed
      ? `<button data-toggle="${task.id}">已按时完成·记回原日</button><button data-edit="${task.id}">改期</button>`
      : `<button data-late="today" data-id="${task.id}">顺延到今天</button><button data-late="backlog" data-id="${task.id}">退回待排</button>`}
      <button class="danger" data-abandon="${task.id}">${task.fixed ? '取消' : '放弃'}</button>
    </div></article>`).join('') : ''
  return `<div class="overdue"><button data-overdue aria-expanded="${open}">${icon('clock')}逾期未处理 (${tasks.length})${icon('down')}</button>${rows}</div>`
}

export function taskRow(task, date, child = false, preview = false) {
  const name = escapeText(task.title)
  const { done, count, reached, streak } = taskState(task, date)
  const active = !task.recurrence || (!preview && dueOn(task, date))
  const target = task.counter?.target
  const ready = !done && reached && !task.recurrence
  const cycle = task.recurrence ? `${recurrenceLabel(task.recurrence)}${task.archivedAt != null ? ' · 暂停' : streak ? ` · ${streak} 连胜` : ''}` : ''
  const remaining = (Date.parse(task.scheduledDate) - Date.parse(date)) / 86400000
  return `<div class="task ${done ? 'done' : ''} ${ready ? 'ready' : ''}">
    <button class="toggle" data-toggle="${task.id}" aria-pressed="${done}" ${!active || (task.recurrence && reached) ? 'disabled' : ''} aria-label="${done ? '取消完成' : '完成'} ${name}"><span>${done ? icon('check') : !active ? icon('clock') : ''}</span></button>
    <button class="edit" data-edit="${task.id}" aria-label="调整排期 ${name}">
      <span class="title">${name}</span>
      <span class="meta">
        ${task.fixed ? fixedBadge : ''}
        ${tag(task.tier)}
        ${child ? `<span>${task.scheduledDate ?? '待排'}</span>` : `<span class="owner">${escapeText(task.lineTitle)}</span>`}
        ${remaining > 1 ? `<span class="badge">${task.scheduledDate.slice(5)} · 还有 ${remaining} 天</span>` : ''}
        ${task.slot ? `<span>${task.slot}</span>` : ''}
        ${cycle ? `<span class="cycle">${icon('repeat')}${cycle}${preview ? ' · 明日预览' : ''}</span>` : ''}
        ${target || count ? `<span class="badge">${target ? `${count} / ${target} 次` : `已推 ${count} 次`}${ready ? ' · 勾选结项' : ''}</span>` : ''}
      </span>
      ${target ? `<span class="track"><i style="width:${Math.min(100, 100 * count / target)}%"></i></span>` : ''}
    </button>
    ${!done && active && task.archivedAt == null ? `<button class="push" data-push="${task.id}" aria-label="推进 ${name}">+1</button>` : ''}
  </div>`
}

export function lineCard(line, expanded, date) {
  const { done, total, percent } = line.progress
  return `<article style="--tone:${line.tier.color}">
    <button class="manage" data-manage="${line.id}" aria-label="主线轻设置">⋯</button>
    <button class="line" data-expand="${line.id}" aria-expanded="${expanded}">
      <span class="line-top"><span class="line-icon">${icon('layers')}</span>
        <span class="line-title"><strong>${escapeText(line.title)}</strong>${tag(line.tier)}<small>累计推进 ${line.pushes} 次</small></span>
        <span class="ratio"><strong>${done}</strong> / ${total}</span>${icon('down')}
      </span>
      <span class="track"><i style="width:${percent}%"></i></span>
    </button>
    ${line.archivedAt != null ? `<div class="actions"><button data-restore-line="${line.id}">恢复</button><button class="danger" data-remove="${line.id}">彻底删除</button></div>` : ''}
    ${expanded ? `<div class="children">
      ${line.tasks.map(task => taskRow(task, date, true)).join('')}
      ${line.archivedAt == null ? `<button type="button" data-add="${line.id}">${icon('plus')}给这条主线加一条工单</button>` : ''}
    </div>` : ''}
  </article>`
}

export function heading(title) {
  return `<div class="handle"></div><div class="sheet-top"><h2 id="sheet-title" tabindex="-1">${title}</h2><button type="button" data-close aria-label="关闭">${icon('close')}</button></div>`
}

function input(placeholder, value = '') {
  return `<input required maxlength="120" id="title" aria-label="${placeholder}" placeholder="${placeholder}" value="${escapeText(value)}">`
}

function options(name, values, labels, selected) {
  return `<div class="dates">${values.map((value, index) =>
    `<label><input type="radio" name="${name}" value="${value}" ${selected === value ? 'checked' : ''}>${labels[index]}</label>`).join('')}</div>`
}

function choice(name, rows, selected) {
  return `<div class="choices">${rows.map(row => `<label style="--tone:${row.tier?.color ?? row.color}"><input type="radio" name="${name}" value="${row.id}" ${row.id === selected ? 'checked' : ''}><i></i><span>${escapeText(row.title)}</span></label>`).join('')}</div>`
}

function movePicker(view, task) {
  const current = view.byId.get(task.mainlineId)
  const groups = view.groups.map(group => {
    const lines = group.lines.filter(line => line.archivedAt == null)
    if (!lines.length) return ''
    return `<div class="move-group"><small>${escapeText(group.title)}</small><div>${lines.map(target).join('')}</div></div>`
  })
  function target(line) {
    return `<button type="button" data-move="${line.id}" aria-pressed="${current?.id === line.id}">${escapeText(line.title)}</button>`
  }
  return `<button type="button" data-move-picker aria-expanded="false" aria-controls="move-targets">
      所属主线：<span>${escapeText(current?.title ?? '待归属')}</span><b>· 挪主线 ▾</b></button>
    <div id="move-targets" hidden>
      ${groups.join('') || `${newLineField()}<button type="button" data-create-target>新建并改派</button>`}
      <label class="inherit"><input type="checkbox" name="inheritTier">同时改用新主线价值度</label>
    </div>`
}

export function scheduleSheet(task, view) {
  const today = view.date
  const quick = [['今天', today], ['明天', shift(today, 1)], ['待排', ''], ['后天', shift(today, 2)], ['下周一', shift(monday(today), 7)]]
  return `${heading('调整排期')}<p class="subject">${task.fixed ? fixedBadge : tag(task.tier)}${escapeText(task.title)}</p>
    ${task.recurrence ? '<p class="migration">改期将调整整个周期的起始日，保留已有打卡。</p>' : ''}
    <div class="quick">${quick.filter(([, date]) => date || !task.fixed).map(([label, date]) => `<button type="button" data-when="${date}" aria-pressed="${date === (task.scheduledDate ?? '')}">${label}</button>`).join('')}
      <button type="button" data-specific>${icon('calendar')}指定日期</button></div>
    <div class="pick"><input name="date" type="date" aria-label="选指定日期" value="${task.scheduledDate ?? today}"><button type="button" data-book>预约</button></div>
    ${options('slot', ['', ...slots], ['不限', ...slots], task.slot ?? '')}
    ${movePicker(view, task)}
    <div class="actions secondary"><button type="button" data-details>编辑工单详情 / 周期 / 价值度 ›</button><button type="button" class="danger" data-delete>删除</button></div>`
}

function newLineField() {
  return `<label class="new-line">新主线名称<input name="newLine" maxlength="120" placeholder="输入名称，就地新建"></label>`
}

export function taskSheet(view, selected, task, editing, locked) {
  const tier = resolveTier(view.tiers, task?.valueTierId ?? view.byId.get(selected)?.tier.id)
  const keepTier = editing?.tier.deletedAt != null && task?.valueTierId === editing.valueTierId
  const bucket = locked || (task?.scheduledDate && task.scheduledDate < view.date) ? 'scheduled'
    : task?.scheduledDate === undefined ? task?.bucket ?? 'today' : bucketOn(task, view.date)
  const rule = task?.recurrence
  const counter = task?.counter
  const days = rule?.weekdays ?? (rule?.kind === 'daily' ? [1, 2, 3, 4, 5, 6, 7] : [2, 4, 6])
  const blocks = [
    ['value', '价值度', false], ['time', '排期', !!locked || !!task?.fixed || bucket !== 'today'],
    ['cycle', '周期', !!rule], ['line', '主线', false]
  ]
  const stats = editing?.recurrence && taskState(editing, view.date)
  return `${heading(editing ? '编辑工单' : '新建工单')}
    <div class="writing">${input('一句话写下工单…', task?.title)}<button type="button" data-mic aria-label="语音输入">${icon('mic')}</button></div>
    ${options('type', ['flexible', 'fixed'], ['弹性工单', '固定日期事件'], task?.fixed ? 'fixed' : 'flexible')}
    ${!editing && !view.active.length ? `<p class="migration">暂无活跃主线，请先为这张工单新建主线。</p>${newLineField()}` : ''}
    <button class="primary">${icon('check')}${editing ? '保存修改' : '立即记下'}</button>
    <div class="blocks">${blocks.map(([key, label, on]) => `<button type="button" data-block="${key}" aria-pressed="${on}">${icon('plus')}${label}</button>`).join('')}</div>
    <fieldset id="value" hidden><legend>价值度${keepTier ? ` · 保留已停用的${escapeText(editing.tier.title)}` : ''}</legend>${choice('tier', view.tiers, keepTier ? null : tier.id)}</fieldset>
    <fieldset id="time" hidden><legend>${icon('clock')}排期与时段</legend>
      ${locked ? '<input type="hidden" name="bucket" value="scheduled">' : options('bucket', buckets, dates, bucket)}
      <input name="date" type="date" aria-label="指定日期" value="${locked || task?.scheduledDate || view.date}" ${locked ? 'readonly' : ''}>
      ${options('slot', ['', ...slots], ['不限', ...slots], task?.slot ?? '')}
    </fieldset>
    <fieldset id="cycle" hidden><legend>${icon('repeat')}周期重复</legend>
      <div class="patterns">${[['off', '关闭'], ['daily', '每天'], ['weekly', '每周'], ['interval', '每隔 N 天']].map(([key, name]) =>
        `<button type="button" data-pattern="${key}">${name}</button>`).join('')}</div>
      <div id="week" data-kind="${rule?.kind ?? 'off'}">${[...weekdays].map((name, index) => `<button type="button" data-day="${index + 1}" aria-pressed="${days.includes(index + 1)}">${name}</button>`).join('')}</div>
      <div class="amount" id="interval">每隔 <input name="interval" aria-label="间隔天数" type="text" inputmode="numeric" value="${rule?.everyDays ?? 2}"> 天重复</div>
    </fieldset>
    <fieldset id="line" hidden><legend>${icon('layers')}所属主线</legend>${choice('line', view.lines.filter(line => !line.archivedAt || line.id === selected), selected)}</fieldset>
    ${editing || counter?.target ? `<div class="amount">推进目标<input name="target" type="text" inputmode="numeric" aria-label="目标次数" placeholder="不限" value="${counter?.target ?? ''}">次</div>` : ''}
    ${editing ? `<div class="amount">日历简写<input name="short" aria-label="日历简写" placeholder="自动" maxlength="4" value="${escapeText(task.shortLabel ?? '')}"></div>` : ''}
    ${stats ? `<button type="button" data-archive>${editing.archivedAt == null ? '暂停' : '恢复'}周期 · 已打卡 ${stats.totalCount} 次</button>` : ''}`
}

export function voiceSheet() {
  const examples = ['1月15号去体检', '每周二四六晚上去健身', '高价值下个月5号交报告']
  return `<div class="handle"></div><div class="sheet-top"><h2 id="voice-title">语音听写</h2><button data-cancel aria-label="取消">${icon('close')}</button></div>
    <div class="sound">${Array.from({ length: 29 }, (_, index) => `<i style="height:${8 + 45 * Math.abs(Math.sin(index * 1.3)) * Math.sin(Math.PI * index / 28)}px;animation-delay:-${index * 75}ms"></i>`).join('')}</div>
    <div id="listening" role="status"></div>
    <div class="writing"><input id="spoken" maxlength="240" aria-label="口语输入" placeholder="输入或粘贴一句口语…"><button data-listen aria-label="开始或停止听写">${icon('mic')}</button></div>
    <div id="parsed" aria-live="polite"></div>
    <div class="examples"><small>试说一句</small>${examples.map(example => `<button data-example>${icon('mic')}${example}</button>`).join('')}</div>
    <div class="actions"><button data-adjust>微调积木</button><button class="primary" data-accept>${icon('check')}立即记下</button></div>`
}

export function directionsSheet(view, archived) {
  const rows = view.directions.map((row, index) => {
    const count = view.groups[index].lines.filter(line => line.archivedAt == null).length
    return `<div class="direction-row">
      <button type="button" class="direction" style="--tone:${row.color}" data-direction-edit="${row.id}">
        <strong>${escapeText(row.title)}</strong><small>${count} 条主线</small></button>
      <button type="button" data-sort="${row.id}" data-delta="-1" aria-label="上移" ${index ? '' : 'disabled'}>↑</button>
      <button type="button" data-sort="${row.id}" data-delta="1" aria-label="下移" ${index + 1 === view.directions.length ? 'disabled' : ''}>↓</button>
    </div>`
  }).join('')
  return `${heading('发展方向')}<p class="migration">点名称编辑或归档，使用箭头调整顺序</p>
    ${rows}${archived.length ? `<details><summary>已归档（${archived.length}）</summary>${archived.map(row =>
      `<div class="direction-row"><span class="direction" style="--tone:${row.color}">${escapeText(row.title)}</span>
      <button type="button" data-direction-archive="${row.id}">恢复</button><button type="button" class="danger" data-drop-dir="${row.id}">删除</button></div>`).join('')}</details>` : ''}
    <button class="primary" type="button" data-direction-edit="">＋ 新建发展方向</button>`
}

export function directionSheet(row) {
  return `${heading(row ? '编辑发展方向' : '新建发展方向')}${input('输入方向名称', row?.title)}
    <label class="direction-row">方向色标<input type="color" name="color" value="${row?.color ?? '#55d6ff'}"></label>
    <button class="primary">${row ? '保存修改' : '创建方向'}</button>
    ${row ? `<p class="migration">归档后，名下主线会显示在未归类方向，工单全部保留。</p>` : ''}
    <div class="actions"><button type="button" data-directions>返回列表</button>
      ${row ? `<button type="button" data-direction-archive="${row.id}">归档方向</button><button type="button" class="danger" data-drop-dir="${row.id}">删除</button>` : ''}</div>`
}

export function lineSheet(view, line, parent = '') {
  const retired = line?.directionId && !view.directions.some(row => row.id === line.directionId)
  return `${heading(line ? '主线轻设置' : '新建主线')}${input('输入主线名称', line?.title)}
    <fieldset><legend>价值度${line?.tier.deletedAt != null ? ` · 保留已停用的${escapeText(line.tier.title)}` : ''}</legend>${choice('tier', view.tiers, line?.tier.id ?? view.tiers[0].id)}</fieldset>
    ${view.directions.length || retired ? `<fieldset><legend>所属方向</legend>${choice('direction',
      [...(retired ? [{ id: line.directionId, title: '原方向已归档（恢复后自动归队）', color: '#8297b5' }] : []),
        { id: '', title: '不归属方向', color: '#8297b5' }, ...view.directions], line?.directionId ?? parent)}
      ${line ? `<p class="migration" role="status">本主线下 ${activeTaskCount(line)} 条活跃工单将一并归入所选方向</p>` : ''}</fieldset>` : ''}
    <button class="primary">${line ? '保存修改' : '创建主线'}</button>
    ${line ? `<div class="actions"><button type="button" data-file>${line.archivedAt != null ? '恢复主线' : '归档主线'}</button><button type="button" class="danger" data-remove="${line.id}">删除</button></div>` : ''}`
}

export function removalSheet(view, item, direction) {
  const lines = direction ? view.lines.filter(line => line.directionId === item.id) : [item]
  const tasks = lines.flatMap(line => line.tasks)
  const paused = tasks.filter(task => task.archivedAt != null).length
  const done = tasks.filter(task => task.archivedAt == null && taskState(task, view.date).done).length
  const archived = lines.filter(line => line.archivedAt != null).length
  const targets = view.active.filter(line => line.id !== item.id)
  const destination = line => view.groups.find(group => group.lines.includes(line)).title
  return `${heading(direction ? '删除方向' : '删除主线')}<strong>${escapeText(item.title)}</strong>
    ${direction ? `<p>活跃主线 ${lines.length - archived} 条 · 已归档 ${archived} 条<br>活跃工单 ${tasks.length - paused} 条 · 已暂停 ${paused} 条</p>` : ''}
    <p>共 ${tasks.length} 条工单 · 待办 ${tasks.length - done - paused} / 已完成 ${done} / 暂停 ${paused}</p>
    ${tasks.length ? `<details><summary>查看涉及的工单</summary>${tasks.map(task => `<p>${task.archivedAt != null ? '暂停' : taskState(task, view.date).done ? '已完成' : '待办'} · ${escapeText(task.title)}</p>`).join('')}</details>` : ''}
    ${direction ? '<p class="migration">默认保留所有主线和工单，主线移至未归类。</p>' :
      `<p class="migration">默认迁移工单，保留打卡、推进、排期和价值度。</p>${targets.length
        ? choice('targetLine', targets.map(line => ({ ...line, title: `${destination(line)} / ${line.title}` })), targets[0].id) : newLineField()}`}
    <button class="primary" type="button" data-preserve>${direction ? '仅删方向，保留主线' : '迁移工单后删除主线'}</button>
    <button class="danger" type="button" data-cascade>连同${direction ? ` ${lines.length} 条主线和` : ''} ${tasks.length} 条工单一起删除…</button>`
}

export function backupSheet(tiers, value = false, disabled = []) {
  const top = `${heading('离线设置')}<div class="segments"><button type="button" data-settings="backup" aria-pressed="${!value}">导入与备份</button><button type="button" data-settings="value" aria-pressed="${value}">价值度模块</button></div>`
  if (value) return `${top}${tiers.map(tier => `<div class="tier-row">
    <input type="color" aria-label="档位颜色" value="${tier.color}"><input maxlength="12" aria-label="档位名称" value="${escapeText(tier.title)}">
    <button type="button" data-save-tier="${tier.id}">保存</button><button type="button" data-disable="${tier.id}" ${tiers.length === 1 ? 'disabled' : ''}>停用</button>
    ${tiers.length > 1 ? `<button type="button" data-merge-tier="${tier.id}">合并</button>` : ''}</div>`).join('')}
    <div class="tier-row"><input type="color" aria-label="新增颜色" value="#f687b3"><input maxlength="12" placeholder="新档位名称" aria-label="新档位名称"><button type="button" data-save-tier="">新增</button></div>
    <small>停用仅停止新选，历史和颜色不变。合并会更改历史归属。</small>
    ${disabled.length ? '<h3>已停用</h3>' : ''}${disabled.map(tier => `<div class="tier-row">${tag(tier)}
      <button type="button" data-restore-tier="${tier.id}">恢复</button><button type="button" data-merge-tier="${tier.id}">合并历史</button></div>`).join('')}`
  return `${top}
    <p>数据仅保存在本机。JSON 备份包含工单、固定日期标记、速记和便签。导入会合并记录，保留删除标记。</p>
    <div class="backups">
      <button type="button" data-export>${icon('download')}导出 JSON</button>
      <button type="button" data-import>${icon('upload')}导入 JSON</button>
      <input type="file" accept=".json,application/json" hidden>
    </div>
    <p>离线演练使用独立样例，验证方向、主线和工单推进记录能否完整合并，不改变本机工单。</p>
    <button type="button" class="primary" data-demo>${icon('backup')}演练工单合并</button>
    <output id="receipt"></output>`
}
