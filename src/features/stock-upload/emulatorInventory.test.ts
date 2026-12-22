// @vitest-environment node
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import { Timestamp, setDoc, deleteDoc, doc, getDocFromServer, runTransaction } from 'firebase/firestore'
import { expect, it } from 'vitest'
import { demoDatabase, EmulatorInventory } from './emulatorInventory'
import { reviewImport, reviewRestore } from './inventoryFlow'
import { reviewBills, reviewManual } from '../bill-generation/billFlow'

// Explicit opt-in only. Always run on a fresh isolated demo emulator.
it.runIf(import.meta.env.VITE_TEST_LOCAL_FIRESTORE === 'yes')('emulator transactions and owner access', async () => {
  const store = new EmulatorInventory()
  const staging = import.meta.env.VITE_TEST_STAGING_RULES === 'yes'
  const second = new EmulatorInventory()
  const third = new EmulatorInventory()
  if (staging) {
    await expect(store.read()).rejects.toMatchObject({ code: 'permission-denied' })
    const setup = await initializeTestEnvironment({ projectId: 'demo-inventory-local',
      firestore: { host: '127.0.0.1', port: 8787 } })
    try {
      await setup.withSecurityRulesDisabled(ctx => ctx.firestore().doc('access/owner').set({ uid: 'demo-owner' }))
      const access = doc(demoDatabase('demo-owner'), 'access/owner')
      await expect(setDoc(access, { uid: 'other' })).rejects.toMatchObject({ code: 'permission-denied' })
    } finally { await setup.cleanup() }
  }
  for (const uid of [undefined, 'other']) {
    const db = demoDatabase(uid)
    for (const path of ['access/owner', 'state/master', 'state/counter', 'operations/a', 'inventoryBackups/a', 'bills/1']) {
      await expect(getDocFromServer(doc(db, path))).rejects.toMatchObject({ code: 'permission-denied' })
    }
    await expect(runTransaction(db, async tx => { tx.set(doc(db, 'state/master'), {}) }))
      .rejects.toMatchObject({ code: 'permission-denied' })
  }
  const bytes = (n: number) => new TextEncoder().encode('productName,quantity,referencePrice\nTea,' + n + ',100').buffer
  const uploadA = await reviewImport(store, bytes(12))
  const uploadB = await reviewImport(second, bytes(12))
  const uploads = await Promise.allSettled([uploadA.apply(), uploadB.apply()])
  expect(uploads.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  const first = await (uploads[0].status === 'fulfilled' ? uploadA : uploadB).apply()
  expect((await third.read()).version).toBe(1)
  expect(first.kind).toBe('upload')
  const owner = demoDatabase('demo-owner')
  if (first.kind !== 'upload') throw new Error('Expected upload')
  await expect(deleteDoc(doc(owner, 'operations', first.id))).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(deleteDoc(doc(owner, first.backupKey))).rejects.toMatchObject({ code: 'permission-denied' })
  const restoreA = await reviewRestore(second)
  const restoreB = await reviewRestore(third)
  const restores = await Promise.allSettled([restoreA.confirm(), restoreB.confirm()])
  expect(restores.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  expect(await store.read()).toMatchObject({ version: 2, approvedBill: 0, master: [] })
  await expect(reviewImport(second, bytes(12))).rejects.toThrow(/already applied/)
  await (await reviewImport(third, bytes(13))).apply()
  const head = doc(owner, 'state/master')
  await expect(runTransaction(owner, async tx => {
    const value = (await tx.get(head)).data()!
    tx.set(doc(owner, 'operations/forged'), { version: value.version + 1, receipt: 'forged' })
    tx.set(head, { ...value, kind: 'restore', operation: 'forged', version: value.version + 1,
      history: ['tampered', ...value.history.slice(1), 'forged'] })
  })).rejects.toMatchObject({ code: 'permission-denied' })
  await expect(runTransaction(owner, async tx => {
    const value = (await tx.get(head)).data()!
    tx.set(head, { ...value, kind: 'restore', operation: first.id, version: value.version + 1,
      history: [...value.history, 'replayed'] })
  })).rejects.toMatchObject({ code: 'permission-denied' })
  const undo = await reviewRestore(store)
  const a = (await reviewBills(second, 103)).options[0]
  const b = (await reviewBills(third, 103)).options[0]
  const results = await Promise.allSettled([a.approve(), b.approve()])
  expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
  expect((await (results[0].status === 'fulfilled' ? a : b).approve()).approvedBill).toBe(1)
  await expect(undo.confirm()).rejects.toThrow()
  await expect(reviewRestore(store)).rejects.toThrow()
  expect(await store.prune()).toBe(0)
  expect(await store.recent()).toMatchObject([{ number: 1, content: { finalPaise: 10300n } }])
  await expect(deleteDoc(doc(owner, 'bills/1'))).rejects.toMatchObject({ code: 'permission-denied' })
  expect(await new EmulatorInventory().read()).toMatchObject({ approvedBill: 1, version: 4,
    master: [{ quantity: 12, lastApprovedBill: 1 }] })
  // Age only the synthetic emulator fixture. Cleanup itself runs with owner rules.
  const env = await initializeTestEnvironment({ projectId: 'demo-inventory-local',
    firestore: { host: '127.0.0.1', port: 8787 } })
  try {
    await env.withSecurityRulesDisabled(async context => {
      const batch = context.firestore().batch()
      for (let i = 0; i < 50; i++) {
        batch.set(context.firestore().doc('bills/expired' + i), { savedAt: Timestamp.fromMillis(1000) })
      }
      await batch.commit()
      await context.firestore().doc('bills/1').update({ savedAt: Timestamp.fromMillis(1000) })
    })
    expect(await store.recent()).toEqual([])
    expect(await store.prune()).toBe(50)
    expect(await store.prune()).toBe(1)
    expect(await store.prune()).toBe(0)
    expect((await getDocFromServer(doc(owner, 'bills/1'))).exists()).toBe(false)
    expect((await (results[0].status === 'fulfilled' ? a : b).approve()).approvedBill).toBe(1)
    expect((await (await reviewBills(store, 103)).options[0].approve()).approvedBill).toBe(2)
    const manual = (await store.read()).master[0]
    const adjusted = await reviewManual(second, 104, [{ ...manual, quantity: 1 }],
      [{ id: manual.id, customerAgreed: true, unitDeltaPaise: 100 }])
    expect((await adjusted.approve()).approvedBill).toBe(3)
    expect((await store.recent()).find(bill => bill.number === 3)?.content.lines[0])
      .toMatchObject({ referencePricePaise: 10000, salePricePaise: 10100, lineTotalPaise: 10100n })
    for (const client of [store, second, third]) {
      expect(await client.read()).toMatchObject({ version: 6, approvedBill: 3,
        master: [{ quantity: 10, lastApprovedBill: 3 }] })
      expect((await client.recent()).map(row => row.number).sort()).toEqual([2, 3])
    }
    const priced = new TextEncoder().encode('productName,quantity,cp,extraCostPercent,profitPercent\nTea,15,80,10,25\nTea,18,100,0,10')
    await (await reviewImport(store, priced.buffer)).apply()
    const lines = (await second.read()).master.slice(-2).map(row => ({ ...row, quantity: 1 }))
    expect(lines.map(row => row.pricing?.cpPaise)).toEqual([8000, 10000])
    const custom = await reviewManual(third, 103, lines, lines.map((row, i) => ({
      id: row.id, unitDeltaPaise: i ? -1100 : -10900, customerAgreed: true })))
    await custom.approve()
    expect((await custom.approve()).approvedBill).toBe(4)
    expect((await store.read()).master.slice(-2).map(row => row.quantity)).toEqual([14, 17])
    await expect(reviewRestore(store)).rejects.toThrow()

  } finally {
    await env.cleanup()
  }
}, 30000)
