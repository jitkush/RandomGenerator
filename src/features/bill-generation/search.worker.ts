import { recommendBills } from './candidateSearch'

self.onmessage = ({ data }) => {
  const { requestId, version, master, target, approvedBill, budget } = data
  self.postMessage({ requestId, version, result: recommendBills(master, target, approvedBill, budget) })
}
