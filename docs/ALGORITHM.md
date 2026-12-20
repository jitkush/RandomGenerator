# Bill candidate search

## Amounts

findCandidates(stock, rupees, budget) accepts safe integer quantities and positive reference prices in paise. Quantities may be zero in stock. The positive gross input is a safe whole-rupee integer. The result exposes targetPaise and the exact referencePaise fraction (targetPaise × 100 over 103). Products keep their original numeric unit prices and quantities. Extended line amounts and all totals are bigint paise to avoid overflow. Future JSON adapters must encode bigint explicitly.

For subtotal S, each tax leg is floor((3 × S + 100) / 200). Let P be S plus both legs. Final paise are 100 × floor((P + 50) / 100). Round-off equals final minus P. Never alter either tax leg to reconcile a bill.

## Enumeration

The final amount increases monotonically with S. Binary search locates the first subtotal reaching the target and the first reaching the next rupee. Enumerate the half-open interval between them. Prioritize exact pre-round gross, then smallest absolute difference between 103 × S and 100 × targetPaise. Prefer whole-rupee subtotals on ties. The Phase 4 baseline traversal uses whole-rupee unit prices first, then descending price and ascending ID. It makes no global ranking claim.

Depth-first search chooses increasing product indices, descending positive quantities, and at most 12 lines. Suffix capacity and price GCD reject impossible remainders for each actual subtotal. The quantity interval respects stock and the capacity left after this product. The last permitted line must close the remainder. Rebuild amounts from original stock and check every output field before keeping a candidate. Deduplicate using sorted ID and quantity pairs.

## Limits

The default budget is 100,000 steps. Each considered product and each attempted quantity costs one step. Snapshot validation, sorting, suffix preparation and verification of at most five candidates are outside the counter. Search depth is capped at 12. A budget is a work limit, not a latency guarantee.

- filled — five unique verified matches found. Stop early.
- exhausted — all possibilities resolved. Zero matches proves absence for this snapshot at reference prices.
- limited — the budget stopped exploration. Keep verified matches but draw no conclusion about unseen possibilities.

No approximate bills are returned. Search uses reference prices only. Worker integration remains deferred.

## Phase 5 recommendations

Use recommendBills(stock, rupees, latestApprovedBill, budget) in candidateSearch.ts. Pass a nonnegative safe integer sequence. Reject future or invalid lastApprovedBill values. Only approvals advance this sequence. stockPriority.ts sorts by descending snapshot quantity. For ties, null comes first, then descending floor((latestApprovedBill - lastApprovedBill) / 5), then ascending ID.

Search regular items (11 or more) first. Only exhausted zero with low stock present starts a second pass over all positive stock. Snapshot quantities 1 through 10 share a two-unit limit per basket. One or two such units can form a bill alone. Recheck their total against the original snapshot. A partial or limited regular result never triggers fallback.

Both passes use the baseline depth-first engine. For priority traversal, take the minimum and maximum qualifying subtotals as a single inclusive interval. Monotone totals ensure every subtotal between them qualifies. A remainder measured from the upper bound can reach the interval only if its residue modulo the suffix GCD fits within the interval width. After finding a match, small extra lines can still qualify. Stop extending when the cheapest remaining product cannot fit.

Share one step budget across passes. The passes array records pass name, available budget, visited steps and termination. Overall visited sums the passes and status describes the last pass. Stop at five distinct verified candidates. Return their first two in recommendations, or fewer if necessary. This order reflects traversal and makes no global optimality claim.

## Phase 6 manual adjustment

The selected basket can be a near miss. The preview never searches for one. Require 1 to 12 distinct matching identities and positive safe quantities within stock. Count low units from the fresh snapshot across all lines. Apply only the confirmed signed change to its selected unit price. Multiply both the actual unit price and the signed change by the selected quantity using bigint. Recompute original and sale totals independently with the same split GST and round-off formulas. A valid nonmatch shows its actual final amount with eligible false. No preview changes inventory, history or reference prices.
