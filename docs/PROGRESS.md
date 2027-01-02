# Progress and Historical Notes

Keep rollback CSV statements only as historical context; they are obsolete and do not define current behavior. Report verification only when actually performed; never fabricate test, build, or CI results.

## Active staging rollback

Restore 4f90a9e business behavior. CSV uses productName,quantity,referencePrice in rupees. Merge by normalized name and exact paise. No cost markup, reference rounding, automatic price suggestions or staged single-unit passes. Search regular stock first, then at most two scarce units only after proven zero matches. Keep exact split GST and natural round-off. Manual changes require one selected line, explicit agreement and a signed 50 or 100 paise change per unit. Never save without explicit approval.

The 7ef460c owner-only staging shell, worker transport, server-backed inventory adapter, approved backup, restore protection, counter, replay and seven-day history remain active. The inventory list shows reference prices. Local-only deployment notes in the historical baseline are superseded. Earlier cost and pricing decisions remain archived in backup/pre-csv-rollback-20261223. This change includes no data migration.

## Earlier records (superseded where inconsistent with the rollback)­

# Progress

## Current approved architecture-refactor phase

**Status: local modular rewrite and verification complete; no release approval.** The owner approved a behavior-preserving refactor with one narrow structural exception to prior no-billing-folder-change wording: existing billing files may move and imports/types/composition wiring may change solely for module decoupling. Billing algorithms and candidate types moved unchanged. `REQUIREMENTS.md` and `ALGORITHM.md` remain unchanged contracts; no production approval is granted.

### Approved test-only reorganization


**Status: relocation, configuration, and independent verification complete; no release approval.** The owner approved centralized test relocation only: a root `test/` mirror of the existing `src/` test paths, moving setup plus all 18 suites and `setupTests.ts`, preserving assertions, adjusting module/mock references and Vitest discovery, updating TypeScript `tsconfig` includes, and updating CI filter paths. Copilot is the sole writer and owns specification, test/CI changes, and independent verification. Production `src/` contents must remain byte-identical. No package dependency, rules, algorithm, UI, data, staging, or production change is authorized. No historical evidence is superseded or altered. No commit, push, or deployment is authorized until separate owner approval.

Independent review confirmed Vite discovery under `test/**/*.test.{ts,tsx}`, TypeScript inclusion of `test`, the relocated CI filters, and test imports/mock paths resolving from the mirrored test tree to `src/`. The 19 moved test/setup files are equivalent to their originals except for import paths and line endings. There are no runtime `src/` changes. Fresh loopback Firestore emulators used ports `127.0.0.1:8787` and `127.0.0.1:18789`. The first test attempt had an incorrect harness configuration: the optional staging-rules subgate was enabled, and its initial permission check failed against the demo emulator (18 files: 17 passed, 1 failed; 210 tests: 209 passed, 1 failed; exit code 1). This is distinct from the corrected retry, which kept the staging-rules subgate disabled and ran `npm test` once with the requested environment already set. Actual output: `> inventory-optimizer@0.0.0 test`, `> vitest run`, `RUN v5.1.2 D:/inventory-modularity`, `Test Files 18 passed (18)`, `Tests 210 passed (210)`, `Start at 22:32:29`, `Duration 13.32s (tests 56%, environment 26%, setup 9%, import 7%, transform 2%, worker 1%)`; exit code 0. Codex independently reported 210/210 passing. Seven staging bundle files were byte identical. No commit, push, or deployment occurred.

Target boundaries: retain `domain/inventory` and `domain/pricing`; move pure billing algorithms/candidate types to `domain/billing`, pure stock merge to `domain/stockMerge`, and shared hash to `shared/hash`. Place inventory contracts/helpers and stock CSV/preview/import/restore use cases in `application/inventory`; billFlow and generic BillSearch type in `application/billing`; existing manual use cases in `application/manual-billing`; and offline archive verify/encrypt plus ArchiveSource contract in `application/recovery`. Concrete memory/Firestore/secure/emulator/session/worker adapters belong in infrastructure. Feature UI uses public application APIs and `ui/shared`; Workspace composes BillPanel and ManualPanel using typed injection. Staging, LocalWorkspace, App, and Workspace remain composition roots, with Firebase auth/session behavior unchanged. See [HLD](HLD.md#current-architecture-refactor-phase) for the full dependency rules.

The completed local rewrite reduced direct cross-feature import edges from 14 to zero. All 14/14 critical non-import module AST checks were exact; 64/64 original non-UI runtime function bodies were unchanged; five core billing modules were unchanged beyond imports. Eight architecture guard tests were added. Work followed documentation-first sequencing and two test-only correction rounds. Rules, dependencies, requirements, and algorithm contracts were unchanged.

Verification: the corrected Copilot retry executed `npm test` exactly once and observed 18 test files and 210 tests pass (zero failures; exit code 0). Codex independently verified 210/210 on fresh demo Firestore emulators and reported typecheck, lint, and build passing. Browser access approval timed out, so browser behavior was not independently verified. Seven staging bundle files were byte identical; no runtime `src/` changes occurred. No commit, push, or deployment occurred; no production approval is implied.

## Staging release approved after 3788150

The 3788150 baseline uses cost CSV, reference-price search and five quantity stages. The approved scope includes versioned reference rounding, direct checks, shared budget allocation, editable assistance and full-list manual selection. The owner approved GitHub publication and staging Hosting only, including the 50-paise per-unit suggestion cap. The app must show the complete inventory while limiting selection to 12 IDs. Real device testing and production security gates remain open.

## Local implementation verification from 3788150

At verification time this build was local and unpublished. It includes versioned CP rounding for new imports, bounded regular-repeat recovery, a separate manual estimate with optional per-unit suggestions, editable price defaults, explicit proposal application and a 12-ID selection cap across the complete inventory. No legacy rewrite.

- Typecheck, lint, default build and local staging-mode build passed. Vite reported a roughly 557 kB staging chunk before compression. No deployment.
- Default suite passed 213 tests. The one opt-in local Firestore test passed separately on a fresh demo emulator. The real staging service was not exercised.
- 160 synthetic requests on the regular and low fixtures, with old and new pricing. With old prices the four requested low targets had no exact match from the bounded search. Each had a customer-consent proposal verified at the exact gross. Fresh cost uploads produced 5, 5, 2 and 5 exact candidates for 3537, 10000, 4200 and 3600 respectively.
- Local headless Chrome ran the real component and Web Worker on all four targets with both price generations. The harness used temporary profiles and memory storage, a synthetic file input for new stock, and synthetic preloaded records for old stock. Eight flows passed through explicit approval. Tests covered decimal editing, stock boundaries, selection limits, retained edits, consent, and no write at preview. Browser-generated input events are distinct from human keyboard and mobile device testing.
- Direct access to the built-in browser was unavailable. Authenticated staging, mobile devices, production rules, durability at scale and independent disaster recovery remain unverified here. The proposed suggestion cap remains subject to release review.

## Owner-only staging update

Added priced CSV template, itemized inventory, editable manual baskets with live GST and exact-target review, worker search and protected staging workspace. Legacy rows require no rewrite. Staging uses the existing owner rules, with no enrollment or production schema redesign. Earlier phase notes below are historical.

## Completed phases

- Phase 0: Environment verification and Firebase CLI/project-access verification.
- Phase 1.2 dependency remediation within Phase 1, verified 2026-12-17. See [collaboration record](COLLABORATION.md).

- Phase 2 inventory model and CSV parser completed and approved.

## Phase 8 local verification

- Added synthetic stock uploads, verified snapshots, one guarded restore, single-bill approval and seven-day history. See [local setup and limits](HLD.md#phase-8-local-storage-boundary).
- Windows Node 22.14.0, Firebase JS SDK 12.19.0, rules-unit-testing 5.0.0, Firestore emulator 1.23.0 and local Java 25. Firebase packages are pinned development dependencies.
- Codex passed typecheck, lint, build and 156 default tests. Copilot independently reviewed the storage contract and ran npm test with 156 passes. Its review prompted append-only receipt protection and create-only operation IDs. The default suite skips the separate emulator test.
- Codex separately passed the loopback Firestore integration test with mock identities. Covered unauthorized access, rollback, immutable history, competing saves, retries, early-delete rejection, aged-content deletion, sequence continuity and adjusted prices. No production sign-in, browser/device certification, real quota tests or durable disaster recovery.

## Phase 6 local review

- Added a pure manual price preview and 14 tests. No search changes, automatic adjustments, approval, persistence or UI.
- Codex passed typecheck, lint, build and 136 tests in seven files. Copilot reviewed without fixtures, then independently proposed tea and rice (+48 paise round-off) and oil and salt (-1 paisa at the low-stock limit). Both passed. Copilot also ran npm test with 136 passes and verified exit code 0. The existing subtotal search helper is outside the preview path.

## Phase 5 local review

- Added stock-priority recommendations and a restricted second pass.
- Codex passed typecheck, lint, production build and 122 tests across six files. Copilot independently proposed the one-step budget, two versus three low units and single regular match cases. The existing counter charges separately for product and quantity. A new test initially exposed unnecessary visits after a match. The search now checks the cheapest possible additional line. Copilot reviewed the revision and ran npm test with 122 passes and verified exit code 0.
- Windows, Node 22.14.0, Vitest 5.1.2. Synthetic 300/500-product snapshots with regular, low and first-ten replenished stock at gross 103, 540 and 1000 used 100,000 steps per search at most. Phase 5 found exact matches on 14 of 18 inputs, exhausted two without matches and hit the limit on two low-stock 500-product cases. The Phase 4 baseline found matches on six inputs and hit the limit on 15 including three with matches. These fixtures measure search coverage only.

## Phase 4 status

- Baseline commit e249702 includes Phase 3.
- Phase 4 pure candidate search and verification implemented locally for review. No ranking, worker integration, UI, persistence or stock changes.

### Phase 4 verification on 2026-12-18

Codex passed typecheck, lint, production build and 112 tests in five files, including 35 new cases. Copilot reviewed without fixtures first and proposed split-tax ties, 48/49 paise, 145/146 paise and thirteen 4-paise products. The two singles and their combined 97-paise subtotal all match one rupee. Copilot confirmed this on review and found no concrete defect. Its timing wrapper was blocked before execution. Its separate plain npm test run passed all 112 tests with verified exit code 0.

An independent exhaustive enumeration of the six-product synthetic fixture counted 6, 414, 13, 474 and 1093 matches for gross targets 540, 2442, 2666, 5135 and 5253 respectively. Bounded search returned five per target. Both methods found none for 1000, 425, 485, 753 and 808. The ten searches used 181 to 7240 steps each. The 2000-product synthetic smoke case reached its configured 5000-step limit without a match. Its feasibility remains unknown. These are synthetic work counts, not device benchmarks.

### Phase 3 verification on 2026-12-18

Codex added 27 preview and merge tests and 11 byte-to-preview tests. Typecheck, lint, all 77 tests across four files and production build passed. Copilot independently ran npm test with only that command permitted for this review. Its session log confirmed 77 passes, zero failures and exit code 0. Codex remained the sole writer.

Copilot proposed repeat-preview IDs, conflicting diagnostics, hash casing and one-paisa separation. Codex added upload-scoped ID reuse and a guard against overlapping valid and skipped rows. ID generation is in memory. Copilot then proposed a CSV coverage matrix including malformed files, quoted commas, line gaps, mixed diagnostics and renamed or resaved files. Codex added integration cases and Copilot found no concrete defects in the final review. Tests used synthetic data and supplied snapshots. Browser and persistent integration remain untested.

## Pending phases

- Phase 7 skipped. Production connection and later phases remain pending.

## Phase 2 verification on 2026-12-18

Implemented [P1–P5](DECISIONS.md) in src/features/stock-upload/inventory.ts with diagnostics and eligibility only. No persistence, merging or UI changes. Input is decoded CSV text. Required header names are case-sensitive after trimming. Extra columns are ignored when row widths match. Blank and whitespace-only lines after the header are skipped outside quoted fields, including between records.

Node 22.14.0 typecheck, lint, Vitest (24 inventory cases and one existing heading test) and production build passed. Copilot independently reviewed the initial parser without test fixtures or results. Local checks of its ten scenarios plus nine controls found no confirmed rule violation. Four expectations required corrections for quote escaping, header placement and the safe paise boundary. The subsequent four approved refinements have ten additional regression cases. All 35 tests passed locally. The second Copilot review found no defects in the refined parser or tests. Additional in-memory checks confirmed rejection of duplicate productName, quantity and referencePrice headers. Phase 3 was subsequently approved.

### Phase 2 follow-up on blank lines

The parser now skips blank and whitespace-only lines between records. This supersedes the earlier rejection rule. Regression tests cover consecutive gaps, Windows line endings, multiline quoted names and original diagnostic line numbers. Typecheck, lint, all 39 tests and the production build passed. This change followed the two earlier Copilot reviews.

## Phase 1 verification results

- TypeScript type check: passed.
- ESLint: passed.
- Vitest: passed (1 test).
- Production build: passed.
- Local development startup: passed; HTTP 200 from the local Vite server.
- Baseline commit: 0886e8f.

### Phase 1.2 verification

The user approved the Vitest major upgrade. The starting working tree already resolved Vite 7.3.8 and Vitest 3.2.7 with caret ranges. Pinned Vite 7.3.8 and upgraded to exact Vitest 5.1.2. All direct versions match the lockfile. No other direct dependencies changed.

On Node 22.14.0 and npm 10.9.2, engine-strict installation with scripts disabled, npm ls --all, typecheck, lint, Vitest (one heading test), production build and loopback Vite startup (HTTP 200) passed. Both full and production-only npm audits reported zero vulnerabilities. The tree uses @vitest/mocker 5.1.2 and no longer includes tinypool.

## Known limitations

- Phase 1 limitations describe the historical scaffold only. The staging baseline includes inventory, CSV, billing, owner authentication and storage.
- Production transaction hardening and capacity planning remain open.
- Vitest requires Node ^22.12.0, ^24.0.0 or >=26.0.0. Audit results reflect the registry at verification time.

### Historical audit before remediation

The full audit previously reported three affected development packages (one moderate and two critical). The production audit was clean. The advisories involved Vitest 3.2.7 and transitive @vitest/mocker/tinypool dependencies.
  - GHSA-82fw-gwwq-j7x9 (moderate): @vitest/mocker path traversal/arbitrary file read.
  - GHSA-qxg6-89mg-rqv8 (moderate): @vitest/mocker code injection via manual mock registration.
  - GHSA-5gmw-xhrv-c9v3 (critical): tinypool prototype-pollution gadget in worker options leading to RCE.
  - GHSA-85c8-ppgw-ccpr (critical): tinypool prototype-pollution gadget in run() options leading to RCE.

## Decisions requiring approval

- Any phase transition.
- Production authorization, rules hardening and quota readiness. Owner authentication in staging is separate.

- Migration before the demo storage guard and any superseded-backup retention policy.

## Secure production feature (local only)

27 synthetic prototype passes; integration pending.

## Staging acceptance (local)

Staging-only acceptance: an admin manages exactly three Google UIDs; only one UID at a time may hold the shared session lease that provisionally lasts five server-time minutes and renews only while visibly active at two minutes, then releases on sign-out, with no self-enrollment. Existing owner protections and CSV rules remain unchanged, without stricter CSV validation or claims that CSV proves truth or full additive quantities; cold-cache overlapping reads must use an immutable captured prefix, while legacy owner-only wording is preserved alongside approved Google wording. Synthetic rebuild tests and identity verification are required before any staging-only reset, and no production change is authorized.

## Owner-first release gate

In the approved owner-first rollout, access/owner contains the UID of the single verified Google owner, while three-member mode requires exactly three verified, unique UIDs via ids with no two-owner configuration or placeholder accounts. Only an administrator may update configuration after approval, with no automatic enrollment. Separate production and staging project guards must remain enforced, only one active user may be enabled, data must not be copied between environments, and production deployment is prohibited until verified sign-in and staging acceptance are complete.

## Approved residual reconciliation scope

Documentation now records the corrected manual gross reconciliation scope. The basket is `{productId,productName,price,qty}` with effective integer-paise price and blank selected qty treated as `0` for search. Acceptance requires positive `guideNet - selectedSubtotal` diff ranking, `billTotals(diff).finalPaise/100` residual gross for the unchanged engine, and private remaining-stock copies that decrement only selected IDs. Effective edited prices stay private; same-ID merges retain price. Unselected fallback is prohibited; standalone no-selection nearest search may use all stock.

Acceptance requires zero to bypass only negative mismatch, negative mismatch to remain preview-only, and observed misses to be ranked by absolute difference. Recheck merged exact net and whole-bill GST/final gross, never per-line GST. Preserve consent and original/reference prices, enforce 12 distinct IDs and availability, and use the shared atomic save service.

Documentation-only implementation limits remain unchanged: no production, staging, code, test, or Git change is recorded here. The manual checklist must include a negative unselected-only match case and an edited-price case.

## Pending Manual bill UI microtasks

- Implement bordered two-row product cards on the Manual bill screen, with product name, available quantity and reference price above selection, plus editable quantity and selling price.
- Add a compact sticky Manual bill summary through “Suggest remaining quantities” that always shows the live net target, subtotal and signed remaining amount.
- Verify narrow Android/iOS and desktop layouts do not obscure inputs; retain validation and ensure preview performs no writes.

## Pending scoped stock and bill UI checklist

- [ ] Keep stock upload and restore visibly separate; provide a responsive, accessible parsed CSV table with diagnostics without changing its workflow.
- [ ] Use bordered bill cards with semantic `thead`/`tbody`/`tfoot` for automatic previews, manual drafts, and history; show Product Name, Quantity, Selling Price, and pre-GST Value of goods (3%) (quantity × unit selling price).
- [ ] Disclose reference price when selling price changes; show subtotal, CGST 1.5%, SGST 1.5%, signed round-off, and total.
- [ ] Preserve the sticky summary, explicit approval, calculations, taxes, and no-match target handoff; make no logic changes.
