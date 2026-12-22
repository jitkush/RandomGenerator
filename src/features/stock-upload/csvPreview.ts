import { parseInventoryCsv, type ImportResult } from './inventory'
import { fileSha256, previewUpload, type PreviewInput, type UploadPreview } from './uploadPreview'

export type UploadContext = Pick<PreviewInput, 'version' | 'master'> & {
  history: readonly { status: 'applied' | 'failed' | 'cancelled', sha256: string }[]
}

type CsvPreview = UploadPreview & {
  columns: NonNullable<ImportResult['columns']>
  rows: ReadonlyArray<Readonly<ImportResult['rows'][number]>>
}

// Capture the bytes once. Only completed imports belong in successfulHashes.
export async function previewCsv(bytes: ArrayBuffer, context: UploadContext,
  nextId: (key: string) => string): Promise<CsvPreview> {
  const input = bytes.slice(0)
  const { version } = context
  const master = context.master.map(item => ({ ...item }))
  const successfulHashes = context.history.filter(event => event.status === 'applied').map(event => event.sha256)
  const text = new TextDecoder('utf-8', { fatal: true }).decode(input)
  const parsed = parseInventoryCsv(text)
  const sha256 = await fileSha256(input)
  const plan = previewUpload({ version, master, successfulHashes, parsed, sha256 }, nextId)
  return { ...plan, columns: parsed.columns ?? [], rows: plan.eligibleForApproval ? parsed.rows : [] }
}
