# Agent Ownership

This policy supersedes conflicting older text: Dot plans; Codex implements stock functionality only; Copilot owns Git, documentation, tests, and CI/CD. Make changes only in applicable specifications via edits. Do not change bill-generation directories or policies.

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

## Change workflow

For each product or feature addition or improvement, follow docs/COLLABORATION.md, Product and feature changes. Update docs first, resolve questions, check scripts, and recursively cover affected dependencies and dependents with a visited set. Codex and Copilot each design and execute independent cases per phase before sharing results. Verify inter-phase flows and repeat coverage after fixes, then run full regression. Codex alone writes. Stop after two automated correction attempts and escalate unresolved issues. Use no paid services and require human release approval.
