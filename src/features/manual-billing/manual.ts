import { recommendBills } from '../bill-generation/candidateSearch'
import { billTotals, grossPaise } from '../bill-generation/billMath'
import { indexStock } from '../bill-generation/billValidation'
import { prepare } from '../bill-generation/billFlow'
import type { Inventory, InventoryStore } from '../stock-upload/inventoryStore'

export type Selection = { productId: string, productName: string, price: number, qty: number }
export type PickLine = { id: string, quantity: number, salePricePaise: number }
const max = BigInt(Number.MAX_SAFE_INTEGER)
export function assess(state: Inventory, target: number, picks: readonly PickLine[]) {
  const gross = grossPaise(target)
  const net = (gross * 100n + 51n) / 103n
  const stock = indexStock(state.master)
  if (gross > max || picks.length > 12 || new Set(picks.map(p => p.id)).size !== picks.length)
    throw Error('Check target and select at most 12 distinct products.')
  let subtotal = 0n
  const lines = picks.map(({id, quantity, salePricePaise}) => {
    const row = stock.get(id)
    if (!row || !Number.isSafeInteger(quantity) || quantity < 0 || quantity > row.quantity)
      throw Error('Enter a whole quantity within available stock.')
    if (!Number.isSafeInteger(salePricePaise) || salePricePaise <= 0)
      throw Error('Enter a positive selling price with up to two decimals.')
    const lineTotalPaise = BigInt(quantity) * BigInt(salePricePaise)
    subtotal += lineTotalPaise
    if (subtotal > max) throw Error('Subtotal too large.')
    return { id, productName: row.productName, quantity, referencePricePaise: row.referencePricePaise,
      salePricePaise, lineTotalPaise }
  }).filter(line => line.quantity > 0)
  const bill = { manual: true, lines, ...billTotals(subtotal) }
  return { bill, net, diff: net - subtotal, changed: lines.some(x=>x.salePricePaise !== x.referencePricePaise),
    exact: subtotal === net && bill.finalPaise === gross }
}

export function manualApproval(store: InventoryStore, before: Inventory, target: number,
  picks: readonly PickLine[], consent: boolean) {
  const frozen = structuredClone(picks)
  const verify = (current: Inventory) => {
    const result = assess(current, target, frozen)
    if (!result.exact || (result.changed && consent !== true)) throw Error('Check difference and price agreement.')
    return result.bill
  }
  return prepare(store, before, verify(before), verify)
}

export function complete(state: Inventory, target: number, picks: readonly PickLine[], budget = 100000) {
  const {diff, net} = assess(state, target, picks)
  const options: { lines: PickLine[], diff: bigint }[] = []
  if (diff <= 0n) return { status: diff === 0n ? 'complete' : 'over', options }
  const selected = new Map(picks.map(p=>[p.id,p]))
  // The search index includes price. Give each ephemeral row a unique name so
  // coincident sale prices cannot collapse distinct IDs. Only IDs and counts return.
  const remaining = state.master.flatMap((row,i)=>{
    const pick = selected.get(row.id)
    if (selected.size && !pick) return []
    if (!pick) return [row]
    const label = 'item '+i
    return [{ ...row, productName:label, normalizedName:label,
      quantity:row.quantity-pick.quantity, referencePricePaise:pick.salePricePaise }]
  })
  const add = (extra: readonly {id:string, quantity:number}[]) => {
    const merged = new Map(selected)
    let delta = diff
    for (const {id,quantity} of extra) {
      if (!prices.has(id)) throw Error('Unexpected product')
      const prev = selected.get(id)
      const salePricePaise = prev?.salePricePaise ?? prices.get(id)!
      delta -= BigInt(quantity)*BigInt(salePricePaise)
      merged.set(id,{id,quantity:quantity+(prev?.quantity ?? 0),salePricePaise})
    }
    if (merged.size <= 12 && delta >= net-max) options.push({ lines:[...merged.values()].filter(l=>l.quantity>0), diff:delta })
  }
  const prices = new Map(remaining.map(row=>[row.id,row.referencePricePaise]))
  const residual = Number(billTotals(diff).finalPaise/100n)
  const result = residual ? recommendBills(remaining,residual,state.approvedBill,budget) : null
  for (const candidate of result?.candidates ?? []) add(candidate.lines)
  // Editable alternatives only. Test both sides of the residual at unchanged unit prices.
  for (const row of remaining) {
    if (!row.quantity) continue
    const unit = BigInt(selected.get(row.id)?.salePricePaise ?? row.referencePricePaise)
    const floor = Number(diff/unit)
    for (const quantity of new Set([Math.min(row.quantity,floor), Math.min(row.quantity,floor+1)]))
      if (quantity) add([{id:row.id,quantity}])
  }
  const distance = (d:bigint)=>d<0n?-d:d
  const seen = new Set<string>()
  const ranked = options.sort((a,b)=>Number(distance(a.diff)-distance(b.diff))).filter(o=>{
    const key = JSON.stringify(o.lines.map(l=>[l.id,l.quantity]).sort())
    if (seen.has(key)) return false
    seen.add(key)
    return true
  }).slice(0,5)
  for (const option of ranked) {
    if (assess(state,target,option.lines).diff !== option.diff) throw Error('Invalid suggestion')
  }
  return { status: result?.status ?? 'below', options: ranked }
}
