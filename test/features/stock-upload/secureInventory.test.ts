// @vitest-environment node

import { expect, it } from "vitest";
import {
  doc,
  getDocFromServer,
  setDoc,
  writeBatch,
  type Firestore,

} from "firebase/firestore";
import {
  initializeTestEnvironment,

} from "@firebase/rules-unit-testing";
import { claimSession, releaseSession } from "../../../src/infrastructure/firebase/session";
import { SecureInventory } from "../../../src/infrastructure/firebase/secureInventory";
import { openArchive, sealArchive, verifyArchive } from "../../../src/application/recovery";
import { reviewImport, reviewRestore } from "../../../src/application/inventory";
import { reviewBills, reviewManual } from "../../../src/application/billing";

// Dedicated ephemeral emulator only.
it.runIf(import.meta.env.SECURE_EMULATOR==='yes')('secure CSV to verified bill and recovery',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-inventory-local',firestore:{host:'127.0.0.1',port:18789}})
 try {

 const client=(id:string)=>env.authenticatedContext(id,{email_verified:true,firebase:{sign_in_provider:'google.com',identities:{}}}).firestore() as unknown as Firestore
 const db=client('A'),store=new SecureInventory(db)
 await env.withSecurityRulesDisabled(ctx=>ctx.firestore().doc('access/owner').set({uid:'A'}))
 await expect(claimSession(db,'X')).rejects.toThrow()
 await claimSession(db,'A')
 await expect(new SecureInventory(db).read()).resolves.toMatchObject({master:[],version:0,approvedBill:0})
 const dbB=client('B')
 await expect(new SecureInventory(dbB).read()).rejects.toThrow()
 await releaseSession(db)
 await expect(new SecureInventory(dbB).read()).rejects.toThrow()
 await expect(claimSession(dbB,'B')).rejects.toThrow()
 await env.withSecurityRulesDisabled(ctx=>ctx.firestore().doc('access/owner').set({ids:['A','B','C']}))
 await claimSession(db,'A')
 const csv=(n:number)=>new TextEncoder().encode('productName,quantity,cp,extraCostPercent,profitPercent\n'+Array.from({length:n},(_,i)=>'Synthetic '+i+',30,99.50,0,0').join('\n')).buffer
const original = csv(500);
const importReview = await reviewImport(store, original);
await importReview.apply();await importReview.apply();

let state = await store.read();
expect(state.master).toHaveLength(500);
expect(Number.isInteger(state.version)).toBe(true);
expect(Number.isInteger(state.approvedBill)).toBe(true);
expect(Array.isArray(state.history)).toBe(true);

await expect(reviewImport(store, original)).rejects.toThrow();

const undoReview = await reviewRestore(store);
await undoReview.confirm();
expect((await store.read()).master).toHaveLength(0);

const changed = csv(501);
await (await reviewImport(store, changed)).apply();
state = await store.read();
expect(state.master).toHaveLength(501);
const item = state.master[0];

const pending = await reviewRestore(store);const billReview = await reviewBills(store, 102);
await billReview.options[0].approve();await billReview.options[0].approve();await expect(pending.confirm()).rejects.toThrow();await expect(reviewRestore(store)).rejects.toThrow()

await expect(
  reviewManual(store, 206, [{ ...item, quantity: 2 }], [
    { id: item.id, unitDeltaPaise: 50, customerAgreed: false },
  ]).then(({ approve }) => approve()),
).rejects.toThrow();

await (
  await reviewManual(store, 206, [{ ...item, quantity: 2 }], [
    { id: item.id, unitDeltaPaise: 50, customerAgreed: true },
  ])
).approve();

const bills = await store.recent();
expect(bills.length).toBeGreaterThanOrEqual(2);
expect(bills.every((bill) => typeof bill.content.finalPaise === "bigint")).toBe(true);
expect(bills.map((bill) => bill.content.finalPaise)).toContain(10200n);

const password = "a-long-test-password-2026";
const archive = await sealArchive(await store.exportState(), password);
await expect(openArchive(archive, `${password}-wrong`)).rejects.toThrow();

 expect((await verifyArchive(archive,password)).approvedBill).toBe(2)
 const before=await store.read()
const cold = new SecureInventory(db);
const coldReads = await Promise.all([cold.read(), cold.read(), cold.read()]);
expect(coldReads).toEqual([before, before, before]);

await expect(claimSession(client("X"), "X")).rejects.toThrow();
await expect(claimSession(client("B"), "B")).rejects.toThrow();
await expect(new SecureInventory(client("B")).read()).rejects.toThrow();

await releaseSession(db);

await claimSession(client("B"), "B");
const bRead = await new SecureInventory(client("B")).read();
expect(bRead).toEqual(before);
await releaseSession(client("B"));

await claimSession(client("C"), "C");
const cRead = await new SecureInventory(client("C")).read();
expect(cRead).toEqual(before);
await releaseSession(client("C"));

await claimSession(db, "A");

 await expect(new SecureInventory(client('X')).read()).rejects.toThrow()
 await expect(setDoc(doc(db,'access/owner'),{ids:['X']})).rejects.toThrow()
 const batch=writeBatch(db)
 batch.update(doc(db,'inventory/master'),{v:before.version+1})
 batch.set(doc(db,'bills/3'),{total:0})
 await expect(batch.commit()).rejects.toThrow()
 expect((await getDocFromServer(doc(db,'bills/3'))).exists()).toBe(false)
 expect(await store.read()).toEqual(before)
 const originalTransact = store.transact.bind(store)
 for (const variant of ['stock','price','bill','receipt','over']) {
   const proposal = (await reviewBills(store,102)).options[0]
   store.transact = (key, decide) => originalTransact(key,(current,backup)=>{
     const result=decide(current,backup)
     const bill=result.bill!, next=result.next!, first=bill.lines[0]
     if(variant==='stock') Object.assign(next.master.find(x=>x.id===first.id)!,{quantity:0})
     if(variant==='price') Object.assign(first,{salePricePaise:first.referencePricePaise+1})
     if(variant==='bill') Object.assign(bill,{finalPaise:bill.finalPaise+100n})
     if(variant==='receipt') Object.assign(result.receipt,{approvedBill:45})
     if(variant==='over') Object.assign(first,{quantity:1000})
     return result
   })
   await expect(proposal.approve()).rejects.toMatchObject({code:'permission-denied'})
   expect(await store.read()).toEqual(before)
   for(const path of ['bills/3','inventory/master/ops/'+proposal.id]) expect((await getDocFromServer(doc(db,path))).exists()).toBe(false)
   expect((await getDocFromServer(doc(db,'counters/bill'))).get('n')).toBe(2)
 }
 store.transact=originalTransact
 const stale=(await reviewBills(store,102)).options[0]

 for(let count=1;count<=12;count++){
   const rows=(await store.read()).master.slice(0,count).map(x=>({...x,quantity:1}))
   const sub=9950*count+50
   const gross=Math.floor((sub+2*Math.floor((sub*3+100)/200)+50)/100)
   const manual=await reviewManual(store,gross,rows,[{id:rows[0].id,unitDeltaPaise:50,customerAgreed:true}])
   await manual.approve()
 }
 expect((await store.read()).approvedBill).toBe(14)
 await expect(stale.approve()).rejects.toThrow()
 expect(await store.prune()).toBe(0)
 await env.withSecurityRulesDisabled(ctx=>ctx.firestore().doc('bills/1').update({at:new Date(Date.now()-8*86400000)}))
 expect(await store.prune()).toBe(1)
 expect((await store.recent()).length).toBe(13)
 await billReview.options[0].approve()
 expect((await store.read()).approvedBill).toBe(14)
 expect((await store.read()).history).toHaveLength(17)
 expect((await getDocFromServer(doc(db,'inventory/master'))).get('history')).toBeUndefined()

 } finally {await env.cleanup()}
},90000)
