# Inventory Optimizer requirements

These rules describe the target application. See [progress](PROGRESS.md) for implementation status and the [decision log](DECISIONS.md) for open questions.

## Inventory

1. Provide one user with a mobile-friendly dashboard containing Stock, Inventory, Single bill and Bill History.
2. Use the downloadable public/inventory-template.csv for priced stock. Show every inventory row, including zero stock, costs, rates, reference price, quantity and last approved bill.
3. Trim leading and trailing whitespace, collapse each internal whitespace run to one space, then lowercase the entire name before comparison. Identify an entry by normalized product name, reference price in integer paise and cost basis (CP, extra cost percentage and profit percentage). Legacy unknown costs remain distinct. Add uploaded quantity to a match. Create an entry for a new key. Different prices for the same name remain separate.
4. Never allow negative stock. Use integer paise for all monetary calculations.

### Approved CSV validation

Use productName,quantity,cp,extraCostPercent,profitPercent in any order. Use positive rupee CP with up to two decimals and non-negative decimal percentages without symbols. Reject a referencePrice column alongside costs. Continue accepting the legacy productName,quantity,referencePrice header with unknown costs. Reject malformed structure. Accept only positive whole quantities and positive pre-GST prices with at most two decimal places.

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
9. Enter gross first. Blank selling prices default to reference. Allow any positive safe per-unit selling price with up to two decimals on multiple selected rows. Require explicit customer agreement for changes. Recheck 1–12 distinct products, available quantities, prices and exact natural gross at approval. Show live totals and total minus target. Never update reference prices.
10. Generate one bill at a time. Only explicit approval saves a verified bill. Atomically assign lastBillNumber + 1, deduct stock, advance the inventory version and update approved product recency. No number reservation, reuse or reset. This tool does not issue GST invoices.
11. Require explicit approval of a verified transaction before changing stock. Preserve version and operation markers. Show only saved bills from the last 168 hours. Delete expired contents in bounded passes on subsequent online use without a minimum count. Preserve counters, product recency and duplicate protection.

## Platform

12. Use React, TypeScript and Vite. Run calculations in Web Workers. Keep business logic independent of React and Firebase.
13. Use Firebase Authentication, Firestore and Hosting within Spark. Keep billing disabled.
14. Support desktop browsers, Android Chrome and iOS Safari. Exclude Tally integration, AI/ML inference, paid APIs and a separate backend.

See the proposed [high-level design](HLD.md) for data flow and verification boundaries.

### Empty inventory

When there are no positive quantities, show “Inventory is empty. Upload stock first.” Keep a completed search with no match distinct from an incomplete search.

### Current quantity policy

Use the ordered stages in ALGORITHM.md. Exhaustion with zero matches is required to loosen any restriction. A limited result must be identified even if it contains verified choices. Manual quantities may use all available units across up to 12 products. Preserve explicit agreement for custom prices and exact approval. Show the taxable guide, signed subtotal difference and signed gross difference. The guide never determines eligibility.
