# PR 27: record the parked decisions (CLA terms, voice adapter schedule, WebKit gate, admin-configurable values)

**Verdict: PASS** (independent read-only review, no BLOCK, 4 WARN or NOTE). Docs only. CI is tracked on the PR.

The reviewed change is commit `64202fc` (8 files). The three-dot diff against `origin/claude/project-thread-8x6iar` also shows the PR 25 scaffold removal, because that base is behind; PR 25 is not part of this review.

## Checked (VERIFIED)
- CLA terms say the same thing in CONTRIBUTING.md, `docs/roadmap.md` and ADR 0001 decision 1: contributors keep copyright, grant the right to distribute under FSL-1.1-MIT including the conversion to MIT, no wider relicensing right unless the owner later adds it, no special rights, bot on the first pull request, no paper signing. The text and the bot are marked as a later task and no outside pull request is accepted until then. No legal text was added.
- Daily adapter: a Phase 2 task in roadmap step 3, ADR 0003 and `multi-host.md` (table row 2). The switch-gap check is part of the real-account run in step 3. LiveKit: moved to the roadmap Future list, "after the site is built", with both reasons (one backup is enough, allowance UNKNOWN) (superseded in second round). `multi-host.md` row 3, ADR 0003 and the "Not part of Phase 2" line agree.
- Real-WebKit playback run: in the Phase 2 exit gate. The Phase 3 WebKit layout check stays in Phase 3 (Phase 3 exit gate, ADR 0005 decision 5). The open question about it is rewritten as decided.
- New Phase 2 step 11 lists exactly the 16 groups you named, in your order. The old step 11 is now 12.
- Stale "step 11" and "step 12" references: grepped the whole repo (docs, AGENTS.md, README, CONTRIBUTING, code comments, scripts, config). All current references are correct: AGENTS.md line 90 (step 12), roadmap exit gate (step 12), roadmap Phase 4 item 1 (step 12), step 12's own text. The only "step 11" left outside the roadmap is in the old review `pr-24-roadmap-placement.md`, which is a record of that PR and is correct for its time.
- "Nothing is hardcoded" is in AGENTS.md (line 227) and ADR 0003 decision 5, and both point to each other. It agrees with the existing "never hardcoded" lines in AGENTS.md line 29, README, `docs/architecture.md` and `docs/features.md`. "All UI work belongs in Phase 3" is in the roadmap Phase 3 and ADR 0005 decision 1, and matches the PR 25 text.
- `docs/open-questions.md`: numbering is 1 to 4 with no gap. The switch-gap question was removed because it is now a roadmap task; the "not seamless until measured" rule is still in the roadmap, ADR 0003 and `multi-host.md` section 5.
- grep -ri for "parked", "will be required", "undecided" (CLA) and "no phase": no live text is left. Only `docs/reviews/pr-26-voice-defaults.md` still quotes "parked, no phase", as a record of the state at that time. "Undecided" in `docs/decisions/README.md`, roadmap line 3 and `multi-host.md` line 228 is the generic open-questions pointer.
- Code comment in `worker/services.ts` ("Daily and LiveKit join the list here when their adapters exist") is still true.
- No real names, emails, session links or user-facing text in the added lines.

## Findings
1. WARN, `docs/roadmap.md` Phase 2 step 11: the list of fixed values (for example "7 pairs" of rate limits, the Turnstile, S3 and usage retry values in group 13) is traced to `hardcoded-limits-audit-2026-12-04.md`, which is not in this repo. I could not check the count of 7 or each value in code. PBKDF2 iterations exist in `platform/adapters/auth/` and wrangler tracing sampling exists in `wrangler.jsonc`. The step is worded as a list of groups to do, and PR 26 raised the same kind of note, so not a BLOCK. INFERRED from the shared audit.
2. NOTE, wording: the Phase 2 exit gate says "WebKit layout check" but Phase 3 and ADR 0005 call it the "geometry check" (`scrollWidth`, `boundingBox()` tests). The owner asked what "geometry check" means. Using one term in both places, with a short plain explanation, would help.
3. NOTE, `docs/roadmap.md` Phase 3: "Phase 4 screens build on the shells made here" is new wording, not in your list. It matches the existing phase order, so harmless.
4. NOTE, CONTRIBUTING.md CLA line: "no wider relicensing right" is the exact term the owner asked about. It is explained in ADR 0001 and the roadmap ("under other terms unless the owner later decides to add it") but not in CONTRIBUTING.md itself. Consider a short plain-words clause there too.

## Fixed
Nothing needed. No BLOCK. This review file is the only file written.

## Fixed after review
- NOTE 1: the exit gate now says "geometry check", like Phase 3 and ADR 0005.
- NOTE 2: removed the extra Phase 4 sentence from the Phase 3 line (not part of the decision).
- NOTE 3: CONTRIBUTING.md now says in plain words that the project may not relicense contributions under other terms without a later CLA change.
- WARN: kept as is. The audit file is in the project's shared files and the step names it; each group gets verified in code when its task starts.

## Second round (LiveKit moved into Phase 2 step 3)
Verdict: PASS, no BLOCK. Reviewed commit 7f35358 (3 files: roadmap.md, ADR 0003, multi-host.md).

Checked (VERIFIED by grep -ri "livekit" over all .md files, then reading each hit):
- roadmap.md step 3: LiveKit adapter is a task in the step, after the Daily adapter; no minutes default (allowance UNKNOWN); `voice.peak_participants` comes with it; admin sets limits once known. The Future list (line 77 on) no longer has LiveKit; "Not part of Phase 2" now lists only the voice admin screen.
- ADR 0003 (providers line and starting values), multi-host.md (table row 3, auto-switch order, LiveKit paragraph, line 226 account list): all say Phase 2 task after Daily, no minutes default.
- AGENTS.md, README, docs/features.md, docs/architecture.md, open-questions.md: no text saying LiveKit is later, parked, after the site, or in a Future list. AGENTS.md "Cloudflare first, then Daily, then LiveKit" is only an order and still true. README and open-questions.md do not mention LiveKit.
- `worker/services.ts` comment ("Daily and LiveKit join the list here when their adapters exist") still true. No "host-tests" section mentions LiveKit.
- The added lines contain no names, emails or session links.

Findings:
1. NOTE, naming: roadmap step 3 fixes the metric name `voice.peak_participants`; multi-host.md line 159 says "for example `voice.peak_participants`". Harmless, but the name is either decided or an example; make both say the same.
2. NOTE, step 3 describes the real-account run only for Cloudflare and the switch gap for Cloudflare to Daily. Nothing says LiveKit needs its own real-account run before its adapter is called working; the general "UNKNOWN until recorded" rule covers it, so no change required.
3. NOTE, multi-host.md line 145 / ADR 0003: LiveKit "no card" and the 100 participants cap are labelled VERIFIED / UNKNOWN correctly (only the cap is VERIFIED); no unverified claim was added by this commit.
4. NOTE, first-round line 9 said LiveKit is in the Future list; now marked "(superseded in second round)". Line 16 of the first round remains correct.

## Follow-up
The multi-station switcher was only in `docs/features.md` (out of V1), not in the roadmap's Future list. It is now listed there. Docs-only, no new decision.
