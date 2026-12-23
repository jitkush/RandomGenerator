# Inventory Optimizer high-level design

Architecture for the owner-only staging pilot and the approved staging changes. See REQUIREMENTS.md for approved behavior and PROGRESS.md for verification status. Production hardening is separate.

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
2. Display valid source rows in their original order with uploaded quantities and computed prices. Keep the before, added and after plan separate. Consolidate matching IDs by normalized name, price and basis. For new CP imports version the rounding rule. Preserve unversioned prices and unknown-cost rows.
3. After approval, verify the preview version and save a complete, recoverable backup of that master version linked to the upload. Stop on any backup failure. Cancelling leaves stock unchanged.
4. Only after verifying the backup, commit the approved changes through the shared write path. If the master version changed, stop and require a refreshed preview, approval and matching backup. Test backup failure, stale versions, retry safety and recovery of unchanged as well as changed entries.

## Phase 3 module boundaries

The following modules live in src/features/stock-upload/. The inventory types and key are defined in src/domain/inventory.ts.

1. Call csvPreview.ts previewCsv(bytes, context, nextId) with an ArrayBuffer, versioned master snapshot and history of applied, failed and cancelled uploads. It snapshots inputs, decodes strict UTF-8 for parseInventoryCsv and hashes the same original bytes with Web Crypto. Decode or digest failures reject the promise and must stop the caller.
2. uploadPreview.ts previewUpload accepts the Phase 2 ImportResult, version, master, SHA-256 hex and successful hashes. It returns version, sha256, issues, errors, changes and eligibleForApproval. Eligibility alone grants no approval.
3. stockMerge.ts planStock builds the read-only change list. StockItem adds a stable ID and nullable lastApprovedBill sequence. Existing entries stay in master order, followed by new keys in CSV order. Call createPreviewIds(generate) once per upload and reuse it for repeated previews. Supply a trusted local generator without persistent side effects. Discard the helper when the upload ends.
4. Recheck master version and successful-file history at application time. Require explicit approval and a verified full backup under D5. Commit stock and history atomically with a separate operation ID for safe retries. See the local storage boundary below.

## Bill generation

1. Pass a read-only stock snapshot, whole-rupee gross and latest approved bill sequence to recommendBills in candidateSearch.ts. stockPriority.ts orders products from this snapshot. The worker runs this search in staging.
2. Search the actual subtotals that naturally round to the requested gross. See [candidate search](ALGORITHM.md) for bounds, limits and ordering.
3. Recheck each line against original stock, recompute split GST and signed round-off and require exact final equality. Expose whether the search stopped early, exhausted the possibilities or reached its budget. Return per-pass budgets, visits and termination with the first two verified results. No inventory or recency writes.
4. Process a single bill. Approval updates quantities and approved recency atomically.

## Manual sale preview

BillPanel lists all stock and limits the selected basket to 12 IDs. manualDraft computes live totals. The worker supplies verified automatic options or an editable estimate. editableBasket and sellingSuggestion propose quantities and optional adjustments without approval authority. Preserve typed values. The user explicitly applies suggestions, agrees to changed prices, reviews and separately saves. priceAdjustment.previewManual and billFlow rebuild the sale from fresh stock. The older previewAdjustment interface remains limited to its legacy callers.

## Production write path to verify

Bind approval to the reviewed changes and inventory version. Recheck the version and stock bounds in a Firestore transaction. Record the inventory change, version history and transaction together. Use a stable operation ID to prevent duplicate application on retry. If stock changed, refresh and request a new review. On uncertain completion, check the operation ID before retrying.

Before production release validate which invariants Firestore rules enforce, how stock and growing receipts fit transaction limits and how failures are surfaced.

## Verification plan

Test parser diagnostics and price conversion, additive merges, bounded search, GST boundaries, ranking and single-bill stock conservation. Before release, exercise concurrent approvals, duplicate retries, unauthorized access and worker responsiveness on desktop, Android Chrome and iOS Safari.

## Phase 8 local storage boundary

The development-only LocalWorkspace defaults to MemoryInventory. npm run dev -- --mode emulator selects EmulatorInventory on 127.0.0.1:8787 with project demo-inventory-local and a simulated demo-owner identity. Use synthetic data only. Neither mode uses production credentials. Session memory resets on page reload. Emulator state survives a browser reload but is lost on emulator shutdown. The default build omits these screens. Staging mounts Workspace after owner verification. InventoryList shows all items including legacy rows with unknown cost fields. See LLD.md.

### Run locally on Windows

Use Java 25 and the official Firestore emulator 1.23.0. This checkout used firebase-tools 16.0.0 to download the emulator into ignored .firebase/emulators and a checksum-verified Adoptium Temurin JRE 25.0.5.1+2 in ignored .firebase/temurin25. No global Java changes are required. From the project root in PowerShell, with those files present:

~~~powershell
$java = (Get-ChildItem .firebase/temurin25 -Filter java.exe -Recurse | Select-Object -First 1).FullName
& $java -jar .firebase/emulators/cloud-firestore-emulator-v1.23.0.jar --host 127.0.0.1 --port 8787 --project_id demo-inventory-local --rules firestore.demo.rules
~~~

In a second terminal run npm run dev -- --mode emulator for manual testing. For the integration test use a separate fresh, empty emulator with no other clients. In a fresh PowerShell process set $env:VITE_TEST_LOCAL_FIRESTORE='yes' and run npm test -- emulatorInventory. Stop the emulator after testing. The test ages its own synthetic record with the official test helper. Ordinary deletion uses owner permissions. Default npm test skips this case.

### Data and transactions

- state/master stores versioned stock JSON, approval sequence and an append-only array of serialized operation receipts. Each new transaction also creates a unique immutable operations/{id} marker. state/counter holds lastBillNumber and a server updatedAt. Only an absent pair initializes empty. Missing or inconsistent counterparts fail closed. The single-document design keeps the version and all markers atomic but bounds total history. Guard each encoded master, backup and bill at 750 KiB. This conservative JSON guard is separate from Firestore limits. Stop on size errors and plan migration before growth reaches the guard. Never truncate history to make an import fit.
- `inventoryBackups/master_bkp_<timestamp>_<uploadId>` stores a complete immutable pre-import payload with a server creation timestamp. Rebuild the reviewed plan, read back and compare the full snapshot before publication. Recheck the same backup and exact current version, contents, approval sequence and history inside the transaction. A failed operation may leave an inactive snapshot. Only a committed upload changes the active rollback target. No automatic backup deletion or expiry. This is application rollback, not independent disaster recovery.
- Only the latest upload can be undone once. Both preview and confirm require unchanged post-upload state, verified snapshot and unchanged saved bill sequence. Restore publishes the prior products as a new version. Receipt history, applied byte hashes and the counter survive. A later successful upload supplies its own rollback target.
- billFlow.ts captures verified options from recommendBills or a confirmed previewManual. Explicit approval checks the reviewed state and amounts again. A successful transaction writes bills/{number}, deducts quantities, updates product recency, appends a receipt and increments the counter exactly once. Bigint values use decimal strings. Retry the same review handle or resolve its operation ID before repeating uncertain work. No deferred offline approvals. Handles are session-local and no cross-reload pending-operation queue is provided.
- Bill History uses a rolling 168-hour window. The emulator uses a server timestamp from state/clock. On online workspace entry, tab change or reconnect, remove up to 50 expired contents per pass separately from approval. Hide expired entries even when cleanup lags. No minimum count, scheduler, paid TTL or managed backup service. Keep only bill number, operation ID, versions, kind and fingerprint in permanent bill receipts.
- firestore.demo.rules denies other accounts, constrains append-only history, protects immutable backups, pairs counter and bill creation, and rejects early deletes. The demo identity can be simulated by any local emulator client. Never deploy these rules. Rules do not independently prove CSV contents, JSON stock semantics, user approval or arbitrary bill math. Production authorization hardening, quota testing and independent recovery remain separate work.

### Bill policy boundary

The worker and automatic confirmation use the same ordered search on an unchanged snapshot. A candidate must remain one of the recommended exact results. Manual review and confirmation independently rebuild the basket directly from available stock, with no scarcity ceiling. Only agreed selling prices affect this transaction. The guide and deltas are computed in memory and do not alter stored prices or counters.
