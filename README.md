# Euno

Euno is a web radio station you host yourself. It has a public player, a schedule, a live DJ studio and an admin area. It runs without a server that you keep running: it can live on Cloudflare's free tier, or in a container.

It is source-available under FSL-1.1-MIT. Each release becomes MIT after two years.

## What it does

- **Listeners:** press Play and hear the same thing at the same time, with crossfades. They see the schedule, recent tracks and replays of past shows. Other websites can [embed the player](INTEGRATING.md).
- **Auto-DJ:** plays your playlists when nobody is live.
- **DJs:** go live from the browser with two decks, a crossfader, the microphone, jingle pads, a queue and co-hosts.
- **Admins:** upload music (mp3 and m4a; WAV, FLAC, Ogg and WebM are converted in the browser), make playlists and shows, manage accounts, storage, usage limits and the station's look.
- **Extras you can switch on:** likes, song requests, chat, lyrics, call-ins, listener figures, webhooks, AI control, legal tools, import and more. See [modules](modules/README.md).

Accounts use a username and password. Euno sends no email: an admin gives a reset code. Chat and studio control ask the server every few seconds (no WebSockets). Live voice goes through Cloudflare, Daily or LiveKit.

## What is not tested yet

The code is covered by automated tests, in Chromium and WebKit. The following has **never** been run for real:

- a deploy on any host other than Cloudflare (there, one deploy by hand has been made: pages and the database work; uploads and playback are not tried), and a Docker build;
- a real voice provider, so live voice, co-hosts and call-ins are untested;
- uploads and playback from a real storage service (R2 or S3), or a Turso database;
- real phones, real Safari, Firefox, or a screen reader;
- a move from a real AzuraCast station.

Some planned items are still open. The [roadmap](docs/roadmap.md) lists every one.

## Try it on your computer

You need Node 22.

```bash
npm ci
echo 'SETUP_CODE=pick-any-private-text' > .dev.vars
npm run dev
```

Open the address it prints, go to `/setup` and create the first admin with your code. This uses a local copy of Cloudflare's database. Uploading music needs a storage service (see below).

## Put it on Cloudflare

You need a Cloudflare account.

**With the button** (the repository it copies must be public):

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Evorsiooo/euno)

It copies the code to your Git account, creates the database (D1) and the Durable Object, then builds and deploys ([Cloudflare's guide](https://developers.cloudflare.com/workers/platform/deploy-buttons/), read 2026-12-23).

**By hand:**

```bash
npm ci
npx wrangler login
npx wrangler d1 create euno-db        # put the id it prints in wrangler.jsonc (database_id)
npm run build
npx wrangler deploy
```

**Already deployed by hand, and want pushes to deploy by themselves?** Put your own copy of the code, with your values in `wrangler.jsonc`, in a Git repository (a private one is fine). In the Cloudflare dashboard, open your Worker, then Settings, Builds, **Connect**. Use the build command `npm run build` and the deploy command `npx wrangler deploy`; the Worker's name must match `name` in `wrangler.jsonc` ([Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/), read 2026-12-26). Your database and settings stay. On GitHub, you can turn Actions off in your copy so Euno's tests don't run there.

To use your own domain (it must be in the same Cloudflare account), add `"routes": [{ "pattern": "radio.example.com", "custom_domain": true }]` to `wrangler.jsonc` before the last step.

**Then, either way:**

1. Save a setup code: `npx wrangler secret put SETUP_CODE`.
2. Open your site at `/setup` and create the first admin.
3. For music uploads, add a storage in Admin, Settings, Storage: any S3-compatible bucket, for example Cloudflare R2. At your provider, create the bucket, give it a public address and access keys, and add this CORS rule, with your site's address, then type the details on the page:
   ```json
   [{ "AllowedOrigins": ["https://your-site.example"], "AllowedMethods": ["GET", "PUT"], "AllowedHeaders": ["content-type", "if-none-match", "range"] }]
   ```

**Updating a site that kept storage keys on the host** (`R2_*` or `S3_*` values): on its first start the new version copies a complete set of them (all of `R2_*`'s five, or `S3_*`'s six) into Admin, Settings, Storage, as "Main storage", and ignores them after that. Check that it is listed there, then delete those values from the host.

The database sets itself up on the first request. Do not run `wrangler d1 migrations apply`: it fails on a database the app has already set up.

## Run it in a container or on Node

```bash
docker build -t euno .
docker run -p 8080:8080 -v euno-data:/app/data -e SETUP_CODE=your-private-text euno
```

Without Docker:

```bash
npm ci
npm run build:node
SETUP_CODE=your-private-text npm run serve
```

`serve` lets Admin install updates and modules by itself. `npm run start:node` runs the same server without that.

It listens on port 8080 and keeps its database in `data/euno.db` and its audio and pictures in `data/media/`. Back up both; in Docker both are on the volume.

- Use it over HTTPS. For a plain `http://` test on another machine, set `SESSION_COOKIE_SECURE=false`.
- Files served from this server's disk (`/media`) have no rate limit of their own; add one in your proxy if you need it.
- Behind a proxy, set `CLIENT_ADDRESS_HEADER`, or all visitors share one rate limit.
- No storage setup is needed. Uploads stop at 10 GB until you raise the cap in Admin, Settings, Storage.
- To keep files in S3-compatible storage instead, add it on the same page and switch off new uploads for "This server". The bucket needs the CORS rule shown above. On a host that throws its disk away at restarts, this is required, or the files are lost.
- A proxy in front must accept request bodies as large as your largest track (100 MB unless changed).
- Running more than one copy needs a shared database; say how many with `INSTANCE_COUNT`. The disk is then not used, so add a storage on the Storage page.

## Settings

Keys for storage, voice, sign-in and the bot check are typed on the site and saved encrypted. Only what the site needs before it can run is set on the host. All of it is optional, but without `SETUP_CODE` you cannot create the first admin. The full list is in [Settings read at start](docs/architecture/multi-host.md). A bad value there stops the app from serving until you fix it.

An older install that set voice, sign-in or bot check values on the host has them copied to the site on its first start; delete them from the host afterwards.

Everything else (names, colours, limits, timings) is changed in Admin, Settings.

## Updating

Euno never changes your site by itself. Admin shows **Update available** when there is a new release (you can turn this off). You can then install it from Admin or by hand: see [sync your repo](docs/sync-your-repo.md).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | local development server |
| `npm run build` | build for Cloudflare |
| `npm run build:no-modules` | build without any optional module |
| `npm run build:node`, `start:node` | build and run the Node server |
| `npm run serve` | run the built Node server, with installs from Admin |
| `npm run build:client` | build the client library into `dist/sdk/` |
| `npm run typecheck`, `lint`, `lint:styles` | code checks |
| `npm test`, `npm run test:workerd` | unit tests; tests in the Workers runtime |
| `npm run test:e2e` | browser tests (Playwright) |
| `npm run test:mutation` | mutation tests (slow) |
| `npm run deploy:dry-run` | package for Cloudflare without deploying |

## More

- [Put your station on another website, or connect programs](INTEGRATING.md)
- [Make it your own](CUSTOMIZING.md)
- [Modules](modules/README.md) and [the client library](packages/client/README.md)
- [How the code is organised](docs/architecture.md), [features](docs/features.md), [decisions](docs/decisions/README.md)
- [Contributing](CONTRIBUTING.md)

## License

[FSL-1.1-MIT](LICENSE). The browser software that converts audio has its own licences: [third-party notices](public/third-party-notices.txt).
