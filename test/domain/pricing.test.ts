import { expect, it } from 'vitest'
import { referencePrice, type Pricing } from '../../src/domain/pricing'

const pricing = (cpPaise: number, extraCostPercent = '0', profitPercent = '0'): Pricing =>
  ({ cpPaise, extraCostPercent, profitPercent })

it.each([
  [149, 100],
  [150, 150],
  [159, 150],
  [160, 200],
  [199, 200],
  [10849, 10800],
  [10949, 10900],
])('rounds %i paise to %i paise using the approved thresholds', (cpPaise, expected) => {
  expect(referencePrice(pricing(cpPaise))).toBe(expected)
})

it('rounds each markup stage half up before applying the next stage', () => {
  expect(referencePrice(pricing(3, '50', '900'))).toBe(50)
})

it('keeps a tiny positive result when the final rounding reaches 50 paise', () => {
  expect(referencePrice(pricing(1, '4900'))).toBe(50)
})

it('rejects a result rounded to zero', () => {
  expect(referencePrice(pricing(1))).toBeNaN()
})

it('accepts a safe rounded price and rejects a final rounding overflow', () => {
  expect(referencePrice(pricing(Number.MAX_SAFE_INTEGER - 91))).toBe(Number.MAX_SAFE_INTEGER - 91)
  expect(referencePrice(pricing(Number.MAX_SAFE_INTEGER))).toBeNaN()
})
