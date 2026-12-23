# Contributing to euno

`euno` is built to be self-hosted, audited, and extended by real people without decaying into spaghetti or breaking on a free tier. Every pull request—human or AI-assisted—is held to the same engineering, UX, security, and documentation bar.

## Before You Start

1. Read [`AGENTS.md`](AGENTS.md) (it has a map of what to read for your area and a one-page summary of the project), then the one or two files it points to for your work. Check [`docs/decisions/`](docs/decisions/README.md) so your change respects layer boundaries and existing tradeoffs.
2. **Do not introduce a new framework, library, styling mechanism, or competing pattern** (such as a second date helper or error format) without an approved decision record in `docs/decisions/`.
3. **Vet new dependencies & ported code** before adding them: verify active maintenance, license compatibility (e.g., GPL/AGPL vs. permissive), bundle/runtime footprint, and whether existing utilities already solve the problem.
4. **Check outside services first.** If your change depends on an outside service, library or API, read its official docs or run it for real before writing code, tests or docs. Never guess behavior, limits or option names; cite the source (link and date) or mark the claim UNKNOWN ([`AGENTS.md`](AGENTS.md)).
5. Keep changes focused. Avoid unrelated refactors, and do not remove an unfamiliar guard, fallback, or edge-case check without understanding what failure mode it prevents.

## Architecture & Code Standards

- **Respect layer boundaries:**
  - `core/` must never import UI frameworks, vendor SDKs, or optional modules.
  - Application code talks to `platform/` interfaces, never raw database/storage/auth provider SDKs directly (provider pooling/failover such as multi-bucket S3-compatible storage also belongs in `platform/`).
  - `modules/` holds only optional product features that can be disabled without breaking core playback, scheduling, upload/`Prepare`, Live Studio, auth, or quota safety.
- **Keep abstractions balanced:** Extract shared helpers when real duplication or boundary isolation warrants it. Avoid both copy-pasted business rules and premature generic factories for single use cases.
- **No silent integrity escapes:** Never suppress type or lint errors with unchecked casts or rule disables, and never swallow unexpected errors in empty `catch` blocks.
- **Readable code first:** Prefer small, single-purpose functions, domain-accurate names, shallow nesting, and early returns.

## UI, Styling & UX Bar

How to apply these rules (checklist, wording, accessibility numbers, density per mode) is in [`docs/design-guide.md`](docs/design-guide.md).

- **Pre-code IA & replaceable UI layers:** Lock navigation placement and step-by-step task flows before writing feature UI. Register all routes and UI slots in the central typed registry (never scatter ad-hoc menus). Keep `app/shared/ui/` primitives (on accessible headless primitives), `entities/`, and `features/<name>/{model,ui}/` separated so any feature's UI can be rewritten cleanly without breaking logic or sibling features.
- **Design system & anti-jank discipline:** Use semantic tokens on a consistent spacing grid—no raw color literals or magic pixel sizes in feature components, and no per-section CSS files. Follow the **One-Surface Rule**, use `tabular-nums` on timers/BPM/meters, animate only `transform`/`opacity` via motion tokens (never `transition: all` or layout properties like `width`/`height`/`top`/`left`), and reserve `scrollbar-gutter: stable`.
- **Typography & contrast:** Differentiate hierarchy via size, weight, line-height, and spacing together, and verify foreground/background contrast across every surface and interactive state.
- **Mobile-first & stress-tested layouts:** Build from narrow viewports upward across intermediate widths to desktop. Components must handle 3-character labels, 60-character unbroken strings, missing artwork, empty states, and large lists without overflow or overlapping actions. Use `min-width: 0` / wrapping rules on flex and grid children, dynamic viewport sizing for full-screen shells, comfortable touch targets, and never hide essential actions behind hover.
- **Mode-appropriate density:** Keep the public player calm and uncluttered, the live studio high-signal with clear on-air/off-air safety states, and the admin UI scannable and guarded against accidental destructive actions.
- **Four mandatory async states:** Every async view must handle **loading** (without layout jump), **empty** (distinguishing initial setup from no search matches, with next steps), **populated** (deterministic order), and **recoverable error** (plain-language message + retry/fallback, never raw error codes).
- **Continuity & forms:** Keep active playback state in a persistent shell that never unmounts on route navigation. Preserve URL-addressable state, back-navigation expectations, and unsaved drafts. Use progressive disclosure, inline pre-submit validation, and proper input types on forms.
- **Structural accessibility:** Use native interactive controls (`<button>`, `<a>`, labeled inputs—never placeholder-only inputs or clickable `<div>`s), keep visible `:focus-visible` indicators, support full keyboard operation, trap/restore focus in overlays, announce live updates appropriately, and respect `prefers-reduced-motion`.

## Client Runtime & Media Resilience

- **Race & leak safety:** Support cancellation or monotonic sequence checks on async loads bound to changing inputs. Keep one canonical source of truth per state slice, guard user actions against double-submission, and clean up every timer, listener, socket, stream, media handle, audio node, and object URL deterministically (tabs stay open for hours).
- **Constrained-device efficiency & bounded updates:** Keep listener playback light enough for low-end devices (budget phones, cheap laptops, low-RAM tablets, throttled WebViews)—no client-side ML, heavy DSP, or multi-track full decoding for listeners by default. Cap in-memory buffers/histories, keep heavy parsing/resizing/encoding off the UI thread, isolate high-frequency meters/progress updates to lightweight targets, and avoid forced reflows or layout shifts.
- **Hostile runtime assumptions:** Design for varying browser media/codec support, in-app WebViews, mobile background throttling (never depend on precise background JS timers for playback continuity), audio route changes, CORS requirements on audio processing graphs, and sleep/wake recovery. Create and unlock audio processing contexts strictly inside explicit user gestures.
- **Networking & clocks:** Give every request an explicit timeout and abort path, use exponential backoff with randomized jitter on reconnects, detect silent zombie streams via watchdogs, and separate server-offset time, monotonic elapsed timers, and local display time.

## Backend, Data & Security Bar

- **Data access & atomicity:** Default to bounded queries with cursor/keyset pagination and indexed query patterns (no N+1 loops or $O(n^2)$ scans). Run multi-step DB writes as one `Database.batch()` (atomic; split bulk work into batches of at most `maxBatchSize`), define orphan cleanup for storage + metadata operations, and guard concurrent transitions (like live DJ locks) with atomic leases/version checks.
- **Serverless & free-tier discipline:** Never hold canonical state, locks, or rate limits in isolate memory. Keep hot-path media bytes on cacheable object/CDN reads, batch bulk operations (e.g., 1,000-track imports) with incremental updates rather than per-item DB loops or full-table rebuilds, deduplicate stored assets (content-addressed keys) in compressed web-ready formats, protect metadata endpoints against expiry stampedes, match store consistency to the use case, and enforce jittered transient-only retries with dead-letter limits.
- **Time, precision & hostile input:** Store and transmit timestamps in UTC (using IANA timezones only for calendar rules and display) and accumulate durations/offsets/bytes in integer units. Validate uploaded media structurally rather than trusting extensions/MIME headers, handle full Unicode, sanitize storage keys, and keep internal paths case-exact.
- **Contributor agreement:** a CLA is required for outside contributions. You keep your copyright and grant the project the right to distribute your contribution under the project's license, FSL-1.1-MIT including its conversion to MIT (no transfer; the project may not relicense your work under other terms unless the owner later adds that to the CLA; no special rights over the project), accepted through a bot on your first pull request, no paper signing. The text is [CLA.md](CLA.md). The bot (`.github/workflows/cla.yml`) marks each pull request with a "Contributor agreement" check; a maintainer does not merge while it fails ([ADR 0001](docs/decisions/0001-core-broadcast-architecture.md), decision 1).
- **Security & operability:** Register every API endpoint through the typed route builder (requiring explicit auth, authorization, rate limit, and schema validation—never raw unguarded routes). Verify both authentication and per-resource authorization on every protected endpoint, validate all inputs and derive identity/time/permissions server-side, keep secrets out of client bundles/logs, rate-limit public mutation/upload routes, return sanitized error codes externally while logging redacted diagnostics internally, fail fast on missing startup config, keep migrations idempotent, and maintain dev/prod header/runtime parity.
- **Vague user-facing messages:** full rule in [ADR 0004](docs/decisions/0004-control-plane-concurrency-and-auth.md), decision 6. Review checklist item: look for leaky copy in every UI string and error body.

## Testing & Verification

- Do not submit happy-path-only tests or ad-hoc mocks divorced from real contracts, and never derive expected test outputs using shared production logic.
- Test **empty, invalid, timeout, failure/error, concurrency, and teardown** paths, negative `401`/`403` authorization checks across non-public routes, and a clean build/test pass with optional modules disabled.
- Cover `core/` and backend math/state invariants with **property-based tests (`fast-check`)** and verify test strength via **`StrykerJS` mutation testing**.
- For any UI change, verify geometry (`scrollWidth <= clientWidth`, `boundingBox()` alignment and zero overlap across `320px/375px/768px/1280px`), keyboard navigation, audio playback, and **chaos fault injection** (`AudioContext` suspension, offline/throttled network drops, tab wake, concurrent races) in real Chromium and WebKit engines rather than relying solely on unit tests.

### Continuous integration

GitHub Actions (`.github/workflows/`) runs these checks on every pull request and every push to `main`; a pull request should not merge while one fails:

- `ci.yml`: `typecheck`, `lint`, `lint:styles`, `test`, `build`, `build:no-modules`, `deploy:dry-run`, and `test:e2e` on Chromium and WebKit (each browser is its own job). No job needs a secret. `deploy:dry-run` only packages the Cloudflare Worker and never contacts Cloudflare.
- `mutation.yml`: `test:mutation` (StrykerJS, break threshold 70). It is the slowest check, so it runs weekly, on demand, and on pushes to `main` that touch `core/`, `worker/http/defineRoute.ts`, or `tests/`, not on every pull request. CI runs it in six parts and applies the pass mark to their sum; a run that has started is not cancelled by a newer merge. Run `npm run test:mutation` locally before a change to `core/` and fix any drop below the threshold.

Do not weaken a check, skip a test, or raise a threshold to turn CI green; fix the cause.

## Comments & Documentation

- **Documentation and decisions:** follow the documentation standard in [`AGENTS.md`](AGENTS.md): plain language, one current source per topic, edit in place (never add an ADR to correct another), few files.

- Write comments to explain **why** (non-obvious invariants, ordering constraints, protocol/browser quirks, tradeoffs)—never to narrate obvious syntax or leave edit-history notes.
- Give exported modules, `platform/` interfaces, `modules/` contracts, and wire/storage schemas concise docstrings covering guarantees, units, and error behavior.
- Update `README.md`, `docs/architecture.md`, and `docs/decisions/` in the same change whenever behavior, bindings, or boundaries change.
