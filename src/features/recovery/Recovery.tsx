import { useState } from 'react'
import { sealArchive, verifyArchive } from '../../application/recovery'
import type { ArchiveSource } from '../../application/recovery'

export function Recovery({store}:{store:ArchiveSource}) {
  const [message,setMessage] = useState('')
  async function run(file?:File) {
    const input = document.querySelector<HTMLInputElement>('#recovery-key')!
    const pass = input.value
    input.value = ''
    try {
      const text = file ? await file.text() : await sealArchive(await store.exportState(),pass)
      const state = await verifyArchive(text,pass)
      if (!file) {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob([text]))
        a.download = 'inventory-'+state.version+'.io1'
        a.click()
        setTimeout(()=>URL.revokeObjectURL(a.href),60000)
      }
      setMessage('Verified version '+state.version+', '+state.master.length+' products. No stock changes.')
    } catch { setMessage('Verification failed. Check the passphrase, file and connection.') }
  }
  return <details><summary>Encrypted backup</summary>
    <p>Keep the passphrase separately. Verification opens a local copy only. Recent bills are included.</p>
    <label>Passphrase (16+ characters)<input type="password" autoComplete="new-password" id="recovery-key" /></label>
    <button onClick={()=>void run()}>Download encrypted backup</button>
    <label>Verify offline copy<input type="file" accept=".io1" onChange={e=>{
      const file=e.currentTarget.files?.[0]
      if(file) void run(file)
      e.currentTarget.value=''
    }}/></label><p role="status">{message}</p>
  </details>
}
