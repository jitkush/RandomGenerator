# Inventory Optimizer high-level design

Draft for review. Phase 1.2 provides the application foundation. This design describes future phases under the [requirements](REQUIREMENTS.md) and [decision log](DECISIONS.md).

## Components

| Component | Responsibility |
| --- | --- |
| React dashboard | Collect CSV files and sales targets, display diagnostics and alternatives, collect explicit approval. |
| TypeScript domain modules | Parse fields, identify products, calculate stock changes, search, rank and verify results without UI or database dependencies. |
| Web Worker | Run calculations on a versioned inventory snapshot. Return results with the request ID and snapshot version. Discard stale results in the dashboard. |
| Firebase adapter | Sign in the single authorized user, read inventory and submit approved changes. Restrict access through Firestore rules. |
| Firebase Hosting | Serve the static Vite build and worker assets within Spark. |

## Stock upload

1. Parse CSV into valid rows, incomplete rows, invalid values and file errors. Show row numbers and reasons. Reject structural errors. Skip incomplete rows and block approval if any value is invalid or no valid rows remain.
2. Group valid rows by inventory key. Preview current, added and resulting quantities for each entry. For example, 6 existing units plus matching rows of 2 and 3 yield 11. A different reference price starts a separate entry.
3. After approval, verify the preview version and save a complete, recoverable backup of that master version linked to the upload. Stop on any backup failure. Cancelling leaves stock unchanged.
4. Only after verifying the backup, commit the approved changes through the shared write path. If the master version changed, stop and require a refreshed preview, approval and matching backup. Test backup failure, stale versions, retry safety and recovery of unchanged as well as changed entries.

## Phase 3 module boundaries

The following modules live in src/features/stock-upload/. The inventory types and key are defined in src/domain/inventory.ts.

1. Call csvPreview.ts previewCsv(bytes, context, nextId) with an ArrayBuffer, versioned master snapshot and history of applied, failed and cancelled uploads. It snapshots inputs, decodes strict UTF-8 for parseInventoryCsv and hashes the same original bytes with Web Crypto. Decode or digest failures reject the promise and must stop the caller.
2. uploadPreview.ts previewUpload accepts the Phase 2 ImportResult, version, master, SHA-256 hex and successful hashes. It returns version, sha256, issues, errors, changes and eligibleForApproval. Eligibility alone grants no approval.
3. stockMerge.ts planStock builds the read-only change list. StockItem adds a stable ID and nullable lastApprovedBill sequence. Existing entries stay in master order, followed by new keys in CSV order. Call createPreviewIds(generate) once per upload and reuse it for repeated previews. Supply a trusted local generator without persistent side effects. Discard the helper when the upload ends.
4. Persistence integration must recheck the master version and successful-file history at application time. Require explicit approval and a verified full backup under D5. Commit stock and history atomically with a separate operation ID for safe retries. Backup storage, retention and restoration remain open.

## Bill generation

1. Pass a read-only stock snapshot, whole-rupee gross and latest approved bill sequence to recommendBills in candidateSearch.ts. stockPriority.ts orders products from this snapshot. Worker integration is deferred.
2. Search the actual subtotals that naturally round to the requested gross. See [candidate search](ALGORITHM.md) for bounds, limits and ordering.
3. Recheck each line against original stock, recompute split GST and signed round-off and require exact final equality. Expose whether the search stopped early, exhausted the possibilities or reached its budget. Return per-pass budgets, visits and termination with the first two verified results. No inventory or recency writes.
4. For batches, deduct selected quantities from a temporary snapshot in order. Recalculate dependent results if an earlier selection changes. Only approved bills affect permanent recency.

## Manual sale preview

priceAdjustment.ts exposes previewAdjustment(stock, basket, rupees, changes). Supply fresh stock, selected IDs with names, normalized names, reference prices and quantities, and exactly one change with id, unitDeltaPaise and customerAgreed. The caller must obtain genuine agreement. The module returns invalid with an error code or preview with original totals, reconstructed sale lines, adjusted totals and eligibility. Approval and writes are separate later operations.

## Proposed write path

Bind approval to the reviewed changes and inventory version. Recheck the version and stock bounds in a Firestore transaction. Record the inventory change, version history and transaction together. Use a stable operation ID to prevent duplicate application on retry. If stock changed, refresh and request a new review. On uncertain completion, check the operation ID before retrying.

Before persistence work, validate which invariants Firestore rules can enforce, how large uploads fit transaction limits and how failures are surfaced. Never report success until the write is confirmed.

## Verification plan

Test parser diagnostics and price conversion first. Then cover additive merges, bounded search against small exhaustive examples, GST boundaries, ranking and batch stock conservation. Before release, exercise concurrent approvals, duplicate retries, unauthorized access and worker responsiveness on desktop, Android Chrome and iOS Safari.
