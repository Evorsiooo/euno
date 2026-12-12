# Design guide

How to design and build Euno's screens so they look deliberate, work for everyone, and read plainly. Read this before any UI task (Phase 3 onward). The short rules it expands are in [AGENTS.md](../AGENTS.md) (UI section), [CONTRIBUTING.md](../CONTRIBUTING.md) and [ADR 0005](decisions/0005-ui-architecture-ux-process-and-modules.md). Where this guide and those disagree, they win; fix this guide.

**Labels.** Every outside fact has a link. *Euno choice* means our own decision (not a fact about the world). *INFERRED* means judgment without a source. *UNKNOWN* means not checked. A link means the page was read (VERIFIED, in the sense of AGENTS.md) when this guide was written, 2026-12-12. Some pages were served from stored copies that can be weeks old, and web pages change: re-read a source before you rely on a number in a dispute.

**Words used.** *APG*: the W3C ARIA Authoring Practices Guide. *ARIA*: attributes that tell screen readers what a control is (`aria-pressed`, `role="status"`). *Reflow*: the page fitting a narrow screen without sideways scrolling. *dvh / svh*: viewport heights that account for phone browser bars. *Tabular figures*: digits of equal width so a changing number does not jiggle. *Productive friction*: a deliberate step that stops you accepting the default.

## 1. How to run a UI task

1. Find the screen in `docs/ux-spec.md` (flow, placement, the four states). No entry: write it first (ADR 0005, decision 1).
2. Name the mode: **listener** (calm), **studio** (high-signal, safe), **admin** (scannable, guarded). Section 7 sets what that means.
3. Build from `app/shared/ui/` blocks and tokens only. A missing block is added to the shared layer and the token showcase, not made inline.
4. Write every string with section 4. Write all four states (loading, empty, populated, error) before polishing the populated one.
5. Check it: the checklist in section 8, with screenshots at 320, 375, 768 and 1280 px, a keyboard-only run, and a screen-reader pass on anything new.
6. Do not trust a generator's explanation of its own design. A 2026 study found that over 25% of the design reasons a generative UI tool stated were not implemented in the interface it produced ([Imteyaz et al., arXiv 2607.22928](https://arxiv.org/abs/2607.22928); abstract only was read). Check the result, not the description.

## 2. Avoiding the "AI-made" look

**What the evidence says.**
- Anthropic's own prompting guide says models "tend to converge toward generic, 'on distribution' outputs" in frontend work and names the defaults: Inter, Roboto, Arial and system fonts; purple gradients on white; predictable layouts and component patterns; cookie-cutter design with no context. It also says the model still converges on other fonts (it names Space Grotesk), so swapping one default font for another does not fix it ([Anthropic cookbook, "Frontend aesthetics"](https://github.com/anthropics/claude-cookbooks/blob/main/coding/prompting_for_frontend_aesthetics.ipynb); read from the raw notebook).
- A research paper on web "vibe coding" reviewed 63 sources (13 academic) and describes the homogenised result as minimalist whitespace, generic layouts, standard sans-serif type, predictable hero images, standard component libraries, standard shadows and rounded corners: "a clean, but non-distinctive, professional veneer". It gives no measured frequencies. Its fix is "productive friction": make the creator choose, instead of accepting the default ([Shin et al., arXiv 2603.13036](https://arxiv.org/html/2603.13036v1)).
- Generative UI tools converge in layout and appearance, with more variety in colour ([arXiv 2607.22928](https://arxiv.org/abs/2607.22928), abstract only).

**What practitioners list as tells** (blogs; no measured data behind them, so treat as INFERRED). Per [one list of six signs](https://lucadidomenico.studio/en/blog/ai-generated-ui-6-signs-ai-slop): default fonts, a purple gradient, three identical feature cards, all text centred, inconsistent text sizes, every word capitalised. Per [another](https://www.925studios.co/blog/ai-slop-design-tells): Inter, indigo-to-purple gradients, a hero then three rounded cards with soft shadows, generic thin-line icons, empty headlines ("Build faster. Ship smarter."), gradient "Get Started" buttons. The popular story that Tailwind's `indigo-500` caused the purple look rests on a joke by Tailwind's author, not a study ([same page](https://www.925studios.co/blog/ai-slop-design-tells)).

**Rules for Euno** (Euno choice, built on the above):
- **Every visual choice has a reason you can write in one line** (hierarchy, station identity, a state, a constraint). No reason: remove it. This is the "productive friction" the research asks for.
- **Fonts, colours, radii, shadows come from the token files, chosen on purpose.** Not a framework default and not an unreviewed generator pick. The default accent colour is decided in `docs/ux-spec.md` and must not be an indigo or purple gradient by habit. Fonts: a system font stack is allowed if chosen deliberately, because extra web fonts add downloads (INFERRED; size cost UNKNOWN until measured).
- **Do not follow the cookbook's advice to layer gradients and effects for "atmosphere".** It conflicts with the One-Surface Rule in AGENTS.md; the repo rule wins. Use only its useful part: name the defaults to avoid.
- **No gradients on text or buttons, and no cards inside cards.** (Stricter than AGENTS.md, which bans only "gratuitous" gradients: Euno choice, so gradients stay out until `docs/ux-spec.md` records a reason.) Use a card only for items that differ and are browsed, not for lists people scan or compare ([NN/g on cards](https://www.nngroup.com/articles/cards-component/)).
- **Do not repeat one block three times to fill a page.** Layout follows the content and the task, not a template. Align text left; centre only a short single block.
- **Copy is specific to Euno** (section 4). No slogans.
- **Hierarchy test:** squint at the screen or blur it. The most important thing must still stand out ([NN/g on visual hierarchy](https://www.nngroup.com/articles/visual-hierarchy-ux-definition/)). The same page suggests at most 3 type sizes in a view and about 2 primary and 2 secondary colours; use as a starting limit (Euno choice).
- **Looks are not proof.** Attractive designs make people forgive minor problems, which can hide them in testing, so test tasks, not appearance ([NN/g, aesthetic-usability effect](https://www.nngroup.com/articles/aesthetic-usability-effect/)).
- **Refactoring UI habits** that fit our rules ([refactoringui.com](https://www.refactoringui.com/), tips list only; the book itself was not read): fewer borders (use space or a tone change), de-emphasise secondary things instead of emphasising everything, start with generous spacing, do not put grey text on a coloured background, do not rely on colour alone.

## 3. Doing UX properly

Use the ten usability heuristics as the review lens ([NN/g, Nielsen](https://www.nngroup.com/articles/ten-usability-heuristics/)). Those that matter most here, applied:

| Heuristic | In Euno |
|---|---|
| Visibility of system status | Always show: playing / buffering / offline; on air / off air; saving / saved; voice live / paused. |
| User control and freedom | Undo where possible; a clear way out of every dialog; never trap someone mid-task. |
| Error prevention | Make wrong actions hard (guards, defaults), not just confirmed. |
| Recognition over recall | Show options; do not make a DJ remember hidden shortcuts (section 7). |
| Minimalist design | Every extra item pushes something else out ([NN/g on mobile](https://www.nngroup.com/articles/mobile-ux/)). |
| Help recover from errors | Say what to do next (section 4). |

**Waiting and feedback** ([NN/g, response times](https://www.nngroup.com/articles/response-times-3-important-limits/); [NN/g, skeleton screens](https://www.nngroup.com/articles/skeleton-screens/)):
- Under 0.1 s: show the result. Under 1 s: no extra feedback needed. Over 1 s: show something is working. About 10 s: show percent done and a way to cancel.
- Under 1 s page loads: no skeleton or spinner. Full views under 10 s: a skeleton of the real layout. A single block, 2 to 10 s: a spinner. Over 10 s (uploads, imports, Prepare): a progress bar with an estimate. Never a frame-only skeleton.

**Empty states** need three things: why it is empty, what the area is for, and a direct next step. Show a loading state first so "nothing here" is not shown before data arrives ([NN/g, empty states](https://www.nngroup.com/articles/empty-state-interface-design/)). This supports the repo's first-time versus no-match split.

**Progressive disclosure:** put what most people need first, rare options one step behind a clearly labelled control, and stop at two levels ([NN/g](https://www.nngroup.com/articles/progressive-disclosure/)).

**Forms:** a visible label outside the field for every input; placeholders are not labels ([NN/g, placeholders](https://www.nngroup.com/articles/form-design-placeholders/); WCAG 3.3.2 "Labels or instructions", Level A, [W3C](https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html)). Validate when the person leaves the field or the input reaches its expected length, not on the first keystroke; clear an error the moment it is fixed; keep what they typed; still handle errors on submit ([Baymard](https://baymard.com/blog/inline-form-validation)).

**Destructive actions:** offer undo as well as confirmations, because some errors get through any confirmation; use a confirmation only for serious or irreversible actions, never for routine ones (people stop reading). Name the item and the result, label buttons by outcome ("End broadcast", "Keep broadcasting"), avoid a default "Yes", and keep typed-word confirmation for rare, serious cases ([NN/g, confirmation dialogs](https://www.nngroup.com/articles/confirmation-dialog/)). Data-changing submissions must be reversible, checked, or confirmed (WCAG 3.3.4, Level AA, [W3C](https://www.w3.org/WAI/WCAG22/Understanding/error-prevention-legal-financial-data.html)).

**Light and dark:** both themes are required (ADR 0005). Research summarised by NN/g found light text-on-dark is not better for most people with normal vision and may help some people with low vision, so offer both and let people choose ([NN/g, dark mode](https://www.nngroup.com/articles/dark-mode/)). Default follows the system setting (Euno choice).

## 4. Words on screen

Rules are in [ADR 0004, decision 6](decisions/0004-control-plane-concurrency-and-auth.md): vague and generic, never reveal internals. This section says how to write well *inside* that rule.

**Never show** (from the ADR): stack traces, paths, route, table or column names, SQL, library or vendor names, provider ids, environment or secret names, hints at hidden paths, or whether an account exists. Reason, from the security side: different messages for "no such user" and "wrong password" let attackers list accounts; use one message ([OWASP Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html)). Example from OWASP: "Login failed; Invalid user ID or password."

**Vague about the system, clear about the next step.** Research on error text asks for plain language, a named problem, and a remedy; it also says to hide obscure codes ([NN/g, error messages](https://www.nngroup.com/articles/error-message-guidelines/)). Both fit if you follow this split (INFERRED reconciliation):
- Problem: say what the person was doing, never why the system failed. "Could not save your changes." Not "Database write failed."
- Next step: one thing they can do. "Try again." / "Check your connection." / "Ask an admin."
- Detail: for signed-out views, a request id they can quote, nothing else; signed-in admins may see more, never secrets (ADR 0004).
- About the person's own input, be specific (length, allowed characters). About accounts, access or existence, stay generic. This reading of ADR 0004 is INFERRED (the ADR says visitor messages state only that something went wrong and what to do next); confirm with the owner before UI strings rely on it.

**Writing rules**
- **Buttons: verb first, 1 to 3 words, name the result.** (NN/g says verb first and 2 to 4 words; Workday says three or fewer; the exact count is Euno choice.) "Save changes", "End broadcast", "Delete track". Not "OK", "Submit", "Yes". Add a noun when the verb alone is unclear ([NN/g, UI copy](https://www.nngroup.com/articles/ui-copy/); [Workday](https://canvas.workday.com/content/ui-text/buttons-ctas))..
- **Toggles:** pick one pattern and never mix. Either the label stays the same and the pressed state carries the meaning ("Mute" with `aria-pressed`), or the label changes to the next action ("Play" then "Pause") and there is no `aria-pressed` ([W3C APG, button](https://www.w3.org/WAI/ARIA/apg/patterns/button/); NN/g UI copy above). Use the second for play/pause.
- **Errors:** describe what happened and how to fix it; match the field label ("Enter a username"); no blame words ("invalid", "illegal", "you forgot"); no "please", "sorry", "oops"; same text in the field and any summary ([GOV.UK error message](https://design-system.service.gov.uk/components/error-message/); NN/g error messages).
- **Tone:** plain and calm. Match the person's state; no jokes in errors or in the studio ([Mailchimp voice and tone](https://styleguide.mailchimp.com/voice-and-tone/), which says forced humour is worse than none).
- **Case: sentence case everywhere** ("Add track", not "Add Track") (Euno choice; sources disagree, Workday says title case).
- **Use the product's words:** the same word for the same thing on every screen (Station, Track, Show). No internal names (Durable Object, Coordinator, Prepare internals); admin copy follows the same rule.
- **Numbers:** show units ("12 min", "3 listeners"); use tabular figures for anything that changes.
- **Do not time out messages** people may need more time to read; dismiss on an action ([Apple HIG, Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)).

## 5. Accessibility numbers

Targets are WCAG 2.2 Level AA unless noted ([W3C WCAG 2.2 Understanding pages](https://www.w3.org/WAI/WCAG22/Understanding/)).

| Need | Requirement |
|---|---|
| Text contrast | 4.5:1, or 3:1 for large text (18 pt, or 14 pt bold) ([1.4.3](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)) |
| Control and icon contrast | 3:1 against neighbours, for everything needed to identify a control or state ([1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)) |
| Not colour alone | Add a shape, icon or text ([1.4.1, Level A](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html); [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)) |
| Target size | At least 24 by 24 CSS px, or spaced so a 24 px circle does not touch a neighbour ([2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)). 44 by 44 is the stricter AAA level ([2.5.5](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html)) |
| Focus | Visible keyboard focus ([2.4.7](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html)); never fully hidden by sticky bars ([2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html)); no keyboard trap ([2.1.2, Level A](https://www.w3.org/WAI/WCAG22/Understanding/no-keyboard-trap.html)) |
| Drag | Every drag has a single-pointer alternative ([2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)). Applies to playlist reordering and faders |
| Shortcuts | Single-key shortcuts must be switchable off, remappable, or active only on focus ([2.1.4, Level A](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html)) |
| Auto audio | Audio that plays over 3 s needs a pause/stop or independent volume ([1.4.2, Level A](https://www.w3.org/WAI/WCAG22/Understanding/audio-control.html)) |
| Moving or updating content | Pausable if it starts by itself and lasts over 5 s; auto-updating content too ([2.2.2, Level A](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)) |
| Status changes | Announce without moving focus: `role="status"` for state, `role="alert"` for errors, `role="log"` for sequences ([4.1.3](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)) |
| Reflow and zoom | Works at 320 CSS px wide with no two-way scrolling ([1.4.10](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)); text resizes to 200% ([1.4.4](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html)) |
| Errors | The field in error is identified and described in text ([3.3.1, Level A](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html)) |

**Patterns** (W3C ARIA Authoring Practices): prefer native HTML; ARIA roles add no keyboard behaviour, so a wrong role is worse than none ([APG read-me-first](https://www.w3.org/WAI/ARIA/apg/practices/read-me-first/)). Modal: focus moves in on open, Tab wraps inside, Escape closes, focus returns to the trigger, and the dialog is labelled ([APG dialog](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)). Slider (volume, faders): arrows change by one step, Home and End jump to the ends, expose `aria-valuenow`, min, max, and `aria-valuetext` when the number is not friendly ([APG slider](https://www.w3.org/WAI/ARIA/apg/patterns/slider/)).

**Live regions:** MDN's example updates a region that already exists (empty) in the page, so create the region first and then change its content (INFERRED that late-added regions can be missed). Use `polite`; `assertive` only when interrupting is essential. Do not announce rapid updates (meters, tickers, clocks); turn them off for screen readers ([MDN, aria-live](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-live)). Announce a track change once, politely.

**Motion:** honour `prefers-reduced-motion`; scaling and panning large objects can trigger vestibular symptoms ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion)). Replace movement with fades; avoid blur transitions ([Apple HIG, Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)). Meters and visualisers need a still version.

## 6. Mobile-first and layout

- **Touch sizes.** The sources differ, so Euno uses the largest sensible one (Euno choice): primary controls 48 CSS px, other controls at least 44, never below 24, and 8 px or more between neighbours. Sources: Apple's default 44 pt and minimum 28 pt, with about 12 pt padding around bezelled controls ([Apple HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)); Google 48 dp with 8 dp spacing ([Android help](https://support.google.com/accessibility/android/answer/7101858)); web.dev about 48 px, 8 px apart ([web.dev](https://web.dev/articles/accessible-tap-targets)); NN/g at least 1 cm by 1 cm, larger for primary actions and for people on the move ([NN/g](https://www.nngroup.com/articles/touch-target-size/)). Play, go live and end broadcast are primary actions.
- **Mobile-first is a start, not the whole job.** A study of 179 users on six sites found that mobile patterns copied to desktop (hidden menus, icon-only search) hurt desktop navigation; keep content and features the same but design each width on purpose ([NN/g](https://www.nngroup.com/articles/mobile-first-not-mobile-only/); one study, so moderate confidence). The Studio and Admin screens must get a real desktop layout, not a stretched phone layout.
- **Viewport units.** `100vh` equals the large viewport and can hide content behind mobile browser bars. `dvh` fits the visible area but may resize while scrolling; `svh` is the safe small size ([MDN, length units](https://developer.mozilla.org/en-US/docs/Web/CSS/length)). Use `dvh` for shells, and test while scrolling.
- **Safe areas.** Pad fixed bars with `env(safe-area-inset-bottom)` ([MDN, env()](https://developer.mozilla.org/en-US/docs/Web/CSS/env)). Whether `viewport-fit=cover` is needed for it to take effect is UNKNOWN here (not on that page); check on a real notched phone.
- **Scrollbars.** `scrollbar-gutter: stable` stops layout shifts when a scrollbar appears; it does nothing with overlay scrollbars ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/scrollbar-gutter)).
- **Changing numbers** (clock, BPM, listener count): `font-variant-numeric: tabular-nums`, which only works if the chosen font has the feature ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/font-variant-numeric)). Check the font.
- **Type size.** Body text 16 px or larger (INFERRED; [NN/g suggests about 14 to 16 px](https://www.nngroup.com/articles/visual-hierarchy-ux-definition/) for body on the web; admin tables may go to 14 px). Apple's default is 17 pt, minimum 11 pt, and wants text enlargeable by 200% ([Apple HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)).
- **Hover** never carries essential actions (also a repo rule). Offer a button for any swipe or gesture ([Apple HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)).

## 7. Density and patterns by mode

### Listener (public player): calm
- One obvious primary action: play or pause. Station name, current track, and live/offline state next to it. Everything else is quiet.
- **Never autoplay with sound.** Browsers block audible autoplay without a user gesture. When `play()` fails with `NotAllowedError`, show a Play button ([MDN, autoplay](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)). Apple's guidance is the same: no autoplay without controls ([Apple HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)).
- **System controls.** Set Media Session metadata (title, artist, album, artwork in several sizes) and handlers for the actions you support, inside try/catch because unsupported ones throw; feature-detect first ([MDN, Media Session](https://developer.mozilla.org/en-US/docs/Web/API/Media_Session_API)). Do not redefine what a system audio control does ([Apple HIG, Playing audio](https://developer.apple.com/design/human-interface-guidelines/playing-audio.md)).
- **Respect the device.** Pause when headphones are unplugged; let people pick the output; let the system volume govern the result; resume after an interruption only when it is the resumable kind (Apple HIG, Playing audio). Browser support for each of these on the web is UNKNOWN; test on real devices.
- Player controls must be keyboard-operable and announce name, role, state and value ("Volume, slider, 75%") ([Deque, media player controls](https://dequeuniversity.com/tips/media-player-controls)).
- The player lives in a shell that never unmounts (repo rule). Offline and reconnecting states are shown in plain words.
- Public features seen in a comparable tool: embeddable public pages, listener song requests, live DJ shown on the station profile ([AzuraCast docs](https://azuracast.com/docs/)). Euno's own scope is in [features.md](features.md).

### Studio: high-signal, hard to misuse
- **Show state without colour alone:** on air / off air with a word and icon as well as colour, visible on every studio screen (WCAG 1.4.1; Apple HIG). The exact look is for `docs/ux-spec.md`.
- **Going live and ending a broadcast are deliberate.** Ending cannot be undone, so it needs a confirmation that names the result ([NN/g](https://www.nngroup.com/articles/confirmation-dialog/)). Evidence from streaming-tool users is anecdotal but consistent: people ask for a go-live confirmation after accidental starts, while others warn that automation must not be blocked by one ([OBS forum thread](https://obsproject.com/forum/threads/are-you-sure-you-want-to-go-live-start-recording-confirmation-dialog-box.75537/post-320283)). Euno: confirm for human clicks; scheduled or automatic actions follow their own rules (INFERRED).
- **Reveal in layers, as real DJ software does.** Mixxx's default skin hides samplers and microphone/aux sections until you turn them on, and offers deck sizes (full, compact, mini) ([Mixxx manual](https://manual.mixxx.org/2.4/en/chapters/user_interface)). Show the live essentials first; rare tools one step away, two levels at most.
- **Controls:** big, well spaced, no accidental neighbours (a mute next to a delete is a bug). Faders are sliders with arrow-key support and a button alternative to dragging. Do not rely on single-key shortcuts alone: they need a way to turn off or remap (WCAG 2.1.4), and should not override standard shortcuts ([NN/g, UI copy](https://www.nngroup.com/articles/ui-copy/)). Show the shortcut in the control's tooltip.
- **Meters and clocks** update fast: tabular numerals, no announcements, stop animating under reduced motion.
- **Failure must be loud and calm:** if voice is paused or the connection drops, say so in plain words next to the on-air state. The DJ is never cut off by a UI action (product rule).
- No jokes, no celebration animations.

### Admin: scannable and guarded
- Tables for lists people scan, sort and compare; not cards ([NN/g](https://www.nngroup.com/articles/cards-component/)). Stable order across refreshes (repo rule), bounded pages, and clear bulk selection.
- Bulk and destructive actions: name the count and result in the confirmation; offer undo where the data model allows it.
- Higher density is fine on desktop (smaller row height) if targets keep the sizes in section 6 on touch; do not shrink text below 14 px (INFERRED).
- First-run setup is a checklist with one next step highlighted; empty states explain what to do next (section 3).

## 8. Checklist before opening a UI pull request

- [ ] Screen and flow exist in `docs/ux-spec.md`; mode named.
- [ ] Only shared blocks and tokens; no raw colours, sizes, gradients on text or buttons, stacked cards.
- [ ] Each visual choice has a one-line reason; squint test passes.
- [ ] Loading, empty (first run and no match), populated, error all built and screenshotted.
- [ ] Screenshots at 320, 375, 768, 1280 px; no sideways scroll; 3-character and 60-character labels survive.
- [ ] Keyboard-only run works; focus visible and never hidden; dialogs trap and restore focus.
- [ ] Screen reader pass: names, roles, states, status announcements (polite, once).
- [ ] Contrast checked in light and dark and in every state (4.5:1 text, 3:1 controls); meaning never by colour alone.
- [ ] Touch targets 44 px or more (48 for primary); 8 px apart.
- [ ] Reduced-motion version exists; only `transform` and `opacity` animate.
- [ ] Every string follows section 4: sentence case, verb-first buttons, no internals, no account hints, units shown.
- [ ] Destructive actions: undo or an outcome-named confirmation.
- [ ] Anything you were unsure of about outside behaviour is labelled UNKNOWN with what would settle it.

## 9. Known gaps

- Studio patterns (on-air indicator, shortcuts) rest on a few weak sources and judgment; confirm with a real DJ on a real device before locking `docs/ux-spec.md`.
- Apple's and Google's design systems were read only in part (Material's pages need JavaScript and could not be read, so no Material text is quoted).
- Browser behaviour for Media Session, safe areas and audio interruptions on real phones is UNKNOWN until tested.
