# Identity and Metadata Decisions

Identity is exactly `normalizedName + referencePricePaise + cpPaise`; percentages are metadata, not identity. Merge matching keys even when rates differ, retaining existing metadata or, for new keys, the first accepted row. Different CP values remain separate. Missing legacy basis remains separate and usable.

## Active staging rollback

Restore 4f90a9e business behavior. CSV uses productName,quantity,referencePrice in rupees. Merge by normalized name and exact paise. No cost markup, reference rounding, automatic price suggestions or staged single-unit passes. Search regular stock first, then at most two scarce units only after proven zero matches. Keep exact split GST and natural round-off. Manual changes require one selected line, explicit agreement and a signed 50 or 100 paise change per unit. Never save without explicit approval.

The 7ef460c owner-only staging shell, worker transport, server-backed inventory adapter, approved backup, restore protection, counter, replay and seven-day history remain active. The inventory list shows reference prices. Local-only deployment notes in the historical baseline are superseded. Earlier cost and pricing decisions remain archived in backup/pre-csv-rollback-20261223. This change includes no data migration.

## Earlier records (superseded where inconsistent with the rollback)­

# Decision log

The [requirements](REQUIREMENTS.md) record agreed behavior. Later decisions remain open. Record the approval date, rationale and any superseded decision when a proposal is accepted.

## Established decisions

| ID | Decision | Reason |
| --- | --- | --- |
| D1 | Key stock by normalized name and pre-GST reference price. | Prevent merging different price points. |
| D2 (revised 2026-12-18) | Match the naturally rounded gross exactly using integer paise. | Supersedes the previous pre-tax tolerance. |
| D3 | Verify and obtain approval before stock changes. Preserve both histories. | Keep previews reversible and approved changes traceable. |
| D4 | Use browser workers and Firebase Spark with billing disabled. | Keep search off the UI thread and avoid paid infrastructure. |

## Approved current architecture-refactor phase

The owner approved a behavior-preserving module-boundary refactor. The only exception to older no-billing-folder-change wording is moving existing billing files and adjusting import, type, and composition wiring solely to decouple modules. Move pure billing algorithms/candidate types unchanged to `domain/billing`; retain `domain/inventory` and `domain/pricing`; place pure stock merge in `domain/stockMerge` and shared hashing in `shared/hash`.

Use the responsibilities and dependency direction recorded in [HLD.md](HLD.md#current-architecture-refactor-phase). In particular, concrete adapters stay in infrastructure, application contracts do not import concrete Firebase/worker adapters, feature UI calls public application APIs, and only composition roots wire adapters and features. No algorithm, validation, business logic, persistence/schema, security/Firebase rule, UI flow/CSS, dependency, auth, storage, or deployment changes are approved. `REQUIREMENTS.md` and `ALGORITHM.md` remain unchanged contracts. No production approval is granted.

This decision authorizes the scoped architecture phase only; it records no implementation, test, or release result. Copilot owns specifications, tests, and CI; Codex owns application changes, with one writer at a time. Test/CI acceptance includes resolved TypeScript dependency-boundary checks (including type-only/dynamic imports), cycle checks, boundary and composition tests, and the baseline/final verification listed in HLD. No paid usage; at most two correction rounds; no commit, push, or deployment before separate owner review.

### D5. Backup before CSV changes (approved 2026-12-18)

Preserve the full pre-import master for every approved CSV import. Keep the active rollback snapshot without expiry. Older snapshots are inactive after replacement. No automatic backup deletion is authorized.

## Phase 2 validation rules approved on 2026-12-18

| ID | Approved rule | Example or reason |
| --- | --- | --- |
| P1 | Trim leading and trailing whitespace, collapse each internal whitespace run to one space, then lowercase the entire name before comparison. Collapse display whitespace too and preserve capitalization. | `"  TEA   Pack  "` becomes `tea pack`. Matching stock also requires the same reference price. |
| P2 | Require productName, quantity and referencePrice headers in any order. Support UTF-8, quoted commas and escaped quotes. | Reject missing or duplicate required headers and broken quoting because field boundaries may be unreliable. |
| P3 | Require positive whole quantities and positive decimal rupee prices with at most two fractional digits. Reject unsafe integer conversions. | 12.50 becomes 1250 paise. Never silently round 12.505. |
| P4 | Report source row and reason. Treat blank required cells as incomplete. Classify nonblank invalid values separately, even alongside blanks. Treat inconsistent field counts as structural errors. | A negative quantity must remain visible even if the name is missing. |
| P5 | Reject structural errors for the file. Block approval for any invalid value. Allow preview of valid rows alongside skipped incomplete rows. Require at least one valid row and explicit approval to apply. | For one valid row plus one blank price, offer the valid row. For one valid row plus quantity −2, require correction. |

Phase 2 produces parsed data and diagnostics only. Phase 3 enforces eligibility and previews the merge.

## Approved CSV refinements on 2026-12-18

- Ignore blank or whitespace-only lines between records and at the end. Preserve physical line numbers and quoted content. A comma-delimited row with missing cells still receives diagnostics.
- Allow whitespace outside quoted fields. Reject stray text after closing quotes.
- Show RED Apple for a name entered as RED   Apple. Compare it as red apple.
- Return an empty diagnostic with the message “No inventory records found” for a header-only file. Keep approval disabled.

## Phase 3 decisions on 2026-12-18

- D6. Block byte-identical successful imports by SHA-256. Keep this file fingerprint separate from upload IDs, inventory versions and bill recency. No per-product upload flag. Equivalent data with different bytes is user-managed.
- D7. Block the whole preview if consolidation or addition exceeds the safe integer range. Use normalized names and exact integer paise as the matching key. Preserve absent stock, IDs and bill metadata. Existing display names take precedence. New entries use the first valid spelling in the CSV.

## Phase 4 decisions on 2026-12-18

- D8. Use actual stock prices. Round each 1.5% tax leg separately half up to paise and the resulting gross half up to rupees. For ₹524.50 taxable, CGST and SGST are ₹7.87 each. The ₹540.24 pre-round amount produces a separate −₹0.24 line and ₹540 final. Gross divided by 1.03 is a reference only.
- D9. Return up to five distinct ID/quantity combinations. Order the search by exact pre-round match, distance to the inverse-tax reference and whole-rupee preference on ties. Do not apply stock or recency scoring here. See [search details](ALGORITHM.md).

## Phase 5 decisions

- D10. Phase 5: positive on-hand quantity descending, then never used first and older approved bill gaps first in bands 0-4, 5-9, etc., then ascending ID. Search 11+ stock only first. Only exhausted zero unlocks combined fallback, allowing at most two units total from snapshot quantities 1-10, including low-only baskets. Stop at five distinct verified exact matches, recommend first two. Share a single visit budget. Limited is incomplete. Preserve Phase 4 baseline and fixed split GST and separate round-off, exact final gross, stock and 12-line limits. D9 ordering remains available for baseline comparisons only.

## Phase 6 decisions

- D11 (historical, retained for previewAdjustment only). Accept only a manually supplied basket and one confirmed per-unit change of plus or minus 50 or 100 paise. Rebuild all lines from fresh stock and use D8 taxes on the sale subtotal. The two-unit limit in D10 applies across the basket. The regular-first search sequence governs automated recommendations only. No automatic fallback to adjusted prices.

## Phase 8 decisions

- Phase 7 skipped. Single bills only.
- D12. Undo only the latest successful upload after review and confirmation, subject to version, content and saved-bill guards. Preserve every applied-file marker.
- D13. Keep bill details for seven rolling days. Retain sequence, recency and operation markers. Use ordinary bounded deletes on online use.
- D14. Local emulator and synthetic testing only. No deployment, live credentials, paid backups or production writes.
- Phases 8–10 — Approve access rules, transaction size limits, retry handling and release checks.

## Current owner pilot

These decisions supersede earlier price-only identity and single-line adjustment limits for manual billing. Preserve each product's original CP and both markups. Keep distinct rate combinations separate even at equal CP and reference price to avoid losing their audit basis. Retain legacy unknown-cost records separately. Allow any positive safe manual price with customer consent, without changing automatic candidate eligibility. Keep the existing owner-only rules and Spark staging boundary.

## Quantity priority update

Prefer regular singles, then regular repeats, then mixed singles, then mixed repeats. Keep the two-unit scarce ceiling through those mixed stages. Lift it only when all earlier stages prove zero matches. Preserve the shared 100,000-step allowance. Manual selection is independent of those restrictions. Only the rounded gross is binding. This supersedes the former fixed ceiling and manual scarcity rule.

## Superseded local pricing follow-up after 3788150

- This historical pricing decision, including its 8/9 units rule, is superseded by the active stock pricing contract in [REQUIREMENTS.md](REQUIREMENTS.md) and [ALGORITHM.md](ALGORITHM.md). Revalidate previously priced stock and backups for conflicts; no migration is authorized.
- Display all products for manual entry. Select up to 12 distinct IDs using positive quantities within available stock. The reference is the editable default. Only customer-agreed changes affect a sale.
- Reserve work for repeats in the same tier when single-unit traversal runs short. Flag incomplete priority and preserve all scarce-stock gates. Check direct exact quantities before returning a capped miss.
- Editable assistance can inspect both sides of the guide. Explicitly apply optional prices, independently verify totals and obtain approval. The owner approved automatic suggestions up to plus or minus 50 paise per unit. Unrestricted positive manual selling prices remain approved.

## Secure production feature (local only)

No cloud changes or migration; server cannot prove client CSV truth or consent; require rehearsed migration.

## Staging acceptance (local)

Staging-only acceptance: an admin manages exactly three Google UIDs; only one UID at a time may hold the shared session lease that provisionally lasts five server-time minutes and renews only while visibly active at two minutes, then releases on sign-out, with no self-enrollment. Existing owner protections and CSV rules remain unchanged, without stricter CSV validation or claims that CSV proves truth or full additive quantities; cold-cache overlapping reads must use an immutable captured prefix, while legacy owner-only wording is preserved alongside approved Google wording. Synthetic rebuild tests and identity verification are required before any staging-only reset, and no production change is authorized.

## Owner-first release gate

In the approved owner-first rollout, access/owner contains the UID of the single verified Google owner, while three-member mode requires exactly three verified, unique UIDs via ids with no two-owner configuration or placeholder accounts. Only an administrator may update configuration after approval, with no automatic enrollment. Separate production and staging project guards must remain enforced, only one active user may be enabled, data must not be copied between environments, and production deployment is prohibited until verified sign-in and staging acceptance are complete.

## Manual gross residual decision

- The manual basket is `{productId,productName,price,qty}`. `price` is effective positive integer paise; blank selected qty becomes `0` for search.
- Entered gross rupees are converted once to guide net paise by half-up `gross * 10000 / 103`; exact tax and round-off are never used to force the guide.
- Signed net difference is guide net minus selected effective-price subtotal. Positive means guide exceeds subtotal; negative mismatch fails; zero bypasses only negative mismatch checks.
- Merge same-ID quantities and retain the effective price. Enforce at most 12 distinct IDs and each selected line's availability. Show the full positive-stock list, while zero stock is not selectable.
- Partial selection decrements only matching selected IDs from private remaining-stock copies and uses effective prices on those copies. There is no unselected-ID fallback. Pass `billTotals(diff).finalPaise/100` to the unchanged gross engine, never subtract rounded gross.
- Rank observed misses only by absolute signed difference. Standalone no-selection nearest search may use all stock. Retain `limited` versus `exhausted` semantics.
- Recheck merged exact net and whole-bill split GST/final gross, never per-line GST. Positive paise price edits require explicit customer consent.
- Save requires zero net difference, exact merged net and final gross, fresh stock/version, consent and the shared atomic session/receipt path.
