import { paise, percentage, referencePrice, type Pricing } from '../../domain/pricing'
import type { InventoryEntry } from '../../domain/inventory'

const priced = ['productName', 'quantity', 'cp', 'extraCostPercent', 'profitPercent'] as const
type Field = 'referencePrice' | typeof priced[number]

export interface Diagnostic {
  row: number
  kind: 'structure' | 'invalid' | 'incomplete' | 'empty'
  field?: Field
  reason: string
}

export interface ImportResult {
  rows: (InventoryEntry & { row: number })[]
  issues: Diagnostic[]
  eligibleForApproval: boolean
}

// Track physical start lines even when a quoted value spans several lines.
function* records(text: string) {
  let cells: string[] = []
  let value = ''
  let line = 1
  let row = 1
  let quoted = false
  let closed = false
  for (let i = 0; i <= text.length; i++) {
    const char = text[i]
    if (quoted) {
      if (char === undefined) {
        yield { row, error: 'Unterminated quoted field' }
        return
      }
      if (char === '"') {
        if (text[i + 1] === '"') {
          value += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else {
        if (char === '\n') line++
        value += char
      }
    } else if (char === ',' || char === '\n' || char === undefined) {
      if (char === undefined && text.endsWith('\n')) return
      // Skip only unquoted blank lines after the header, keeping physical line numbers.
      if (row > 1 && char === '\n' && !closed && !cells.length && !value.trim()) {
        value = ''
        row = ++line
        continue
      }
      cells.push(value)
      value = ''
      closed = false
      if (char !== ',') {
        yield { row, cells }
        cells = []
        row = ++line
      }
    } else if (closed && /\s/.test(char)) {
      continue
    } else if (closed || (char === '"' && value.trim() !== '')) {
      yield { row, error: 'Unexpected quote or text after closing quote' }
      return
    } else if (char === '"') {
      value = ''
      quoted = true
    } else {
      value += char
    }
  }
}

export function parseInventoryCsv(input: string): ImportResult {
  const rows: ImportResult['rows'] = []
  const issues: Diagnostic[] = []
  const fail = (row: number, reason: string): ImportResult => ({
    rows: [], eligibleForApproval: false,
    issues: [...issues, { row, kind: 'structure', reason }],
  })

  const corrupt = /(?![\t\r\n])\p{Cc}|\uFFFD/u
  const required = priced
  let headers: string[] | undefined
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trimEnd()
  for (const { row, cells, error } of records(text)) {
    if (!cells) return fail(row, error)
    if (!headers) {
      if (cells.some(cell => corrupt.test(cell))) return fail(row, 'Invalid header character')
      headers = cells.map(cell => cell.trim())
      if (headers.includes('referencePrice')) return fail(row, 'Remove referencePrice. It is calculated from costs.')
      if (headers.length !== required.length) return fail(row, 'Expected exactly five CSV columns')
      for (const field of required) {
        if (headers.filter(name => name === field).length !== 1) {
          return fail(row, 'Expected exactly one header named ' + field)
        }
      }
      continue
    }
    if (cells.length !== headers.length) return fail(row, 'Field count differs from header')
    const columns = headers
    if (cells.some((cell, i) => columns[i] !== 'productName' && corrupt.test(cell))) return fail(row, 'Invalid character in numeric field')
    const [rawName, count, price, extra, profit] = required.map(field => cells[columns.indexOf(field)].trim())
    const productName = rawName.replace(/\s+/g, ' ')
    const quantity = /^\d+$/.test(count) ? Number(count) : NaN
    let referencePricePaise = paise(price)
    let pricing: Pricing | undefined
    const before = issues.length
    function check(field: Field, raw: string, valid: boolean, reason: string) {
      if (!raw) issues.push({ row, field, kind: 'incomplete', reason: 'Missing value' })
      else if (!valid) issues.push({ row, field, kind: 'invalid', reason })
    }
    check('productName', productName, !corrupt.test(rawName), 'Invalid character in product name')
    check('quantity', count, Number.isSafeInteger(quantity) && quantity > 0,
      'Expected a positive safe integer')
    const cpPaise = referencePricePaise
    const extraCostPercent = percentage(extra)
    const profitPercent = percentage(profit)
    check('cp', price, Number.isSafeInteger(cpPaise) && cpPaise > 0, 'Expected a positive cost with up to two decimals')
    check('extraCostPercent', extra, extraCostPercent !== undefined, 'Expected a non-negative percentage')
    check('profitPercent', profit, profitPercent !== undefined, 'Expected a non-negative percentage')
    if (extraCostPercent !== undefined && profitPercent !== undefined && Number.isSafeInteger(cpPaise) && cpPaise > 0) {
      pricing = { cpPaise, extraCostPercent, profitPercent }
      referencePricePaise = referencePrice(pricing)
      check('referencePrice', price, Number.isSafeInteger(referencePricePaise), 'Calculated price rounds to zero or exceeds safe paise range')
    }
    if (issues.length === before) {
      const normalizedName = productName.toLowerCase()
      rows.push({ ...(pricing && { pricing }), row, productName, normalizedName, quantity, referencePricePaise })
    }
  }
  if (!rows.length && !issues.length) {
    issues.push({ row: 1, kind: 'empty', reason: 'No inventory records found' })
  }
  const eligibleForApproval = rows.length > 0 && issues.every(i => i.kind === 'incomplete')
  return { rows, issues, eligibleForApproval }
}
