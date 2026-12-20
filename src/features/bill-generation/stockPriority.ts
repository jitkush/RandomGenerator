import type { StockItem } from '../../domain/inventory'

export function prioritizeStock(items: StockItem[], latestApprovedBill: number) {
  if (!Number.isSafeInteger(latestApprovedBill) || latestApprovedBill < 0) {
    throw new RangeError('Invalid approved bill sequence')
  }
  const band = ({ lastApprovedBill: last }: StockItem) =>
    last === null ? Infinity : Math.floor((latestApprovedBill - last) / 5)
  for (const { lastApprovedBill: last } of items) {
    if (last !== null && (!Number.isSafeInteger(last) || last < 0 || last > latestApprovedBill)) {
      throw new RangeError('Invalid bill history')
    }
  }
  return items.filter(item => item.quantity > 0).sort((a, b) =>
    b.quantity - a.quantity || band(b) - band(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}

export const lowStockLimit = 10
export const lowUnitLimit = 2
