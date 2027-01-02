# Architecture Boundaries

Preserve persistence, approval, restore, and history behavior. Keep the existing field mapping for `normalizedName`, `productName`, `id`, `quantity`, `lastApprovedBill`, and `referencePricePaise`. The approved architecture-refactor phase allows existing billing files to move and import/type/composition wiring to change only to decouple modules; billing algorithms and candidate types remain unchanged. No billing policy or behavior change is authorized.

## Current architecture-refactor phase

This is a structural-only phase. `REQUIREMENTS.md` and `ALGORITHM.md` remain unchanged behavior contracts; all existing validation, pricing, identity, persistence, approval, restore, history, security, Firebase rules, UI flow, CSS, package dependencies, auth, storage, and deployment behavior must be preserved. No production approval is granted.

### Centralized test mirror scope

The approved follow-on scope is test-only. A centralized root `test/` mirror shall replace the existing test locations under `src/`; the mirror keeps the existing path structure, moves setup and all 18 suites including `setupTests.ts`, and makes only the reference and discovery adjustments required by relocation. Assertions remain unchanged. Vitest setup/discovery, TypeScript `tsconfig` includes, and CI filter paths must resolve the relocated suites. Copilot is the sole writer and owns specification, tests/CI, and independent verification. Production `src/` files must remain byte-identical. No package dependency, rules, algorithm, UI, data, staging, or production change is in scope. No commit, push, or deployment is authorized until separate owner approval.

### Target module map and dependency direction

- Keep existing `domain/inventory` and `domain/pricing`. Move pure billing algorithms and candidate types unchanged to `domain/billing`, pure stock merge to `domain/stockMerge`, and the shared hash implementation to `shared/hash`.
- `application/inventory` owns Inventory, InventoryStore, receipt and saved-bill contracts; shared snapshot, checkCurrent, digest, replay, size, and serialize helpers; and stock CSV, preview, import, and restore use cases.
- `application/billing` owns `billFlow` and a generic `BillSearch` function type. It imports no worker or infrastructure modules.
- `application/manual-billing` owns the existing manual use cases, using the public approval API from `application/billing` and billing domain modules.
- `application/recovery` owns offline archive verification/encryption and the `ArchiveSource` contract; it imports no concrete Firebase adapter.
- Concrete memory, Firestore, secure, emulator, session, and worker adapters belong under `infrastructure` (memory, firebase, and worker). Only composition roots wire adapters.
- Stock, automatic-billing, manual-billing, and recovery feature UI use public application contracts/facades. Shared bill table/record components and styles belong in `ui/shared`.
- Workspace composes `BillPanel` and `ManualPanel` using a typed injected child and search function; neither feature imports the other directly.
- `Staging`, `LocalWorkspace`, `App`, and `Workspace` remain composition roots. Firebase auth and session behavior remain unchanged there.

Domain and shared modules must not depend on application, UI, infrastructure, browser SDKs, or browser-specific DOM globals. Portable Web Crypto is permitted in shared/hash and existing application services may use portable Web APIs including crypto, TextEncoder and Date. Application modules may depend only on domain/shared and authorized public application facades, never Firebase, React, or infrastructure. Infrastructure may depend only on its own layer, domain, and public application contracts. Feature UI may depend only on its own feature, public application/domain/shared APIs, and shared UI. Composition roots are the sole feature/adapter wiring boundary.

Test and CI enforcement is handed off after this documentation phase: check resolved TypeScript imports/exports (including type-only and dynamic imports), cycles, each layer rule above, and composition-root exceptions. Preserve existing tests and add boundary and composition tests. Run baseline and final unit/integration suites, typecheck, lint, build, emulator checks, and an independent local synthetic app-entry-point check. Allow at most two correction rounds and no paid usage. No commit, push, or deployment before separate owner review.

## Active staging rollback

Restore 4f90a9e business behavior. CSV uses productName,quantity,referencePrice in rupees. Merge by normalized name and exact paise. No cost markup, reference rounding, automatic price suggestions or staged single-unit passes. Search regular stock first, then at most two scarce units only after proven zero matches. Keep exact split GST and natural round-off. Manual changes require one selected line, explicit agreement and a signed 50 or 100 paise change per unit. Never save without explicit approval.

The 7ef460c owner-only staging shell, worker transport, server-backed inventory adapter, approved backup, restore protection, counter, replay and seven-day history remain active. The inventory list shows reference prices. Local-only deployment notes in the historical baseline are superseded. Earlier cost and pricing decisions remain archived in backup/pre-csv-rollback-20261223. This change includes no data migration.

## Baseline specification and historical context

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
4. Recheck master version and successful-file history at application time. Require explicit approval and a verified full backup under D5. Commit stock and history atomically with a separate operation ID for safe retries. See the local storage boundary below.

## Bill generation

1. Pass a read-only stock snapshot, whole-rupee gross and latest approved bill sequence to recommendBills in candidateSearch.ts. stockPriority.ts orders products from this snapshot. Worker integration is deferred.
2. Search the actual subtotals that naturally round to the requested gross. See [candidate search](ALGORITHM.md) for bounds, limits and ordering.
3. Recheck each line against original stock, recompute split GST and signed round-off and require exact final equality. Expose whether the search stopped early, exhausted the possibilities or reached its budget. Return per-pass budgets, visits and termination with the first two verified results. No inventory or recency writes.
4. Process a single bill. Approval updates quantities and approved recency atomically.

## Manual sale preview

priceAdjustment.ts exposes previewAdjustment(stock, basket, rupees, changes). Supply fresh stock, selected IDs with names, normalized names, reference prices and quantities, and exactly one change with id, unitDeltaPaise and customerAgreed. The caller must obtain genuine agreement. The module returns invalid with an error code or preview with original totals, reconstructed sale lines, adjusted totals and eligibility. Approval and writes are separate later operations.

## Production write path to verify

Bind approval to the reviewed changes and inventory version. Recheck the version and stock bounds in a Firestore transaction. Record the inventory change, version history and transaction together. Use a stable operation ID to prevent duplicate application on retry. If stock changed, refresh and request a new review. On uncertain completion, check the operation ID before retrying.

Before persistence work, validate which invariants Firestore rules can enforce, how large uploads fit transaction limits and how failures are surfaced. Never report success until the write is confirmed.

## Verification plan

Test parser diagnostics and price conversion, additive merges, bounded search, GST boundaries, ranking and single-bill stock conservation. Before release, exercise concurrent approvals, duplicate retries, unauthorized access and worker responsiveness on desktop, Android Chrome and iOS Safari.

## Phase 8 local storage boundary

The development-only LocalWorkspace defaults to MemoryInventory. npm run dev -- --mode emulator selects EmulatorInventory on 127.0.0.1:8787 with project demo-inventory-local and a simulated demo-owner identity. Use synthetic data only. Neither mode uses production credentials. Session memory resets on page reload. Emulator state survives a browser reload but is lost on emulator shutdown. The production build omits these screens.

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
- billFlow.ts captures verified options from recommendBills or a confirmed previewAdjustment. Explicit approval checks the reviewed state and amounts again. A successful transaction writes bills/{number}, deducts quantities, updates product recency, appends a receipt and increments the counter exactly once. Bigint values use decimal strings. Retry the same review handle or resolve its operation ID before repeating uncertain work. No deferred offline approvals. Handles are session-local and no cross-reload pending-operation queue is provided.
- Bill History uses a rolling 168-hour window. The emulator uses a server timestamp from state/clock. On online workspace entry, tab change or reconnect, remove up to 50 expired contents per pass separately from approval. Hide expired entries even when cleanup lags. No minimum count, scheduler, paid TTL or managed backup service. Keep only bill number, operation ID, versions, kind and fingerprint in permanent bill receipts.
- firestore.demo.rules denies other accounts, constrains append-only history, protects immutable backups, pairs counter and bill creation, and rejects early deletes. The demo identity can be simulated by any local emulator client. Never deploy these rules. Rules do not independently prove CSV contents, JSON stock semantics, user approval or arbitrary bill math. Real authentication, production rules, quota testing and independent recovery remain separate work.

## Secure production feature (local only)

Structured inventory, master counters, bills by number, and inventoryBackups; internal master operations/files.

## Owner-first release gate

In the approved owner-first rollout, access/owner contains the UID of the single verified Google owner, while three-member mode requires exactly three verified, unique UIDs via ids with no two-owner configuration or placeholder accounts. Only an administrator may update configuration after approval, with no automatic enrollment. Separate production and staging project guards must remain enforced, only one active user may be enabled, data must not be copied between environments, and production deployment is prohibited until verified sign-in and staging acceptance are complete.

## Gross residual reconciliation boundary

The manual reconciliation branch is separate from automatic candidate search. It receives `{productId,productName,price,qty}` entries, user-edited positive integer-paise effective prices on private copies, and the full positive-stock inventory. Blank selected qty is `0` for search. Automatic search continues to receive the unchanged stock snapshot and gross engine contract.

Selection identity is product ID only: merge quantities and effective prices, enforce 12 distinct IDs and current availability, and retain original/reference prices independently of edited effective prices. Positive signed difference is `guideNet - selectedSubtotal`; a negative difference is mismatch and zero bypasses only mismatch checks. Rank observed misses by absolute signed difference and never rank exact matches separately. For partial selection, reduce remaining stock only for selected IDs and their qty; do not add unselected fallback. Compute residual gross through `billTotals(diff).finalPaise/100` and pass that value to the unchanged gross engine, never subtract a previously rounded gross. A standalone no-selection nearest preview may use all stock.

The adapter verifies exact merged net and whole-bill GST/final gross, not per-line GST. It preserves consent and target gross, and persistence is through the shared atomic bill service with session lease, inventory version, operation receipt and counter checks. Save is enabled only for zero signed difference plus exact verified whole-bill gross.
