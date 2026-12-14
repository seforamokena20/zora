# CLAUDE.md

Read and follow [`AGENTS.md`](AGENTS.md) as the primary repository guide for architecture, visual design tokens, non-negotiable engineering rules, commands, and MVP boundaries.

Key reminders:
- **Normative spec:** [`docs/architecture/ZORA — Technical Architecture & Engineering Specification - Google Docs.pdf`](docs/architecture/ZORA%20—%20Technical%20Architecture%20%26%20Engineering%20Specification%20-%20Google%20Docs.pdf) (v1.0).
- **Progress tracker:** `TODO.md` (gitignored; update checkboxes as Phase 0–3 tasks complete).
- **Keep warm paper & ink styling** (`#F6EFE6`, `#FFFBF5`, `#2C2621`, `#A8442A`, `#E3EAD8`, `#F5E2B8`) across all UI changes.
- **No LLM authority:** NestJS owns workflows/approvals; `@zora/domain` deterministic TypeScript owns metrics/statistics; AI prose must pass §9.4 (9a) allowlist validation.
