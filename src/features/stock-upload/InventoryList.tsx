import { useEffect, useState } from 'react'
import { formatPrice } from '../../domain/pricing'
import type { InventoryStore, Inventory } from '../../application/inventory'

export function InventoryList({ store }: { store: InventoryStore }) {
  const [items, setItems] = useState<Inventory['master']>()
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    store.read().then(state => { if (active) setItems(state.master) })
      .catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [store])
  return <section>
    <h2>Inventory</h2>
    {error ? <p role="alert">Cannot load inventory.</p> : !items ? <p>Loading…</p> :
      !items.length ? <p>No products yet.</p> : <div className="table-scroll">
        <table aria-label="All inventory">
          <thead><tr>{['Product', 'CP (₹)', 'Extra cost %', 'Profit %', 'Reference (₹)', 'Available', 'Last bill'].map(
            title => <th key={title} scope="col">{title}</th>)}</tr></thead>
          <tbody>{items.map(({ id, productName, pricing, referencePricePaise, quantity, lastApprovedBill }) =>
            <tr key={id}><th scope="row">{productName}</th>
              <td>{pricing ? formatPrice(pricing.cpPaise) : 'Unknown'}</td>
              <td>{pricing?.extraCostPercent ?? 'Unknown'}</td><td>{pricing?.profitPercent ?? 'Unknown'}</td>
              <td>{formatPrice(referencePricePaise)}</td><td>{quantity}</td><td>{lastApprovedBill ?? 'Never'}</td>
            </tr>)}</tbody>
        </table>
      </div>}
  </section>
}
