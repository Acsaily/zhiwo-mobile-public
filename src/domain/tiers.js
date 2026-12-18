export const defaults = [
  ['high', '高价值', '#55d6ff'], ['growth', '成长积累', '#b29aff'],
  ['daily', '日常维持', '#4ddab2'], ['leisure', '轻松低耗', '#ffb674']
].map(([id, title, color]) => ({
  id, title, color, createdAt: '1970-01-01T00:00:00.000Z', updatedAt: '1970-01-01T00:00:00.000Z', deletedAt: null
}))

export function activeTiers(board) {
  const rows = board.valueTiers?.length ? board.valueTiers : defaults
  const order = defaults.map(tier => tier.id)
  const rank = tier => order.includes(tier.id) ? order.indexOf(tier.id) : order.length
  const tiers = rows.filter(row => row.deletedAt === null).sort((first, second) => rank(first) - rank(second))
  return tiers.length ? tiers : [defaults[2]]
}

export function resolveTier(tiers, id) {
  return tiers.find(tier => tier.id === id) ?? tiers.find(tier => tier.id === 'daily') ?? tiers[0]
}

export function tierFields(title, color) {
  if (!title.trim() || title.trim().length > 12) throw new Error('档位名称需为 1 至 12 个字')
  if (!/^#[a-f\d]{6}$/i.test(color)) throw new Error('请选择有效颜色')
  return { title: title.trim(), color }
}
