export type Pricing = Readonly<{ rounding?: 'combined-v1', cpPaise: number, extraCostPercent: string, profitPercent: string }>

export function paise(text: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return NaN
  const [whole, fraction = ''] = text.split('.')
  return Number(whole + fraction.padEnd(2, '0'))
}

export function percentage(text: string) {
  if (!/^\d+(\.\d+)?$/.test(text)) return undefined
  const [whole, fraction] = text.split('.')
  const digits = fraction?.replace(/0+$/, '')
  return whole.replace(/^0+(?=\d)/, '') + (digits ? '.' + digits : '')
}

function increase(amount: bigint, rate: string) {
  const [whole, fraction = ''] = rate.split('.')
  // Multiply the decimal digits from the right. Carry the integer part into the whole percentage calculation.
  let carry = 0n
  for (let i = fraction.length - 1; i >= 0; i--) {
    carry = (carry + amount * BigInt(fraction[i])) / 10n
  }
  return amount + (amount * BigInt(whole) + carry + 50n) / 100n
}

// New cost imports only. Existing unversioned cost records stay at raw paise.
export function roundedReference(raw: bigint) {
  const fraction = raw % 100n
  const decimal = raw - fraction + (fraction <= 40n ? 0n : fraction < 70n ? 50n : 100n)
  const result = decimal % 1000n >= 800n ? decimal - decimal % 1000n + 1000n : decimal
  return raw > 0n && result > 0n && result <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(result) : NaN
}

export function referencePrice(p: Pricing) {
  if (!Number.isSafeInteger(p.cpPaise) || p.cpPaise <= 0 ||
      typeof p.extraCostPercent !== 'string' || typeof p.profitPercent !== 'string' ||
      percentage(p.extraCostPercent) !== p.extraCostPercent || percentage(p.profitPercent) !== p.profitPercent) return NaN
  // Even a one-paisa basis would overflow with 19 significant whole digits.
  if ([p.extraCostPercent, p.profitPercent].some(rate => rate.split('.')[0].length > 18)) return NaN
  const result = increase(increase(BigInt(p.cpPaise), p.extraCostPercent), p.profitPercent)
  if (p.rounding !== undefined) return p.rounding === 'combined-v1' ? roundedReference(result) : NaN
  return result <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(result) : NaN
}

export function formatPrice(value: number) {
  const digits = String(value).padStart(3, '0')
  return digits.slice(0, -2) + '.' + digits.slice(-2)
}
