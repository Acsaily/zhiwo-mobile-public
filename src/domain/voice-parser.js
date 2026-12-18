import { bucketOn, dateOnly, localDate, moveMonth, recurrenceLabel, scheduledDate, shift, weekdays } from './calendar.js'
import { defaults } from './tiers.js'

function numberOf(text) {
  if (/^\d+$/.test(text)) return Number(text)
  const digits = '零一二三四五六七八九'
  const parts = text.replaceAll('两', '二').split('十')
  if (parts.length === 1) return digits.indexOf(text.replace('两', '二'))
  if (parts.length !== 2 || parts.some(part => part.length > 1)) return 0
  return (parts[0] ? digits.indexOf(parts[0]) : 1) * 10 + digits.indexOf(parts[1])
}

function matchLine(text, lines) {
  const available = lines.filter(line => line.deletedAt == null && line.title.trim())
  const exact = available.filter(line => text.includes(line.title)).sort((first, second) => second.title.length - first.title.length)
  if (exact.length) return { line: exact[0], keyword: exact[0].title }
  const partial = available.map(line => {
    const title = line.title.replace(/(?:计划|项目|主线)$/, '')
    const keyword = [title, title.slice(0, 2), title.slice(-2)].find(word => word.length >= 2 && text.includes(word))
    return { line, keyword }
  }).filter(match => match.keyword)
  return new Set(partial.map(match => match.line.title)).size === 1 ? partial[0] : {}
}

export function parseVoice(input, lines = [], today = localDate(Date.now()), tiers = defaults) {
  let text = String(input ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim()
  const matchedTags = []
  const active = lines.filter(row => row.archivedAt == null && row.deletedAt == null)
  const archived = lines.filter(row => row.archivedAt != null && row.deletedAt == null)
  const match = matchLine(text, active)
  const retired = matchLine(text, archived)
  const archivedOnly = retired.line && (!match.line || (retired.keyword === retired.line.title && retired.keyword.length > match.keyword.length))
  const { line, keyword } = archivedOnly ? retired : match
  const candidates = line ? (archivedOnly ? archived : active).filter(row => row.title === line.title).map(row => row.id) : []
  if (line && (keyword === line.title || text.includes(`${keyword}主线`))) text = text.replace(keyword, '')
  let bucket = 'today'
  let slot = null
  let recurrence = null
  let counter = null
  let date
  let valueTierId
  const aliases = [['成长', 'growth'], ['日常', 'daily'], ['休闲', 'leisure'], ['高价值', 'high']]
  const keywords = [...tiers.map(tier => [tier.title, tier.id]), ...aliases].sort(([first], [second]) => second.length - first.length)
  for (const [word, id] of keywords) {
    const tier = tiers.find(row => row.id === id)
    if (!tier || !text.includes(word)) continue
    valueTierId = id
    matchedTags.push(tier.title)
    text = text.replace(word, '')
    break
  }
  text = text.replace(/(?:下个?月|([0-9一二三四五六七八九十]+)月)([0-9一二三四五六七八九十]+)[号日]/, (word, month, day) => {
    const next = moveMonth(today, 1)
    const year = Number(today.slice(0, 4))
    const suffix = `-${String(month ? numberOf(month) : Number(next.slice(5, 7))).padStart(2, '0')}-${String(numberOf(day)).padStart(2, '0')}`
    const candidate = month ? (year + suffix < today ? year + 1 : year) + suffix : next.slice(0, 4) + suffix
    if (!dateOnly(candidate)) return word
    date = candidate
    matchedTags.push(date)
    return ''
  })
  text = text.replace(/今天|明天|后天|待排|以后再说|今晚|明晚|今早|明早/, word => {
    if (date) return word
    if (word.startsWith('明')) bucket = 'tomorrow'
    if (word === '后天') date = shift(today, 2)
    if (/待排|以后/.test(word)) bucket = 'backlog'
    if (word.endsWith('晚')) slot = '晚上'
    if (word.endsWith('早')) slot = '上午'
    matchedTags.push(word === '后天' ? word : { today: '今天', tomorrow: '明天', backlog: '待排' }[bucket])
    return ''
  })
  date ??= scheduledDate(bucket, today)
  bucket = bucketOn({ scheduledDate: date }, today)
  text = text.replace(/早上|上午|下午|晚上/, word => {
    slot = word === '早上' ? '上午' : word
    return ''
  })
  if (slot) matchedTags.push(slot)
  text = text.replace(/每天|每日|每?周末|每?工作日|每?周([一二三四五六日天1-7](?:[·、,和 ]*周?[一二三四五六日天1-7])*)|每隔?(\d+|[一二两三四五六七八九十]+)天/, (word, days, interval) => {
    if (interval) {
      const everyDays = numberOf(interval)
      if (everyDays < 1 || everyDays > 9999) return word
      recurrence = { kind: 'interval', everyDays, anchorDate: date ?? today }
    } else if (word === '每天' || word === '每日') recurrence = { kind: 'daily' }
    else {
      const sequence = days ?? (word.endsWith('周末') ? '六日' : '一二三四五')
      const values = [...sequence.replaceAll('天', '日')].map(day => Number(day) || weekdays.indexOf(day) + 1)
      recurrence = { kind: 'weekly', weekdays: [...new Set(values.filter(Boolean))].sort() }
    }
    matchedTags.push(recurrenceLabel(recurrence))
    return ''
  })
  text = text.replace(/(?:推进计数|记录次数|(?:\+1(?!\d)|加一(?!次))(?:计数)?)/g, () => {
    counter = { mode: 'open' }
    return ''
  })
  text = text.replace(/(?:目标(?:是|为)?|共)?\s*(\d+|[一二两三四五六七八九十]+)\s*(次|讲|篇)/, (word, amount) => {
    if (word.trim() === '一次') return word
    const target = numberOf(amount)
    if (target < 1 || target > 9999) return word
    counter = { mode: 'target', target }
    return ''
  })
  if (counter) matchedTags.push(counter.target ? `目标 ${counter.target} 次` : '推进 +1')
  if (line && !archivedOnly) matchedTags.push(line.title)
  const title = text.replace(/(?:挂到|归到|放在|加入|挂靠|属于)?(?:这条)?主线/g, '')
    .replace(/^[ ,，:、。!]*(?:(?:请|帮我|给我|提醒我|我想要?|我要|记一下|记下|安排一下|新建工单|推一下|推进|开始|的)[ ,，:、。!]*)*/, '')
    .replace(/[ ,，、。!;]*(?:吧|啊|一下)?[ ,，、。!;]*$/, '').trim()
  return { title, bucket, scheduledDate: date, valueTierId, slot, recurrence, counter, matchedTags,
    lineId: !archivedOnly && candidates.length === 1 ? candidates[0] : null,
    choices: !archivedOnly && candidates.length > 1 ? candidates : [], archived: archivedOnly ? candidates : [] }
}
