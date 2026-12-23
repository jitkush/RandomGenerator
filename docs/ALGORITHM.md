# Bill candidate search

## Amounts

findCandidates(stock, rupees, budget) accepts safe integer quantities and positive reference prices in paise. Quantities may be zero in stock. The positive gross input is a safe whole-rupee integer. The result exposes targetPaise and the exact referencePaise fraction (targetPaise × 100 over 103). Products keep their original numeric unit prices and quantities. Extended line amounts and all totals are bigint paise to avoid overflow. Future JSON adapters must encode bigint explicitly.

For subtotal S, each tax leg is floor((3 × S + 100) / 200). Let P be S plus both legs. Final paise are 100 × floor((P + 50) / 100). Round-off equals final minus P. Never alter either tax leg to reconcile a bill.

## Enumeration

The final amount increases monotonically with S. Binary search locates the first subtotal reaching the target and the first reaching the next rupee. Enumerate the half-open interval between them. Prioritize exact pre-round gross, then smallest absolute difference between 103 × S and 100 × targetPaise. Prefer whole-rupee subtotals on ties. The Phase 4 baseline traversal uses whole-rupee unit prices first, then descending price and ascending ID. It makes no global ranking claim.

Depth-first search chooses increasing product indices, descending positive quantities, and at most 12 lines. Suffix capacity and price GCD reject impossible remainders for each actual subtotal. The quantity interval respects stock and the capacity left after this product. The last permitted line must close the remainder. Rebuild amounts from original stock and check every output field before keeping a candidate. Deduplicate using sorted ID and quantity pairs.

## Limits

The automatic budget defaults to 100,000 visits. Count each candidate product and attempted quantity in depth-first search, and one visit per direct product check. Validation, indexing, suffix preparation, sorting, manual assistance and verification have separate costs. Search depth is at most 12.

- filled — five unique verified matches found. Stop early.
- exhausted — all possibilities resolved. Zero matches proves absence for this snapshot at reference prices.
- limited — the budget stopped exploration. Keep verified matches but draw no conclusion about unseen possibilities.

No approximate bills are returned. Search uses reference prices only. The staging worker runs the same reference-price search.

## Phase 5 recommendations

Use recommendBills(stock, rupees, latestApprovedBill, budget) in candidateSearch.ts. Pass a nonnegative safe integer sequence. Reject future or invalid lastApprovedBill values. Only approvals advance this sequence. stockPriority.ts sorts by descending snapshot quantity. For ties, null comes first, then descending floor((latestApprovedBill - lastApprovedBill) / 5), then ascending ID.

Prefer stages in this order. Stop on verified matches even when fewer than five are found. Never use a lower stock tier to fill spare slots.

1. Regular products only (11+ available), one unit per distinct product.
2. Regular products only, up to stock.
3. Include scarce products (1–10), one unit per product and at most two scarce units altogether.
4. Allow repeated units up to stock while keeping the combined two-unit scarce limit.
5. Only after all restricted stages exhaust without a result, allow up to available stock across all products.

Keep 1–12 distinct IDs. Single-unit stages can skip a target above the sum of the 12 highest prices plus the rounding allowance. Filter by the original on-hand quantity and preserve the same stock and recency order at every stage. Approval independently checks that the exact reference-price bill belongs to the winning recommendations for the reviewed snapshot.

All stages use the baseline depth-first engine. For priority traversal, take the minimum and maximum qualifying subtotals as a single inclusive interval. Monotone totals ensure every subtotal between them qualifies. A remainder measured from the upper bound can reach the interval only if its residue modulo the suffix GCD fits within the interval width. After finding a match, small extra lines can still qualify. After accepting any qualifying basket, check the minimum unit price of each remaining suffix before spending a visit. Stop when that minimum exceeds the unused pre-tax allowance. Equality can fit, even if the next item itself is too expensive. This applies to baseline, regular and fallback search and preserves traversal order.

Local change under verification: share the visit budget. When at least 1,000 visits remain, allocate half to the single-unit stage. If it is limited without a match, try repeats only in the same stock tier, retain the incomplete status and never unlock the next tier. In a repeat stage reserve up to one visit per product, at most a quarter of the available budget, for direct exact checks if traversal is limited and empty. Divide the high eligible subtotal by unit price, cap at allowed stock, and independently verify the natural gross. Report each pass and sum its visits. The overall status stays limited when higher-priority work was cut short. Never relax scarcity on a cutoff. Stop at five and display up to two.

## Product pricing and manual review

Compute actual CP by adding the per-row extra cost percentage to CP, then apply profit as a markup on that rounded cost. Round half up to integer paise at each step. Multiply decimal digits from the right and propagate carry so no floating-point conversion or large power of ten is needed. Canonicalize equivalent decimal rates, keeping distinct inputs that yield equal prices. The 80.00, 10, 25 and 100.00, 0, 10 samples both yield 110.00.

For new CP imports mark pricing.rounding as combined-v1. Take fractional paise within the rupee. 00 through 40 go down, 41 through 69 become 50, and 70 through 99 carry one rupee. Then if the resulting whole-rupee units digit is 8 or 9, round the full value up to the next ten, including any half rupee. Examples in rupees: 127.69 becomes 127.50, 127.70 becomes 130, 128.50 becomes 130, 578.34 becomes 580, 690.06 becomes 690, and 801.78 becomes 802. Block zero and unsafe prices. Earlier CP rows without this marker retain paise pricing. Explicit legacy reference prices pass through.

Manual assistance is independent of automatic eligibility. Suggest the first verified reference basket if available. Otherwise compare stock-bounded quantities below and above the guide for single products, pairs and longer prefixes in stock-priority order. Keep the best observed alternatives. Bound this work separately from exact traversal. Prefer an exact manual option, then a feasible editable price proposal, then an estimate with signed differences.

For fixed quantities q and subtotal S, enumerate the complete qualifying subtotal interval. Keep a desired subtotal T only if gcd(q) divides T minus S. Solve sum(q times signed per-unit adjustment) = T minus S with bounded integer search, suffix divisibility and price bounds. Divisibility alone cannot guarantee feasible positive prices. Minimize maximum absolute unit change, then total absolute changes, then number of changes. The approved suggestion limit is plus or minus 50 paise per unit with a solver guard. On exhaustion or infeasibility retain editable quantities. Never assume consent or alter reference prices. Verify the chosen selling prices independently against exact GST and fresh stock.

The target taxable guide in paise is (grossPaise × 100 + 51) div 103. Show actual taxable subtotal minus this guide, and rounded final gross minus target. Only the gross difference must be zero. For ₹271 the guide is ₹263.11. Two ₹131.44 units give ₹262.88 taxable, −₹0.23 versus guide, ₹3.94 each tax and +₹0.24 round-off.

Each basket has a guard of 120,000 attempted price deltas across feasibility and optimization. A cutoff can leave a feasible result without proof of optimality or return no suggestion. Absence of a suggestion does not establish impossibility. Preserve manual editing, explicit agreement and fresh approval checks in either case.
