# Progress

## Completed phases

- Phase 0: Environment verification and Firebase CLI/project-access verification.
- Phase 1.2 dependency remediation within Phase 1, verified 2026-12-17. See [collaboration record](COLLABORATION.md).

- Phase 2 inventory model and CSV parser completed and approved.

## Current phase

- Phase 3 stock merge and read-only preview implemented locally for review. No persistent writes, backup storage, UI or optimizer.

### Phase 3 verification on 2026-12-18

Codex added 27 preview and merge tests and 11 byte-to-preview tests. Typecheck, lint, all 77 tests across four files and production build passed. Copilot independently ran npm test with only that command permitted for this review. Its session log confirmed 77 passes, zero failures and exit code 0. Codex remained the sole writer.

Copilot proposed repeat-preview IDs, conflicting diagnostics, hash casing and one-paisa separation. Codex added upload-scoped ID reuse and a guard against overlapping valid and skipped rows. ID generation is in memory. Copilot then proposed a CSV coverage matrix including malformed files, quoted commas, line gaps, mixed diagnostics and renamed or resaved files. Codex added integration cases and Copilot found no concrete defects in the final review. Tests used synthetic data and supplied snapshots. Browser and persistent integration remain untested.

## Pending phases

- Phase 4 and subsequent implementation phases are pending separate approval and specifications.

## Phase 2 verification on 2026-12-18

Implemented [P1–P5](DECISIONS.md) in src/inventory.ts with diagnostics and eligibility only. No persistence, merging or UI changes. Input is decoded CSV text. Required header names are case-sensitive after trimming. Extra columns are ignored when row widths match. Blank and whitespace-only lines after the header are skipped outside quoted fields, including between records.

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

- No inventory, CSV, bill-generation, Firebase, authentication or database implementation is included in Phase 1.
- The detailed algorithm, tolerance semantics, fallback behavior, GST rounding and database transaction design remain unspecified.
- Vitest requires Node ^22.12.0, ^24.0.0 or >=26.0.0. Audit results reflect the registry at verification time.

### Historical audit before remediation

The full audit previously reported three affected development packages (one moderate and two critical). The production audit was clean. The advisories involved Vitest 3.2.7 and transitive @vitest/mocker/tinypool dependencies.
  - GHSA-82fw-gwwq-j7x9 (moderate): @vitest/mocker path traversal/arbitrary file read.
  - GHSA-qxg6-89mg-rqv8 (moderate): @vitest/mocker code injection via manual mock registration.
  - GHSA-5gmw-xhrv-c9v3 (critical): tinypool prototype-pollution gadget in worker options leading to RCE.
  - GHSA-85c8-ppgw-ccpr (critical): tinypool prototype-pollution gadget in run() options leading to RCE.

## Decisions requiring approval

- Any phase transition.
- Detailed inventory algorithm and reconciliation rules.
- GST rounding and tolerance semantics.
- Fallback behavior.
- Database transaction design.
