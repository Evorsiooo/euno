# AGENTS.md

`euno` is a reusable, source-available (FSL-1.1-MIT, converts to MIT), serverless, browser-mixed webradio ("Icecast" audio/broadcast core + "Azuracast" player, schedule, studio and admin layer). **Read this file first. It should be enough to start; the map below says which one or two files to add for your area.**

Do not assume or introduce a framework, styling system, database or runtime that is not already in `docs/decisions/`. All active `euno` work lives in this repository; if the earlier prototype `euno-radio` and any other earlier prototype it was derived from are also open, treat them as read-only references and never edit them.

## What to read for what

| Your work | Read (in this order) |
|---|---|
| Anything, first | This file |
| What to build next, phase gates | [`docs/roadmap.md`](docs/roadmap.md) |
| Setting a station up (the steps a station owner follows; the app shows the same text) | [`docs/setup.md`](docs/setup.md) |
| Features and behaviour | [`docs/features.md`](docs/features.md) |
| Playback, Auto-DJ, studio, chat/studio transport, device tiers | [ADR 0001](docs/decisions/0001-core-broadcast-architecture.md) |
| Uploads, formats, `Prepare`, imports | [ADR 0002](docs/decisions/0002-zero-vps-media-ingest-pipeline.md) |
| Hosts, database, storage, coordinator, usage limits, voice, setup | [ADR 0003](docs/decisions/0003-runtime-stack-platform-adapters-and-portability.md), then [`docs/architecture/multi-host.md`](docs/architecture/multi-host.md) for detail |
| Routes, auth, secrets, rate limits, error text, update notice | [ADR 0004](docs/decisions/0004-control-plane-concurrency-and-auth.md) |
| UI, modules, lint locks, CI, reviews | [ADR 0005](docs/decisions/0005-ui-architecture-ux-process-and-modules.md) |
| Which screens exist, their flows and states | [`docs/ux-spec.md`](docs/ux-spec.md) |
| Designing or building any screen, UI wording, accessibility numbers | [`docs/design-guide.md`](docs/design-guide.md) (read before UI work) |
| Provider prices, free-plan limits, the weekly check | [`docs/provider-limits.md`](docs/provider-limits.md) |
| Layers and code layout | [`docs/architecture.md`](docs/architecture.md) |
| Optional modules | [`modules/README.md`](modules/README.md) (what each does), [`modules/_template/README.md`](modules/_template/README.md) (writing one) |
| Sites and tools that use a station from outside | [`INTEGRATING.md`](INTEGRATING.md) |
| Product questions waiting for the user | [`docs/open-questions.md`](docs/open-questions.md) (only these; to-dos and facts a real run settles go in the roadmap step that checks them, technical choices are decided and recorded in place in the ADR or roadmap) |

`docs/decisions/0006` to `0015` are one-line pointers to the five ADRs above; do not read them.

## The project in one page

- **Goal:** a station owner deploys Euno on a free tier with very few accounts and steps, and never needs a server running. Auto-DJ, live browser studio, media management and public playback all work without a VPS.
- **Hosts:** one shared app, with a thin entry file per host.
  - Cloudflare Workers (D1, R2, Durable Object) is the main test target.
  - A Node container (Fly, Oracle, a home server) has been built and started with Docker on one machine only (2026-12-27).
  - Cloud Run, Vercel, Netlify and others "should work". No host has a recorded run yet ([roadmap](docs/roadmap.md), host tests).
- **Data:** one SQLite dialect (D1, local file, or Turso). Storage is any S3-compatible provider (R2 is one option). The coordinator (leases, rate limits, counters) lives in the app's own database; Cloudflare uses a Durable Object. The app migrates itself; no cron; secrets are generated if unset; one setup code creates the first admin.
- **Limits:** usage is tracked on every host with neutral metric names. Limits are admin settings, never hardcoded, and can be switched off. Presets are dated, sourced and never applied silently. Every other tuning number (timeouts, thresholds, request limits, playback and sound values) is an admin setting too, in `platform/settings/`.
- **Voice:** several providers behind one contract: Cloudflare first, then Daily, then LiveKit. Switching is designed to be as seamless as possible (prepare early, pre-warm, crossfade). When free voice runs out, listeners keep music, the DJ is never cut. Chat and studio control use polling (no WebSockets or SSE).
- **Security and copy:** no email feature; username + password. User-facing errors and UI text are vague and generic and never reveal internals (ADR 0004, decision 6); detail goes only to server logs.
- **Status:**
  - Phases 0 to 5 are built: the engine, the screens and the optional modules.
  - Phase 6, testing and tweaks, is under way: the testing notes (load times still open) and two redesigns are built; the real-account and real-device checks are open.
  - What is open is the unticked boxes in the [roadmap](docs/roadmap.md) checklists, including checks on real hosts, accounts and devices.
  - Nothing is "complete" without CI passing and a stored independent review (examples: [phase-2-final](docs/reviews/phase-2-final.md), [phase-3-final](docs/reviews/phase-3-final.md)).
- **Check outside services before writing about them.** Before writing code, tests or docs that depend on an outside service, library or API (Turso/libSQL, S3-compatible storage, R2, Daily, LiveKit, Cloudflare and similar), read its official documentation or run it against the real thing first. Never assume or invent behavior, limits, endpoints, option names or prices. Write the source (link and date) next to each claim. If it cannot be checked, label it UNKNOWN and say what would settle it. Label outside facts VERIFIED / INFERRED / UNKNOWN, or leave them out.

**Words used:** the *server* is the app's backend (on Cloudflare it runs as a Worker); a *Durable Object* is Cloudflare's per-key coordinator; a *voice provider* is a hosted WebRTC service (SFU) for live voice; *libSQL/Turso* is hosted SQLite; *S3-compatible* means any storage speaking the S3 API; *Coordinator* is the app's lease, rate-limit and counter service.

## Documentation standard (applies to everything written, by humans or AI)

Write docs, ADRs, PR descriptions, reports and error/UI text for a human reader, not only for AI.

- **Plain and short.** Plain language, short sentences, no jargon without a one-line explanation.
- **One current source per topic.** Do not repeat a decision in several files; link to it.
- **Edit in place.** When a decision or fact changes, edit the original ADR or doc. Never add a new ADR or file whose job is to correct, supersede or patch an older one. A new ADR is only for a genuinely new area and needs the owner's agreement; the set stays at five.
- **No stale or contradictory text.** Fix every place that says the old thing in the same change.
- **Few files.** A reader should be able to start work after this file plus one or two docs. Do not add files that make readers open many more.
- **Decisions land in the docs the same day**; a decision only in chat is not accepted.

## Hard Product Constraints

- **Zero mandatory VPS:** core operation (Auto-DJ, live browser studio, media management, public player) runs without a dedicated background server.
- **$0 free-tier discipline:** hot-path audio and asset delivery use cacheable object/CDN reads, never per-listener database or metered compute calls.
- **Universal client reliability:** audio and core flows work across desktop engines, mobile browsers, in-app WebViews, backgrounded tabs and network drops.
- **Strict modularity:** optional features plug in without core code depending on them.

## Architectural Boundaries

- **`core/`** — Audio engine, sync/timing math, playback state machine, studio mixer primitives. Zero UI framework coupling, zero vendor SDK imports, zero optional-module imports.
- **`platform/`** — Thin interfaces and vendor adapters for database, multi-bucket object storage (overflow routing), coordinator (leases, rate limits, usage counters), usage limits, live voice, and auth (the contracts are `Database`, `ObjectStorage`, `Coordinator`, `VoiceTransport`, `Auth`). Application code talks to interfaces, never raw provider SDKs directly.
- **`modules/`** — Self-contained optional product features registered via explicit contracts (schemas, routes, UI slots). Core playback, scheduling, upload/`Prepare`, Live Studio, auth, quota safety, and infra-provider swapping/pooling belong in `core/`, `platform/`, or base `app/` — never `modules/`. Removing any module must leave `core/` and the base app working.
- **`app/`** — Public player/schedule, live studio, and admin console consuming `core/`, `platform/`, and registered `modules/`.
- **AI control covers every feature** — A new route gets an AI tool in `modules/mcp/server/` in the same change, or a line in `notOffered.ts` saying why not; a screen-only feature with no route gets a `screen_link`. `tests/modules/mcpCoverage.test.ts` fails for a route with neither. A route or settings group that protects sign-in, security or backups also goes under `closedToModules` (`worker/moduleApi.ts`), and in that test.
- **Modules keep up with every change** — A change to shared layout, a slot, a role or a route that a module uses is followed into every module it touches, in the same change: open each slot on screen at phone and laptop size. `e2e/phase6-module-screens.spec.ts` does this for every slot in the manifests and fails for a new slot it has no entry for.
- **Control vs. Data Plane** — Keep infrequent control writes (now playing, schedule, live DJ leases) separated from high-volume cacheable media bytes.
- Layer-specific rules below may move verbatim into directory-scoped `AGENTS.md` files, never into passive `docs/` files.

## Collaboration & Verification

- **Explicit sign-off on major choices:** Surface major stack, architecture, UX, or destructive tradeoffs explicitly for sign-off rather than assuming passive approval.
- **Self-verify:** Do not rely on human review to catch bugs. Audit output against both the exact task request (no missed constraints, no unrequested extras) and this file, then run real checks after the final edit covering empty, invalid, error, timeout, concurrency, and teardown paths.
- **No invented specs:** If a technical requirement, quota, or constraint is unknown, state the gap or ask — never fabricate defaults or numbers. For outside services, see "Check outside services" in the project summary above.
- **No blind agreement:** Challenge flawed premises or risky tradeoffs directly before building around them.
- **Surgical scope:** Do not refactor unrelated code or remove subtle guards without understanding why they exist.
- **5-step review and test loop (orchestrator workflow for every phase):**
  1. *Pre-edit spec check:* Read this file and the map row for your area (the one or two docs it points to); confirm ambiguities before building.
  2. *Scoped implementation:* Delegate focused vertical slices to implementation subagents within strict layer boundaries (`core/`, `platform/`, `modules/`, `app/`, `worker/`, `packages/`).
  3. *Mechanical verification:* Run the verification toolchain (`typecheck`, `lint`, `lint:styles`, `test`, `test:mutation`, `build`, `build:no-modules`, `deploy:dry-run`, `test:e2e`) cleanly after the final edit.
  4. *Isolated adversarial review:* Spawn a fresh, read-only `research` subagent (zero writer chat history) given only the spec, ADRs, and workspace files to falsify compliance (`BLOCK` / `WARN`).
  5. *Remediate, re-verify & sync:* Fix every `BLOCK` (and actionable `WARN`), re-run verification after the final edit, obtain a clean adversarial re-review `PASS`, update docs/`docs/roadmap.md`, and keep local `main` fast-forwarded after PR merges.

## Toolchain & Repo Map

- **Package manager & runtime:** `npm` (on Windows PowerShell with restricted scripts, use `npm.cmd` / `npx.cmd`), TypeScript `5.9` (`strict: true`, `noUncheckedIndexedAccess: true`), Vite `7` + `@cloudflare/vite-plugin`, React `19`, Tailwind `4` (`@tailwindcss/vite`), Base UI, Hono `4`, Drizzle ORM (`sqlite` dialect), Zod `4`, Wrangler `4`.
- **Git in a sandbox:** if `.git` points outside the workspace sandbox, run `git` commands unsandboxed so history and diffs stay accurate.
- **Verified scripts:**
  - `npm run db:bundle` (`node scripts/bundle-migrations.mjs`) — Rewrite `platform/db/bundledMigrations.ts` from `drizzle/migrations`; `db:bundle:check` only compares.
  - `npm run cf-typegen` (`wrangler types`) — Regenerate `worker-configuration.d.ts` from `wrangler.jsonc`.
  - `npm run check:modules` (`node scripts/check-modules.mjs`) — Refuses a module that reaches past what its manifest asks for; runs before `build` and `build:node`.
  - `npm run dev` (`vite`) — Start local Vite + Cloudflare Workers (`workerd`) dev server.
  - `npm run build:node` (`node scripts/build-node.mjs`) — Bundle the Node host into `dist/node/server.mjs` (the Dockerfile runs it); `npm run start:node` runs it.
  - `npm run serve` (`node scripts/serve.mjs`) — Run the built Node server under a supervisor, so Admin can install updates and modules and a version that does not start is put back.
  - `npm run build` (`vite build`) / `npm run build:no-modules` (`node scripts/build-no-modules.mjs`) — Build client + Worker bundles with optional modules enabled or stripped.
  - `npm run check:bundles` (`node scripts/check-listener-bundles.mjs`) — Fails if a listener bundle holds Studio or Admin code.
  - `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.core.json --noEmit`) — Typecheck full workspace and DOM-free `core/`.
  - `npm run lint` (`eslint .`) — Enforce TypeScript strictness, complexity/length caps, `boundaries/dependencies`, and raw Hono route bans.
  - `npm run lint:styles` (`stylelint "**/*.css" --allow-empty-input`) — Enforce semantic token usage, compositor-only transitions, and no-layout `@keyframes`.
  - `npm run test` (`vitest run`) — Unit, `fast-check` property fuzzing, `401`/`403` negative AuthZ matrix, and firewall tests.
  - `npm run test:workerd` — the Cloudflare host in the real Workers runtime (`tests/workerd/`); no account needed.
  - `npm run test:mutation` (`node scripts/run-mutation.mjs`) — StrykerJS mutation testing over the files listed in `stryker.config.mjs` (pass mark 70%).
  - `npm run test:e2e` (`node scripts/run-e2e.mjs`) — Playwright Chromium + WebKit real-browser audio, network and chaos tests, plus screen specs (geometry, stress text, keyboard: `e2e/phase3-*.spec.ts` and later).
  - `npm run deploy:dry-run` (`wrangler deploy --dry-run`) — Verify built Worker + Static Assets + D1/R2/SQLite DO packaging.
  - CI:
    - `.github/workflows/ci.yml` runs typecheck, lint, styles, unit and workerd tests, the builds (with modules, without modules, client, Node), the listener-bundle check, the deploy dry-run and the browser tests, and the checks again with every optional module removed, on pull requests and pushes to `main`. Each browser's tests are dealt over several machines. A pull request that changes only docs skips these jobs, and so does a merge into `main` of exactly the files a pull request already passed on.
    - `mutation.yml` runs weekly, on demand, and on pushes to `main` that touch mutated code or its tests.
    - `cla.yml` checks that contributors accepted the CLA.
    - `station-check.yml` runs only in a station's own copy, on the pull requests its Admin pages open. The other three skip their jobs in copies.
    - A phase exit gate needs a passing CI run.
- **Directory map:**
  - `core/` — Pure broadcast/clock/audio primitives (zero DOM, UI, vendor SDK, or module imports).
  - `platform/contracts/` & `platform/adapters/` — Provider interfaces and their adapters (database, storage, coordinator, voice, usage and more).
  - `platform/db/` — The Drizzle schema, the self-migrating `migrator.ts`, the generated-secrets store, and `bundledMigrations.ts` (generated: run `npm run db:bundle` after `drizzle-kit generate`).
  - `platform/settings/` — The admin setting groups: each setting's seed default and safety bounds. A new tuning number goes here, not into code ([multi-host.md](docs/architecture/multi-host.md), "Admin settings").
  - `modules/` — Optional modules: contracts (`types.ts`, `serverTypes.ts`, `clientTypes.ts`), rules (`registry.ts`), `server.ts` and `client.ts`, which find every module folder, and a working template ([`_template/README.md`](modules/_template/README.md): read it before writing a module). The app side is `worker/modules.ts` and `app/widgets/module-slot`; what each module is handed is cut down in `worker/moduleAccess.ts` and `worker/moduleSql.ts`, and checked at build by `scripts/check-modules.mjs`.
  - `packages/client/` — `@euno/client` headless external-site SDK.
  - `worker/` — shared app: `config.ts` (checked settings), `app.ts` (`createApp(services, config)`), `modules.ts` (module wiring), `services.ts` (usage and voice builders), secure-by-default `http/defineRoute.ts`, and `routes/`.
  - `hosts/` — one thin entry per host (`cloudflare/worker.ts`, `node/server.ts`): reads that host's bindings and settings, builds the services, calls `createApp`. No routes or rules.
  - `app/` — the UI. FSD layout: `styles/` (`tokens.css`, `station.tokens.css`, `index.css`), `shared/ui/` (the shared blocks on Base UI), `navigation/` (the closed menu and slot registry, `registry.ts`, and the address store), `shells/` (the page frames, the embed frame and the slots), `widgets/showcase/` (the test-only design showcase, dev server only, at `/design-showcase`), shared `entities/`, the screens in `features/`, the other `widgets/`, and `custom/` (empty, for station owners); entry `main.tsx` and `App.tsx`. React 19, Tailwind v4. The lint rules are active.
  - `index.html` — the app entry (`app/main.tsx`). `/` shows the public Home.
  - `tests/` & `e2e/` — Vitest unit/property/matrix/firewall suites and Playwright Chromium + WebKit suites.

---

# Detailed rules by area

**Everything above is the start page. Everything below is detailed rules: read only the section for the area you are changing.** Sections: UI, Styling, UX & Accessibility; Client Runtime, Media & Resilience; Backend, Data, Security & Operability; Architecture, Testing & Human-Grade Documentation.

## UI, Styling, UX & Accessibility

### Visual System & Design Tokens
- **No generic template aesthetics:** Avoid gratuitous gradients, stacked blur/glassmorphism, nested card-inside-card layouts, and identical repetitive icon grids. Styling exists to clarify hierarchy and station identity.
- **One-Surface Rule:** Separate containers using *one* primary cue (a surface tone shift *or* a subtle border; Euno's raised surface uses a thin border plus a tone step, the one allowed pair), not stacked borders, heavy shadows, blurs, and gradients simultaneously.
- **Semantic tokens only:** All colors, surfaces, borders, typography tiers, radii, shadows, and spacing must reference a closed set of semantic tokens on a consistent spacing grid. Do not scatter literal color values or arbitrary magic dimensions in feature components.
- **Typographic hierarchy:** Differentiate levels using deliberate jumps across size, weight, line-height, and spacing — not weight alone. Enforce tight leading on display headings and readable leading on body copy.
- **Verified contrast & tabular numerals:** Maintain accessible foreground/background contrast across every surface, state (hover, active, disabled, error), and theme without relying on visual guesswork. Use `tabular-nums` for ticking clocks, timers, BPM, and meters.
- **Compositor-only motion & statically analyzable styling:** Keep token/variant mappings statically resolvable so production builds never strip dynamic styles. Animate only `transform` and `opacity` using closed motion tokens—never `transition: all` or layout properties (`width`, `height`, `top`, `left`, `margin`).

### Layout, Responsiveness & Physical Ergonomics
- **Mobile-first & continuous:** Build layouts from narrow mobile viewports upward and verify intermediate compact/tablet widths as well as desktop. Never rely on wide-screen layouts patched afterward with hidden mobile fallbacks.
- **Anti-scrollbar & shrink invariants:** Do not reserve a `scrollbar-gutter` (it leaves a blank strip at the edge), enforce `box-sizing: border-box`, and allow flexible/grid children holding dynamic text or media to shrink (`min-width: 0`) and wrap or truncate cleanly without triggering horizontal overflow or unwanted scrollbars.
- **Adversarial content stress-testing:** Every layout component must survive 3-character labels, 60-character unbroken strings, missing artwork, zero items, and large lists without overflow or overlapping actions.
- **Dynamic viewport sizing:** Full-viewport shells must adapt to dynamic mobile browser chrome, safe-area insets, and virtual keyboards rather than assuming fixed screen-height percentages.
- **Pointer-agnostic ergonomics:** Interactive controls must provide comfortable touch hit targets. Never lock essential actions or state behind hover-only interactions.

### UX Architecture & Interaction Flows
- **Pre-code IA & closed navigation registry:** Do not write UI code for a screen or feature until its placement in the flat navigation map and step-by-step task flow (minimizing clicks and covering all 4 async states) is specified in `docs/ux-spec.md`. Register all navigation items and module UI slots through the central typed registry with capped top-level items—never scatter ad-hoc menus or buttons.
- **Replaceable UI separation:** Separate `shared/ui/` primitives (built on accessible headless primitives), `entities/`, and `features/<name>/{model,ui}/` so any feature's UI can be deleted and rewritten without touching state logic, `core/`, or sibling features.
- **Density matches mode:**
  - *Public Listener UI:* Calm hierarchy, immediate playback clarity, zero administrative clutter.
  - *Live Studio UI:* High-signal, low-friction controls, unmistakable on-air/off-air safety states, minimal visual noise.
  - *Admin UI:* Scannable tables/forms, clear bulk/destructive guards, structured navigation.
- **Zero-sum visual weight:** Only one primary action per visual region gets peak emphasis; secondary metadata and controls remain quiet.
- **Four mandatory async states:** Every data-driven or async view must explicitly design and implement:
  1. **Loading** (stable layout without jarring jumps).
  2. **Empty** (distinguishing first-time setup from "no search/filter matches", with clear next-step guidance).
  3. **Populated** (deterministic ordering across refreshes).
  4. **Recoverable Error** (plain-language explanation + concrete retry or fallback action — never raw error codes or dead ends).
- **Continuity & safety:**
  - Persistent audio/player state must live in a shell that never unmounts during route navigation.
  - Preserve deep-linkable/URL-addressable state and browser back-navigation expectations.
  - Protect unsaved drafts and require explicit confirmation or undo for destructive/irreversible actions (such as ending a live broadcast or deleting media).
- **Forms:** Group complex forms progressively, provide field-level hints and inline validation *before* submission, and match input types to appropriate device keyboards.

### Accessibility as Structure
- **Semantic controls:** Use native interactive elements for buttons, links, navigation, and form controls — never clickable generic containers.
- **Visible keyboard focus:** Never suppress focus indicators without a high-contrast visible focus style. Every flow must be completable by keyboard alone (`Tab`, `Shift+Tab`, `Enter`, `Space`, `Escape`, arrow keys where expected).
- **Labels & accessible names:** Every input needs a real programmatic label (never placeholder-only). Icon-only buttons need explicit accessible names; decorative graphics must be hidden from assistive tech.
- **Overlay & live-region discipline:** Modals and drawers must trap focus while open, dismiss cleanly, and restore focus to their trigger on close. Dynamic status changes (track updates, live/off-air switches, form errors) must announce appropriately without stealing focus.
- **Motion sensitivity:** Respect user reduced-motion preferences; keep functional transitions brief and disable non-essential motion when requested.

## Client Runtime, Media & Resilience

### Async Races & State Integrity
- **Cancel or supersede stale work:** Any async request, media load, or subscription bound to changing inputs or transient views must support cancellation or monotonic sequence checks so slow older responses never overwrite newer state.
- **Single source of truth:** Do not duplicate global, server, or player state into disconnected local copies that drift out of sync. Derive view values from canonical state.
- **Idempotent user triggers:** Prevent double-submissions and overlapping state transitions (e.g., rapid play/pause, go-live clicks, or form submits) with explicit in-flight guards.

### Lifecycle, Cleanup & Long-Session Stability
- **Symmetric teardown:** Webradio tabs stay open for hours. Every timer, interval, global event listener, network stream, socket, media handle, audio node, and temporary object URL must be owned by a clear lifecycle scope and cleaned up deterministically on unmount, route switch, error, or reset.
- **Bounded client caches/buffers:** Never let in-memory history lists, logs, decoded buffers, or segment queues grow unbounded over a long listening or broadcasting session.

### UI Thread & Rendering Performance
- **Constrained-device efficiency:** Design listener playback to run smoothly on low-end hardware (budget phones, cheap laptops, low-RAM tablets, throttled WebViews). Never run client-side ML, heavy DSP, or multi-track full decoding on listener devices by default.
- **Keep heavy work off the UI thread:** Audio analysis, metadata parsing, image resizing, encoding, or large payload transforms must never freeze UI interaction or audio scheduling.
- **Isolate high-frequency updates:** Rapidly changing values (playback progress, audio level meters, live timers) must update only lightweight leaf targets or compositor layers — never trigger full-tree re-renders or layout recalculations.
- **No forced reflows or layout shifts:** Avoid interleaving layout reads and style writes in loops; reserve space for dynamic media/artwork so loading never causes visual jumps.

### Hostile Client Runtimes & Media Pipelines
- **Never assume desktop Chromium on AC power:** Account for differing browser media/codec capabilities, restricted in-app WebViews, mobile OS background throttling, hardware mute/audio-focus behavior, and autoplay gesture requirements.
- **User-gesture audio unlock:** Create, resume, and unlock audio processing contexts strictly inside explicit user gestures — never in background effects or timers that silently stall on mobile/WebKit.
- **No timer-driven playback continuity:** Mobile OSes throttle background timers aggressively. Playback continuity, preloading, and transitions must not depend on precise JS timers firing while a screen is locked or a tab is hidden.
- **Hardware & route resilience:** Handle audio device/route changes (headphones connected/disconnected, mic changes, incoming calls/interruptions) cleanly without leaving silent or broken playback/studio states.
- **CORS & media graph correctness:** Any media element connected to client audio processing/analysis must enforce consistent cross-origin headers and fallback behavior so a header mismatch never produces silent playback.

### Client Networking & Timekeeping
- **Explicit timeouts & cancellation:** Every network request needs an explicit timeout and abort path; never leave requests hanging indefinitely.
- **Reconnect with backoff + jitter:** Never reconnect dropped channels/streams in tight fixed loops. Use exponential backoff with randomized jitter, cap retries cleanly, and surface clear recovery UI when offline.
- **Detect zombie states:** Do not assume an idle stream or connection is healthy just because no error event fired. Use progress/heartbeat watchdogs and resync cleanly on tab wake or network recovery (`visibilitychange` / `online`).
- **Separate clock roles:** Never trust client wall-clock time for synchronized playback or scheduling. Separate:
  1. *Server-offset time* (for shared schedule/sync math),
  2. *Monotonic elapsed timers* (for timeouts, watchdogs, and drift detection),
  3. *Local display time* (for human UI).

## Backend, Data, Security & Operability

### Data Access & Integrity
- **Bounded queries by default:** Never issue unbounded table scans or fetch entire collections into memory. Use explicit limits and cursor/keyset pagination for growing datasets.
- **Design for real scale:** Index foreign keys and primary query patterns. Avoid per-item queries inside loops (N+1) and linear $O(n^2)$ scans hidden by tiny test fixtures.
- **Atomic multi-step mutations:** Related writes must run as one `Database.batch()` (atomic: all apply or none, at most `maxBatchSize` statements) — never sequential independent writes that leave partial state.
- **Cross-system consistency:** Operations spanning object storage and database metadata (e.g., track/artwork uploads or deletions) must define explicit ordering, idempotency, and orphan cleanup so failures do not leave broken references or leaked objects.
- **Explicit concurrency control:** Protect shared state transitions (such as live DJ lock acquisition, schedule edits, or counters) with atomic conditional updates, leases/TTLs, or optimistic version checks — never unprotected read-modify-write sequences.

### Serverless, Caching & Free-Tier Discipline
- **Stateless compute:** Never store canonical application state, locks, or rate-limit counters in isolate/process memory.
- **Control vs. Data Plane isolation:** Static/media bytes must flow through cacheable object storage/CDN edges directly where possible; never proxy bulk audio reads or run per-listener database writes on hot paths.
- **Batched bulk operations & quota isolation:** Bulk imports or updates (e.g., adding 1,000 tracks) must be split by the caller into batches of at most `maxBatchSize` statements and use incremental updates — never per-item DB roundtrips, full-table rebuilds, or background loops that exhaust daily quotas and break the public app.
- **Storage deduplication & lean media footprints:** Deduplicate stored assets (e.g., content-addressed keys) and enforce web-compressed media footprints rather than keeping duplicate objects or uncompressed masters in free-tier storage.
- **Match consistency to purpose:** Do not use eventually-consistent KV stores for instant locks or rapid state handoffs where stale reads cause split-brain bugs.
- **Stampede protection:** Hot cacheable metadata (such as now-playing or schedule manifests) must avoid synchronized expiry storms across all listeners via lookahead payloads, edge caching, stale-while-revalidate, or coalescing.
- **Smart retries & dead-letter safety:** Retry only transient failures, honor server retry hints, add randomized jitter to backoff, and enforce maximum retry bounds so malformed ("poison pill") jobs never loop forever.

### Time, Precision & Boundary Inputs
- **UTC at rest and in wire protocols:** Store and transmit timestamps in UTC. Apply explicit IANA timezones only for human calendar recurrence rules (respecting DST transitions) and presentation.
- **Integer units for precision:** Accumulate durations, offsets, byte ranges, and counters in exact integer base units (milliseconds, samples, bytes) — never accumulate floating-point drift.
- **Hostile text & file inputs:** Handle full Unicode properly, sanitize user-supplied filenames/keys before storage, validate uploaded media structurally rather than trusting file extensions/MIME headers, and keep all internal paths case-exact.

### Security & Trust Boundaries
- **AuthN != AuthZ & secure-by-default routes:** Every protected endpoint must verify *both* who the caller is and whether they own or hold permission for the specific target resource/action. Define all API endpoints through the typed route builder (requiring explicit auth policy, authorization, rate limit, and input schema)—never raw unguarded framework routes.
- **Untrusted client boundary:** Validate input schemas, types, bounds, and state transitions server-side. Derive identity, timestamps, and permissions from trusted server/session context — never from client payloads.
- **Injection & secret hygiene:** Use parameterized queries and safe output encoding strictly; never interpolate untrusted strings into queries, commands, or markup. Keep privileged keys and secrets strictly out of client-reachable bundles, logs, and default fallbacks. One exception: a single Node server writes its one-time setup code to its own log while no admin exists (ADR 0004, decision 4).
- **Abuse & rate protection:** Gate public write/mutation/upload endpoints with global rate/quota protections so a single abusive client cannot exhaust free-tier resources.
- **Sanitized errors:** Return stable, safe, human-usable error codes externally; log full structured diagnostics internally with secrets and sensitive user data redacted.

### Operability & Environment Parity
- **Fail-fast startup config:** Validate required environment variables, bindings, and secrets at startup with clear diagnostics — never fall back silently to empty strings or local defaults.
- **Idempotent, safe migrations:** Schema migrations and seed scripts must be safe to re-run and guard against destructive data loss.
- **Dev/prod parity:** Keep CORS, CSP, range-request headers, caching headers, and runtime constraints consistent across local development and production edge environments.

## Architecture, Testing & Human-Grade Documentation

### Architecture & Code Quality
- **Enforce boundaries mechanically:** Separate `core/`, `platform/`, `modules/`, and `app/` (plus feature slices inside `app/`) with explicit interfaces and automated import checks (lint) — never rely on memory alone to keep layers decoupled.
- **File & complexity ceilings:** Keep modules and components small and single-purpose; obey automated file-length and complexity lint caps instead of bolting new features onto oversized files.
- **Nothing is hardcoded:** limits, thresholds, intervals, timeouts, rate limits and caps are admin-configurable settings. Shipped numbers are replaceable seed defaults; only true protocol invariants are excepted ([ADR 0003](docs/decisions/0003-runtime-stack-platform-adapters-and-portability.md), decision 5).
- **Balanced abstraction:** Extract shared helpers when real duplication or boundary isolation justifies it; avoid premature generic factories for single use cases and avoid copy-pasting business rules across files.
- **Chesterton's Fence:** Never delete or simplify an unfamiliar guard, fallback, or edge-case check during a refactor without first understanding what failure mode it prevents.
- **No silent integrity escapes:** Never silence type/compiler/lint errors with unchecked casts or disabled rules, and never swallow unexpected errors in empty catch blocks.
- **Verify external dependencies & APIs:** Check real library documentation/source before calling unfamiliar APIs, and vet every external dependency or ported snippet for real existence, maintenance, license compatibility (e.g., GPL/AGPL vs. permissive), and bundle/runtime cost before adding it.
- **Avoid context drift:** Follow existing repo patterns cleanly; never introduce a second competing pattern (e.g., two date helpers, two error envelopes, two styling mechanisms) for the same job.

### Testing & Verification Discipline
- **Avoid "Green Mirage" test theater:**
  - Derive test fixtures from real schemas/contracts rather than inventing loose ad-hoc mock objects.
  - Never compute expected test results using shared production helper logic (self-validating tests prove nothing).
  - Test against real module boundaries and contracts wherever feasible rather than mocking away the behavior under test.
- **Test all critical paths & negative security matrix:** Every meaningful feature or state machine must verify not only happy paths, but also **empty inputs, invalid inputs, timeouts, failure/error paths, concurrent/race edge cases, and resource cleanup**, plus automated `401`/`403` authorization checks across all non-public routes and a clean build/test pass with optional modules disabled (CI runs the tests with the modules removed).
- **Property fuzzing & mutation testing (`core/` and backend invariants):** Use `fast-check` property tests for clock sync, DST schedules, integer timeline slots, step-down hysteresis, and sanitizers, and verify test-suite strength with `StrykerJS` mutation testing rather than relying on coverage numbers alone.
- **Real runtime, chaos & browser geometry verification:** Static checks and unit tests do not catch layout overflow, unwanted scrollbars, misalignment, keyboard/focus traps, audio stalls, or browser quirks. Verify layout (`scrollWidth <= clientWidth`, `boundingBox()` alignment/overlap across `320px/375px/768px/1280px` under 3-char to 60-char stress text), accessibility, playback behavior, and **chaos fault injection** (`AudioContext` suspend/interrupt, network throttling/offline drops, tab hide/wake, concurrent race collisions) in real Chromium and WebKit engines.
- **Isolated adversarial review (no self-grading):** Do not rely on the implementing session alone to certify compliance. After each major slice or phase, run a fresh, read-only adversarial reviewer subagent (with zero writer chat history) given only the spec, `AGENTS.md`, `docs/features.md`, `docs/decisions/`, and the `git diff` to actively falsify correctness before marking work done.
- **Do not build on code from before the Phase 2 rewrite** (playback machine, usage limits, voice, composition root, auth).
- **Real CI and stored reviews (ADR 0005):** Every phase exit gate needs a passing CI run and a stored independent review. Never claim a step or phase complete before the independent reviewer has also verified every box under it in the roadmap checklist in code. Store each review as one file per PR in `docs/reviews/` (`pr-<number>-<topic>.md`): verdict, findings labelled VERIFIED / INFERRED / UNKNOWN, and what was fixed. State no unverified numbers in docs.
- **Vague user-facing messages:** full rule in [ADR 0004](docs/decisions/0004-control-plane-concurrency-and-auth.md), decision 6. Every review checks for leaky copy.
- **Honest completion:** Only report checks as passing if they were actually run after the final edit and observed passing without skipped or weakened assertions.

### Human-Readable Code & Documentation Craft
People will read, audit, self-host, and contribute to this repository. Write code and docs for them — not like automated tutorial output.

- **Clarity in code first:** Small, focused functions, domain-accurate names, shallow nesting, and early returns eliminate most reasons to write comments.
- **Comments explain *why*, never *what*:**
  - *Write comments for:* non-obvious invariants, ordering constraints, protocol/browser quirks, tradeoff decisions, and why a seemingly strange workaround is necessary.
  - *Never write:* line-by-line narration of obvious syntax, conversational edit notes (`// fixed bug here`, `// updated for new API`), or ASCII section-divider banners (`// ===== HELPERS =====`).
- **Lean, accurate boundary docs:** Exported modules, `platform/` interfaces, `modules/` contracts, and wire/storage schemas get concise docstrings stating guarantees, units, and error behavior. Do not generate bloated boilerplate docblocks restating obvious parameter names on internal helpers.
- **Keep repo docs synchronized:** `README.md`, `CONTRIBUTING.md`, `docs/architecture.md`, and `docs/decisions/` records must be updated in the same change whenever behavior, bindings, standards, or boundaries change.
- **Persist accepted decisions immediately:** Never leave an agreed product, architecture, or scope decision sitting only in chat; write it to `docs/decisions/` or `docs/roadmap.md` immediately upon agreement.
