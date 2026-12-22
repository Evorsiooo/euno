# UX spec: screens and task flows

The written screen plan for Public, Studio and Admin (ADR 0005, decision 1). Screens of optional modules (Phase 5) are specified when each module is built. Rules for how to design and word each screen are in [design-guide.md](design-guide.md); features are in [features.md](features.md). If this file and an ADR disagree, the ADR wins; fix this file.

**Labels.** *Decided* is our choice, made here. *INFERRED* is judgment with no source. *UNKNOWN* is not checked or not settled yet. Names of other tools' menus come from [design-guide section 10](design-guide.md#10-what-comparable-tools-teach-us). Phase 3 built only the empty shells, tokens and shared blocks, and the screens below are built in Phase 4.

## 1. Rules that apply to every screen

**Modes** (density, from AGENTS.md):
- **Listener** (Public): calm. One main action, quiet everything else.
- **Studio**: high signal, hard to misuse. State is always visible; big, spaced controls.
- **Admin**: scannable. Tables for lists, guarded bulk and destructive actions.

**The four states.** Every screen that loads data has all four. These defaults hold unless a screen says otherwise:
- **Loading:** under 1 s nothing is shown. A full view up to 10 s: a skeleton of the real layout (never a bare frame). One block, 2 to 10 s: a spinner. Over 10 s (uploads, imports, `Prepare`): a progress bar with an estimate and a Cancel button. Space is reserved so nothing jumps. These time limits are design constants from the design guide ([section 3](design-guide.md#3-doing-ux-properly)), not tuning values; server limits (timeouts, retries) stay admin settings.
- **Empty:** two kinds, never mixed. *First run* says why it is empty, what the area is for, and one next step. *No match* (a search or filter) says nothing matched and offers "Clear filters". Nothing shows "empty" before loading ends.
- **Filled:** a fixed sort order, the same after every refresh. Long lists load in pages ("Show more"), never an endless page.
- **Error:** plain words, one next step, a Retry button, and the rest of the page stays usable. Text follows [ADR 0004](decisions/0004-control-plane-concurrency-and-auth.md) decision 6: generic about the server and accounts ("Something went wrong. Try again."), specific about what the person typed ("Username must be 3 to 30 characters"; the numbers come from the admin settings, never typed into the screen). Signed-out screens may add a request id to quote. Admins may see more detail, never secrets.

**Navigation.** Each shell has one flat list (two levels at most, registered in the closed navigation registry with a cap on top-level items). Desktop: a side nav of groups and items (220 px) on the left; a screen with sub-pages (Settings) lists them in a second column inside the page. Each Admin screen has a **top bar**: the page title, filters, a search box where the screen has a list, and the one main button at the far end. Lists are flat, full-width tables (section 2). Editing a track happens beside the list; creating and managing happens in a panel from the right edge. The account menu (name and role, links to the other shells the role may open, Change password, Sign out) sits at the bottom of the side menu and of the phone drawer, and in a smaller form in the Public footer (built in Phase 4 step 1 part B; details in 3.6). On phones the side nav becomes a drawer opened from a menu button in a header (Decided and built in Phase 3, [design-guide section 11](design-guide.md#11-tokens-and-shared-blocks-built-in-phase-3); not tried on a real phone). The URL always holds the place (screen, open record, filters) so Back and links work. The layout comes from the PR 50 build thread's local preview of the station-admin look (approved by the owner on 2026-12-12); it is built and described in [design guide section 11](design-guide.md#11-tokens-and-shared-blocks-built-in-phase-3).

**Who sees what** (ADR 0004: admin has everything, `dj` has listen and studio, `listener` has listen):

| Role | Public | Studio | Admin |
|---|---|---|---|
| Visitor (no account) | yes | no | no |
| Listener | yes | no | no |
| DJ | yes | yes | no |
| Admin | yes | yes | yes |

A signed-in DJ or admin who goes live sees the **On air bar** (section 4.1) on every screen of every shell.

**Words.** The track collection is called **Library** with **Tracks** inside it, not the reference panel's "Song library" (Decided 2026-12-12). Sentence case. Buttons start with a verb and name the result ("End broadcast", "Save changes"). The same word for the same thing everywhere: Station, Library, Playlist, Schedule, Show, DJ, Replay, History. No internal names. Examples below are the intended wording, not final copy.

## 2. Look: colour, type, motion (Decided; the owner approved the look on 2026-12-12)

- **Default accent: green** (the owner asked for it). The tokens: oklch lightness 74% in both themes, hue 135, chroma 0.165 (about `#7bc14e`). It is a **fill for the one main action, never text colour**; the label on it is a very dark ink tinted with the accent hue (8.04:1 on the fill, VERIFIED by calculation; the contrast test `tests/app/tokens.test.ts` checks it and also sweeps 36 hues). Against the page, the fill is 2.01:1 in the light theme (acceptable by design: the label and not the fill edge identifies the button) and 8.65:1 in the dark (VERIFIED). Checked switches, progress bars, sliders and the current tab use ink, not the accent. Signal colours: on air red (hue 27), error red (hue 25), warning amber, synced blue (hue 250, moved from green so it differs from the accent). On air and error are both red, so they are told apart by their word and icon (Decided), never by colour alone. The accent hue is never used for a status (INFERRED to keep the green accent from reading as "OK").
- **The station can change it** (Decided design: the station sets hue and chroma in Admin, "Appearance"; lightness stays fixed at 74%, and the label contrast is checked for any hue the picker accepts, as the PR 50 test sweeps 36 hues at chroma 0.17). The picker shows a preview and the measured label contrast and does not save a hue or chroma that fails 4.5:1; the message says "This colour is too bright or too dark to read. Pick another one." Both themes use the same lightness, so there is no derived second colour.
- **Type: DM Sans for text and Bricolage Grotesque for headings**, bundled fonts (both OFL-1.1 per the package licence field). Sizes: caption 14 px, body 16 px, title 20 px, heading 28 px, display 40 px (Admin with a mouse is smaller, design guide section 6). **DM Sans digits are not equal width with `tabular-nums` (measured in Chromium by the build thread).** Live timers, BPM and meters need equal-width digits: which font they use is an open technical choice (build thread item 3), UNKNOWN until decided; this plan assumes they get one.
- **Shape and depth:** flat (Decided, INFERRED from the reference-based preview). Lists are edge-to-edge tables with a tinted header row and thin row lines; panel sections are divided by thin lines, with no floating cards (Decided). Radii: control 6 px, surface 10 px, pill. One tiny shadow ("raised") and one for dialogs ("overlay") exist; using the tiny one for popups is INFERRED. Controls are at least 44 px high, the one main action 48 px, 8 px between neighbouring actions (Admin with a mouse is compact, design guide section 6). No gradients on text or buttons.
- **Motion:** only fades and small moves; the on-air indicator does not pulse (a still icon plus the words "On air"). Reduced motion removes all movement.
- **Blocks.** PR 50's build thread has Button, Field, Checkbox and Switch, Dialog and ConfirmDialog, Tabs (line and segmented), Tooltip, Slider, Progress, Status badge, Notice, Skeleton and Spinner, Empty state, Error state, Table, Heading, and three layout blocks (Nav item and group, Top bar, Section). **Built since PR 50:** Drawer (phone navigation). **This plan also needs, and the build does not have yet:** Toast or equivalent, Select and menus, Level meter, Pad, Time display, and no Side panel: the Library has none for now (Decided 2026-12-12; one is added only when a screen needs it).

## 3. Public (listener mode)

Navigation: **Home, Schedule, Replays**. A quiet "Sign in" link sits in the footer (there is no public sign-up; accounts are made by admins, INFERRED from the routes and ADR 0004). The Player bar sits at the bottom of every Public screen and never unmounts.

### 3.1 Player bar and Now playing (all widths)
- **Purpose:** hear the station; know what is playing.
- **Path:** open the site, press Play (never autoplays with sound), keep browsing. Tap the bar to open **Now playing**. Back closes it (it adds one history entry).
- **Main action:** Play / Pause (the label changes with the state; 40 px).
- **Bar shows:** cover (fixed size), title, artist, mode (`Live`, `Auto-DJ`, `Reconnecting`, `Offline`), Play / Pause. **Now playing adds:** album, elapsed and remaining time, volume and Mute, audio quality (Auto, Full, Lite; not built yet), the "Are you still listening?" idle prompt when the station turned it on ("Keep listening" or "Stop"; no answer in the station's time: pause).
- **Loading:** cover and text blocks reserved; Play is shown but waits ("Connecting"). **Empty (station not set up):** "This station is not on air yet." No admin hints for visitors; a signed-in admin also sees a quiet "Finish setup" link. **Filled:** as above, one polite announcement per track change. **Errors:** autoplay blocked, then the Play button stays ("Press Play to listen"); stream lost, then "Reconnecting" with automatic retries and a "Try again" button after the station's give-up time; offline, then "Offline. We will reconnect when you are back."
- **Voice:** while the live voice is paused (allowance used up) the bar says "Live voice paused. Music continues." and the music keeps playing.
- **Phone details:** bar sits above the safe area; hardware volume governs (the slider is shown only in Now playing).

### 3.2 Home
- **Purpose:** see what is on, what is next, what was played.
- **Path:** open Home; read; press Play (the bar); open Schedule or a replay.
- **Blocks** (the admin switches each on or off and orders them): Live show banner, Now playing hero, Up next, Recent plays (jingles left out), custom links or info. Branding (name, logo, tagline) is in the top bar.
- **Loading:** skeleton of the enabled blocks. **Empty:** first run, "Nothing has played yet."; a block with no data hides itself (Up next, Recent plays) rather than showing blank boxes. **Filled:** the hero is the largest thing; the Live banner appears only while a DJ is live. **Error:** per block, "Could not load this. Try again."; one failed block does not hide the rest.
- **Main action:** Play (in the hero and the bar are the same control).
- **Built (Phase 4):** the Live banner reads `/api/studio/sync`; Up next names the next three scheduled shows; Recent plays reads `GET /api/history/recent` (public, cached, title, artist and time only; how many is `history.publicRecentCount`). Now playing is asked every `player.homeRefreshMs`, less often while off air, and not while the page is hidden.

### 3.3 Schedule
- **Purpose:** know when shows are on, in the visitor's own time zone.
- **Path:** open Schedule; pick a day; read show title, host, description.
- **Layout:** desktop week grid; phone a day list with a week strip (Decided, a grid does not fit 320 px). The show on air now is marked with words ("On now") and a mark, not colour alone. The time zone is shown ("Times in your time zone: Europe/Paris").
- **Loading:** skeleton rows. **Empty:** "No shows are scheduled." with the note that Auto-DJ music plays between shows. **Filled:** sorted by start time. **Error:** "Could not load the schedule. Try again."
- **Main action:** none needed; the page is for reading.

### 3.4 Replays
- **Purpose:** listen again to a past live show.
- **Path:** open Replays (list, newest first); open one; press Play; jump to a track in the track list.
- **Replay page:** title, DJ, date, length, description, player controls (the replay plays through the same Player bar; the live stream stops (Decided), and a "Back to live" button returns), track list with jump buttons. A jump the station has switched off is disabled with the text "Jumping is off for this replay."
- **Loading:** skeleton list. **Empty:** "No replays yet." **Filled:** title, DJ, date, length per row. **Error:** "Could not load replays. Try again." If a replay's audio fails, "This replay could not be played. Try again later."

### 3.5 Embedded player (iframe, filled in Phase 4 step 3)
- **Purpose:** a station's player on another website.
- **Path:** a visitor on another site presses Play; "Open station" leads to Home. **Main action:** Play.
- **Layout:** one compact row (cover, title, artist, mode, the next scheduled show, Play) that works from 320 px wide; the host site sets the frame size; a link "Open station" opens the station in a new tab. Uses the station's accent; the theme (light, dark, system) comes from the embed setting.
- **States:** same as 3.1 (Loading, Empty "Not on air yet", Filled, Error with "Try again").
- **Unknown:** how browsers treat audio started inside a frame on a phone: UNKNOWN until a real-device check.

### 3.6 Sign in, use a reset code, first-admin setup (own plain layout, outside the shells)
Built in Phase 4 step 1 on the routes of Phase 2 step 6. No navigation, only the station name.
- **Sign in:** username, password, "Sign in". Path: open `/sign-in` (the footer link), submit, land on Public (listener), Studio (DJ) or Admin (admin) (Decided: the role's home shell; the account menu opens the others). Error for any bad sign-in: "Sign-in failed. Check your details and try again." (the same text for an unknown user and a wrong password). Too many tries: "Too many tries. Wait a moment and try again." Loading: the button shows "Signing in" and is disabled once pressed.
- **Use a reset code** (`/sign-in/reset`): an admin gives the person a one-time code (shown to the admin once). Fields: code, new password (the code already identifies the account, so there is no username field; decided 2026-12-16 when the screen was built). Link "Have a reset code?" under the sign-in form. On success the screen says the password was changed and offers "Go to sign in". A bad or old code: "That code did not work. Ask an admin for a new one." A weak password: "Check the new password. It may be too short." (The public read `GET /api/auth/rules` exists since part B and Change password uses it; these two sign-in-side screens keep the generic hint for now. Same for setup: "Check the username and password. The username may use letters, numbers, dots, dashes and underscores, and the password may be too short.")
- **First-admin setup** (`/setup`, never linked from anywhere): setup code, username, password. It works only while no admin exists. Every refusal gives one text: "Setup could not be completed. Check the code and try again." After success the person lands on Admin Overview, where the setup checklist is.
- **Empty fields:** nothing is sent; each empty field says what to enter ("Enter your username.") and the first takes focus. A refusal marks the fields it is about. The plain layout has the same "Skip to content" link as the other screens.
- **Outside sign-in provider** (built 2026-12-22): when the host has one set up, the sign-in screen also has "Sign in with (its name)". The person signs in there and lands on their role's home. If anything goes wrong: "Sign-in failed. Try again."
- **Sign-in from another website** (`/sign-in/sso`, built 2026-12-22): the other site sends the person to `/sign-in/sso#token=...`. The token leaves the address bar at once and the screen says "You were sent here to sign in." with "Continue", so a link alone signs nobody in. A refused token: "Sign-in failed. Start again from the site that sent you here."
- **Session ended** (built 2026-12-22): when a Studio or Admin screen finds the session over, a dialog says "Your session has ended" with "Stay here" (the page stays as it is) and "Sign in" (which returns to the same screen afterwards).
- **Empty state:** none (forms). **Filled:** none.
- **Change password** (from the account menu; Decided 2026-12-12, built 2026-12-16 with `POST /api/auth/change-password`): a dialog with current password and new password; the new-password field states the length rule ("At least N characters.", read from the public `GET /api/auth/rules`; if that read fails the hint is left out). Wrong current password (or any other refusal): "Could not change the password. Check your details and try again." A new password that is too short: "The new password needs at least N characters." (without the number: "Check the new password. It may be too short."). Too many tries and a server failure use the same two sentences as sign-in. On success the dialog shows "Password changed." **Other signed-in sessions are not ended** (decided 2026-12-16: a session is a signed cookie and there is no stored list of sessions to end; it expires on its own and an admin can delete the account to end it at once). A person signed in from another site or an outside provider has no local password, so the menu does not show Change password for them. When a deleted row or account held keyboard focus, focus moves to the next one.
- **Account menu (built in part B):** in the Admin and Studio side menu (and at the bottom of the phone drawer): name and role, a link to each shell the role may open, Change password, Sign out. Signed out or when the account read fails it is one "Sign in" link. In the Public footer it is smaller: the other shells and Sign out. Sign out clears the cookie and opens the sign-in screen; if the network fails the page still shows signed out. **Cost rule:** the Public footer does not ask the server who is signed in unless this browser remembers a sign-in (a hint in local storage, set at sign-in, cleared at sign-out or when the server says nobody is signed in; it holds no secret and decides nothing), so a listener's page load makes no extra call. Studio and Admin always ask once. If storage is blocked, a signed-in person on a Public page sees "Sign in" until they open Studio or Admin. The menu only shows what the role may open; the server checks every request.

## 4. Studio (studio mode)

Navigation: **Live, Audio check, Replays**. The Studio is for DJs and admins. Built in Phase 4 step 4, in this order: Simple Mode and pads, then DJ Desk Mode (cut first if the phase runs long).

### 4.1 The On air bar (all shells)
A fixed bar while the person is live: the status badge **ON AIR** (word, icon and red; still, not pulsing), the elapsed time (`tabular-nums`), the mic state (Muted / Live), and the button **Return to Studio** (a link on other shells). If the connection drops, the bar says "Connection lost. Returning in 0:25" (the countdown is the admin's disconnect grace time) and then "Back on Auto-DJ". Announced once and politely (`role="status"`).

### 4.2 Audio check (before going live)
- **Purpose:** be sure the mic works before listeners hear it.
- **Path:** open Audio check, allow the microphone, pick the input, speak and watch the level meter, choose "Speech" or "Music or line-in" (the second turns off echo cancelling and auto gain), press "Looks good, continue" (goes to Live).
- **Main action:** Continue.
- **Loading:** "Looking for your microphone". **Empty:** no microphone found: "No microphone found. Plug one in or check your browser settings." **Filled:** device list, a live meter with a number, a text line "Input level is good / too low / too high" (not colour alone). **Error:** permission refused: "Microphone access is off. Allow it in your browser, then try again." Nothing here is sent to listeners.

### 4.3 Live: Simple Mode (voice over Auto-DJ)
- **Purpose:** talk over the station's music and steer what plays next.
- **Path:** open Live; check the state strip; press **Go live**; (if allowed) talk, steer the queue, trigger pads; press **End broadcast** and confirm.
- **Main action:** Go live while off air; the **Mic** button (mute / unmute) while on air. End broadcast is a separate, plain-looking button far from the mic and the pads (a mute never sits next to a delete).
- **Layout (desktop):** top: state strip (ON AIR / OFF AIR badge, mic state, voice state "Voice live" or "Voice paused", elapsed time). While the DJ is live, the On air bar (4.1) is that strip, so ON AIR is shown once. Left: Now playing and the queue. Right: the pads. On a phone: one column in the order state strip, mic, queue, pads, with the End broadcast button last.
- **Queue:** shows now playing with time left (and the intro or outro marker once `Prepare` has set it), then the next tracks. Actions: Skip, Pause / Resume the music, "Add track" (search the Library), "Play next" per row. Reordering has Up / Down buttons as well as dragging. Skip needs no confirmation (routine); the change shows at once. Pause stops the music only (the DJ's voice goes on); Resume carries the same track on from where it stopped, and ending the show also ends the pause.
- **Jingle pads:** a grid of large buttons labelled with the jingle's short name, filled from the Library tracks flagged as jingles. The DJ picks which tracks sit on the pads; the pad count is an admin setting. Pressing a pad plays it now; a playing pad shows "Playing" and a thin progress line. Does a pad lower the Auto-DJ music like the mic does: UNKNOWN until Phase 4 step 4 builds it (settled there and written here).
- **Going live:** pressing Go live opens a short dialog: "Go live? Listeners will hear you." (the setup checklist's Test broadcast is a real, short broadcast heard by the public: Decided 2026-12-12) with "Go live" and "Cancel". If no one else is live, the lease is taken in one step. If another DJ is live: "Another DJ is live. Ask them to finish, or ask an admin." Admins also see a "Take over" button that asks first ("Take over from [name]? Their broadcast ends now.").
- **Ending:** "End broadcast" opens a dialog: "End your broadcast? Listeners will hear Auto-DJ music." Buttons: "End broadcast" and "Keep broadcasting" (no default Yes). Leaving the page, closing the tab or moving to Admin does not end it.
- **Dead-air protection:** if the mic stays silent longer than the admin's silence time, the station returns to music and the DJ sees "Music resumed after silence. Unmute to go back on air." The silence time, the level and an on/off switch are admin settings (section 6.6).
- **Voice paused:** when the voice allowance is used up: "Live voice is paused. Listeners hear music." (the DJ's own mic stays up). Provider switches happen without a screen; if one fails the strip says "Reconnecting voice".
- **Shortcuts:** optional, off by default (Decided: this keeps WCAG 2.1.4 satisfied without an extra settings page). A "Shortcuts" toggle in Live turns them on and lists them (mute, the first nine pads, skip); a key is remappable in that list. The first-draft keys are INFERRED from StationPlaylist's single-key habit and must be checked with a real DJ before building (design-guide section 9).
- **Loading:** skeleton of the strip, queue and pads; Go live is disabled until the voice connection is ready ("Getting ready"). **Empty:** the queue is empty: "The queue is empty. Auto-DJ will choose the next track." with "Add track"; no jingles flagged: "No jingles yet. Mark tracks as jingles in the Library." (admins get a link; DJs "Ask an admin."). **Filled:** as above. **Error:** cannot go live: "Could not go live. Try again."; the queue fails to load: error block with Retry while the mic and pads still work.

### 4.4 Live: DJ Desk Mode (after Simple Mode; first to cut)
A switch in Live: "Simple" and "DJ desk". The desk adds two decks (track, time, waveform-free progress line, gain), a crossfader (a slider with arrow keys, and "Deck A" / "Deck B" buttons as the no-drag alternative), a three-band EQ per deck, a headphone cue button per deck, and the pads (same as Simple). The mic and End broadcast stay where they were. Same four states as 4.3; a deck with no track says "Load a track". Layout is a real desktop layout; on a phone the desk is allowed but shows "DJ desk works best on a larger screen" (Decided, INFERRED from design-guide section 6).

### 4.5 Replays (Studio)
- **Purpose:** publish or remove recordings of live shows.
- **Path:** open Replays; open one; edit title and description; Publish or Unpublish; Delete.
- **Main action:** Publish. **Table:** title, date, length, status (Draft, Published). A DJ sees their own; an admin sees all.
- **Delete** names the replay and says it cannot be undone ("Delete 'Friday Night'? This cannot be undone."); Unpublish is reversible and needs no confirmation.
- **Loading:** skeleton rows. **Empty:** "No replays yet. Live broadcasts are recorded here." **Filled:** newest first. **Error:** "Could not load replays. Try again."; a failed save keeps the typed text.

## 5. Admin: navigation and overview (admin mode)

Navigation, in this order (Decided, from design-guide 10.2; 7 top-level items): **Overview, Library, Playlists, Schedule, DJs and users, History, Settings**. **Settings** has these pages (two levels in all): Station, Appearance, Homepage, Storage, Voice, Studio defaults, Limits and usage, Rotation, Advanced, Audit log, Updates. Optional modules add their pages under a **Modules** page in Settings (listed in section 7), so the top level never grows.

### 5.1 Overview
- **Purpose:** know the station's state; finish setup.
- **Path:** sign in; read; follow the next step of the checklist.
- **Shows:** while setup is unfinished, the **setup checklist** on top; then On air now (mode, DJ, current track), warnings (a limit near its cap, voice paused, storage nearly full), "Update available" notice (section 6.11), quick links (Upload tracks, Go to Studio).
- **Checklist** (one next step highlighted, each item a link to its screen; items done are ticked with text): Create admin, Choose limits ("Free plan, paid plan or custom"), Set up storage, Name your station (branding), Upload and prepare tracks, Set a fallback playlist, Test broadcast. Each item re-checks itself from real data, so it cannot get out of step. **Built (Phase 4 step 1 part E):** the list comes from `GET /api/admin/setup`, which holds one check per item in `worker/routes/setup.ts`; the screen has a label, a hint and a link per id (`app/features/setup/model/items.ts`) and leaves out an id it does not know. A later step adds its item in both places. Today: Create admin (done whenever an admin sees the page) and Choose limits (done once any limit or usage setting was saved or a preset applied). When every item is done the list gives way to "Setup is complete." and the page menu shows "Show setup checklist".
- **Main action:** the highlighted next checklist step.
- **Loading:** skeleton. **Empty:** a fresh station is the checklist, not an empty page. **Filled:** checklist hidden once complete ("Show setup checklist" stays in the page menu). **Error:** per block, with Retry.

### 5.2 Library
- **Purpose:** hold and prepare the tracks.
- **Path:** open Library; add files; wait for them to be prepared; fix tags; flag jingles; put tracks in playlists.
- **Main action:** **Add tracks** (button that opens a file picker, plus drag and drop of files or a folder, and import of `.m3u` or `.pls` playlist files).
- **Table:** title, artist, album, length, Jingle (yes or no), playlists. Search, filter by jingle, "Show more" paging; newest first (decided 2026-12-16: a track appears here once its audio is stored and checked, so Preparing and Failed show only in the Add tracks panel; other sort orders can come later).
- **Add tracks flow (built 2026-12-17):** the button sits in the top bar; the panel sits above the table; files can also be dropped on the screen. mp3 and m4a go up as they are; wav, flac, ogg, opus and webm are turned into m4a in the browser first (bit rate is the admin setting `prepare.convertBitrateKbps`); anything else fails with "File type not supported." Energy and key stay empty. Folder drops, the time estimate and playlist import are not built.
- **Add tracks flow:** a progress panel lists each file: Preparing, Uploading, Done or Failed (with "Retry" and the reason in plain words such as "File type not supported"). Over 10 s shows a bar and an estimate, with Cancel. Leaving while files upload asks first ("Uploads are still running. Leave anyway?"). A playlist import shows a short report: what was added and what was skipped. A playlist file (`.m3u`, `.m3u8`, `.pls`) dropped with audio files makes one playlist named after the file; its entries match the files added in the same batch by file name, and entries with no matching file are listed as skipped (decided 2026-12-17: the Library keeps no original file names). Web addresses in a playlist are skipped, never fetched.
- **Edit a track:** a column beside the list (in its place on a narrow window): title, artist, album, cue points (start, intro, outro, end, set by `Prepare`, adjustable), Jingle, loop-mix allowed. Save changes. "Preview" plays the track in the browser (not on air).
- **Bulk:** select rows, then "Add to playlist" or "Delete". Delete names the count and the result ("Delete 12 tracks? They are also removed from playlists. This cannot be undone."). Tracks in use by a scheduled show say so.
- **Storage full or near limit:** "Storage is full. Free space or add storage in Settings." (the check can refuse or slow uploads before the host's own limit).
- **Loading:** skeleton table. **Empty:** first run, "Your library is empty. Add tracks to start the station." with Add tracks; no match, "No tracks match." with Clear filters. **Filled:** as above. **Error:** "Could not load tracks. Try again."

### 5.3 Playlists
- **Purpose:** decide what Auto-DJ plays and when.
- **Path:** open Playlists; "New playlist"; name it, choose how it plays, add tracks; save.
- **Table:** name, how it plays, tracks, status (On or off). One playlist is the **fallback**: marked with a badge; it plays whenever nothing else would, so the station never goes silent.
- **Editor** (page): name; **How it plays**: General rotation, Once per X songs, Once per X minutes, Sequential, Fallback (the number X appears only for the two "once" modes; General rotation also has a **Weight**, a whole number: a playlist with weight 2 is chosen twice as often as one with weight 1; only one playlist can be the Fallback, and it cannot be switched off; decided 2026-12-16); **Jingles**: a switch "Do not show these tracks in Now playing or History" (Jingle Mode); **When it plays**: all the time, or hour windows, days of the week and an optional date range (the time-based override); **Tracks**: search and add, remove, and for Sequential, order with Up / Down buttons as well as dragging. **Save changes** saves the name, mode, jingle switch and status; adding, removing and moving tracks happen at once, each with its own "Added" or "Removed" message (decided 2026-12-16, so a playlist of thousands of tracks is never sent in one request). Unsaved edits to the details are protected on leave. "When it plays" works in the station's time zone. A General rotation or Sequential playlist limited to certain hours takes over from the all-the-time ones while it is open; "Once per X" playlists keep playing, a limited one only inside its hours; a scheduled show that names a playlist wins over all of this. A window may run past midnight and belongs to the day it starts on. The fallback cannot be limited (chosen 2026-12-21). A limited playlist never plays outside its hours, so if nothing else has a track and there is no fallback, nothing plays. Built (2026-12-22).
- **Delete** names the playlist and tracks stay in the Library ("Delete 'Morning mix'? Tracks stay in the Library.").
- **Loading / Empty / Filled / Error:** first run, "No playlists yet. Make one to choose what plays between shows." The fallback is flagged in the checklist until one exists.

### 5.4 Schedule (Admin)
- **Purpose:** place shows in time.
- **Path:** open Schedule; Day, Week or Month view; "New show" (or pick an empty slot); fill the form; save.
- **Show form:** title, description, artwork, DJ (one or more), starts, length, **Repeat** (Does not repeat, Every week, Every 2 weeks) with "Skip these dates", and the playlist that plays if no one is live. All times are in the station's time zone, which is shown and stays correct across daylight-saving changes.
- **Clash:** a show that overlaps another is not saved; the form says which one ("This overlaps 'Morning Show' on Monday 8:00. Change the time or the other show.") (Decided 2026-12-12: refuse rather than warn). A show not filled with music for its whole length gets a quiet warning, as in LibreTime's dashboard.
- **Delete** a repeating show asks: "Only this one" or "This and all later ones".
- **Loading:** skeleton calendar. **Empty:** "No shows yet. Auto-DJ plays on its own until you add one." **Filled:** the current time is marked. **Error:** "Could not load the schedule. Try again."; a failed save keeps the form.
- **Built (2026-12-21)** at `/admin/schedule` (`app/features/schedule-admin/`). First version: the day and week views are an hour-by-hour grid and the month view a grid of days (on a phone the week and month are a list of days), an empty slot is a pointer shortcut (the keyboard uses "New show"), the form opens in a side panel over the calendar, and "the current time is marked" is a line on the grid plus "On now". Chosen while building: an optional "Last date" for a repeating show; editing changes every airing. The "not filled with music" warning appears when a show's playlist is shorter than the show. Artwork is optional, sent after the show is saved, and shown on the public page. The public page (3.3) is built at `/schedule` (`app/features/schedule-public/`) and shows the seven days from today.


### 5.5 DJs and users
*Built 2026-12-16 (Phase 4 step 1 part C).*
- **Purpose:** manage who can do what.
- **Path:** open DJs and users; "New user"; username, password, role (Listener, DJ, Admin); create. To help someone locked out: press "Manage" on their row, then "Issue reset code" and read the code to them.
- **Table:** username, role, created, and a "Manage" button. A filter by role (tabs: Everyone, Listeners, DJs, Admins). Names are in username order, one page at a time ("Show more"); the page size is the admin setting `accounts.listPageSize`. The signed-in admin's own row says "(you)" and has no Manage button.
- **Manage panel** (one panel per person): change role (a choice and "Save role"), "Issue reset code", "Delete account". Deleting asks inside the panel first: "Delete {name}? Their account is removed and they are signed out at once. This cannot be undone." with "Keep account" as the focused choice.
- **Reset code:** the panel shows the code once, large, with a Copy button: "This code is shown once. It works one time and expires at {time}." (the expiry comes from the settings). If copying is blocked: "Could not copy. Select the code and copy it by hand." Never emailed. The code is gone when the dialog closes.
- **Errors:** a taken username: "Could not create this user. Try a different username." (generic about accounts). A bad username or password: names the rules (lengths come from the public rules read). Removing or demoting the last admin is refused: "There must be at least one admin." **Your own account cannot be changed or deleted from this screen** (decided 2026-12-16, stricter than "the form asks again": another admin does it, so nobody locks themselves out by a slip; the server refuses it too). A person who is already gone: "This account no longer exists."
- **New accounts** can use every channel (the station has one channel in V1; per-channel accounts are a later feature).
- **Loading:** skeleton rows. **Empty:** cannot happen for Everyone (the first admin exists); a role filter with no people says "No people with this role." **Error:** "Could not load users" with "Try again". After a change the rows stay on screen while the list reloads.

### 5.6 History
- **Purpose:** see what was played, and keep a record.
- **Path:** open History; set a date range; read. **Main action:** none (a reading page).
- **Table:** time, title, artist, source (Auto-DJ or DJ name). Jingles are left out unless "Show jingles" is switched on (admin only). Date range filter; "Show more".
- **Built (Phase 4):** `GET /api/admin/history`; a track is noted when Auto-DJ puts it on the timeline and shows once its start time has passed. Entries are kept for the retention time (setting `history`, seed 365 days). Live DJ plays are not noted yet, so the source is always Auto-DJ. The Auto-DJ timeline is only filled while the station is being used, so quiet hours have no entries, and a track is noted up to 15 minutes before it plays.
- **Export:** deliberately not in V1 core; the royalty exports are the `compliance` module (Phase 5).
- **Loading:** skeleton. **Empty:** first run, "Nothing has played yet."; no match for the dates, "No plays in this range." **Error:** "Could not load history. Try again."

## 6. Admin: Settings pages

All Settings pages share one form pattern: grouped fields with a visible label and a hint with the allowed range, check on leaving a field, a sticky "Save changes" that is disabled until something changes, unsaved changes protected on leave, "Saved" announced politely. A value outside its safe range is refused with the range ("Enter a number from 1 to 3600"). Seed defaults come from the app; nothing on a page is typed into the screen code. Each page also has "Reset to defaults", which names the page.

- **6.1 Station:** name, tagline, time zone and the request time limit (how long the sign-in screens wait before they give up; a public setting, so it is known before sign-in). The logo has its own field and "Save logo" button under the form and shows beside the name in the menu. The values are the public setting group `station` (`GET /api/station-settings` for visitors, `/api/admin/settings/station` for the admin); the menu, the tab title and the sign-in screens show the name. Saving asks for nothing but the fields; a refused value says "Check the details and try again." and keeps what was typed.
- **6.2 Appearance:** accent colour (hue and strength sliders, each with a keyboard alternative) with a sample button and the measured contrast of its label (section 2), and the default theme (Follow the device, Light, Dark). The settings are the public group `appearance`; every page puts the hue and strength on `--station-accent-hue` and `--station-accent-chroma` and, for Light or Dark, `data-theme` on the page root. The server refuses a hue and strength whose label falls under 4.5 to 1 (the maths is `core/color/oklch.ts`, shared with the page); with lightness fixed this cannot happen for a hue and a strength up to 0.17 (swept every 5 degrees in `tests/core/oklch.test.ts`), so the page's "too bright or too dark" message is a guard. The live preview of the whole Public Home waits for the Home itself (step 3); today the preview is the main button.
- **6.3 Homepage:** the block list (a switch and Up and Down buttons per block; dragging is not built, the buttons are the way) and the custom links (label and web address, at most 12, http or https only). The settings are the public group `homepage`: every known block exactly once, in order, each on or off. The Home reads it in Phase 4 step 3; until then the page only stores it. **Rule for the Home when it renders the links (step 3):** show the label as plain text (never HTML), check again that the address starts with http or https before it becomes a link, and give each link `rel="noopener noreferrer"`; the server already refuses other kinds, but the page must not rely on that alone.
- **6.4 Storage:** the storage targets (any S3-compatible storage), how much each holds, the soft cap, and a "Test connection" button. Errors say "Could not connect. Check the details and try again." and never show the provider's own message. **Built (Phase 4):** the storage set at install is listed with what it holds and its cap (editable, in GB) and an on/off switch for new uploads. "Test connection" writes a tiny file, finds it and removes it. Adding storage from this page is not built.
- **6.5 Voice:** the provider list in priority order, each with its usage this month and allowance, the switch point, "Prepare backup at", "Switch automatically" (on or off), and what happens when allowance is used up. Reordering has buttons. **Built (2026-12-17, Phase 4):** the page reads `/api/admin/settings/voice` and `/api/admin/usage` and shows, per provider, the minutes used this month (marked "estimated by Euno"), the allowance and the switch point (empty means no limit; a switch point above the allowance is refused on the page). Save sends the limits first, then the voice group, with the fields the page does not show (timeouts, join life and so on) sent back unchanged. If the second request fails after the first worked, the page says "Could not save. Try again."; pressing Save again repeats both, which is safe. Closing the tab asks only while there are unsaved changes.
- **6.6 Studio defaults:** the disconnect grace time, the dead-air protection (on or off, silence time, level), the pad count. **Built (Phase 4):** the reconnect time is the studio lease lifetime (`studioLease.defaultTtlSeconds`, in use today). Dead air, the pad count and Audio check's too-low and too-high levels are the setting group `studioDefaults` (public, so the studio can read it). The studio uses them, except the pad count until the pads exist.
- **6.7 Limits and usage:** a table of what the station uses (storage, database, requests, voice minutes) against the limits, marked "estimated by Euno"; limits are editable and can be switched off, with the first-run question "Free plan, paid plan or custom" (picking a plan fills dated presets that show their source and date; nothing is applied silently). **Built (Phase 4):** the page shows what each host counts, with a warn number and a stop number each, the two master switches and the two timings; a plan is applied after a confirm step. Only the limits that changed are saved. Only uploads and voice are refused at a limit so far; the other numbers warn (roadmap: counters and shedding at real call sites).
- **6.8 Rotation:** the repeat-avoidance windows for track, artist and album: three whole numbers of minutes, where 0 switches that window off (decided 2026-12-17). The page checks only that each is a whole number; the server owns the allowed range. Legal minimums from Phase 5 compliance sit on top of these.
- **6.9 Advanced:** the remaining settings groups (including the "Are you still listening?" prompt and its times, the give-up time for reconnecting, the embed theme, and the switch that allows jumping inside replays), each collapsed with its name and a one-line explanation, same form pattern; for owners who know what they are changing. Nothing here is a secret; secrets are never shown. **Built (Phase 4):** the forms are drawn from `GET /api/admin/settings-form` (field kinds, ranges and seed values), so a new setting appears without a screen change. Each group saves on its own; "Reset ... to defaults" fills the form and still needs "Save changes". The replay-jumping switch waits for replays.
- **6.10 Audit log:** a table of admin actions (time, who, what, with "by AI" shown for AI tools); date range and person filters; "Show more". Details are redacted by the server: an entry holds the action and what it was done to (a username, a settings group name), never a value or a password. Entries older than the admin's retention time (seed 180 days) are removed when the next one is written. The filters are two days (the end day is included) and an exact username, applied with a Show button.
- **6.11 Updates:** the running version and, when a newer release exists, an "Update available" notice with its release notes (sanitized Markdown), a link to the release and a link to the "Sync your repo" guide; it never updates the site. The Overview shows one line when a newer release exists. A switch turns the check off. A failed check shows a plain muted line on this page only, nothing on the Overview (chosen 2026-12-21).

**States for Settings pages:** Loading is a skeleton of the form. Empty: Storage has a first-run state ("No storage yet. Add one to upload tracks.") and Voice shows "Add a voice provider to let DJs talk live." Error: "Could not load these settings. Try again."; a failed save keeps the typed values: "Could not save. Try again."

## 7. Screen map (flat navigation)

```
Public:  Home | Schedule | Replays          (+ Player bar, Now playing, Embed)
Account: Sign in | Use a reset code | /setup  (own layout)
Studio:  Live (Simple, DJ desk) | Audio check | Replays   (+ On air bar everywhere)
Admin:   Overview | Library | Playlists | Schedule | DJs and users | History | Settings
         Settings: Station | Appearance | Homepage | Storage | Voice | Studio defaults |
                   Limits and usage | Rotation | Advanced | Audit log | Updates | Modules
```

## 8. What this spec leaves open

No product questions are open (see [open-questions.md](open-questions.md)). Facts that only real use settles:
- **UNKNOWN:** the Studio patterns (on-air bar, shortcuts, pad behaviour) need a check with a real DJ before Phase 4 step 4 builds them ([design-guide section 9](design-guide.md#9-known-gaps)).
- **UNKNOWN:** which font gives live numbers equal-width digits (DM Sans does not, measured by the build thread).
- **UNKNOWN:** audio inside an iframe and the Media Session controls on real phones (the real-device list in the roadmap).
- **UNKNOWN:** whether a pad lowers the music (decided when the pads are built).
