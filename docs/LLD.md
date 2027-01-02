# Stock File Details

Output accepted physical rows in order with the bordered columns `Product Name | CP | Extra Cost % | Profit % | Reference Price | Quantity`. Read strict UTF-8, including BOM and quoted Unicode; reject replacement characters and control-character corruption, and preserve literal `?` characters.

## Current architecture-refactor phase

This approved phase changes module boundaries and wiring only. Preserve every existing behavior and guarantee; `REQUIREMENTS.md` and `ALGORITHM.md` are unchanged contracts. No implementation or test execution is claimed by this documentation update, and no production approval is granted.

Use the module map and dependency direction in [HLD.md](HLD.md#current-architecture-refactor-phase). In particular, keep pure domain logic independent of application/UI/infrastructure/browser SDKs; application services depend on domain/shared public contracts, not concrete adapters; infrastructure owns concrete adapters; feature UI calls public application facades; and only the existing composition roots wire features and adapters. Billing algorithms/candidate types, stock merge, and shared hashing move without logic changes. `BillPanel` and `ManualPanel` are composed through typed injection, not cross-feature imports.

After this documentation phase, tests/CI must verify resolved TypeScript imports and exports including type-only/dynamic edges, cycles, layer boundaries, and composition roots. Preserve existing cases and add focused boundary/composition coverage; run baseline and final unit/integration, typecheck, lint, build, emulator, and independent local synthetic app-entry-point checks. No new runtime dependencies or paid usage; stop after two correction rounds and hold commit/push/deploy for separate owner review.

## Historical staging rollback details

The rollback's no-markup and no-reference-rounding rule is superseded for CP-priced uploads by the active pricing contract in [REQUIREMENTS.md](REQUIREMENTS.md).

Restore 4f90a9e business behavior. CSV uses productName,quantity,referencePrice in rupees. Merge by normalized name and exact paise. No cost markup, reference rounding, automatic price suggestions or staged single-unit passes. Search regular stock first, then at most two scarce units only after proven zero matches. Keep exact split GST and natural round-off. Manual changes require one selected line, explicit agreement and a signed 50 or 100 paise change per unit. Never save without explicit approval.

The 7ef460c owner-only staging shell, worker transport, server-backed inventory adapter, approved backup, restore protection, counter, replay and seven-day history remain active. The inventory list shows reference prices. Local-only deployment notes in the historical baseline are superseded. Earlier cost and pricing decisions remain archived in backup/pre-csv-rollback-20261223. This change includes no data migration.

## Earlier records (superseded where inconsistent with the rollback)­

# Pricing and owner staging

- domain/pricing.ts calculates integer amounts, canonical percentages and versioned combined-v1 rounding. Unversioned CP records use historical paise arithmetic. Unknown legacy CP stays absent. Use inventoryKey for normalized name, final reference paise and the known cost inputs. The rounding tag alone does not split an otherwise identical key.
- inventory.ts recognizes cost headers, rejects mixed schemas and appends referencePrice to accepted preview columns. InventoryPanel keeps file selection guards. inventoryFlow verifies the immutable snapshot and replays approval on fresh state. Existing serialized payload and receipt paths are unchanged.
- Workspace routes to InventoryList, BillPanel and BillHistory. The manual list maps every row. Draft keys are stable IDs. Only positive quantities count toward the 12 selected products. Show count, disable new selections at capacity and allow removing selected rows. Preserve zero-stock visibility. Recheck the limit in previewManual.
- A price field is controlled text with decimal input mode. Preserve intermediate text. Blank resolves to reference. Render the actual reference separately. Reset consent after any draft or target edit. Suggestions cannot replace typed values silently. Refresh disabled states after clearing. Never retain an outdated proposal across a new target.
- candidateSearch supplies recommendations and a separate optional editable draft. workerSearch verifies the reply identity. billFlow binds review to the stock version. Recheck automatic policy on save and independently rebuild manual lines at customer-agreed prices. Never turn an editable suggestion directly into an approval handle.
- Local proposal: cap pair trials at 20,000 and use up to 64 rotating starts with 12 lines maximum. sellingSuggestion uses integer subtotal bounds, suffix GCD and memoization with bounded transitions. This optional aid has no effect on manual price limits.
- Staging checks the expected HTTPS origin, project configuration, Google sign-in and the owner record before mounting. The server rules authorize the owner UID. The local emulator seeds a synthetic owner only. Hosting changes never publish rules.
- Test with the isolated demo Firestore emulator and VITE_TEST_LOCAL_FIRESTORE=yes plus VITE_TEST_STAGING_RULES=yes for the owner rules. For a verified staging target use VITE_STAGING_PROJECT_ID and npm run build -- --mode staging --outDir dist-staging. Serve only that output. Keep test data synthetic. The existing serialized payload, growing receipts and client validation remain production limitations.
- Quantity suggestions fill empty slots only after explicit application. At 12 selected rows there is no available slot. Manual edits to selected rows and deselection remain enabled.

## Secure production feature (local only)

Atomic split across four writes; seven-day retention; AES-GCM offline export with isolated verification.

## Manual gross residual implementation contract

`manualGrossNet(grossRupees)` rounds exactly once with `roundHalfUp(grossRupees * 10000 / 103)` and never loops through tax rounding. The manual basket shape is `{productId,productName,price,qty}`; `price` is effective positive integer paise and blank `qty` is `0` only for search. `signedNetDiff = guideNetPaise - sum(quantity * effectiveSalePaise)`. Positive is guide minus selected subtotal; negative is mismatch; zero bypasses negative mismatch only and still requires exact whole-bill verification.

Validated manual data retains `lineId` or `productId`, product name, original/reference unit paise, edited effective unit paise, quantity, customer consent, target gross paise and exact whole-bill tax fields. Merge duplicate IDs with summed qty and retain one effective price. Reject totals above 12 distinct lines or availability. Exclude only matching selected IDs and qty from private remaining-stock copies; use effective prices on private copies and never fall back to unselected IDs. Pass `billTotals(diff).finalPaise/100` to the unchanged gross engine for partial residual search, not a subtraction of rounded gross. A no-selection nearest search may use all stock.

Rank observed misses only by absolute signed net diff. `limited` is not `exhausted`. Recheck merged exact net and whole-bill split GST/final gross, never per-line GST. Full inventory data remains available; zero stock is not selectable.

The existing atomic service owns consent, session and version checks, appends the immutable operation receipt, advances the counter and deducts stock once. Automatic and manual branches share that save service only after independent branch validation. Explicit Save requires `signedNetDiff === 0` and exact verified final gross; negative mismatch and mismatched final gross remain preview-only.
