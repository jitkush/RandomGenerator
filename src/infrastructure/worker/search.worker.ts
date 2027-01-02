import { recommendBills } from '../../domain/billing'

self.onmessage = ({ data }) => {
  const { requestId, version, master, target, approvedBill, budget } = data
  self.postMessage({ requestId, version, result: recommendBills(master, target, approvedBill, budget) })
}
