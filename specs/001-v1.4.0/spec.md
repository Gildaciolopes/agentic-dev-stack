# Release 1.4.0

Tracking issue: #17. Milestone: v1.4.0.

## Why

npm still serves 1.3.2, while the README and the site document features that only exist on `main`
(`add-project --local`). Part of the site and the docs also lags behind the code.

## Requirements

| Id | Requirement | Issue |
|---|---|---|
| R1 | Users of `npx agentic-dev-stack` get everything merged since 1.3.2 | #17 |
| R2 | Node 22 is the minimum everywhere, and a test keeps code and docs in agreement | #12 |
| R3 | graphify is pinned to the newest release that is at least 3 days old | #13 |
| R4 | The site has no known vulnerable dependency, and Dependabot watches it | #14 |
| R5 | Published numbers are current, state their limits, and match between README and site | #15 |
| R6 | The home page shows the real deny rules and `--local`; source references cannot go stale unnoticed | #16 |

## Out of scope

- A new alethe commit. The audited one stays: the newer version changes how write workers run.
- Portuguese version of the site.
- TypeScript 7 and other major dependency bumps.

## Success criteria

- `npx agentic-dev-stack@latest --version` prints 1.4.0 and `add-project --local` works from that package.
- `npm audit` in `site/` reports 0 vulnerabilities.
- CI is green on Ubuntu, macOS and Windows with Node 22 and 24.
- The live site shows the new version, the new numbers and the deny rules.
