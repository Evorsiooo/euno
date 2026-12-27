# Modules

Modules are optional extras. **All are off on a new station.** Switch one on in **Admin, Settings, Modules**, then press Save changes. Turning a module on also turns on the ones it needs. Turning it off hides it, but keeps its data.

Each module's numbers are on the same page. The values below are what a new station starts with. "5 per 10 minutes" is a request limit; most are counted per visitor address. To write your own module, see [`_template`](_template/README.md). Where each one appears on screen is in [the screen plan](../docs/ux-spec.md#9-optional-modules).

`npm run build:no-modules` builds the app without any of them.

## Add a module

1. Get the module's folder. It holds `manifest.ts`, `server/` and `ui/`, and its name is the module's id.

Then either add it from **Admin, Settings, Modules** (**Add a module**: choose the folder, type your Euno password), once [installing from Admin](../docs/sync-your-repo.md) is set up, or by hand:

2. Put it in `modules/` in your copy of the station. On GitHub's website: open `modules`, choose **Add file**, then **Upload files**, drag the folder in and commit ([GitHub's guide](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository), read 2026-12-26). Or copy it on your computer, commit and push.
3. Redeploy. On Cloudflare, a repository connected to Workers Builds redeploys on each push ([Cloudflare's guide](https://developers.cloudflare.com/workers/ci-cd/builds/), read 2026-12-26; not yet tried on a copy made by the deploy button). Otherwise deploy as you did the first time. In a container, build the image again.
4. In **Admin, Settings, Modules**, read what it can use, switch it on and save.

No file needs editing. If the build refuses the module, its log names the file and the reason, and nothing new goes live. To remove a module, delete its folder and redeploy; its data stays in the database.

## Designs for the public page

A design is a module that fills the `public.design` slot. Admin picks it under **Appearance**, with a live preview; it has no switch on the Modules page, and picking it is what turns it on. Four come with Euno (`design-stage`, `design-night`, `design-listings`, `design-desktop`). Add your own the way you add any module, or copy one of these.

**What a design controls:** the whole page visitors see. It places, restyles or leaves out the logo, the player and Play, the live notice, the homepage blocks, the schedule and the replays, so only add one from someone you trust, and look at the preview before you save. It does not control sign-in, the account button's menu, the player bar's behaviour, Studio or Admin. If it cannot load, or the page is opened with `?modules=off`, the parts show in one plain column.

To write one:

- The component gets `page` (`PublicParts` in [clientTypes.ts](clientTypes.ts)): the parts, already working. Place them; do not rebuild them.
- Put its look in `ui/design.css` and import it from the component. Every rule starts with `.<module id>` on the design's outer element, or is exactly `:root:has(.<module id>)`, to set the app's colour, type and corner variables for the player bar too. No nesting and no `~` or `+`; the only at-rules are `@media`, `@keyframes` (named `<module id>-...`) and a font `@import`. A replay's own page wears the same class and sheet, without your layout.
- It may not fetch anything or lay anything over the window. Fonts come from the `@fontsource` packages the app already has (`package.json`).

## What a module can and cannot do

A module gets its own database tables and only what its manifest asks for. The Modules page lists this before you switch it on. Every host enforces the same limits:

| Always | Only if its manifest asks |
|---|---|
| Keeps its own tables and settings | Read songs, playlists, replays and play history (never change them) |
| Reads the station's name and looks | Add songs and playlists, or take songs off the air |
| Answers under its own address | Add songs to what plays next; bring people into live voice |
| Draws in its own places on screen (a design: the whole public page) | See account names, or act as any account |
| | Change what the Auto-DJ picks, or stop some visitors from listening |
| | Connect to the sites it names, or to addresses you type |

Its server code is not given: other tables (accounts, passwords, settings, stored files), the file storage, the host's secrets or the sign-in cookie. Even when it acts as an account it cannot empty the trash, reach backups, change storage, switch modules, create an account or get a password reset code. One that may act as people can still change their roles, so give that only to a module you trust. Each of its screens sits in a box that ordinary styles cannot draw outside. `npm run build` also refuses module files that reach for these some other plain way.

**What these limits do not stop.** A module's code runs inside your station, so only add modules from someone you trust.

- Someone who sets out to can hide what their code does from the build check, and then read the host's secrets or connect anywhere.
- A module's screens run in the page of whoever is looking. On an admin's screen it can do what that admin can.
- A module that asks to act as any account can do nearly everything an admin can.
- A module sees the visitor's address on a request, and its screens can call any part of the app, not only what the list says.
- Its code is loaded even while it is switched off, and a broken one can stop the whole station. Redeploy without it.

If a module gets in your way on screen, open the page with `?modules=off` at the end of the address. No module draws until you load a page without it, so you can sign in and switch it off.

## Likes (`reactions`)

Listeners like or dislike the track playing, or a replay. Admins see the counts in the Library. Jingles cannot be voted on.

Settings: 20 votes per minute; at most 5 votes a day from one address on one track.

## Song requests (`requests`)

Listeners search and ask for songs from the playlists you open to requests (choose them in the module's settings). DJs see waiting requests in the Studio.

Settings: play requests automatically when no DJ is live (on); one request per visitor every 30 minutes, and 2 minutes between any two; a song is refused if heard in the last 120 minutes, an artist if heard in the last 30; 20 waiting at most, dropped after 6 hours; 3 waiting requests added to the music at once; 500 playlists listed; visitors reuse the "requests open" answer for 60 seconds.

## Chat (`chat`)

A public text chat on Home and in the Studio. A DJ writes under their account name. DJs delete messages and mute people. The page asks for new messages every few seconds, so it is not instant.

Settings: messages up to 300 characters, names up to 30; last 50 shown, kept 24 hours; mutes last 30 days; look every 10 seconds, or 60 when quiet; 5 messages per minute; after a failed look the wait doubles, up to 5 minutes, spread by 25%.

## Reports (`reports`)

Listeners report a problem with the sound, the mix or a track. Admins read reports and mute senders on the Listeners page.

Settings: notes up to 500 characters; kept 90 days, 500 at most; 3 reports per 10 minutes. Muting can be got round by someone who changes address and clears their browser data.

## Lyrics (`lyrics`)

Shows the words of the song playing (not on low-power devices). Upload LRC, TTML or plain text for a track in the Library. Songs without a file are looked up on lrclib.net, which receives the title, artist, album and length. You can turn that off.

Settings: lrclib lookup (on), 5 second wait, look again after 30 days if nothing was found; files up to 50,000 characters; browsers reuse the words for 5 minutes.

## Listener figures (`analytics`)

Shows how many people listen, the peak, hours listened and rough parts of the world, on the Listeners page. No names or addresses are kept. Replays are not counted.

Settings: each playing device reports every 5 minutes; kept 90 days. Each report costs a request and a database write, so a shorter period uses more of a free plan.

## Smarter Auto-DJ (`adaptive-autodj`)

Needs **Likes** and **Listener figures**. The Auto-DJ picks liked songs more often and disliked ones less, more strongly in busy hours. It has no screen besides its settings.

Settings: how much likes count (50%), extra in busy hours (50%), days used to judge a busy hour (7), votes needed before a score is trusted (5).

## Call-ins (`call-ins`)

Needs live voice set up (Admin, Settings, Voice). During a live show the DJ turns "Take calls" on; a listener asks to speak; the DJ puts them on air, mutes them or ends the call. Calls can be recorded with the show, and callers are told so.

Settings: 10 waiting at most, 2 on air at once, calls up to 10 minutes.

Limits: not tried on a real voice provider. The DJ's Mute is not yet certain to hold against a caller who has changed the page's code; **End call** removes them.

## Webhooks (`webhooks`)

Tells Discord or your own service what the station is doing. Events and the message format: [INTEGRATING.md](../INTEGRATING.md#webhooks).

Settings: 5 addresses at most; looks for news at most every 30 seconds, and only while the station is being used; 4 tries per message, never more than 6 hours apart; 3 new songs announced at once; a "Now playing" older than 5 minutes is dropped. Listener milestones need **Listener figures**.

## AI control (`mcp`)

Lets an AI app such as Claude or ChatGPT run parts of the station, with the rights of your account: there is nothing to tick, because the AI app asks you about its actions. It cannot make accounts or keys, change sign-in names or passwords, reach backups, install anything, change storage, outside service keys or the sign-in and security settings, or delete songs for good. Uploading audio and going live happen in your browser; it gives you the link. Listener accounts cannot connect. How to connect: [INTEGRATING.md](../INTEGRATING.md#ai-apps-mcp).

Settings: access renewed every 60 minutes; an app unused for 30 days is disconnected; 10 connections at most; public address (only if apps cannot connect). Not tried with a real AI app.

## Legal (`compliance`)

Needs **Listener figures**. Limits how often an artist or album may play, downloads play reports, takes a song off the air after a copyright complaint, records counter-notices, shows a copyright contact and can refuse listeners from chosen countries.

- Play limits start at 0 (off). A button fills in the US webcasting limits.
- Report files: spreadsheet (CSV), SoundExchange (US), tab-separated, JSON and total listening hours. There is no special format for other societies. A report covers 92 days at most, and listener counts go back only as far as Listener figures keeps them.
- Visitors reuse the copyright contact for 5 minutes (a setting).
- Countries: Cloudflare says where a visitor is. On other hosts your proxy must send a header, and you give its name.

A song stays off the air when this module is switched off or removed; an admin can then put it back from its Library panel. Only this module takes songs off.

These are tools, not legal advice. Check what your country requires.

## Import (`importers`)

Moves a station from AzuraCast (using its address and an API key), and makes access keys so another program can upload music. See [adding music from a program](../INTEGRATING.md#adding-music-from-a-program).

Settings: 5 keys at most; 2 songs moved at once. Moving from an AzuraCast backup file is planned for later. Not tried against a real AzuraCast.
