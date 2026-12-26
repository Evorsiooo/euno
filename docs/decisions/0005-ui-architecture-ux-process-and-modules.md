# 0005. UI Architecture, UX Process, Mechanical Locks & Modules

- **Status:** Accepted
- **Date:** 2026-11-29 (edited in place 2026-12-02; single current source for UI rules, mechanical locks and the verification process)

## Context

An earlier prototype suffered from four recurring failure modes as features were added over time:
- UI/UX drift: 4 competing stylesheets (`globals.css`, `plus.css`, `admin.css`, `radio.css`), scattered controls, redundant workflow steps, misaligned elements, animation jank, unwanted scrollbars, and broken mobile scaling.
- Tight frontend coupling: UI views mixed state, network calls, and styling so individual parts could not be wiped and rewritten cleanly.
- Bolt-on security & spaghetti regressions: later endpoints and controls bypassed auth/validation/rate limits or bloated existing files instead of respecting architectural boundaries.
- Tightly coupled optional features (`lyrics`, reports, etc.).

Prose rules alone do not stop these regressions when adding features after the fact; the codebase must enforce invariants mechanically at compile, lint, and test time.

## Decision

1. **Pre-Code Information Architecture (IA) & Task-Flow Gate:**
   - **All UI work belongs in Phase 3 or later** (decided 2026-12-04); Phase 2 builds none.
   - How to design and write a screen (avoiding the generic AI look, UX method, UI wording, accessibility numbers, density per mode) is in [`docs/design-guide.md`](../design-guide.md); the rules here win if they differ.
   - No UI screen or feature is coded until a written IA & task-flow spec (one file, `docs/ux-spec.md`, covering Public, Studio and Admin; optional-module screens were added when built, in its section 9; decided 2026-12-12) defines:
     - Canonical placement in one flat navigation tree (max 2–3 levels deep; every control has one logical home).
     - Audited step-by-step user flows (removing unnecessary clicks/steps) covering **loading, guided empty, populated, and recoverable error** states upfront.

2. **One Styling System, Visual Discipline & Anti-Jank Rules:**
   - Use **Tailwind CSS v4 bound strictly to semantic variables (`tokens.css`)** plus **one shared UI primitive layer (`app/shared/ui/`)** backed by mature accessible headless primitives (never hand-rolling focus traps, dialogs, or keyboard menus). Per-section CSS files are forbidden.
   - **Headless library: Base UI (`@base-ui/react`, MIT)**, chosen 2026-12-12 for Phase 3 (reasons and what is built in [design guide section 11](../design-guide.md)). React 19, Tailwind v4 through `@tailwindcss/vite`. `tokens.css` empties Tailwind's default palette, blur and breakpoints, so only the named tokens exist.
   - Enforce Light + Dark token themes, a station theme (ready-made or the owner's colours, light and dark), semantic signal colors (`ON-AIR`, `SYNCED`, `WARN`, `ERROR`), `tabular-nums` for live timers/BPM/meters, and the One-Surface Rule.
   - **Anti-scrollbar & overflow defaults:** Reserve `scrollbar-gutter: stable` from tablet width up (not on narrow screens: it leaves a blank band), enforce `box-sizing: border-box` and `min-width: 0` on flex/grid containers, reserve explicit media/artwork dimensions (zero CLS), and use dynamic viewport units (`100dvh`) + safe-area insets.
   - **Compositor-only motion:** Animate only `transform` and `opacity` via closed `--motion-duration-*` / `--motion-easing-*` tokens. Linting bans raw palette colors, arbitrary magic pixel dimensions, `transition: all`, and layout-property animations (`width`, `height`, `top`, `left`, `margin`).

3. **Replaceable Frontend Architecture (FSD + Headless Logic + 3 Layout Shells):**
   - Organize `app/` with strict one-way dependencies so any single UI feature can be deleted and rewritten cleanly:
     - `app/shared/ui/` — Styled design-system primitives (zero domain logic).
     - `app/entities/` — Domain data and canonical stores shared by features (session, station, settings, voice, desk, storage and so on).
     - `app/features/<name>/` — Split into `model/` (headless hooks/state machines, unit-testable without DOM) and `ui/` (replaceable presentation consuming `shared/ui/`).
     - `app/widgets/` — Self-contained composed blocks.
     - `app/shells/` — The 3 outer frames (**Public Listener Shell**, **Live Studio Shell**, **Admin Console Shell**) with empty slots for persistent top-level **Player** and **Studio** session controllers, so navigation never stops audio or ends live broadcasts.
   - Build and verify the Design Token showcase (a test-only page in `app/` showing every token and shared UI block with short and long text; styles live in `app/styles/tokens.css` and `app/styles/station.tokens.css`) and all **3 empty responsive shells** across mobile, tablet, and desktop before building feature pages inside them. (Done in Phase 3.)

4. **Guided Onboarding, Customizability & Typed Module Registry (`modules/`):**
   - **Guided Onboarding & Public Site Customization:** Include a guided Admin first-run setup checklist and station appearance/layout configuration (`station.tokens.css` colors, typography presets, branding, homepage block visibility/order) so bundled public sites are customizable without code edits.
   - **Vibecoding Extension Zones (`CUSTOMIZING.md`):** Ship `modules/_template/`, an isolated `app/custom/` extension zone, and `CUSTOMIZING.md` guiding station owners' AI assistants to build custom pages/modules without editing `core/` or `platform/` so upstream updates merge cleanly.
   - **Typed Module Registry & Built-in Optional Modules (`modules/`):**
     - **What counts as a `module/` vs. Core / Platform:**
       - If disabling a feature breaks listening/Auto-DJ playback, scheduling, media upload/`Prepare`, Live Studio, auth/roles, or free-tier quota circuit-breakers, it belongs in `core/`, `platform/`, or base `app/`—never `modules/`.
       - Swapping or pooling infrastructure providers (e.g., multi-bucket S3-compatible storage failover, databases, voice providers, auth providers) belongs in `platform/` adapters—never `modules/`.
       - True `modules/` are self-contained optional product capabilities (`lyrics`, `reactions` like/dislike, `requests` listener song requests, `reports`, `analytics` privacy-safe listener metrics, `adaptive-autodj`, `call-ins` live listener call queue, `chat` public live text chat, `webhooks` [e.g., Discord], `mcp` [stateless Streamable HTTP + OAuth 2.1 AI tools delegating to typed services with `via: "ai"` redacted audit logs], `compliance` [statutory artist/album play limits, SoundExchange/PRO/PPL/SACEM play-log & ATH CSV exports, optional country geo-blocking, cookie-consent hook, DMCA agent & takedown workflow; own PRO/PPL/SACEM report layouts are not built yet], `importers` [AzuraCast/companion], deferred `.m3u8` / external DJ bridges, extra admin widgets; the deferred ones are not built) that communicate strictly through `ModuleManifest` hooks, API routes, and named `UiSlotId`s.
   - Every optional module exports a versioned **`ModuleManifest`** registered through one central module registry. As built, the manifest (`modules/types.ts`) holds the id, versions, name, description, required modules, capabilities, what it asks the app for (`needs`, `connects`, `appCalls`), API prefix and named `UiSlotId` mounts; routes, tables and browser parts sit beside it. Capabilities are information only: each route sets its own access.
   - **Adding and limiting a module (decided 2026-12-26):** the build finds every folder in `modules/`; there is no list to edit. A module does not have the app's authority. The app hands it only what its manifest asks for and only its own tables, on every host; `npm run check:modules`, part of every build, refuses the plain ways around that; the Modules page lists it before the switch. A separate uploadable add-on kind was rejected as too complicated, so module code still runs inside the app, also when added from Admin ([ADR 0004](0004-control-plane-concurrency-and-auth.md), decision 7): these limits are not a sandbox against hostile code ([what they stop and do not](../../modules/README.md#what-a-module-can-and-cannot-do)).
   - Designing around a clean versioned `ModuleManifest` prepares `euno` for a future **Public Module Registry** browsable from the Modules admin page (installed declaratively/at build time without executing untrusted dynamic third-party bundles inside Workers).

5. **Five Mechanical Locks Against Bolt-On Regressions:**
   1. **Dependency Firewall:** Lint/boundary rules fail builds if `core/` imports outward, vendor SDKs leak outside `platform/adapters/`, `features/A` imports `features/B` internals, `features/*/ui/` makes raw API/DB calls, or `core/`/`app/` imports concrete `modules/` directly.
   2. **Closed Navigation & UI Slot Registry:** Menus, tabs, and module UI slots register in one typed central registry with hard maximum top-level item caps; tests fail on orphan routes or unapproved menu sprawl.
   3. **Secure-by-Default Route Builder:** Lint bans raw Hono `app.<method>(...)` calls outside a single typed builder (`defineRoute({ auth, authorize, rateLimit, inputSchema, handler })`) where missing auth, authorization, rate-limit, or validation schemas fail TypeScript compilation—backed by an automated negative AuthZ matrix test verifying `401`/`403` across every non-public route.
   4. **Type, File-Size & Style Ceilings:** TypeScript `strict` + `noUncheckedIndexedAccess` (zero `any`/`@ts-ignore`), ESLint file-length and complexity caps preventing 800-line bolt-on files, and Stylelint/Tailwind token rules.
   5. **Automated Browser Geometry & Module-Removal Gate:** Playwright tests in both **Chromium and WebKit** across `320px`, `375px`, `768px`, and `1280px` viewports assert `scrollWidth <= clientWidth` (no horizontal overflow or unwanted scrollbars), programmatic `boundingBox()` edge alignment and zero overlap under 3-char to 60-char stress text, keyboard navigation, visual stability (`animations: 'disabled'`), and clean build/test passes with all optional modules disabled (CI removes every module and runs the checks again, browser tests in Chromium only).

6. **Verification: real CI, stored reviews, honest completion.**
   - Every phase exit gate includes a **passing CI run** of the `AGENTS.md` checks (typecheck, lint, styles, tests, mutation, build, no-modules build, deploy dry-run, e2e). CI is in `.github/workflows/`.
   - Independent adversarial review records are **stored in the repository**, not only in chat (one file per PR in `docs/reviews/`).
   - **No "Phase N complete" claim** until all exit-gate checks were run after the final edit and observed passing, plus a stored independent review. Phase 2 met this on 2026-12-12 ([phase-2-final](../reviews/phase-2-final.md)).
   - **Docs state no unverified numbers.** Quotas, limits and prices appear only with a source and a VERIFIED / INFERRED / UNKNOWN label. Code that exists but is not wired is described as "not wired".
   - **Decisions and docs are edited in place** (rule and standard in `AGENTS.md`): never add a new document to correct an old one; the set stays at five ADRs unless the owner agrees.
   - A decision made in chat is not accepted until written to `docs/decisions/` or `docs/roadmap.md`.

## Alternatives & Tradeoffs

- **CSS Modules instead of Tailwind v4 (not chosen):** Offers strong scoping, but Tailwind v4 bound strictly to `tokens.css` variables paired with Stylelint/ESLint bans gives faster iteration with identical static analyzability and single-file re-theming.
- **Per-feature/per-surface stylesheets (rejected):** Caused severe visual drift in an earlier prototype.
- **Allowing raw Hono route definitions and relying on PR review (rejected):** Proven to leak unauthenticated endpoints when features are added later.
- **Local-only verification or self-review only (rejected):** the Phase 2 audits showed it let gaps through.

## Consequences & Verification

- `AGENTS.md` carries the pre-code IA gate and the five mechanical locks; `CONTRIBUTING.md` links to it.

## History

Edited in place on 2026-12-02. Absorbs former ADR 0012 (verification process). That file remains as a one-line pointer.
