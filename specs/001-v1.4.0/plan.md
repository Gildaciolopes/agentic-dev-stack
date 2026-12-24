# Plan

One pull request per issue, each reviewed and merged on its own, so any of them can be reverted alone.

| Order | Pull request | Main files | How it is checked |
|---|---|---|---|
| 1 | Node 22 minimum (#12) | `lib/util.mjs`, `bin/cli.mjs`, installers, docs | `npm test`, CI on 3 systems |
| 2 | graphify pin (#13) | `config/versions.json` | clean install, `check-pins.mjs` |
| 3 | Site dependencies and Dependabot (#14) | `site/package.json`, `.github/dependabot.yml` | `npm audit`, build, browser |
| 4 | Measured numbers (#15) | README EN/PT, `site/messages` | consistency test, browser |
| 5 | Site content and source references (#16) | `site/src`, `site/messages`, README FAQ | tests, browser |
| 6 | Release (#17) | `package.json`, `CHANGELOG.md` | tag workflow, install from npm |

## Decisions

- **Minor version.** Dropping Node 18 and 20 affects only versions of Node past end of life. The changelog says so first.
- **RTK total.** rtk keeps about 90 days, so September 2026 can no longer be read in full. Its row stays as recorded in
  November; October and November come from the current database. December is left out: partial, and it includes benchmark runs.
- **Source references use headings, not line numbers,** because a test can check that a heading exists.
- **3-day waiting period** for every third-party update, the rule `pins.yml` already follows.

## Risks

- A visual regression from the Next.js update: compare screenshots of the home page before and after.
- A failed publish: the tag workflow can be run again with `gh workflow run release.yml -f tag=v1.4.0`.
