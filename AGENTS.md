# Agent Ownership

For the approved Inventory Optimizer architecture-refactor phase, Dot owns planning, Copilot owns specifications, tests, and CI, and Codex owns application changes. Keep one writer at a time and hand off before another owner edits. The local rewrite and verification are complete; Copilot's closeout documentation edits are limited to `AGENTS.md` and `docs/{HLD,LLD,DECISIONS,PROGRESS,COLLABORATION}.md`. No commit, push, or deployment is authorized before separate owner review.

The approved narrow structural exception permits moving existing billing files and adjusting imports, types, and composition wiring solely to decouple modules. Billing algorithms and candidate types move unchanged to `domain/billing`; no billing behavior, policy, or other business logic changes are authorized. Do not change requirements or algorithm contracts, validations, persistence/schema, security, Firebase rules, UI flow, CSS, package dependencies, auth, storage behavior, or deployment behavior.

# Shared development instructions

- Execute only the currently approved implementation phase. Obtain approval before moving to another phase.
- Prefer simple, testable and maintainable solutions.
- Avoid unnecessary dependencies and abstractions.
- Keep business logic independent of React components and Firebase.
- Use integer paise for monetary calculations.
- Do not modify inventory without explicit approval of a verified transaction.
- Never allow negative inventory quantities.
- Do not expose credentials or secrets.
- Do not enable billing or paid Firebase services.
- Write and execute tests for each implemented business rule.
- Never claim a test passed unless it was actually executed.
- Report unresolved limitations and any changes to previously approved decisions.
- This phase grants no production approval; no commit, push, or deployment is authorized before separate owner review.

## Change workflow

For each product or feature addition or improvement, follow docs/COLLABORATION.md, Product and feature changes. Update docs first, resolve questions, check scripts, and recursively cover affected dependencies and dependents with a visited set. During the approved architecture-refactor phase, follow its scoped ownership and verification handoff in docs/COLLABORATION.md; Codex writes application changes, while Copilot owns specifications, tests, and CI. Verify inter-phase flows and repeat coverage after fixes, then run full regression. Stop after two automated correction attempts and escalate unresolved issues. Use no paid services and require human release approval.
