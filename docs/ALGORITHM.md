# Pricing Algorithm

Apply extra cost to CP and round half-up to paise. Apply profit to that rounded amount and round half-up to paise. Then round that result to a whole rupee: final paise 00–49 round down, 50–59 round to 50 paise, and 60–99 round up. Do not apply a special rule to unit digits 8 or 9. Reject a zero or unsafe final result. For CP 100, extra cost 6%, and profit 24%, the result before the final whole-rupee rounding is 13144 paise and the reference price is 13100 paise.

Previously priced stock and backups can disagree with this policy. Revalidate and surface discrepancies for explicit resolution; never silently reprice existing stock or backups. No migration is authorized, and legacy entries without a usable CP basis remain unchanged.

## Historical staging rollback details

The rollback's no-markup and no-reference-rounding rule is superseded for CP-priced uploads by the active pricing contract above.

Restore 4f90a9e business behavior. CSV uses productName,quantity,referencePrice in rupees. Merge by normalized name and exact paise. No cost markup, reference rounding, automatic price suggestions or staged single-unit passes. Search regular stock first, then at most two scarce units only after proven zero matches. Keep exact split GST and natural round-off. Manual changes require one selected line, explicit agreement and a signed 50 or 100 paise change per unit. Never save without explicit approval.

The 7ef460c owner-only staging shell, worker transport, server-backed inventory adapter, approved backup, restore protection, counter, replay and seven-day history remain active. The inventory list shows reference prices. Local-only deployment notes in the historical baseline are superseded. Earlier cost and pricing decisions remain archived in backup/pre-csv-rollback-20261223. This change includes no data migration.

## Baseline specification and historical context

# Bill candidate search

## Amounts

findCandidates(stock, rupees, budget) accepts safe integer quantities and positive reference prices in paise. Quantities may be zero in stock. The positive gross input is a safe whole-rupee integer. The result exposes targetPaise and the exact referencePaise fraction (targetPaise ├ù 100 over 103). Products keep their original numeric unit prices and quantities. Extended line amounts and all totals are bigint paise to avoid overflow. Future JSON adapters must encode bigint explicitly.

For subtotal S, each tax leg is floor((3 ├ù S + 100) / 200). Let P be S plus both legs. Final paise are 100 ├ù floor((P + 50) / 100). Round-off equals final minus P. Never alter either tax leg to reconcile a bill.

## Enumeration

The final amount increases monotonically with S. Binary search locates the first subtotal reaching the target and the first reaching the next rupee. Enumerate the half-open interval between them. Prioritize exact pre-round gross, then smallest absolute difference between 103 ├ù S and 100 ├ù targetPaise. Prefer whole-rupee subtotals on ties. The Phase 4 baseline traversal uses whole-rupee unit prices first, then descending price and ascending ID. It makes no global ranking claim.

Depth-first search chooses increasing product indices, descending positive quantities, and at most 12 lines. Suffix capacity and price GCD reject impossible remainders for each actual subtotal. The quantity interval respects stock and the capacity left after this product. The last permitted line must close the remainder. Rebuild amounts from original stock and check every output field before keeping a candidate. Deduplicate using sorted ID and quantity pairs.

## Limits

The default budget is 100,000 steps. Each considered product and each attempted quantity costs one step. Snapshot validation, sorting, suffix preparation and verification of at most five candidates are outside the counter. Search depth is capped at 12. A budget is a work limit, not a latency guarantee.

- filled ΓÇö five unique verified matches found. Stop early.
- exhausted ΓÇö all possibilities resolved. Zero matches proves absence for this snapshot at reference prices.
- limited ΓÇö the budget stopped exploration. Keep verified matches but draw no conclusion about unseen possibilities.

No approximate bills are returned. Search uses reference prices only. Worker integration remains deferred.

## Phase 5 recommendations

Use recommendBills(stock, rupees, latestApprovedBill, budget) in candidateSearch.ts. Pass a nonnegative safe integer sequence. Reject future or invalid lastApprovedBill values. Only approvals advance this sequence. stockPriority.ts sorts by descending snapshot quantity. For ties, null comes first, then descending floor((latestApprovedBill - lastApprovedBill) / 5), then ascending ID.

Search regular items (11 or more) first. Only exhausted zero with low stock present starts a second pass over all positive stock. Snapshot quantities 1 through 10 share a two-unit limit per basket. One or two such units can form a bill alone. Recheck their total against the original snapshot. A partial or limited regular result never triggers fallback.

Both passes use the baseline depth-first engine. For priority traversal, take the minimum and maximum qualifying subtotals as a single inclusive interval. Monotone totals ensure every subtotal between them qualifies. A remainder measured from the upper bound can reach the interval only if its residue modulo the suffix GCD fits within the interval width. After finding a match, small extra lines can still qualify. Stop extending when the cheapest remaining product cannot fit.

Share one step budget across passes. The passes array records pass name, available budget, visited steps and termination. Overall visited sums the passes and status describes the last pass. Stop at five distinct verified candidates. Return their first two in recommendations, or fewer if necessary. This order reflects traversal and makes no global optimality claim.

## Phase 6 manual adjustment

The selected basket can be a near miss. The preview never searches for one. Require 1 to 12 distinct matching identities and positive safe quantities within stock. Count low units from the fresh snapshot across all lines. Apply only the confirmed signed change to its selected unit price. Multiply both the actual unit price and the signed change by the selected quantity using bigint. Recompute original and sale totals independently with the same split GST and round-off formulas. A valid nonmatch shows its actual final amount with eligible false. No preview changes inventory, history or reference prices.

## Manual gross residual

For entered whole-rupee gross `G`, calculate guide net once as half-up paise of `G * 10000 / 103`. Do not recalculate the guide from tax-adjusted amounts. The basket is `{productId,productName,price,qty}`: effective `price` is positive integer paise, and a blank selected qty is `0` for search.

Merge repeated IDs by summing qty and retain the effective price. For selected quantities `q_i` and effective prices `e_i`, `D = guideNet - sum(q_i * e_i)`. Positive D is guide minus selected subtotal; negative D is mismatch. A zero D bypasses negative mismatch only, not merged-net or whole-bill gross verification.

For a partial selection, remaining stock contains only decrements for selected IDs; selected qty is deducted from that private stock copy, no unselected fallback is used, and effective edited prices remain private. Pass `billTotals(D).finalPaise/100` to the unchanged gross candidate engine. Never subtract a rounded gross. Standalone no-selection nearest search may use all stock.

Rank only observed misses by `abs(D)`; the nearest is the smallest absolute observed miss. Do not rank or count exact matches as misses. Preserve `limited` as a budget stop and `exhausted` as complete enumeration: exhausted zero proves no candidate for that branch, while limited proves nothing unseen.

For Save, recheck merged exact net and whole-bill split GST plus natural final rounding, not per-line GST. The manual branch requires original/reference price, effective edited price, consent and target gross. Save accepts only `D === 0` and exact verified final gross, in the shared atomic service; negative mismatch remains preview-only.
