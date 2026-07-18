# Phase 0 scope decision

- Target: `/home/travis/Projects/Omnplanning_wplanbranch`
- Mode: `full`
- Primary agent profile: Codex CLI and general automation agents
- CASS mining: attempted; no CASS index was available, so native transcripts and artifacts provide the history evidence
- Triangulation: none; repository instructions require sequential work in the main agent
- Compatibility: preserve public data, contract, CLI, browser, and cross-project behavior unless an explicit versioned migration is implemented
- Protected material: do not modify `/home/travis/Projects/Omnplanning`; preserve the untracked `omnplanning-v2-revisions.md` and `plan_audit_fixes.diff`
- Toolchains: use the already-installed Node.js and Python toolchains; do not add external services or credentials
- Ambition: comprehensive pass with measured CLI improvements, capability work, human workflows, tests, dogfooding, and granular commits
