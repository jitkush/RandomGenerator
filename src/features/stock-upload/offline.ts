import { digest, snapshot } from './inventoryFlow'
import { serialize } from './inventoryStore'
import type { SecureInventory } from './secureInventory'

const bytes = new TextEncoder()
const base64 = (data: Uint8Array) => {
  let result = ''
  for (let i=0;i<data.length;i+=8192) result += String.fromCharCode(...data.subarray(i,i+8192))
  return btoa(result)
}
const decode = (s:string) => Uint8Array.from(atob(s),c => c.charCodeAt(0))
async function derive(pass:string,salt:Uint8Array<ArrayBuffer>) {
  if (pass.length < 16) throw Error('Use a long private passphrase (16+ characters).')
  const secret = await crypto.subtle.importKey('raw',bytes.encode(pass),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},secret,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
export async function sealArchive(value:unknown,pass:string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv},await derive(pass,salt),bytes.encode(serialize(value)))
  return ['IO1',base64(salt),base64(iv),base64(new Uint8Array(encrypted))].join('.')
}
export async function openArchive(text:string,pass:string) {
  const parts = text.split('.')
  if (parts.length!==4 || parts[0]!=='IO1') throw Error('Unknown backup format')
  const [salt,iv,data] = parts.slice(1).map(decode)
  if (salt.length!==16 || iv.length!==12) throw Error('Invalid backup')
  const plain = await crypto.subtle.decrypt({name:'AES-GCM',iv},await derive(pass,salt),data)
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(plain))
}

export async function verifyArchive(text:string,pass:string) {
  const {state,backups,bills}: Awaited<ReturnType<SecureInventory['exportState']>> = await openArchive(text,pass)
  const fail = () => { throw Error('Inconsistent recovery snapshot') }
  snapshot(state)
  let n = 0
  const ids = new Set<string>(), hashes = new Set<string>()
  for (const [i,r] of state.history.entries()) {
    if (ids.has(r.id) || r.from!==i || r.to!==i+1 || r.approvedBill!==(r.kind==='bill'?++n:n)) fail()
    ids.add(r.id)
    if (r.kind==='upload') {
      const saved = backups.find(b=>b.key===r.backupKey)?.text
      if (!saved || hashes.has(r.sha256) || await digest(saved)!==r.backupDigest ||
          snapshot(JSON.parse(saved))!==saved) fail()
      hashes.add(r.sha256)
    }
  }
  if (state.version!==ids.size || n!==state.approvedBill || backups.length!==hashes.size ||
      bills.some(b=>b.number<1 || b.number>n)) fail()
  return state
}
