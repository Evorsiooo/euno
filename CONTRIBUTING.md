# Contributing to Euno

Every pull request, written by a person or with AI, meets the same bar.

## Before you start

1. Read [AGENTS.md](AGENTS.md). It has a map of what to read for your area, and the detailed rules for UI, playback, backend, security, testing and writing.
2. Do not add a framework, library or second way of doing something without an approved [decision](docs/decisions/README.md). Check a new dependency's maintenance, licence and size.
3. If your change depends on an outside service or library, read its official documentation first and cite it, or say it is unknown.
4. Keep the change focused.

## Things reviewers look for

- **Screens are planned first.** A new screen or flow goes into the [screen plan](docs/ux-spec.md) before code. Menus and module slots are registered centrally. See the [design guide](docs/design-guide.md).
- **The rules are enforced by tools:** layer boundaries and file size and complexity caps (ESLint), design tokens and safe animation (Stylelint), routes only through `defineRoute`, and tests that check every protected route refuses the wrong person.
- **Error and screen text is vague and generic** and never reveals how the system works ([ADR 0004](docs/decisions/0004-control-plane-concurrency-and-auth.md), decision 6).
- **Tests cover failures**, not only the happy path: empty, invalid, timeout, concurrent and clean-up cases.
- **Docs change in the same pull request** as the behaviour they describe.
- **Modules change in the same pull request** as the layout, slot, role or route they use. Every module slot is checked on screen by `e2e/phase6-module-screens.spec.ts`; a new slot needs an entry there.

## Checks

```bash
npm run typecheck
npm run lint
npm run lint:styles
npm test
npm run test:workerd
npm run build
npm run check:bundles
npm run build:no-modules
npm run build:client
npm run build:node
npm run deploy:dry-run
npm run test:e2e
```

CI also takes every optional module out (`node scripts/remove-modules.mjs`, which deletes files) and runs the type check, lint, tests, build and Chromium browser tests again. Each browser's tests are dealt over four machines (`--deal`), three at a time on each. A merge into `main` of files that already passed on the pull request is not tested again, so merge `main` into your branch before the last run.

GitHub Actions runs checks on every pull request and push to `main`; do not merge while one fails. `deploy:dry-run` only packages and never contacts Cloudflare. No job needs a secret.

Merge `main` into your branch once, just before the final run, not each time `main` moves: every push restarts the checks. Merge it again only if GitHub reports a conflict.

Mutation tests (`npm run test:mutation`, pass mark 70%) are slow, so CI runs them weekly, on demand and on some pushes to `main`. Run them before changing `core/`.

Do not skip a test, weaken a check or change a threshold to get a green run. Fix the cause.

## Contributor agreement

Outside contributions need a [CLA](CLA.md). You keep your copyright and let the project distribute your work under its licence, FSL-1.1-MIT including the later change to MIT. A bot asks you to accept it on your first pull request. A maintainer does not merge while its "Contributor agreement" check fails.

## Releases

Stations learn about new versions from GitHub releases: Admin shows **Update available** when the latest release is newer than the version it runs. Publish one after each round of merged changes, with one pull request:

1. Raise the version in `package.json`, `package-lock.json` and `core/updates/version.ts` (`npm version <number> --no-git-tag-version` does the first two).
2. Write the notes in `RELEASE_NOTES.md`. The first line is the release's title, `# Euno <number>` (words may follow a colon). Then one plain sentence that sums up the whole release, on its own line above any list: Admin shows that sentence on the Overview. Then list the changes, and say anything a station owner has to do by hand. Keep it short and plain.

Merging it publishes the release: once the checks on `main` pass, [`release.yml`](.github/workflows/release.yml) creates the tag `v<number>` and the release from those notes. Without notes for the new number it publishes nothing and says so in the run.
