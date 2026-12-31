# Active stock data contract

Accept exactly the five required CSV headers `productName`, `quantity`, `cp`, `extraCostPercent`, and `profitPercent`, in any order. Reject a supplied `referencePrice` header and the deprecated three-column format. CP is a positive rupee amount with at most two decimal places. Extra cost and profit are nonnegative exact percentages represented in stored `pricing` as canonical decimal strings; `pricing.cpPaise` is a positive integer number of paise, not a string.

Quantity must be a positive safe integer. Skip incomplete rows with diagnostics, but any nonblank invalid value blocks approval of the entire upload. Require at least one accepted row and explicit user consent before applying changes.

Calculate `referencePrice` by applying extra cost to CP, rounding half up to paise, then applying profit and rounding half up to paise. Round the resulting paise amount to a whole rupee using these final two digits: 00–49 round down, 50–59 round to 50 paise, and 60–99 round up to the next whole rupee. Do not apply a separate rule to prices ending in 8 or 9. Reject a zero or unsafe final result. For example, CP ₹100 with 6% extra cost and 24% profit produces 13,100 paise.

Existing priced stock and its backups may contain reference prices calculated under an earlier rounding policy. Revalidate those values against this contract and surface discrepancies as conflicts for explicit resolution; do not silently reprice stored stock or backups. This approval authorizes no migration and does not change the treatment of legacy entries without a usable CP basis.

Identify stock by normalized product name, reference price in paise, and CP in paise only. Percentage rates are metadata, not identity. Merge matching rows even when their rates differ, retaining existing metadata on a match and the first accepted row's metadata for a new key. Different CP values remain separate. Legacy entries without a usable CP basis remain usable and separate from priced entries. Preserve `normalizedName`, `productName`, `id`, `quantity`, `lastApprovedBill`, and `referencePricePaise` mappings.

Decode CSV as strict UTF-8, allowing a BOM, quoted fields, and Unicode. Reject replacement-character or control-character corruption while preserving legitimate question marks. Diagnostics use physical source row numbers, including blank lines and multiline quoted fields. Preview accepted physical rows in order with the bordered columns Product Name, CP, Extra Cost %, Profit %, Reference Price, and Quantity. The table has accessible name `Parsed CSV`.

Preview remains read-only. Require explicit consent before applying stock changes. Keep persistence, approval, backup, restore, history, and retry protections. The upload parser API is `parseInventoryCsv(input)`; each accepted row includes pricing with integer `cpPaise` and canonical decimal string rates. The preview includes those parsed rows. Inventory calculations and the corresponding engine calculations must agree exactly.

## Historical rollback record (superseded)

The following staging rollback instructions are retained as history only; they are not the active stock or pricing contract. Earlier cost and pricing decisions remain archived in `backup/pre-csv-rollback-20261223`. This change includes no data migration.

Restore 4f90a9e business behavior. CSV uses productName,quantity,referencePrice in rupees. Merge by normalized name and exact paise. No cost markup, reference rounding, automatic price suggestions or staged single-unit passes. Search regular stock first, then at most two scarce units only after proven zero matches. Keep exact split GST and natural round-off. Manual changes require one selected line, explicit agreement and a signed 50 or 100 paise change per unit. Never save without explicit approval.

The 7ef460c owner-only staging shell, worker transport, server-backed inventory adapter, approved backup, restore protection, counter, replay and seven-day history remain active. The inventory list shows reference prices. Local-only deployment notes in the historical baseline are superseded.

## Historical baseline specification

# Inventory Optimizer requirements

These rules describe the target application. See [progress](PROGRESS.md) for implementation status and the [decision log](DECISIONS.md) for open questions.

## Inventory

1. Provide one user with a mobile-friendly dashboard containing Upload Stock and Generate Bill.
2. Read product name, quantity and pre-GST reference selling price from CSV. Report and skip incomplete rows. Never infer missing values.
3. Trim leading and trailing whitespace, collapse each internal whitespace run to one space, then lowercase the entire name before comparison. Identify an entry by normalized product name and reference price in integer paise. Add uploaded quantity to a match. Create an entry for a new key. Different prices for the same name remain separate.
4. Never allow negative stock. Use integer paise for all monetary calculations.

### Approved CSV validation

Require productName, quantity and referencePrice in any order. Reject malformed structure. Accept only positive whole quantities and positive pre-GST prices with at most two decimal places.

Report row numbers and reasons. Skip incomplete rows and allow the remaining valid rows to proceed to preview. Any nonblank invalid value blocks approval of the entire upload, even if another field is blank. Require at least one valid row and explicit approval before applying stock changes. See [rules P1ΓÇôP5](DECISIONS.md).

Ignore blank and whitespace-only lines between records and at the end and allow whitespace around quoted fields. Collapse spacing in display names while preserving capitalization. A header-only file must report ΓÇ£No inventory records foundΓÇ¥ and remain ineligible.

### Stock preview

Hash the original file bytes with SHA-256. Block identical content after a successful import even under a different name. Failed and cancelled attempts do not count. Users manage reordered or resaved files whose bytes differ.

Consolidate matching CSV rows, then add them to matching master quantities. Reject unsafe totals at either step and reject invalid master entries, duplicate IDs or duplicate master keys. Preserve existing IDs, display names and bill history. Assign provisional IDs only to new keys. Show new, updated and unchanged entries with before, added and after quantities. Keep skipped-row diagnostics and blocking reasons. A blocked preview exposes no partial changes. Previewing never writes stock or history.

### Master inventory backup before every CSV import

For each approved CSV upload, create and verify a recoverable backup of the entire master inventory before applying any changes. Include unchanged entries and capture an empty inventory on the first import. If backup creation or verification fails, stop the import and leave the master unchanged. Apply the approved changes only to the version captured by the backup.

Only the latest successful upload has an active rollback snapshot. It does not expire. Require a preview and separate confirmation for one restore. Check the saved-bill counter, inventory version and contents at review and publication. A saved bill or another stock change blocks the old rollback. A mere preview does not. Restore as a new version without deleting upload hashes or resetting bill numbers.

## Reconciliation

5. Enter a positive whole-rupee gross target. Gross divided by 1.03 guides search only. Use integer paise and reference prices for search. For a manual preview use the agreed transaction prices in rule 9. Calculate CGST and SGST separately, each at 1.5% of that subtotal rounded half up to the nearest paisa. Add both legs, then round half up to the nearest rupee. Show the signed round-off separately (final minus pre-round, from -49 to +50 paise). Only an exact match of that natural final amount to the gross target qualifies. Never balance a discrepancy through tax or a forced adjustment.
6. Each candidate contains 1ΓÇô12 distinct entries. Each quantity is a positive integer up to the available stock for that entry.
7. Use bounded search with safe GCD and capacity checks. Seek up to five unique verified candidates, identified by product IDs and quantities independent of line order. Distinguish five found, complete enumeration and budget-limited results. Only complete enumeration with zero candidates proves no match. Return line IDs, names, quantities, reference prices and amounts, subtotal, both taxes, pre-round amount, round-off and final amount. Recommend the first two verified candidates, or fewer when unavailable.
8. Phase 5: positive on-hand quantity descending, then never used first and older approved bill gaps first in bands 0-4, 5-9, etc., then ascending ID. Search 11+ stock only first. Only exhausted zero unlocks combined fallback, allowing at most two units total from snapshot quantities 1-10, including low-only baskets. Stop at five distinct verified exact matches, recommend first two. Share a single visit budget. Limited is incomplete. Preserve Phase 4 baseline and fixed split GST and separate round-off, exact final gross, stock and 12-line limits.
9. For a manually selected basket, require one customer-agreed change of +50, -50, +100 or -100 paise per unit on exactly one product. Keep the sale price positive and safe. Preserve inventory identity and reference prices. Recheck fresh stock, the two-unit low-stock cap, quantities and actual totals. Only an exact final gross is eligible. Preview does not approve or store the bill.
10. Generate one bill at a time. Only explicit approval saves a verified bill. Atomically assign lastBillNumber + 1, deduct stock, advance the inventory version and update approved product recency. No number reservation, reuse or reset. This tool does not issue GST invoices.
11. Require explicit approval of a verified transaction before changing stock. Preserve version and operation markers. Show only saved bills from the last 168 hours. Delete expired contents in bounded passes on subsequent online use without a minimum count. Preserve counters, product recency and duplicate protection.

## Platform

12. Use React, TypeScript and Vite. Run calculations in Web Workers. Keep business logic independent of React and Firebase.
13. Use Firebase Authentication, Firestore and Hosting within Spark. Keep billing disabled.
14. Support desktop browsers, Android Chrome and iOS Safari. Exclude Tally integration, AI/ML inference, paid APIs and a separate backend.

See the proposed [high-level design](HLD.md) for data flow and verification boundaries.
# Stock upload pricing calculations

Round monetary values to the nearest paise using half-up rounding after each
pricing stage, before applying the next stage. For example, a 0.03 base price
with a 50% increase becomes 0.05; applying a further 100% increase to that
rounded amount gives 0.10.

## Secure production feature (local only)

Secure production-local feature; admin-managed list of exactly three verified Google users, no IAM grants; preserve exact CSV and billing; consent tolerance ┬▒50/100 paise.

## Staging acceptance (local)

Staging-only acceptance: an admin manages exactly three Google UIDs; only one UID at a time may hold the shared session lease that provisionally lasts five server-time minutes and renews only while visibly active at two minutes, then releases on sign-out, with no self-enrollment. Existing owner protections and CSV rules remain unchanged, without stricter CSV validation or claims that CSV proves truth or full additive quantities; cold-cache overlapping reads must use an immutable captured prefix, while legacy owner-only wording is preserved alongside approved Google wording. Synthetic rebuild tests and identity verification are required before any staging-only reset, and no production change is authorized.

## Owner-first release gate

In the approved owner-first rollout, access/owner contains the UID of the single verified Google owner, while three-member mode requires exactly three verified, unique UIDs via ids with no two-owner configuration or placeholder accounts. Only an administrator may update configuration after approval, with no automatic enrollment. Separate production and staging project guards must remain enforced, only one active user may be enabled, data must not be copied between environments, and production deployment is prohibited until verified sign-in and staging acceptance are complete.

## Approved gross residual reconciliation

Manual gross entry may reconcile every positive-stock product in the full inventory, not only stock-availability subsets. Convert the entered whole-rupee gross once to a net guide by rounding `gross rupees * 10000 / 103` half up to paise. Treat signed net difference as `guide net - sum(quantity * effective sale price)`; zero difference has no automatic mismatch. A partial selection calls the unchanged gross candidate engine through an adapter, using the rounded residual net and the remaining stock. Include GST in the residual gross and verify exact tax and final gross.

The manual basket is an array of `{productId,productName,price,qty}`. `price` is the effective positive integer paise used for the line; `qty` may be blank while selected and is interpreted as `0` for search. Merge repeated product IDs by summing qty and retain the effective price; never exceed 12 distinct IDs or available stock, and expose zero-stock items separately in the full list.

Signed net difference is positive only when `guideNet - selectedSubtotal` is positive. For a partial selection, subtract only selected quantities for the matching selected IDs from remaining stock; never use a stock fallback for unselected IDs. Use private copies of remaining inventory and effective edited prices, and pass `billTotals(diff).finalPaise/100` to the unchanged gross engine as gross engine input, never a rounded-gross subtraction. For a standalone no-selection preview, the nearest search may use all positive stock.

Rank only observed misses by absolute signed net difference; nearest means the smallest absolute observed miss. A negative difference is a mismatch, and a zero difference bypasses the negative mismatch but still requires exact merged net and whole-bill GST/final-gross verification. Never check GST per line. A positive diff may return partial residual candidates; no unselected-only fallback is allowed.

Distinguish `limited` search from `exhausted`; only exhaustion proves no candidate under the selected branch. Allow effective positive-paise price edits only on selected lines, with one explicit consent state per validated manual preview. Save requires zero signed net difference, exact merged net, exact verified whole-bill split taxes and final gross, fresh stock and the shared atomic save service. Mismatches remain preview-only. Preserve per-line original/reference price, edited price, consent, target gross and exact whole-bill tax fields.

## Manual bill screen UI

Apply these requirements only to the Manual bill screen. Show each product in a bordered, two-row card: product name, available quantity and reference price above its selection control; provide editable quantity and selling price. Keep a compact sticky summary from “Manual bill” through “Suggest remaining quantities” with the live net target, subtotal and signed remaining amount always visible. Support narrow Android and iOS screens as well as desktop without obscuring inputs. Preserve existing validation, and keep preview read-only with no writes.

## Scoped stock and bill UI

Keep stock upload and restore as separate, clearly identified flows. Make the parsed CSV preview a responsive, accessible table named `Parsed CSV`, with row diagnostics and the existing preview, validation, and explicit-approval workflow unchanged.

Render automatic previews, manual drafts, and bill history in bordered bill cards using semantic tables with `thead`, `tbody`, and `tfoot`. Show Product Name, Quantity, Selling Price, and Value of goods (3%) (quantity × unit selling price before GST). When selling price differs from reference price, disclose the reference price and the change. The footer shows subtotal, CGST 1.5%, SGST 1.5%, signed round-off, and total. Preserve the sticky manual summary and explicit approval; do not change calculations, add taxes, or alter no-match target handoff.
