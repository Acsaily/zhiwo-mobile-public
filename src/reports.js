import { dateRange, monday, shortLabel, weekdays } from './domain/calendar.js'
import { calendarDays, periodDates, statistics } from './domain/insights.js'
import { escapeText, icon } from './ui.js'

function toolbar(options, mode, caption) {
  return `<div class="segments">${Object.entries(options).map(([key, label]) =>
    `<button data-mode="${key}" aria-pressed="${key === mode}">${label}</button>`).join('')}</div>
    ${mode === 'all' ? '' : `<div class="period"><button data-step="-1" aria-label="上一期">‹</button>
      <strong>${caption}</strong><button data-step="1" aria-label="下一期">›</button>
      <button data-reset>回今天</button></div>`}`
}

const monthDay = date => date.slice(5).replace('-', '/')
const weekday = date => weekdays[(new Date(date).getUTCDay() + 6) % 7]
const periodTitle = (range, dates) => range === 'month'
  ? `${dates[0].slice(0, 4)} 年 ${Number(dates[0].slice(5, 7))} 月`
  : `${monthDay(dates[0])} — ${monthDay(dates.at(-1))}`

function capsule({ task, completed, pushes }) {
  const mark = completed ? '✓' : pushes ? '+1' : ''
  const label = [...shortLabel(task)].slice(0, mark ? 3 : 4).join('')
  return `<span class="capsule ${completed ? 'finished' : ''}" style="--tone:${task.tier.color}">${escapeText(label)}<b>${mark}</b></span>`
}

function details(entries) {
  return entries.map(({ task, completed, pushes, planned }) =>
    `<button class="entry" data-edit="${task.id}" style="--tone:${task.tier.color}"><i></i><span>${escapeText(task.title)}</span>
      ${task.slot ? `<small>${task.slot}</small>` : ''}
      ${pushes ? `<em>+${pushes} 推进</em>` : ''}${completed ? '<em>✓ 已完</em>' : planned ? '<em>待做</em>' : ''} ›</button>`).join('')
    || '<small class="quiet">暂无安排</small>'
}

function dayButton(date, entries, selected, today, month) {
  const dots = entries.reduce((sum, row) => sum + Number(row.completed) + row.pushes, 0)
  const preview = [...entries].sort((first, second) => Number(second.pushes > 0 && !second.completed) - Number(first.pushes > 0 && !first.completed))
  return `<button class="day ${today === date ? 'current' : ''}" data-date="${date}" aria-pressed="${selected === date}">
    <strong>${Number(date.slice(-2))}</strong>
    ${month ? preview.slice(0, 2).map(capsule).join('') + (entries.length > 2 ? `<small>+${entries.length - 2}</small>` : '')
      : `<span class="dots">${'•'.repeat(Math.min(dots, 5))}</span>`}
  </button>`
}

export function calendarPage(view, mode, selected) {
  const month = mode === 'month'
  const period = periodDates(mode, selected)
  const first = monday(period[0])
  const length = period.length + (Date.parse(period[0]) - Date.parse(first)) / 86400000
  const grid = dateRange(first, Math.ceil(length / 7) * 7)
  const days = calendarDays(view, grid)
  const book = `<button class="reserve" data-reserve="${selected}">${icon('plus')}给这天预约工单</button>`
  return `${toolbar({ month: '月视图', week: '周视图' }, mode, periodTitle(mode, period))}
    <div class="grid ${mode}">${[...weekdays].map(day => `<small>${day}</small>`).join('')}
      ${grid.map(date => month && !period.includes(date) ? '<span></span>' : dayButton(date, days.get(date), selected, view.date, month)).join('')}
    </div>
    ${(month ? [selected] : grid).map(date => `<article class="day-card ${date === selected ? 'selected' : ''}">
      <div class="section-title"><strong>${monthDay(date)} · 周${weekday(date)}</strong>${date === selected ? book : ''}</div>
      ${details(days.get(date))}</article>`).join('')}`
}

const percent = share => `${Math.round(share * 100)}%`

function chart(points, range) {
  const years = range === 'all' && points[0].date.slice(0, 4) !== points.at(-1).date.slice(0, 4)
  const peak = Math.max(2, ...points.flatMap(point => [point.done, point.pushes]))
  const plot = years ? Math.max(286, points.length * 15) : 286
  const width = plot / points.length
  const band = Math.min(20, width * .5)
  const center = index => 20 + width * (index + .5)
  const top = amount => 96 - amount * 83 / peak
  const series = points.map((point, index) => `${center(index)},${top(point.pushes)}`)
  const ticks = [...new Set([0, Math.ceil(peak / 2), peak])]
  return `<div class="chart-scroll"><svg class="chart" style="min-width:${plot > 286 ? plot + 34 : 0}px" viewBox="0 0 ${plot + 34} 128" role="group" aria-label="完成柱状图和推进折线图">
    ${ticks.map(value => `<path d="M20 ${top(value)}h${plot}" stroke="var(--rail)" stroke-dasharray="3 3"/><text x="7" y="${top(value) + 4}">${value}</text>`).join('')}
    ${points.map((point, index) => {
      const label = years ? point.date.slice(2, 7).replace('-', '/') : range === 'week' ? `周${weekday(point.date)}` : range === 'month' ? Number(point.date.slice(-2)) : monthDay(point.date)
      const tick = years ? !index || points[index - 1].date.slice(0, 4) !== point.date.slice(0, 4)
        : range === 'week' || index % Math.ceil(points.length / 6) === 0
      return `<rect x="${center(index) - band / 2}" y="${top(point.done)}" width="${band}" height="${96 - top(point.done)}" rx="3" fill="var(--accent)"/>
        ${tick ? `<text x="${center(index)}" y="${years && index % 2 ? 124 : 111}">${label}</text>` : ''}`
    }).join('')}
    <polyline points="${series.join(' ')}" fill="none" stroke="var(--curve)" stroke-width="2.3" stroke-linejoin="round"/>
    ${points.map((point, index) => `<circle cx="${center(index)}" cy="${top(point.pushes)}" r="${points.length > 14 ? 2 : 3.4}" fill="var(--panel)" stroke="var(--curve)" stroke-width="2"><title>${point.date} 完成 ${point.done} 推进 ${point.pushes}</title></circle>`).join('')}
    ${points.map((point, index) => {
      const detail = `${point.date} 至 ${point.end ?? point.date} · 完成 ${point.done} · 推进 ${point.pushes}`
      return `<path d="M${center(index) - width / 2} 0h${width}v101h-${width}Z" fill="transparent" tabindex="0" role="button" aria-label="${detail}" data-point="${detail}"/>`
    }).join('')}
  </svg></div><output id="trend-detail" aria-live="polite">点柱或折线查看时段明细</output>`
}

export function statsPage(view, range, cursor, selected) {
  const report = statistics(view, range, cursor, selected)
  const { tiers, lines, streaks, trend } = report
  const focus = tiers.find(tier => tier.id === selected)
  const high = escapeText(tiers.find(tier => tier.id === 'high')?.title ?? '高价值')
  const output = report.done + report.pushes
  const volumes = new Map(lines.map(line => [line.id, line.done + line.pushes]))
  const distribution = view.directions.length && output ? view.groups.map(group => {
    const count = group.lines.reduce((total, line) => total + volumes.get(line.id), 0)
    return count ? `<span class="direction" style="--tone:${group.color}">${escapeText(group.title)} ${percent(count / output)}</span>` : ''
  }).join('') : ''
  const title = range === 'all' ? '' : periodTitle(range, periodDates(range, cursor))
  return `${toolbar({ week: '本周', month: '本月', all: '全部' }, range, title)}
    <article class="kpi">${[['完成工单', report.done], ['推进 +1', report.pushes], [`${high}占比`, percent(report.high)]].map(([label, count]) =>
      `<div><small>${label}</small><strong>${count}</strong></div>`).join('')}</article>
    <article class="panel">
      <div class="section-title"><button class="overview-trigger" data-overview>价值构成<small>${focus ? '恢复总览' : `${output} 次产出`}</small></button>
        <button class="reserve" data-settings="value">自定义分类</button></div>
      <div class="stack">${tiers.map(tier => `<i style="width:${tier.share * 100}%;background:${tier.color};opacity:${!focus || focus === tier ? 1 : .24}"></i>`).join('')}</div>
      <div class="legend">${tiers.map(tier => `<button data-tier="${tier.id}" aria-pressed="${focus === tier}" style="--tone:${tier.color}"><i></i><span>${escapeText(tier.title)}</span><b>${percent(tier.share)}</b></button>`).join('')}</div>
    </article>
    <article class="panel">
      <div class="section-title"><strong>产出趋势</strong><small>${focus ? escapeText(focus.title) : '全档位'} · ${report.step === 1 ? '每日' : `每段 ≤ ${report.step} 天`}</small>
        <div class="keys"><span>完成</span><span>推进 +1</span></div></div>${chart(trend, range)}
    </article>
    <article class="panel"><div class="section-title">主线投入<small>完成 / 推进</small></div>
      ${lines.map(line => `<div class="ranking"><span>${escapeText(line.title)}</span><div class="stack"><i style="width:${100 * line.done / (output || 1)}%"></i><i style="width:${100 * line.pushes / (output || 1)}%"></i></div>${line.done} / ${line.pushes}</div>`).join('')}
      ${distribution ? `<div class="distribution">方向分布${distribution}</div>` : ''}
    </article>
    <article class="panel"><div class="section-title">周期习惯<small>当前连胜</small></div>
      ${streaks.map(row => `<div class="ranking"><span>${escapeText(row.title)}</span><b>${row.streak} 天</b></div>`).join('') || '<small>暂无周期工单</small>'}
    </article>`
}
