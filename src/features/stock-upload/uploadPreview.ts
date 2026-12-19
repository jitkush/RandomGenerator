import type { Diagnostic, ImportResult } from './inventory'
import { planStock, type StockChange } from './stockMerge'
import type { StockItem } from '../../domain/inventory'

export async function fileSha256(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export interface PreviewInput {
  version: string
  master: readonly StockItem[]
  parsed: ImportResult
  sha256: string
  successfulHashes: readonly string[]
}

export type UploadPreview = Readonly<{
  version: string
  sha256: string
  issues: readonly Readonly<Diagnostic>[]
  errors: readonly string[]
  changes: readonly StockChange[]
  eligibleForApproval: boolean
}>

const digestPattern = /^[a-f0-9]{64}$/i

export function previewUpload(input: PreviewInput, nextId: (key: string) => string): UploadPreview {
  const { version, parsed, master, successfulHashes } = input
  const sha256 = input.sha256.toLowerCase()
  const issues = parsed.issues.map(issue => ({ ...issue }))
  const errors: string[] = []
  const skipped = new Set(issues.map(issue => issue.row))
  if (parsed.rows.some(entry => skipped.has(entry.row))) errors.push('Conflicting CSV diagnostics')
  if (!version.trim()) errors.push('Missing master version')
  if (!parsed.eligibleForApproval || !parsed.rows.length || issues.some(i => i.kind !== 'incomplete')) {
    errors.push('CSV is not eligible for approval')
  }
  if (!digestPattern.test(sha256) || !successfulHashes.every(hash => digestPattern.test(hash))) {
    errors.push('Invalid SHA-256 fingerprint')
  } else if (successfulHashes.some(hash => hash.toLowerCase() === sha256)) {
    errors.push('Identical file already applied')
  }

  const blocked = { version, sha256, issues, errors, changes: [], eligibleForApproval: false }
  if (errors.length) return blocked
  const result = planStock(master, parsed.rows, nextId)
  if ('error' in result) return { ...blocked, errors: [result.error] }
  return { version, sha256, issues, errors, changes: result.changes, eligibleForApproval: true }
}
