# Approved high-level requirements

1. Single-user application with a mobile-friendly dashboard.
2. Dashboard contains Upload Stock and Generate Bill.
3. CSV inventory contains productName, quantity and reference selling price.
4. Products are identified using normalized product name and reference price.
5. Matching stock uploads increase quantity; unmatched products create new records.
6. Identical product names with different reference prices represent distinct inventory entries.
7. Generate candidate item combinations for reconciliation with actual sales amounts.
8. The entered target amount includes GST, currently configured at 3%.
9. Each candidate contains between 1 and 12 distinct inventory entries with positive integer quantities bounded by available stock.
10. Prefer combinations within the approved ₹1 tolerance.
11. Search for multiple candidate combinations and return the two highest-ranked available results.
12. Product ranking considers remaining quantity and the gap since last approved use.
13. Support approved small selling-price adjustments without modifying the reference stock price.
14. Support single and sequential batch requests.
15. Update inventory only after explicit approval of a verified transaction.
16. Preserve inventory version history and transaction history.
17. Execute calculation logic in Web Workers.
18. Use Firebase Authentication, Firestore and Firebase Hosting within the free Spark plan.
19. Support desktop browsers, Android Chrome and iOS Safari.
20. Exclude Tally integration, AI/ML, a separate backend server and paid APIs.

Detailed algorithm rules, tolerance semantics, fallback conditions, GST rounding and database transaction design require their respective phase specifications before implementation.
