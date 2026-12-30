# Design guide

How to design and build Euno's screens so they look deliberate, work for everyone, and read plainly. Read this before any UI task. The short rules it expands are in [AGENTS.md](../AGENTS.md) (UI section) and [ADR 0005](decisions/0005-ui-architecture-ux-process-and-modules.md). Where this guide and those disagree, they win; fix this guide.

**Labels.** Every outside fact has a link. *Euno choice* means our own decision (not a fact about the world). *INFERRED* means judgment without a source. *UNKNOWN* means not checked. A link means the page was read (VERIFIED, in the sense of AGENTS.md) when this guide was written, 2026-12-12. Some pages were served from stored copies that can be weeks old, and web pages change: re-read a source before you rely on a number in a dispute.

**Words used.** *APG*: the W3C ARIA Authoring Practices Guide. *ARIA*: attributes that tell screen readers what a control is (`aria-pressed`, `role="status"`). *Reflow*: the page fitting a narrow screen without sideways scrolling. *dvh / svh*: viewport heights that account for phone browser bars. *Tabular figures*: digits of equal width so a changing number does not jiggle. *Productive friction*: a deliberate step that stops you accepting the default.

## Layout and interaction rules: read first

These come before everything below. Euno's Studio and Admin follow a station admin panel used as the visual reference (the owner, 2026-12-12, 12-21 and 12-22). The research in the other sections is for what the reference does not answer, and for accessibility. It is not a reason to lay a screen out differently.

**Order of work for any Studio or Admin screen**
1. Find the screen of the reference panel that does the same job, and read its code and styles. Do this without being asked. No counterpart: take the closest page shape below.
2. Copy its layout: the columns, what sits where, what is always visible and what opens. Then place every feature `ux-spec.md` asks for. A feature the reference lacks is made in the same style. None is dropped.
3. Leave out only its faults (list in section 11). A different taste, or a general design guideline, is not a fault.
4. The pull request names the counterpart and shows both side by side (screenshots stay out of the repository). The review checks the layout against it.

**Page shapes**

| Shape | Use it for | How it is built |
|---|---|---|
| Live desk | running a show | page bar with the mic, state and actions; one warning line at most; from desktop width one screen: the music beside what to add, the pads in one row along the bottom, a third column only for co-hosts and modules; narrower, one under the other (`live.css`, `Panel`) |
| List with detail | one thing picked from many, read or edited at length | list column, the thing beside it; on a narrow window the thing replaces the list |
| Table | many rows to scan, filter and act on | edge-to-edge table under the page bar; filters in the bar; a strip for selected rows; editing in the column or the side panel |
| Calendar | anything placed in time | the grid fills the screen |
| Overview | "what needs me" | short titled lists, each row a link to the screen that handles it; as many columns as fit |
| Settings | values to change | sub-menu column grouped under headings, one column of flat sections, each under its ruled title, a floating save bar; a set of like things (modules, storages, usage limits) is a grid of cards |

**Hierarchy and styling (the owner, 2026-12-27, replacing 12-26).** The reference panel's look already shows what is a title, what is a control and what belongs together. Follow it and add nothing louder:
- menu group headings are small quiet words, with no capitals, bold or line, so they do not read as entries;
- settings sections are not boxes: a title, one short line under it, a thin line, then the fields;
- input boxes have a soft outline that turns to the accent when typed in;
- a switch row has its switch on the left and the words beside it;
- rarely changed detail folds under an arrow row (`Fold`);
- a choice among a few ready-made things is a row of cards with a tick (`ChoiceCard`), not radio buttons or a drop-down;
- one thing is shown one way everywhere.

**Look where the person is looking (the owner, 2026-12-27).** Check each screen as someone using it for the first time:
- what a click opens, and what it says back, appears next to what was clicked or read, not at the far side of the window;
- a page's actions follow its title and filters. Only an action that must not be hit by mistake (ending a broadcast) stands apart (`TopBar` `apart`);
- content starts at the left, under the title. Nothing is centred in a wide window away from where reading starts;
- say a thing once: no two empty messages, headings or buttons for the same thing on one screen;
- use the width: put like things side by side as cards, and do not stretch one of them across the whole window. A phone and a small laptop must not get worse for it;
- a box that asks for a password or key says whose it is ("Your Euno password");
- a control looks like a control: choosing a file or folder is a button, never the browser's plain text picker.

**Layout rules for every screen (the owner, 2026-12-27).** These win over the reference panel where the two differ.
- **A settings page is one column** (`section-stack`), read from the top, its words and fields no wider than is easy to read. Never sections side by side. Grids of like things (`card-columns`: modules, voice services, storages, limits, advanced groups) and tables use the whole width. Settings sections were side by side for a short while and that was undone (2026-12-30).
- **A section is its title, a line under it, and everything below.** No other line cuts a section, so "Change each setting" reads as part of the one above it.
- **A page's buttons stand in the page, by what they act on,** not in a bar across the menu and the page. A table's bar, directly over the table, is that table's.
- **Nothing to fill in or read after a list that can grow.** Settings, add buttons and reset buttons come before the list.
- **A switch or tick is on the left, its words beside it.** This goes for tick marks on choice cards too.
- **A sensitive change asks for the password in a popup** (`PasswordDialog`) when the person asks for the change. No password box stands on a page. One popup at a time, even when one Save holds several sensitive changes. Changing the password itself keeps its two fields.
- **An open guide never narrows the fields.** Its note stands beside them where there is room for both at full width, and under them where there is not. It goes by the room the block has, never the window width.
- **Your settings** open beside the button, in two columns when there is room, one on a phone.

**Before review:** open every screen in every state (empty, long lists, popups, guide open) at 2518 by 1281, at a laptop size and at phone width, look at each screenshot, and compare it with the reference panel. The reviewer does the same from screenshots, as a first-time user.

**What every screen does**
- **Work stays on one screen.** What a person uses again and again is visible, not behind a button. Adding songs during a show is a column, not a dialog. Dialogs ask yes or no; the side panel creates.
- **The page bar holds the state and the screen's actions.** No second bar saying the same thing.
- **Columns scroll, the page does not,** on a live or editing screen from tablet width. On a phone they stack, the page scrolls, and a bar that says something is live stays at the top.
- **Rows act in place:** picture, text, a line under it, icon buttons at the end, each with a name that says what it acts on.
- **A change shows at once.** A confirmation only for what cannot be taken back.

**Public pages** are the station's own site and do not use these page shapes: see [section 12](#12-the-public-site). Public controls keep the 44 px size.

**Character.** A screen with only words and hairlines is unfinished. Use what the reference uses:
- cover art wherever a song or show appears, with a note tile when there is none;
- a round picture or initial for people, ringed while they talk;
- live signals where something is live: level bars, the ON AIR pill and its clock, progress under a playing pad;
- one boxed item for what is on air or who is on, so the eye lands there;
- counts beside tabs and headings;
- the station's own name, logo and accent.

The owner may also ask for something the reference does not have. Freedom is in the content and these details; the structure stays.
- **Help is beside the field it explains.** One button (`Guided`) opens a page's guide, and each part of it (`Explained`, `app/entities/guides`) stands beside the fields it is about on a wide window and right after them on a narrow one, so it is read while filling in. Every guide works this way. Its words live in [setup.md](setup.md), not in the screen.

## 1. How to run a UI task

1. For Studio and Admin, start with the rules above. Then find the screen in `docs/ux-spec.md` (flow, placement, the four states). No entry: write it first (ADR 0005, decision 1).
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
- **Every visual choice has a reason you can write in one line** (hierarchy, station identity, a state, a constraint, or "the reference does it"). Art, pictures and live signals are reasons of their own (the rules at the top).
- **Fonts, colours, radii, shadows come from the token files, chosen on purpose.** Not a framework default and not an unreviewed generator pick. The default accent colour is chosen in section 11 (green) and must not become an indigo or purple gradient by habit. Fonts: bundled fonts are allowed if the licence permits and the choice is recorded in section 11 (extra downloads cost load time; size UNKNOWN until measured).
- **Do not follow the cookbook's advice to layer gradients and effects for "atmosphere".** It conflicts with the One-Surface Rule in AGENTS.md; the repo rule wins. Use only its useful part: name the defaults to avoid.
- **No gradients on text or buttons, and no cards inside cards.** One box for the thing on air or the person on air is wanted. (Stricter than AGENTS.md, which bans only "gratuitous" gradients: Euno choice, so gradients stay out until `docs/ux-spec.md` records a reason.) Use a card only for items that differ and are browsed, not for lists people scan or compare ([NN/g on cards](https://www.nngroup.com/articles/cards-component/)).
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
- About the person's own input, be specific (length, allowed characters). About accounts, access or existence, stay generic. Decided by the owner 2026-12-12; recorded in ADR 0004, decision 6.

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

- **Touch sizes.** The sources differ, so Euno uses the largest sensible one (Euno choice): primary controls 48 CSS px, other controls at least 44, never below 24, and 8 px or more between neighbours. Sources: Apple's default 44 pt and minimum 28 pt ([Apple HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)); Google 48 dp with 8 dp spacing ([Android help](https://support.google.com/accessibility/android/answer/7101858)); web.dev about 48 px ([web.dev](https://web.dev/articles/accessible-tap-targets)); NN/g at least 1 cm by 1 cm ([NN/g](https://www.nngroup.com/articles/touch-target-size/)). Play, go live and end broadcast are primary actions.
- **Compact with a mouse** (a technical choice, following the reference admin panel's sizes; Studio added 2026-12-22): in the Admin and Studio shells with a mouse or trackpad (`pointer: fine`), controls are 36 px (32 for menu entries and filter tabs), the main action 40 px. Text is the same size in every shell, Public included (body and tables 14 px, labels 13 px, help text 12 px; the owner, 2026-12-26: text must not differ between the panel and the public pages for no reason). Public controls and every touch screen keep the larger sizes above.
- **Mobile-first is a start, not the whole job.** A study of 179 users on six sites found that mobile patterns copied to desktop (hidden menus, icon-only search) hurt desktop navigation; keep content and features the same but design each width on purpose ([NN/g](https://www.nngroup.com/articles/mobile-first-not-mobile-only/); one study, so moderate confidence). The Studio and Admin screens must get a real desktop layout, not a stretched phone layout.
- **Viewport units.** `100vh` equals the large viewport and can hide content behind mobile browser bars. `dvh` fits the visible area but may resize while scrolling; `svh` is the safe small size ([MDN, length units](https://developer.mozilla.org/en-US/docs/Web/CSS/length)). Use `dvh` for shells, and test while scrolling.
- **Safe areas.** Pad fixed bars with `env(safe-area-inset-bottom)` ([MDN, env()](https://developer.mozilla.org/en-US/docs/Web/CSS/env)). Whether `viewport-fit=cover` is needed for it to take effect is UNKNOWN here (not on that page); check on a real notched phone.
- **Scrollbars.** No `scrollbar-gutter` is reserved: it left an empty strip at the right edge (the owner, 2026-12-26). A page that grows long may shift by the width of a classic scrollbar.
- **Changing numbers** (clock, BPM, listener count): `font-variant-numeric: tabular-nums`, which only works if the chosen font has the feature ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/font-variant-numeric)). Check the font.
- **Type size.** Body text 16 px (INFERRED; [NN/g suggests about 14 to 16 px](https://www.nngroup.com/articles/visual-hierarchy-ux-definition/) for body on the web), 14 px for help text. Compact Admin and Studio (above) are smaller. Text must stay enlargeable by 200% ([Apple HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)).
- **Hover** never carries essential actions (also a repo rule). Offer a button for any swipe or gesture ([Apple HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)).

## 7. Density and patterns by mode

### Listener (public player): calm
- One obvious primary action: play or pause. Station name, current track, and live/offline state next to it. Everything else is quiet.
- **Never autoplay with sound.** Browsers block audible autoplay without a user gesture. When `play()` fails with `NotAllowedError`, show a Play button ([MDN, autoplay](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)). Apple's guidance is the same: no autoplay without controls ([Apple HIG](https://developer.apple.com/design/human-interface-guidelines/accessibility.md)).
- **System controls.** Set Media Session metadata (title, artist, album, artwork in several sizes) and handlers for the actions you support, inside try/catch because unsupported ones throw; feature-detect first ([MDN, Media Session](https://developer.mozilla.org/en-US/docs/Web/API/Media_Session_API)). Do not redefine what a system audio control does ([Apple HIG, Playing audio](https://developer.apple.com/design/human-interface-guidelines/playing-audio.md)).
- **Respect the device.** Pause when headphones are unplugged; let people pick the output; let the system volume govern the result; resume after an interruption only when it is the resumable kind (Apple HIG, Playing audio). Browser support for each of these on the web is UNKNOWN; test on real devices. Euno pauses when the output in use disappears and offers an output picker, both only where the browser names the outputs (after a microphone permission); without a chosen output, the pause also needs the browser to say which one the system uses. Elsewhere the browser decides, and whether it pauses by itself is UNKNOWN.
- Player controls must be keyboard-operable and announce name, role, state and value ("Volume, slider, 75%") ([Deque, media player controls](https://dequeuniversity.com/tips/media-player-controls)).
- The player lives in a shell that never unmounts (repo rule). Offline and reconnecting states are shown in plain words.
- Public features seen in a comparable tool: embeddable public pages, listener song requests, live DJ shown on the station profile ([AzuraCast docs](https://azuracast.com/docs/)). Euno's own scope is in [features.md](features.md).

### Studio: high-signal, hard to misuse
- **Show state without colour alone:** on air / off air with a word and icon as well as colour, visible on every studio screen (WCAG 1.4.1; Apple HIG). The exact look is for `docs/ux-spec.md`.
- **Going live and ending a broadcast are deliberate.** Ending cannot be undone, so it needs a confirmation that names the result ([NN/g](https://www.nngroup.com/articles/confirmation-dialog/)). Evidence from streaming-tool users is anecdotal but consistent: people ask for a go-live confirmation after accidental starts, while others warn that automation must not be blocked by one ([OBS forum thread](https://obsproject.com/forum/threads/are-you-sure-you-want-to-go-live-start-recording-confirmation-dialog-box.75537/post-320283)). Euno: confirm for human clicks; scheduled or automatic actions follow their own rules (INFERRED).
- **Which studio features matter:** radio DJs and club DJs need different things; the ranked list with sources is in section 10.1. Short version: mic with ducking, a queue they can steer, jingle pads, a clear on-air state; not beatmatching, loops or effects.
- **Reveal in layers for rare tools only; the live essentials and adding music are all on the desk, as in the reference.** Mixxx's default skin hides samplers and microphone/aux sections until you turn them on, and offers deck sizes (full, compact, mini) ([Mixxx manual](https://manual.mixxx.org/2.4/en/chapters/user_interface)). Show the live essentials first; rare tools one step away, two levels at most.
- **Controls:** compact with a mouse, 44 px on touch, no accidental neighbours. What ends a show asks first and stands apart. Faders are sliders with arrow-key support and a button alternative to dragging. Do not rely on single-key shortcuts alone: they need a way to turn off or remap (WCAG 2.1.4), and should not override standard shortcuts ([NN/g, UI copy](https://www.nngroup.com/articles/ui-copy/)). Show the shortcut in the control's tooltip.
- **Meters and clocks** update fast: tabular numerals, no announcements, stop animating under reduced motion (built: the microphone meters redraw once a second then; clocks count in whole seconds and have no animation).
- **Failure must be loud and calm:** if voice is paused or the connection drops, say so in plain words next to the on-air state. The DJ is never cut off by a UI action (product rule).
- No jokes, no celebration animations.

### Admin: scannable and guarded
- Tables for lists people scan, sort and compare; not cards ([NN/g](https://www.nngroup.com/articles/cards-component/)). Stable order across refreshes (repo rule), bounded pages, and clear bulk selection.
- Bulk and destructive actions: name the count and result in the confirmation; offer undo where the data model allows it.
- Higher density is fine on desktop (smaller row height) if targets keep the sizes in section 6; do not shrink text below 12 px.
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
- [ ] Control sizes as in section 6 (touch 44 px, 48 main; compact Admin and Studio with a mouse 36 px, 40 main); 8 px apart.
- [ ] Reduced-motion version exists; only `transform` and `opacity` animate.
- [ ] Every string follows section 4: sentence case, verb-first buttons, no internals, no account hints, units shown.
- [ ] Destructive actions: undo or an outcome-named confirmation.
- [ ] Anything you were unsure of about outside behaviour is labelled UNKNOWN with what would settle it.

## 9. Known gaps

- Studio patterns (on-air indicator, shortcuts) rest on a few weak sources and judgment. They are built, but not yet checked with a real DJ on a real device (roadmap).
- Section 10 compares documentation and feature pages, not what people do day to day. No usage survey of radio DJs was found (searched 2026-12-12). Whether a tool's menu names are exactly as shown on a running install is UNKNOWN for AzuraCast (names come from its API tags, its permission list and a third-party guide, not a screenshot).
- Apple's and Google's design systems were read only in part (Material's pages need JavaScript and could not be read, so no Material text is quoted).
- Browser behaviour for Media Session, safe areas and audio interruptions on real phones is UNKNOWN until tested.

## 10. What comparable tools teach us

Euno is not a copy of any of these tools. They are used to learn which features matter most, which can be skipped, and which names people already know, so someone moving over is not lost. Read 2026-12-12; some pages came from stored copies. Rankings are INFERRED (our judgment on the cited facts), not measured.

### 10.1 Studio: radio DJ versus club DJ

A vendor blog describes the split: radio needs show timing, transitions, mic handling, metadata and automation or playout tools; performance DJ software offers decks, jogwheels, hot cues, loops and controllers ([DJ.Studio, a vendor blog that sells a timeline tool](https://dj.studio/blog/choose-dj-software-live-radio-streaming)). Radio tools match that: Rivendell calls itself "a complete radio broadcast automation solution" with "extensive support for live assist" ([Rivendell](https://www.rivendellaudio.org/)); StationPlaylist lists cart slots, live assist, an Automate button, a mic button and single-key hotkeys ([StationPlaylist Studio](https://www.stationplaylist.com/studio.html)); PlayIt Live has "Live-Assist" (automatic, tracks play on) and "Decks" (hands-on, no automatic next track) modes ([PlayIt FAQ](https://www.playitsoftware.com/FAQs/q/difference-decks-mode-live-assist-mode)). Club-first tools lead with decks, sync, stems, effects and hardware ([Serato](https://serato.com/dj/pro), [rekordbox](https://www.rekordbox.com/en/)). No usage survey was found, so "uses" below means "the tool puts it up front".

| Feature | Priority (INFERRED) | Why, with source |
|---|---|---|
| Mic on/off with automatic ducking of the music | Must-have | Mixxx gates the mic with a Talk button and ducks music in Auto or Manual mode ([Mixxx manual](https://manual.mixxx.org/2.5/en/chapters/microphones)); StationPlaylist has a mic button for people without a mixer ([SPL](https://www.stationplaylist.com/studio.html)). Already in Simple Mode. |
| Live voice takes over from Auto-DJ and music returns when the DJ leaves | Must-have | Liquidsoap's `fallback` does exactly this ([Liquidsoap harbor](https://www.liquidsoap.info/doc-dev/harbor.html)); AzuraCast promises a "seamless transition between live DJs and the AutoDJ" ([AzuraCast](https://www.azuracast.com/docs/user-guide/streamers-and-djs/)). |
| See and steer the queue: play next, skip, pause | Must-have | Live assist lets you play tracks one at a time or tick them to play in a row ([SPL](https://www.stationplaylist.com/studio.html)); skipping is its own permission in AzuraCast ([roles](https://www.azuracast.com/docs/administration/roles-and-permissions/)). |
| Jingle and sound pads (cart wall) | Must-have | StationPlaylist has up to 48 cart slots on keys ([SPL](https://www.stationplaylist.com/studio.html)); RadioDJ has an integrated cartwall ([RadioDJ features](https://www.radiodj.ro/radiodj-features)); Rivendell has RDCartSlots ([Rivendell](https://www.rivendellaudio.org/)). |
| Clear on-air state, now playing, time left | Must-have | RadioDJ lists intro countdown and time calculations "for easier back-timing in live operation" ([RadioDJ features](https://www.radiodj.ro/radiodj-features)); LibreTime's dashboard shows an On Air light ([dashboard](https://libretime.org/docs/user-manual/dashboard/)). |
| Dead-air protection: return to music after silence | Should-have; decided 2026-12-12, built with the studio (features.md section 4) | Liquidsoap's `blank.strip` drops a live source after 10 s of silence so the music returns ([cookbook](https://www.liquidsoap.info/doc-dev/cookbook.html)); BUTT starts or stops on signal, default -50 dB ([BUTT manual](https://danielnoethen.de/butt/manual.html)). |
| Automatic reconnect for the DJ's feed | Should-have | BUTT retries "until you press the stop button" ([BUTT manual](https://danielnoethen.de/butt/manual.html)). Euno already has a disconnect grace window. |
| Pre-listen a track before it goes out | Should-have | RadioDJ has a monitor option in search ([RadioDJ features](https://www.radiodj.ro/radiodj-features)); Mixxx has a headphone cue ([Mixxx manual](https://manual.mixxx.org/2.4/en/chapters/user_interface)). |
| Cue points (start, intro, outro, end) and per-track fades | Should-have, set in Admin not in the studio | RadioDJ stores them per track ([RadioDJ features](https://www.radiodj.ro/radiodj-features)); Mixxx uses intro and outro cues to line up mixes ([Mixxx manual](https://manual.mixxx.org/2.4/en/chapters/djing_with_mixxx)). Euno gets them from `Prepare`. |
| Recording of the show | Should-have | AzuraCast ([streamers](https://www.azuracast.com/docs/user-guide/streamers-and-djs/)), Mixxx ([manual](https://manual.mixxx.org/2.4/en/chapters/djing_with_mixxx)) and BUTT ([manual](https://danielnoethen.de/butt/manual.html)) all record. Euno's separated replay is in features.md. |
| Configurable single-key hotkeys | Should-have | StationPlaylist: "configurable single key shortcuts" ([SPL](https://www.stationplaylist.com/studio.html)). Needs the WCAG 2.1.4 rule in section 5. |
| Full mixer: two decks, crossfader, EQ, headphone cue | Keep, but built after Simple Mode and the pads, and cut first if Phase 4 runs long (decided 2026-12-12) | Radio tools centre on live assist; Mixxx's own Auto DJ is "not intended to be a replacement for a human DJ" but "good enough to give a human DJ a break" ([Mixxx manual](https://manual.mixxx.org/2.4/en/chapters/djing_with_mixxx)). |
| Voice tracking (pre-recorded links between songs) | Out of V1 (decided 2026-12-12; features.md section 7) | RadioDJ, Rivendell and StationPlaylist Studio Pro offer it ([RadioDJ](https://www.radiodj.ro/radiodj-features), [Rivendell](https://www.rivendellaudio.org/), [SPL](https://www.stationplaylist.com/studio.html)). |
| Beat sync, key lock, loops, effects, stems, vinyl control, controllers | Skip (hot cues were added with the desk redesign, below) | Club-performance features ([Serato](https://serato.com/dj/pro), [rekordbox](https://www.rekordbox.com/en/), [Mixxx](https://manual.mixxx.org/2.4/en/chapters/djing_with_mixxx)). Euno's Automix tempo matching is separate and already decided. |
| Scenes, video, multiview | Skip | OBS is built around video scenes ([OBS](https://obsproject.com/)); Euno is audio only. |

**Studio design consequences** (INFERRED): the first screen is live assist (mic, queue, pads, on-air state), as in the tools above; anything resembling a club mixer sits one step behind it. Mixxx hides its microphone section by default and lets you hide the sampler, which supports layering ([Mixxx manual](https://manual.mixxx.org/2.4/en/chapters/user_interface)). Use the radio word "live assist" in help text, since it is what StationPlaylist, PlayIt Live and Rivendell call it; keep Euno's own labels Simple Mode and DJ Desk Mode unless the user decides otherwise.

#### The DJ desk, after Mixxx

What Mixxx 2.4's default look shows, from its manual's [user interface chapter](https://manual.mixxx.org/2.4/en/chapters/user_interface) and screenshots (read 2026-12-26): dark throughout; the two decks' waveforms scrolling across the top, playing point in the middle; a deck each side with title, times and BPM, an overview of the whole track, a spinning record widget, hot cue buttons, Cue and Play; a mixer between them with EQ knobs, upright faders, level meters, headphone buttons and the crossfader; the library as a table underneath.

Euno's desk takes that layout, drawn with its own code and art (Mixxx is GPL: none of its code, skins or images are used). It differs where Euno works differently (our choices):

- Listeners' players copy what the decks do a few seconds later, so only things they can copy are offered. There is no pitch or sync, loop, effect or scratch sound.
- Turning a record finds a place and moves there on letting go, so listeners hear one jump.
- Hot cues are four per track, kept in the DJ's browser until the show ends.
- The Library will not load over a deck that is playing.
- Jingle pads are one row under the decks, as Mixxx's samplers are.
- **The desk does not use the site's styling** (owner, 2026-12-27: Euno's styling forced onto it does not look good). It is the one exception to the shared look: `app/styles/desk.tokens.css` replaces the colours, corners, faces and sizes under the desk (charcoal panels, small square buttons, plain system faces, orange for what plays), so a station's theme and accent do not reach it. The Simple view and every other page keep the site's look. Add to the desk's tokens rather than restyle one control.
- Each record stands beside its deck's buttons, and the whole desk is one screen from desktop width.
- The waveform is read in the DJ's browser from the file (listeners never do this); `screenTiming.deskWaveformMaxMs` sets the longest track read, 0 for none.

### 10.2 Admin and public: familiar names and layout

Facts about the other tools:
- **AzuraCast** has a station area and a separate system administration area. Station permissions name its sections: station profile, broadcasting, streamers, mount points, remote relays, media, automation, web hooks, podcasts, reports, logs; global ones: settings, API keys, stations, custom fields, backups, storage locations ([AzuraCast API enums](https://github.com/AzuraCast/AzuraCast/blob/f9539ff5/frontend/entities/ApiInterfaces.ts)). A third-party guide names the sidebar groups Profile, Broadcasting, Media, Playlists, Podcasts, Reports and Logs ([Fossery](https://www.fossery.com/app/azuracast/)). Exact menu labels on a running install: UNKNOWN.
- **LibreTime** has Calendar, Dashboard, Playlists and smart blocks, Playout History (tabs Log Sheet, File Summary, Show Summary), Listener Stats, Podcasts, Webstreams, Settings (General, Streams, Track Types) and Users ([user manual index](https://libretime.org/docs/user-manual/), [playout history](https://libretime.org/docs/user-manual/playout-history/), [settings](https://libretime.org/docs/user-manual/settings/)). Roles: Guest, DJ, Program Manager, Administrator ([users](https://libretime.org/docs/user-manual/users/)).
- **Mixxx** library sidebar: Search, Tracks, Auto DJ, Playlists, Crates, Computer, Recordings, History, Analyze ([Mixxx library](https://manual.mixxx.org/2.4/en/chapters/library)).
- **RadioDJ** organises tracks by Category, Subcategory and Genre, plus Rotations and Events, with track types such as Music, Jingle, Sweeper, Voiceover ([track types](https://www.radiodj.ro/tutorials/track-types-in-radiodj.html), [forum guide](https://www.radiodj.ro/community/index.php/topic,11583.0.html)).
- **Public side:** AzuraCast offers embeddable public pages, a "Request Song" button with a searchable list, and an on-demand page ([features](https://www.azuracast.com/docs/), [song requests](https://www.azuracast.com/docs/user-guide/song-requests/)).

| Keep (familiar) | Source of the habit | Euno |
|---|---|---|
| "Playlists", with rotation names "General Rotation" and "Once per x songs" | AzuraCast ([playlists](https://www.azuracast.com/docs/user-guide/playlists/)), RadioDJ, LibreTime | Already used in features.md. |
| "Library" for the track collection, "Tracks" for the list inside it | Mixxx, LibreTime say library; AzuraCast says "Media" | Keep Library (INFERRED: two of three). |
| "Schedule" as a weekly calendar with day, week and month views | LibreTime calendar ([calendar](https://libretime.org/docs/user-manual/calendar/)); AzuraCast weekly schedule view ([scheduling](https://www.azuracast.com/docs/user-guide/playlists/scheduling/)) | Keep. Show a warning when a show is over- or under-filled, as LibreTime does ([dashboard](https://libretime.org/docs/user-manual/dashboard/)). |
| "History" for what was played, with an export | LibreTime Playout History, Mixxx History | Keep "History". |
| "DJs" for the people who go live; "Users" and "Roles" for accounts | AzuraCast Streamers/DJs, Users, Roles; LibreTime DJ role | Keep "DJs" and "Users". |
| "Listeners" for audience numbers over time | LibreTime Listener Stats; AzuraCast Reports | The listener figures module. |
| "Settings" last, and a first-run checklist | AzuraCast and LibreTime both end on settings | Keep. |
| "Jingle", "Request song", "On air" | AzuraCast, RadioDJ, LibreTime | Keep. |

| Where Euno differs on purpose | Why |
|---|---|
| No email: no email sign-in or reset; an admin issues a one-time reset code | ADR 0004. AzuraCast's reset runs a command on the server, which Euno's setup avoids ([AzuraCast users](https://www.azuracast.com/docs/administration/users/)). |
| Four fixed roles (admin, Music manager, DJ, listener), not a custom permission list | features.md and ADR 0004. AzuraCast builds roles from many permissions; LibreTime has four fixed roles. |
| One station in V1, so one admin area, not station area plus system area | features.md. The split can return with the multi-station switcher. |
| No server, mount point or relay screens | Euno has no encoder server for the admin to run (INFERRED from ADR 0002 and 0003; check there). |
| Vague error text | ADR 0004, decision 6. |

**Layout** (INFERRED from the union above): one left sidebar on desktop and a drawer on phones, ordered by how often a station uses it: Overview, Library, Playlists, Schedule, DJs and Users, History, Settings. The final order and labels are in `docs/ux-spec.md`.

### 10.3 Decisions on the four questions (owner, 2026-12-12: accepted all four recommendations)
1. **Dead-air protection.** Return to music after a set time of silence from the live DJ. Common in radio tools (table above). **Decided:** an admin setting (time and level, can be off, nothing hardcoded), built with the studio in Phase 4.
2. **DJ Desk Mode (crossfader, EQ, headphone cue).** Radio tools centre on live assist; the mixer is club-style. **Decided:** keep it, build it after Simple Mode and the pads, cut it first if Phase 4 runs long.
3. **Voice tracking** (pre-recorded links between songs). Standard in RadioDJ and Rivendell. **Decided:** out of V1 (features.md section 7), not Phase 4.
4. **A fourth role like LibreTime's Program Manager** (manages schedule and other people's tracks, no system settings). **Decided:** keep three roles until someone asks. Asked for and added on 2026-12-27 as **Music manager** (studio, Library, playlists and schedule).

## 11. Tokens and shared blocks (built in Phase 3)

What exists in `app/` and why. The files are the source of truth; this section explains the choices (all Euno choice unless a link is given). Dated measurements are from when the blocks were first built.

**Files.** `app/styles/tokens.css` (the closed token set), `app/styles/station.tokens.css` (the two numbers an owner edits), `app/styles/index.css` (Tailwind entry, focus ring, reduced motion, motion blocks), `app/shared/ui/` (the blocks). Tests: `tests/app/tokens.test.ts`.

**Closed set.** Tokens.css empties Tailwind's defaults (palette, blur, drop shadows, easings, breakpoints, containers) and defines only: colours (canvas, side menu, surface, surface-muted, fg, fg-muted, line, edge, line-strong, focus, control and its hover, ink and its text, accent with hover, text and tint, four signals each with text and tint), six type tiers (caption, label, body, title, heading, display), two typefaces (DM Sans text, Bricolage Grotesque headings), three radii, two shadows, control sizes (24, 44 and 48 px, smaller in compact Admin), the page bar height, the widths of the dialog (420 px), side panel (520 px) and detail column (340 px), a 28 rem minimum table width (`spacing-table`), three breakpoints (tablet 768 px; wide 1024 px, from which a list and the picked item stand side by side; desktop 1280 px) and one easing. Spacing stays on Tailwind's 4 px grid. The lint rules (`euno/no-forbidden-classname`, stylelint) ban palette colour classes, arbitrary values and raw colours, so a screen can only use these names.

**Colours.** Written in oklch with `light-dark()`, so each token has a light and a dark value in one line and the page follows the system setting; `data-theme="light"` or `"dark"` on `<html>` forces one. `light-dark()` needs Chrome 123, Safari 17.5 or Firefox 120 ([MDN compatibility data](https://github.com/mdn/browser-compat-data/blob/main/css/types/color.json), VERIFIED 2026-12-23), newer than the oldest browsers Tailwind 4 supports (Chrome 111, Safari 16.4, Firefox 128; [Tailwind](https://tailwindcss.com/docs/compatibility), VERIFIED 2026-12-23). The production build therefore rewrites it into plain custom properties (`build.cssTarget` in `vite.config.ts`, Lightning CSS), so those browsers get the same colours; CI fails if the built CSS still contains it. Not tried on a real old browser. The dev server serves it as written.

**Accent: leaf green, oklch hue 135, chroma 0.165 (about `#7bc14e`; picked by the owner on 2026-12-21).** An earlier mint-leaning green (hue 150) was rejected as clashing with the warm greys. It is a fill for the one main action per screen (Add tracks, Play) and the bar on the current menu entry, never text; checked switches, progress bars and the current tab use the ink colour so they keep 3:1 against the page. Because the accent is green, the "synced" signal is blue, so the two never mean the same thing. These values are the built-in theme; a station's Appearance settings replace them (ux-spec section 2). Studio and Admin are one menu with one look (2026-12-26).

**The look: a station admin panel used as the visual reference (the owner, 2026-12-12 and 2026-12-21).** Its layouts and components are followed, not only its colours; where Euno needs something the reference lacks, it is made in the same style. The patterns:
- Side menu 220 px with named groups; a bar on the current entry. A page with sub-pages (Settings) shows them in a second column inside the page.
- A page bar (56 px when compact, 72 px otherwise): title, filters and search, then the one main button. Below desktop width (1280 px) the filters take a second row.
- Lists are edge-to-edge tables with fixed columns, a header that stays under the page bar, 44 px rows that open on click, and no sideways scroll (less important columns hide, and their content moves under the first column).
- Selecting rows shows a strip with the actions for them. Editing a track happens in a column beside the list (in place of the list on a narrow window). Creating and managing happens in a panel from the right edge with head, scrolling body and foot. Only confirmations are centred dialogs.
- Settings are flat sections split by one thin line (2026-12-27).

Its weak points are not copied: faint text under 4.5:1 contrast, 14 px inputs on touch screens, icon buttons with no name, clickable rows with no keyboard way in, yellow as the selection or meter colour, raw hex colours. The accent fill on the primary button is about 2:1 against the page (VERIFIED by calculation), so, like the button outline `edge`, it relies on the button label to identify it and is not an outline-contrast pass; the test does not claim it is. Since 2026-12-27 input boxes use the same soft `edge` outline as the reference (the owner's choice), so their outline is also under 3:1 and the label above identifies the box.

**Font.** DM Sans for text and Bricolage Grotesque for headings, both sans (the reference admin panel's pairing). DM Sans digits do NOT keep equal width with `tabular-nums` (measured in Chromium: "1111" is about half as wide as "0000"), so clocks, meters and number columns (anything marked `tabular-nums`) are set in Bricolage Grotesque, whose digits do keep equal width (measured the same way). Bundled through the `@fontsource-variable` package (Latin subsets load on demand). Licence: SIL Open Font License 1.1 (VERIFIED: package `license` field and the LICENSE file, 2026-12-12). The OFL requires its text to travel with the font: both licences are in `public/third-party-notices.txt`, which ships with the build. Built size (VERIFIED, `vite build`, 2026-12-12): DM Sans Latin 37 KB, Bricolage Grotesque Latin 41 KB, each loaded only when the page uses characters in that range.

**Contrast is computed, not eyeballed.** `tests/app/tokens.test.ts` applies the WCAG formula to the pairs listed in it, which cover each text, fill and outline pair the blocks use today (text 4.5:1, control outlines and focus 3:1) in both themes, and again for 36 accent hues at the highest allowed chroma (0.17). VERIFIED by that test on 2026-12-12 (all pass). The test checks the token values, not how a browser renders them; a real-screen check happens with the showcase. Not covered: the hover fade of the danger button, the browser default colour of placeholder text (the blocks never rely on a placeholder), and colours outside the sRGB range (the test clips them, as a standard display does). A station's own theme is checked separately: the Appearance screen and the server refuse text under 4.5:1 (`tests/core/theme.test.ts` checks the ready-made themes).

**Signals use colour plus icon plus word.** `StatusBadge` requires the word. `ErrorState` and an error `Notice` use `role="alert"`; other notices use `role="status"`.

**One block for one job** (2026-12-26). Use the shared one instead of writing another: `EmptyState` for every empty list and `ErrorState` for every "Could not load" (`compact` inside a section, pane or dialog), `LoadingRows` while a list or form loads (a placeholder shaped like the content, as on Home and Overview, may be drawn by hand), `ShowMore` under a longer list, `LeaveDialog` before unsaved typing is left, `ResultNotice` for a save result (a message of a form's own says "Saved." too). A question asked in place, inside a dialog or editor, is `LeaveQuestion`.

**Shared blocks and what they sit on.** Headless pieces are from Base UI (`@base-ui/react` 1.9, MIT, read from the package's own bundled docs): Button, Dialog, Alert Dialog, Field, Checkbox, Switch, Tabs, Tooltip, Slider, Progress. Own markup on tokens: Heading, Surface, Table, Notice, StatusBadge, EmptyState, ErrorState, Skeleton, Spinner, VisuallyHidden, icons. Choice reason: Base UI is headless (no styles to fight the token rules), covers focus trapping, Escape, focus return and arrow keys, and is maintained (INFERRED; no usage data checked). Alternatives not chosen: Radix primitives and React Aria Components (not compared in depth; UNKNOWN whether either would have been better for Euno).

**Not built.** Toast (Base UI's stacked toast example uses many arbitrary values that our lint bans; `Notice` covers inline status until a screen needs a toast).

**Checked by hand on 2026-12-12 (Chromium only, 375 px, a throwaway page, not stored).** Light and dark render, no sideways overflow, a 60-character unbroken table cell wraps, the confirm dialog puts focus on the safe choice and returns focus to its trigger on Escape. The stored versions of these checks are the showcase and geometry specs.

**Page frames, registry and showcase.** Files: `app/navigation/registry.ts` (menus, caps, routes, slots), `app/navigation/location.ts` (the address as a tiny store; no router library: the address is the only place the current screen is kept), `app/shells/` (frames), `app/widgets/showcase/` (showcase). Technical choices (Euno choice, none sourced):
- **One frame component serves Public, Studio and Admin.** It has a side menu from tablet width (220 px, `w-55`), a header with a Drawer menu on a phone, the page, and empty slots. Because it is one component, moving between shells does not recreate the slots, which is what lets a live broadcast survive it. The slots (`data-slot`) are `player.bar` (Public only; the player bar), `studio.session` (above every shell; the On air bar), `shell.account` (Studio and Admin menus; the account menu) and `embed.player` (the embed's Play). `modules/types.ts` slot ids must each be placed in `MODULE_SLOT_HOSTS` (typecheck fails otherwise).
- **Closed registry caps:** top level 5 (Public), 5 (Studio), 8 (Admin); 12 second-level entries; two levels at most. Menus follow ux-spec sections 5 and 7. A test fails on a duplicate or orphan route.
- **Phone navigation (decided here, was UNKNOWN):** the side menu becomes a modal Drawer from the left, opened by a menu button in a header that also shows the station name. Focus moves in, Escape closes, and focus returns to the button (VERIFIED in Chromium, 2026-12-12). It is on the headless Drawer of Base UI 1.9 (read from its bundled docs); the Drawer's swipe-follow animation is not used because it needs arbitrary values the lint bans, so a swipe still closes it but the panel does not follow the finger (INFERRED: not tried on a real phone).
- **The embed frame** (`/embed`) is one row inside a `main` landmark, with no menu and no page title. The player section is named "Radio player". "Coming soon" remains only as the fallback for a route with no screen.
- **Browser tab title** is the page's menu label plus the station name, set from the route (WCAG 2.4.2).
- **The showcase** (`/design-showcase`) exists only when `import.meta.env.DEV` is true: the development server and the browser tests. A production build contains no showcase code (VERIFIED: `vite build` gives one JS file with no "Design showcase" text; the address shows "Page not found"). It lists every colour, type tier, radius, shadow and touch size, and every shared block with a 3-character text and two 60-character texts (with spaces, and as one unbroken word, `app/widgets/showcase/sample-text.ts`, lengths tested). It has a System, Light, Dark switch that sets `data-theme`.
- **Long text rule, found by the showcase:** inside a block, text that can be a long unbroken word uses `break-anywhere` (`overflow-wrap: anywhere`), not `break-words`, because only `anywhere` lowers the minimum width, so a block in a flex or grid row can shrink. Buttons wrap their label and grow taller instead of overflowing; segmented tabs scroll inside their own strip.
- **Browser specs (see the [roadmap](roadmap.md), Phase 3):** `e2e/phase3-layout.spec.ts`, `e2e/phase3-keyboard.spec.ts`, `e2e/uiHelpers.ts`. Rules they enforce on every new block: 44 px targets (32 in compact Admin and Studio), the label row of a checkbox or switch is the target, the whole control row of a slider is the target, a sideways-scrolling region takes keyboard focus and has a name (`Table` requires `label`), reduced-motion durations live next to the duration tokens in `tokens.css` (outside a cascade layer, an override in a layer loses). A new block goes into the showcase with a 3-character and a 60-character text, and the specs pick it up with no change.
- **Measured (VERIFIED, 2026-12-12, Chromium, script `measure.mjs`, stored with the screenshots in the project's shared files under `euno/screenshots/phase3-frames/`, not in the repo; replaced by the Playwright specs below):** the page width equals the window width at 320, 375, 768 and 1280 px, light and dark, for 18 addresses (a sample: the three shells' home pages, two Admin pages, the Settings page with its children open, the embed frame, an unknown address and the showcase; 144 checks, 0 failed). The independent reviewers repeated it on all 28 addresses (every registry path, the embed frame, an unknown address and the showcase) with no overflow. WebKit is not installed in the build container; WebKit runs in CI with the next task's specs. The side menu scrolls inside itself when the window is short.

## 12. The public site

The listener's side is a radio station's site, not the admin with fewer buttons. First built 2026-12-26 after looking at live radio station sites; redone 2026-12-27 on the owner's notes (one scrolling page, no menu bar, the player in the middle, less plain), after looking at stations again. What a listener comes to do, in the order the page gives it:

1. **Listen now.** The first screen is the stage, with Play in its middle.
2. **What is this, and is someone live?** The song is the largest words on the page; a live DJ gets a full-width red strip on the stage.
3. **What is on later?** A day-by-day lineup with the time first. "Up next" above it is off unless the station turns it on, so shows are not named twice. A week grid is a second view for wide screens.
4. **What did I miss?** Recently played, then Replays with the date and DJ easy to scan.

**Designs.** The page is laid out by a design, a module the owner picks under Appearance (modules/README.md). Each has a language of its own (type, shape, colour, pictures, density, motion), not only another layout, and each follows a real station's site, looked at 2026-12-27. A new one is judged side by side with the others: if two could pass as one product, it is not done.

| Design | Follows | What marks it |
|---|---|---|
| Stage (shipped default) | FIP | a field of the accent, centred player on a turning record, rounded, calm |
| Night line | Radio Alhara | always black, monospace, the day on one line, glowing Play, no pictures |
| Listings | NTS, Worldwide FM | black on white, square, condensed capitals, wall-to-wall pictures, a running band |
| Desktop | Poolsuite | retro windows, pixel lettering, bevels, a dock |

The station's name, logo and accent carry over to all of them; a design may bring its own other colours and fonts (bundled, never fetched from elsewhere). Every design keeps: one page, no menu bar, the corner button, Play on a phone's first screen, the schedule and replays, red for live only, and readable contrast. The rules below that name the stage, centring and bands describe Stage.

Rules:

- **One page.** No header, menu bar or tabs. `/schedule` and `/replays` are places on it. One corner button holds the account, so no listener control competes with it.
- **Colour in full bands.** The stage is a field of the station's accent with that colour's own ink on it, the schedule is on the canvas, the replays on the soft accent. Theme colours only, so every theme and owner colour works.
- **Centred.** The stage and the part headings are centred; lists stay left-aligned so they can be scanned.
- **Character from our own drawings.** The record behind the sleeve (it turns while the station plays, not with reduced motion) and the station artwork (`shared/ui/station-art.tsx`: rings and level bars drawn from the name) for anything with no picture, so a page never looks empty. A real cover is shown whole.
- **The name is always first.** With Now playing switched off, or blocks put above it, the name and tagline head the page. Screens other than the start page lead back to it.
- **Phones first.** Play and the song's name stay on a phone's first screen; a change made for wide screens must not cost a small one anything.
- **Type and shape:** large display headings, heavy rules over sections, a round Play. Public blocks are in `shared/ui/public-page.tsx`; Studio and Admin keep sections 1 to 11.
- **Red means live.** Only a live DJ is red.
