# Phase 4 candidate search

## Amounts

findCandidates(stock, rupees, budget) accepts safe integer quantities and positive reference prices in paise. Quantities may be zero in stock. The positive gross input is a safe whole-rupee integer. The result exposes targetPaise and the exact referencePaise fraction (targetPaise × 100 over 103). Products keep their original numeric unit prices and quantities. Extended line amounts and all totals are bigint paise to avoid overflow. Future JSON adapters must encode bigint explicitly.

For subtotal S, each tax leg is floor((3 × S + 100) / 200). Let P be S plus both legs. Final paise are 100 × floor((P + 50) / 100). Round-off equals final minus P. Never alter either tax leg to reconcile a bill.

## Enumeration

The final amount increases monotonically with S. Binary search locates the first subtotal reaching the target and the first reaching the next rupee. Enumerate the half-open interval between them. Prioritize exact pre-round gross, then smallest absolute difference between 103 × S and 100 × targetPaise. Prefer whole-rupee subtotals on ties. The stable traversal uses whole-rupee unit prices first, then descending price and ascending ID. It makes no global ranking claim.

Depth-first search chooses increasing product indices, descending positive quantities, and at most 12 lines. Suffix capacity and price GCD reject impossible remainders for each actual subtotal. The quantity interval respects stock and the capacity left after this product. The last permitted line must close the remainder. Rebuild amounts from original stock and check every output field before keeping a candidate. Deduplicate using sorted ID and quantity pairs.

## Limits

The default budget is 100,000 steps. Each considered product and each attempted quantity costs one step. Snapshot validation, sorting, suffix preparation and verification of at most five candidates are outside the counter. Search depth is capped at 12. A budget is a work limit, not a latency guarantee.

- filled — five unique verified matches found. Stop early.
- exhausted — all possibilities resolved. Zero matches proves absence for this snapshot at reference prices.
- limited — the budget stopped exploration. Keep verified matches but draw no conclusion about unseen possibilities.

No approximate bills are returned. Phase 5 ranking and top-two selection, overrides and worker wiring are deferred.
