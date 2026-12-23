const low="productName,quantity,cp,extraCostPercent,profitPercent\nMini Pearl Studs,2,100.00,6,24\nSmall Hook Earrings,1,85.00,6,24\nFloral Stud Earrings,4,115.00,6,24\nDelicate Chain,7,145.00,6,24\nTiny AD Hoops,5,125.00,6,24\nEnamel Flower Pendant,10,185.00,6,24\nSmall Silver Tone Ring,3,95.00,6,24\nGlass Bead Bracelet,8,155.00,6,24\nMini Gold Tone Hoops,9,75.00,6,24\nAD Necklace,34,300.00,6,24\nKundan Pendant Set,44,350.00,6,24\nLong Pearl Necklace,29,405.00,6,24\nMetalwork Bangle Set,36,440.00,6,24\nDesigner Jewellery Set,50,525.00,6,24\nFestive Necklace Set,45,610.00,6,24"
const regular="productName,quantity,cp,extraCostPercent,profitPercent\nCrystal Drop Earrings,74,58.50,6,24\nMinimalist Hoop Earrings,81,82.75,6,24\nPearl AD Studs,65,110.00,6,24\nRose Gold Chain,70,145.00,6,24\nKundan Floral Earrings,54,190.00,6,24\nAssamese Dhol Pendant,48,235.25,6,24\nSilver Tone Choker,42,315.00,6,24\nTraditional Jhumka,88,98.00,6,24\nLeaf Design Bracelet,44,245.50,6,24\nEnamel Pendant,68,165.00,6,24\nBridal Jewellery Set,58,510.00,6,24\nGold Tone Bangles,49,285.00,6,24\nButterfly Pendant,62,125.75,6,24\nStone Necklace,53,365.00,6,24\nTraditional Necklace Set,54,605.00,6,24"
import { expect, it } from 'vitest'
import { referencePrice } from '../../domain/pricing'
import { parseInventoryCsv } from '../stock-upload/inventory'
import { recommendBills } from './candidateSearch'
import { validateCandidate } from './billValidation'
import { manualDraft } from './manualDraft'

const fixed = [3537,10000,4200,3600,3534,9998,4197,3601,271,50000,115,135,406,474,1,300000,1000,5000,1030,206]
for (const [name, csv] of [['regular', regular], ['low', low]]) {
  for (const legacy of [false, true]) {
    it('checks the ' + name + ' fixture, historical pricing = ' + legacy, () => {
      const targets = name === 'regular' ? [...fixed, ...Array.from({ length: 40 }, (_, i) => 317 + i * 467)] : fixed
      const stock = parseInventoryCsv(csv).rows.map((row, i) => {
        const pricing = legacy ? { ...row.pricing!, rounding: undefined } : row.pricing!
        return { ...row, pricing, referencePricePaise: referencePrice(pricing), id: String(i), lastApprovedBill: null }
      })
      expect(stock).toHaveLength(15)
      let exact = 0
      for (const t of targets) {
        const result = recommendBills(stock, t, 0)
        expect(result.visited).toBeLessThanOrEqual(100000)
        for (const bill of result.candidates) expect(validateCandidate(stock, t, bill)).toBe(true)
        let outcome = 'exact'
        if (result.candidates.length) exact++
        else {
          const draft = result.suggestion!.draft
          const check = manualDraft(stock, t, draft, false)
          expect(check.error).toBeUndefined()
          if (result.suggestion?.adjusted) {
            expect(check.result?.eligible).toBe(false)
            expect(manualDraft(stock, t, draft, true).result?.eligible).toBe(true)
            outcome = 'consent'
          } else outcome = check.result?.eligible ? 'manual exact' : 'editable'
        }
        console.info(['FIXTURE',name,legacy ? 'existing' : 'new',t,result.status,result.visited,result.candidates.length,outcome].join(','))
      }
      expect(exact).toBeGreaterThanOrEqual(name === 'regular' ? 54 : legacy ? 9 : 18)
    }, 20000)
  }
}
