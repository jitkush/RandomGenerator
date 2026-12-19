import { expect, it } from 'vitest'
import { inventoryKey } from '../../domain/inventory'
import { parseInventoryCsv } from './inventory'

const header = 'productName,quantity,referencePrice\n'
const parse = (body: string) => parseInventoryCsv(header + body)

it('compares normalized names and exact prices without merging rows', () => {
  const { rows, eligibleForApproval } = parse('  RED   Apple  ,2,1.10\nred\tapple,3,1.1\nRed Apple,2,1.11')
  expect(eligibleForApproval).toBe(true)
  expect(rows).toHaveLength(3)
  expect(rows[0]).toMatchObject({ productName: 'RED Apple', normalizedName: 'red apple', quantity: 2, referencePricePaise: 110 })
  expect(inventoryKey(rows[0])).toBe(inventoryKey(rows[1]))
  expect(inventoryKey(rows[0])).not.toBe(inventoryKey(rows[2]))
})

it('handles reordered UTF-8 headers, quoted commas, escapes and physical line numbers', () => {
  const result = parseInventoryCsv('\uFEFFquantity,referencePrice,productName\r\n2,0.29,"चाय, ""Red""\r\nPack"\r\n1,,Tea\r\n')
  expect(result.rows[0]).toMatchObject({ normalizedName: 'चाय, "red" pack', referencePricePaise: 29 })
  expect(result.issues).toMatchObject([{ row: 4, kind: 'incomplete', field: 'referencePrice' }])
  expect(result.eligibleForApproval).toBe(true)
})

it.each(['', 'quantity,productName', header.trim() + ',quantity', header + 'Tea,1,2\nA,1',
  header + 'A,1,2,3', header + '"A,1,2', header + 'A"B,1,2', header + '"A"x,1,2'])(
  'rejects malformed structure %j', csv => {
    expect(parseInventoryCsv(csv)).toMatchObject({ rows: [], eligibleForApproval: false, issues: [{ kind: 'structure' }] })
  })

it.each(['0,2', '-2,1', '1.5,2', '1e2,3', '9007199254740992,1', '1,0', '1,-2',
  '1,0.123', '1,abc', '1,90071992547409.92'])('blocks mixed file with %s', pair => {
  const result = parse('Tea,1,2\nCoffee,' + pair)
  expect(result.rows).toHaveLength(1)
  expect(result.issues).toMatchObject([{ row: 3, kind: 'invalid' }])
  expect(result.eligibleForApproval).toBe(false)
})

it('reports invalid values even beside blanks', () => {
  const result = parse('Tea,1,2\n  ,-2,')
  expect(result.issues.map(i => i.kind)).toEqual(['incomplete', 'invalid', 'incomplete'])
  expect(result.eligibleForApproval).toBe(false)
})

it.each(['', ',,', 'Tea, ,2'])('requires at least one valid row %j', body => {
  expect(parse(body).eligibleForApproval).toBe(false)
})

it('ignores trailing whitespace-only lines but retains incomplete comma records', () => {
  const result = parse('Tea,1,2\r\n,,\r\n \t\r\n\r\n')
  expect(result.eligibleForApproval).toBe(true)
  expect(result.issues.map(issue => issue.row)).toEqual([3, 3, 3])
})

it('accepts whitespace around quoted fields and preserves capitalization', () => {
  const result = parse('  " A, ""Premium""   Tea " \t, "2" , "12.50" \n\n')
  expect(result.eligibleForApproval).toBe(true)
  expect(result.rows).toEqual([{ row: 2, productName: 'A, "Premium" Tea',
    normalizedName: 'a, "premium" tea', quantity: 2, referencePricePaise: 1250 }])
})

it.each(['\n', '\r\n \t\r\n', '\n\n\n'])('skips blank lines between records %j', gap => {
  const result = parse('Tea,1,2\n' + gap + 'Coffee,1,3')
  expect(result.eligibleForApproval).toBe(true)
  expect(result.issues).toEqual([])
  expect(result.rows.map(r => r.productName)).toEqual(['Tea', 'Coffee'])
})

it('preserves source lines across gaps and multiline quoted fields', () => {
  const result = parse('\n"Red\n\nTea",1,2\n \t\nCoffee,-1,3\n\nMilk,2,5')
  expect(result.rows).toMatchObject([{ row: 3, productName: 'Red Tea' }, { row: 9, productName: 'Milk' }])
  expect(result.issues).toMatchObject([{ row: 7, kind: 'invalid', field: 'quantity' }])
  expect(result.eligibleForApproval).toBe(false)
})

it.each(['"  "\nCoffee,1,3','"Tea" x,1,2', '"Tea" "Cup",1,2', 'Tea,1\nCoffee,2,3'])(
  'rejects malformed records without partial approval %j', input => {
    expect(parse(input)).toMatchObject({ rows: [], eligibleForApproval: false, issues: [{ kind: 'structure' }] })
  })

it('reports a header without inventory records', () => {
  expect(parse('\n \t\n')).toEqual({ rows: [], eligibleForApproval: false,
    issues: [{ row: 1, kind: 'empty', reason: 'No inventory records found' }] })
})

it('identifies a duplicated required column after trimming', () => {
  const result = parseInventoryCsv('quantity,productName, quantity ,referencePrice\n1,Tea,1,10')
  expect(result.issues).toMatchObject([{ row: 1, kind: 'structure', reason: 'Expected exactly one header named quantity' }])
})

it('keeps a valid row but blocks approval when a blank name accompanies a negative quantity', () => {
  const result = parse(',-2,10\nCoffee,1,3.00')
  expect(result.rows).toMatchObject([{ row: 3, productName: 'Coffee' }])
  expect(result.issues).toMatchObject([{ row: 2, kind: 'incomplete', field: 'productName' },
    { row: 2, kind: 'invalid', field: 'quantity' }])
  expect(result.eligibleForApproval).toBe(false)
})

it('accepts exactly the largest safe paise amount and rejects the next paisa', () => {
  const result = parse('Tea,1,90071992547409.91\nCoffee,1,90071992547409.92')
  expect(result.rows).toMatchObject([{ referencePricePaise: Number.MAX_SAFE_INTEGER }])
  expect(result.issues).toMatchObject([{ row: 3, kind: 'invalid', field: 'referencePrice' }])
  expect(result.eligibleForApproval).toBe(false)
})
