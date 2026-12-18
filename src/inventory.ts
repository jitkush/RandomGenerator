export interface InventoryEntry {
  productName: string
  normalizedName: string
  quantity: number
  referencePricePaise: number
}

export function inventoryKey(entry: InventoryEntry): string {
  return JSON.stringify([entry.normalizedName, entry.referencePricePaise])
}

const required = ['productName', 'quantity', 'referencePrice'] as const
type Field = typeof required[number]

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

function paise(text: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return NaN
  const [whole, fraction = ''] = text.split('.')
  return Number(whole + fraction.padEnd(2, '0'))
}

export function parseInventoryCsv(input: string): ImportResult {
  const rows: ImportResult['rows'] = []
  const issues: Diagnostic[] = []
  const fail = (row: number, reason: string): ImportResult => ({
    rows: [], eligibleForApproval: false,
    issues: [...issues, { row, kind: 'structure', reason }],
  })

  let headers: string[] | undefined
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trimEnd()
  for (const { row, cells, error } of records(text)) {
    if (!cells) return fail(row, error)
    if (!headers) {
      headers = cells.map(cell => cell.trim())
      for (const field of required) {
        if (headers.filter(name => name === field).length !== 1) {
          return fail(row, 'Expected exactly one header named ' + field)
        }
      }
      continue
    }
    if (cells.length !== headers.length) return fail(row, 'Field count differs from header')
    const columns = headers
    const [rawName, count, price] = required.map(field => cells[columns.indexOf(field)].trim())
    const productName = rawName.replace(/\s+/g, ' ')
    const quantity = /^\d+$/.test(count) ? Number(count) : NaN
    const referencePricePaise = paise(price)
    const before = issues.length
    function check(field: Field, raw: string, valid: boolean, reason: string) {
      if (!raw) issues.push({ row, field, kind: 'incomplete', reason: 'Missing value' })
      else if (!valid) issues.push({ row, field, kind: 'invalid', reason })
    }
    check('productName', productName, true, '')
    check('quantity', count, Number.isSafeInteger(quantity) && quantity > 0,
      'Expected a positive safe integer')
    check('referencePrice', price, Number.isSafeInteger(referencePricePaise) && referencePricePaise > 0,
      'Expected a positive price with up to two decimals within the safe paise range')
    if (issues.length === before) {
      const normalizedName = productName.toLowerCase()
      rows.push({ row, productName, normalizedName, quantity, referencePricePaise })
    }
  }
  if (!rows.length && !issues.length) {
    issues.push({ row: 1, kind: 'empty', reason: 'No inventory records found' })
  }
  return { rows, issues, eligibleForApproval: rows.length > 0 && issues.every(i => i.kind === 'incomplete') }
}
