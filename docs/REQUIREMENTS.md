# Inventory Optimizer requirements

These rules describe the target application. See [progress](PROGRESS.md) for implementation status and the [decision log](DECISIONS.md) for open questions.

## Inventory

1. Provide one user with a mobile-friendly dashboard containing Stock, Inventory, Single bill and Bill History.
2. Provide public/inventory-template.csv and a complete inventory listing. Include out-of-stock products, cost inputs when known, reference price, available quantity and last approved bill. Keep separate IDs distinguishable even if names coincide.
3. Trim leading and trailing whitespace, collapse each internal whitespace run to one space, then lowercase the entire name before comparison. Identify an entry by normalized product name, reference price in integer paise and cost basis (CP, extra cost percentage and profit percentage). Legacy unknown costs remain distinct. Add uploaded quantity to a match. Create an entry for a new key. Different prices for the same name remain separate.
4. Never allow negative stock. Use integer paise for all monetary calculations.

### Approved CSV validation

Use productName,quantity,cp,extraCostPercent,profitPercent in any order. Use positive rupee CP with up to two decimals and non-negative decimal percentages without symbols. Reject a referencePrice column alongside costs. Continue accepting the legacy productName,quantity,referencePrice header with unknown costs. Reject malformed structure. Accept only positive whole quantities and positive pre-GST prices with at most two decimal places.

For new cost uploads only, apply the two-step reference rounding in ALGORITHM.md after computing CP plus expenses and markup. Preserve CP and both rates. Flag zero or unsafe output as invalid. Keep unversioned CP records on their original calculation. Never round a supplied legacy reference or silently reprice existing stock. Preserve the same identity key when final price and basis match.

Report row numbers and reasons. Skip incomplete rows and allow the remaining valid rows to proceed to preview. Any nonblank invalid value blocks approval of the entire upload, even if another field is blank. Require at least one valid row and explicit approval before applying stock changes. See [rules P1–P5](DECISIONS.md).

Ignore blank and whitespace-only lines between records and at the end and allow whitespace around quoted fields. Collapse spacing in display names while preserving capitalization. A header-only file must report “No inventory records found” and remain ineligible.

### Stock preview

Hash the original file bytes with SHA-256. Block identical content after a successful import even under a different name. Failed and cancelled attempts do not count. Users manage reordered or resaved files whose bytes differ.

Consolidate matching CSV rows, then add them to matching master quantities. Reject unsafe totals at either step and reject invalid master entries, duplicate IDs or duplicate master keys. Preserve existing IDs, display names and bill history. Assign provisional IDs only to new keys. Display valid CSV rows in original order with original quantities and calculated reference prices. Keep the consolidated change plan separate. Keep skipped-row diagnostics and blocking reasons. A blocked preview exposes no partial changes. Previewing never writes stock or history.

### Master inventory backup before every CSV import

For each approved CSV upload, create and verify a recoverable backup of the entire master inventory before applying any changes. Include unchanged entries and capture an empty inventory on the first import. If backup creation or verification fails, stop the import and leave the master unchanged. Apply the approved changes only to the version captured by the backup.

Only the latest successful upload has an active rollback snapshot. It does not expire. Require a preview and separate confirmation for one restore. Check the saved-bill counter, inventory version and contents at review and publication. A saved bill or another stock change blocks the old rollback. A mere preview does not. Restore as a new version without deleting upload hashes or resetting bill numbers.

## Reconciliation

5. Enter a positive whole-rupee gross target. Gross divided by 1.03 guides search only. Use integer paise and reference prices for search. For a manual preview use the agreed transaction prices in rule 9. Calculate CGST and SGST separately, each at 1.5% of that subtotal rounded half up to the nearest paisa. Add both legs, then round half up to the nearest rupee. Show the signed round-off separately (final minus pre-round, from -49 to +50 paise). Only an exact match of that natural final amount to the gross target qualifies. Never balance a discrepancy through tax or a forced adjustment.
6. Each candidate contains 1–12 distinct entries. Each quantity is a positive integer up to the available stock for that entry.
7. Use bounded search with safe GCD and capacity checks. Seek up to five unique verified candidates, identified by product IDs and quantities independent of line order. Distinguish five found, complete enumeration and budget-limited results. Only complete enumeration with zero candidates proves no match. Return line IDs, names, quantities, reference prices and amounts, subtotal, both taxes, pre-round amount, round-off and final amount. Recommend the first two verified candidates, or fewer when unavailable.
8. Phase 5: positive on-hand quantity descending, then never used first and older approved bill gaps first in bands 0-4, 5-9, etc., then ascending ID. Follow the five stages below, relaxing the scarce limit only after all restricted searches exhaust without results. Stop at five distinct verified exact matches, recommend first two. Share a single visit budget. Limited is incomplete. Preserve Phase 4 baseline and fixed split GST and separate round-off, exact final gross, stock and 12-line limits.
9. After entering gross, the manual basket must list every product, including zero stock. The 12-product cap applies only to selected IDs. A positive quantity selects an ID. Blank or zero removes it. Show the selected count, reject a thirteenth selection, keep other rows visible and allow deselection. Zero-stock rows cannot be selected. Accept whole quantities 1 through the full available amount inclusive. Show the reference price as an editable default. Allow clearing, replacing and typing decimals. Blank means reference. Permit any positive safe selling price with at most two decimal places on multiple selected rows. No manual markup band or scarcity ceiling. Changes invalidate consent. Require explicit customer agreement to changed prices, then verified review and separate approval. Never change stock reference prices when selling.
10. Generate one bill at a time. Only explicit approval saves a verified bill. Atomically assign lastBillNumber + 1, deduct stock, advance the inventory version and update approved product recency. No number reservation, reuse or reset. This tool does not issue GST invoices.
11. Require explicit approval of a verified transaction before changing stock. Preserve version and operation markers. Show only saved bills from the last 168 hours. Delete expired contents in bounded passes on subsequent online use without a minimum count. Preserve counters, product recency and duplicate protection.

## Platform

12. Use React, TypeScript and Vite. Run bounded bill search in a Web Worker in the app. Calculate live draft totals locally. Keep business logic independent of React and Firebase.
13. Use Firebase Authentication, Firestore and Hosting within Spark. Keep billing disabled.
14. Support desktop browsers, Android Chrome and iOS Safari. Exclude Tally integration, AI/ML inference, paid APIs and a separate backend.

See [high-level design](HLD.md) for data flow and verification boundaries.

### Empty inventory

When there are no positive quantities, show “Inventory is empty. Upload stock first.” Keep a completed search with no match distinct from an incomplete search.

### Current quantity policy

Preserve stock-first traversal and the five stages in ALGORITHM.md. Retain single-unit priority where feasible. Reserve search work for repeats within a stock tier and label incomplete priority checks. Never open scarce stock or remove its two-unit ceiling on incomplete evidence. A limited search cannot establish impossibility.

### Editable assistance

Show taxable guide, actual subtotal, signed actual minus guide, each tax leg, signed round-off, final total and signed gross difference. A nonzero guide difference never disqualifies an exact gross. On a miss or limit with stock, offer an editable basket on either side of the target. Never imply that a bounded estimate is globally closest. Suggestions must be explicitly applied, keep user edits, and never constitute approval. Separate quantity suggestions from optional selling-price changes. Revalidate stock, identity, quantities, prices and exact gross on save. Automatic suggestions may change a selling price by at most 50 paise per unit in either direction. Do not impose it on manual input.

These rules describe the approved local work. See PROGRESS.md for verified and pending behavior.

## First preview

On first preview show a read-only projection above the inventory with quantities, reference and proposed unit prices, subtotal, split GST, round-off, final and both signed differences. Distinguish incomplete search, exhausted search, loading, errors and empty stock. Preserve drafts. Separate quantity and price application, customer agreement, exact review and explicit save remain mandatory where applicable.
