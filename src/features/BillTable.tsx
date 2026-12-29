import type { Candidate } from './bill-generation/billValidation'
import './records.css'

function money(amount: bigint) {
  const value = amount < 0n ? -amount : amount
  return (amount < 0n ? '-' : '') + '₹' + (value / 100n) + '.' + String(value % 100n).padStart(2, '0')
}

export function BillTable({ bill, label }: { bill: Candidate; label: string }) {
  return <div className="record-scroll" role="region" aria-label={label} tabIndex={0}>
    <table className="record-grid" aria-label={label}>
      <thead><tr>
        <th scope="col">Product Name</th>
        <th scope="col">Quantity</th>
        <th scope="col">Selling Price</th>
        <th scope="col">Value of goods (3%)</th>
      </tr></thead>
      <tbody>{bill.lines.map(line => {
        const price = line.lineTotalPaise / BigInt(line.quantity)
        const reference = BigInt(line.referencePricePaise)
        return <tr key={line.id}>
          <th scope="row">{line.productName}</th>
          <td>{line.quantity}</td>
          <td>{money(price)}
            {price !== reference && <small>Reference {money(reference)}</small>}
          </td>
          <td>{money(line.lineTotalPaise)}</td>
        </tr>
      })}</tbody>
      <tfoot>
        <tr><th scope="row" colSpan={3}>Subtotal</th><td>{money(bill.subtotalPaise)}</td></tr>
        <tr><th scope="row" colSpan={3}>CGST 1.5%</th><td>{money(bill.cgstPaise)}</td></tr>
        <tr><th scope="row" colSpan={3}>SGST 1.5%</th><td>{money(bill.sgstPaise)}</td></tr>
        <tr><th scope="row" colSpan={3}>Round-off</th><td>{bill.roundOffPaise > 0n && '+'}{money(bill.roundOffPaise)}</td></tr>
        <tr><th scope="row" colSpan={3}>Total</th><td>{money(bill.finalPaise)}</td></tr>
      </tfoot>
    </table>
  </div>
}
