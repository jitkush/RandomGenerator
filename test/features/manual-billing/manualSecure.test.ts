// @vitest-environment node

import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { initializeTestEnvironment } from '@firebase/rules-unit-testing'
import type { Firestore } from 'firebase/firestore'
import { manualApproval } from '../../../src/application/manual-billing'
import { SecureInventory } from '../../../src/infrastructure/firebase/secureInventory'
import { reviewImport } from '../../../src/application/inventory'
import { claimSession } from '../../../src/infrastructure/firebase/session'

it.runIf(import.meta.env.MANUAL_EMULATOR === 'yes')('saves and retries a 12-line edited manual bill', async () => {
  const env = await initializeTestEnvironment({
    projectId: 'demo-manual-check',
    firestore: {
      host: '127.0.0.1',
      port: 18789,
      rules: readFileSync(new URL('../../../firestore.secure.rules', import.meta.url), 'utf8'),
    },
  })
  try {
    await env.clearFirestore()
    const db = env.authenticatedContext('manual-user', {
      email_verified: true,
      firebase: { sign_in_provider: 'google.com', identities: {} },
    }).firestore() as unknown as Firestore
    await env.withSecurityRulesDisabled(context =>
      context.firestore().doc('access/owner').set({ uid: 'manual-user' }),
    )
    await claimSession(db, 'manual-user')

    const store = new SecureInventory(db)
    const csv = 'productName,quantity,cp,extraCostPercent,profitPercent\n' +
      Array.from({ length: 12 }, (_, i) => `Manual ${i + 1},20,24.50,0,0`).join('\n')
    await (await reviewImport(store, new TextEncoder().encode(csv).buffer)).apply()

    const before = await store.read()
    expect(before.master).toHaveLength(12)
    expect(before.master.every(row => row.referencePricePaise === 2450 && row.quantity === 20)).toBe(true)
    const picks = before.master.map(row => ({ id: row.id, quantity: 1, salePricePaise: 2500 }))
    const approval = manualApproval(store, before, 309, picks, true)

    const first = await approval.approve()
    const retry = await approval.approve()
    expect(first.approvedBill).toBe(1)
    expect(retry.approvedBill).toBe(1)

    const after = await store.read()
    expect(after.master.every(row => row.quantity === 19)).toBe(true)
    const [saved] = await store.recent()
    expect(saved.content.lines).toHaveLength(12)
    expect(saved.content.lines.every(line =>
      line.quantity === 1 && line.referencePricePaise === 2450 &&
      'salePricePaise' in line && line.salePricePaise === 2500,
    )).toBe(true)
  } finally {
    try {
      await env.clearFirestore()
    } finally {
      await env.cleanup()
    }
  }
}, 90000)
