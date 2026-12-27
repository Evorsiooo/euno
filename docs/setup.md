# Set up your station

This guide goes from nothing to a station on air. Setting it up needs no code. Much of the same text opens inside your station, on the pages it is about.

Choose where your station will live:

- **Cloudflare** (recommended): free to start, nothing to install, all in your web browser.
- **Your own server**: a rented or home computer that runs Docker.

The steps at Cloudflare and other companies come from their own help pages, read on 2026-12-27 and linked at each step. Their screens change now and then.

## Put it online with Cloudflare

You need a free [Cloudflare account](https://dash.cloudflare.com/sign-up) and a free [GitHub account](https://github.com/signup).

First think of a **setup code**: any private text, long enough that nobody would guess it. You type it once, to create your admin account.

1. Press the button below and sign in to Cloudflare and GitHub when asked.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Evorsiooo/euno)

2. Keep the names it suggests. If it asks for `SETUP_CODE`, type your setup code.
3. Press the button that creates and deploys, and wait until it finishes. It copies Euno into your GitHub account and creates the database for you ([Cloudflare's guide](https://developers.cloudflare.com/workers/platform/deploy-buttons/)).
4. If it did not ask for the setup code, add it now: in the [Cloudflare dashboard](https://dash.cloudflare.com/) open **Workers & Pages**, your station, **Settings**, then **Variables and Secrets**. Press **Add**, choose type **Secret**, name it `SETUP_CODE`, type your code and press **Deploy** ([Cloudflare's guide](https://developers.cloudflare.com/workers/configuration/secrets/)).
5. Your station has an address ending in `workers.dev`, shown in the dashboard. Keep it.

## Put it online on your own server

You need a server with [Docker](https://docs.docker.com/engine/install/) and a domain name (such as `radio.example.com`) whose DNS points to it. Ports 80 and 443 must be open. HTTPS is set up for you ([how Caddy does it](https://caddyserver.com/docs/automatic-https)); without HTTPS you cannot sign in.

On the server, run these lines. Put your own domain in the third one. If Docker says "permission denied", put `sudo` in front of the `docker` lines.

```bash
git clone https://github.com/Evorsiooo/euno.git
cd euno
echo "DOMAIN=radio.example.com" > .env
docker compose up -d
```

This needs Docker Compose 2.24 or newer; a current Docker install has it. The first run takes a few minutes. Then read your setup code:

```bash
docker compose logs euno | grep "setup code"
```

A new code is made at each start until an admin exists, so use the **last** line. To choose the code yourself instead, add a line `SETUP_CODE=your-private-text` to the `.env` file and run `docker compose up -d` again. A server at home also needs your router to send ports 80 and 443 to it.

Your music and database are kept in a Docker volume named `euno-data`. To save a copy of it into the folder you are in:

```bash
docker compose stop euno
docker run --rm -v euno-data:/data -v "$PWD":/backup alpine tar czf /backup/euno-backup.tar.gz -C /data .
docker compose start euno
```

Then move `euno-backup.tar.gz` somewhere off the server. To put a copy back, first copy `euno-backup.tar.gz` into the `euno` folder again, then:

```bash
docker compose stop euno
docker run --rm -v euno-data:/data -v "$PWD":/backup alpine sh -c "tar tzf /backup/euno-backup.tar.gz > /dev/null && rm -rf /data/* && tar xzf /backup/euno-backup.tar.gz -C /data"
docker compose start euno
```

## Create the first admin

1. Open your station's address and add `/setup` at the end, for example `https://your-site.example/setup`.
2. Type your setup code, then choose a username and a password.

There is no email, so keep the password somewhere safe. The setup code stops working once an admin exists.

## Finish the checklist

After you sign in, the **Overview** page lists what is left. Each step ticks itself when done. Pages that need something from outside have a **How to set this up** button.

1. **Name your station**: the name, tagline and time zone.
2. **Storage**: where your music files are kept. Your own server already has this.
3. **Limits**: tick the free plans you use, so Euno warns you before a free allowance runs out.
4. **Upload tracks**.
5. **Fallback playlist**: the music that plays when nothing else is on.
6. **Test broadcast**: go live for a minute. To talk on air you also need a voice service.

## Name your station

Type your station's name and tagline, and pick your time zone. Show times on the schedule use this zone. Listeners see the name on every page. Then press **Save changes**. The logo can wait.

## Add storage for your music

Skip this on your own server unless you want files kept somewhere else: the server's disk is already in use.

Storage is a folder at an outside company where your music files sit. Euno works with any storage that speaks "S3", a common way of talking to file storage. The steps below use **Cloudflare R2**, which has a free monthly allowance. In your station they are shown inside **Add storage**.

### 1. Make a bucket

A bucket is your folder.

1. In the [Cloudflare dashboard](https://dash.cloudflare.com/) open **R2 object storage**. The first time, Cloudflare asks you to add R2 to your account through a checkout page; it may ask for a payment card ([Cloudflare's guide](https://developers.cloudflare.com/r2/get-started/)).
2. Press **Create bucket**, give it a name such as `my-station`, and create it.

### 2. Give it a public address

Listeners download music from this address.

1. Open your bucket, then **Settings**.
2. If your domain is in Cloudflare: under **Custom Domains** press **Add**, type a name such as `media.example.com`, then **Continue** and **Connect Domain**.
3. No domain: under **Public Development URL** press **Enable** and type `allow` to confirm. Cloudflare limits this address and means it for trying things out, not for a real audience ([Cloudflare's guide](https://developers.cloudflare.com/r2/buckets/public-buckets/)).
4. Copy the address, starting with `https://`.

### 3. Let your station use it

A browser blocks your site from the bucket until the bucket says it is allowed. This is called a CORS rule.

1. In the bucket's **Settings**, under **CORS Policy**, press **Add CORS policy**.
2. Choose the **JSON** tab, replace what is there with this rule, and save ([Cloudflare's guide](https://developers.cloudflare.com/r2/buckets/cors/)).

```json
[{ "AllowedOrigins": ["https://your-site.example"], "AllowedMethods": ["GET", "PUT"], "AllowedHeaders": ["content-type", "if-none-match", "range"] }]
```

The rule must hold your station's own address. The copy shown inside your station already has it. If your station later moves, change the rule too.

### 4. Make a key

The key is the password your station uses to put files in the bucket.

1. Go back to **R2 object storage**. Next to **API Tokens**, press **Manage**.
2. Press **Create Account API token** (or **Create User API token**).
3. For permissions choose **Object Read & Write**, limit it to your bucket, and create it ([Cloudflare's guide](https://developers.cloudflare.com/r2/api/tokens/)).
4. Copy the **Access Key ID** and the **Secret Access Key** now. The secret is shown only once.

### 5. Add it to your station

In your station open **Settings**, **Storage**, and press **Add storage** (you may be there already). Choose **Cloudflare R2** and type:

- **Account ID**: in Cloudflare, press Ctrl+K (Cmd+K on a Mac), type "Copy account ID" and pick it ([Cloudflare's guide](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)).
- **Bucket**: the bucket's name.
- **Public address**: the address from step 2.
- **Access key ID** and **Secret access key**: from step 4.

For another company, or an R2 bucket kept in a special region (such as the EU), choose **Other S3 storage** and copy the service address and region from their help pages.

Then press **Test connection**, upload one song in the **Library**, open it and press **Preview**. If it does not play, check the public address and the CORS rule.

## Choose your limits

Free plans stop or charge after a certain use each month. Tick the free plans you use (or **Select all free plans**) and press **Use these limits**. Euno then counts its own use and warns you early. The numbers Euno counts can differ from your provider's figures.

## Make a fallback playlist

1. Upload some tracks in the **Library** first.
2. Open **Playlists**, press **New playlist**, give it a name and set **How it plays** to **Fallback**.
3. Save it, then add at least one track. Add many, so listeners do not hear the same songs too often.

## Add your music and go on air

1. Open **Library** and press **Add tracks**, or drag files onto the page. Keep the page open until every file is done.
2. Make the fallback playlist (above).
3. Open your station in another window and press Play to check that you hear music.
4. To test a broadcast, under **Studio** open **Live**, press **Go live** and confirm. Listen in the other window, then press **End broadcast**. Music takes over again.

## Set up live voice

Without this, music plays but nobody can talk on air. Set up one service. You can add more: when the first runs low, the station moves to the next. In your station open **Settings**, **Voice**, open a service, type its details and press **Save changes**.

None of these has been tried by Euno on a real account yet.

### Daily (the fewest steps)

1. Make an account at [Daily](https://dashboard.daily.co/).
2. Open **Developers** and copy the **API key** ([Daily's guide](https://docs.daily.co/docs/rest-api/authentication)). Only an account admin can see it.
3. Paste it under **Daily voice**.

### LiveKit

1. Make a project at [LiveKit Cloud](https://cloud.livekit.io/).
2. Create an API key for that project. Copy the key and the secret; the secret is shown only once ([LiveKit's guide](https://docs.livekit.io/reference/api/projects/keys/)).
3. Copy the project address that starts with `wss://`.
4. Paste all three under **LiveKit voice**.

### Cloudflare

1. In the Cloudflare dashboard open **RealtimeKit** and press **Create App** ([Cloudflare's guide](https://developers.cloudflare.com/realtime/realtimekit/quickstart/)). Copy the app's ID.
2. A new app comes with ready-made presets (sets of permissions). In the preset editor, make four of the **Audio** type, one each for the host, a co-host, a guest and a listener ([Cloudflare's guide](https://developers.cloudflare.com/realtime/realtimekit/concepts/preset/)). Hosts, co-hosts and guests may speak; listeners only listen.
3. Make an API token with the permission **Realtime Admin** ([Cloudflare's guide](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/)).
4. Copy your account ID (press Ctrl+K, type "Copy account ID").
5. Paste the account ID, app ID, token and the four preset names under **Cloudflare voice**.

## Use your own web address

This is optional.

- **Cloudflare:** your domain must be in your Cloudflare account. Open **Workers & Pages**, your station, **Settings**, **Domains & Routes**, **Add**, **Custom Domain**, type the name and confirm ([Cloudflare's guide](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)). Then change the address in your bucket's CORS rule.
- **Your own server:** you set it with `DOMAIN` when you started it.

## Turn on the bot check

This is optional. It stops automated programs from guessing passwords. It uses Cloudflare Turnstile, which is free and works wherever your station runs.

1. In the Cloudflare dashboard open **Turnstile** and press **Add widget**.
2. Give it a name, add your station's address under hostnames, keep the mode **Managed**, and create it ([Cloudflare's guide](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/)).
3. In your station open **Settings**, **Advanced**, **Bot check**. Paste the **Site key** and **Secret key**, press **Save changes**, then type your Euno password in the window that opens.
4. Then, on the same page, open **Security**, switch the bot check on and press **Save changes**.

If wrong keys ever lock you out: on your own server add the line `BOT_CHECK=off` to the `.env` file and run `docker compose up -d`; on Cloudflare add a variable named `BOT_CHECK` with the value `off`, the same way as the setup code. Sign in, fix the keys, then remove it.

## Sign in with another account

This is optional, and only useful if your people already have accounts somewhere (an "OAuth" or "OpenID Connect" provider).

1. At that provider, register your station and give this return address: `https://your-site.example/api/auth/external/callback`.
2. In your station open **Settings**, **Advanced**, **Sign in with another account**. Type the client ID and secret they give you, either the issuer address or the three addresses. Press **Save changes**, then type your Euno password in the window that opens.
3. To decide who becomes an admin or DJ, name the field that holds a person's role and the values that count.

## Add your DJs and make it yours

None of this is needed to be on air.

- **DJs and helpers:** open **DJs and users**, press **New user**, choose a username, password and role, and pass them on yourself (there is no email). A **DJ** can only use the studio. A **Music manager** can also change the Library, playlists and schedule.
- **Logo:** on **Settings**, **Station**, add your logo.
- **Colours and lettering:** **Settings**, **Appearance**.
- **What visitors see first:** **Settings**, **Homepage**.
- **Extra features** such as song requests: **Settings**, **Modules**.

## Keep your station up to date

Admin shows **Update available** when there is a new version.

- **Cloudflare:** open **Settings**, **Updates**. The page walks you through installing it with a button. This has not been tried on a real station yet.
- **Your own server with Docker:** run these in the `euno` folder, with the version the notice names:

```bash
git fetch --tags
git checkout v1.2.3
docker compose up -d --build
```

On a Docker server, ignore **Installing from Admin** on the Updates page; it does not update this server.

Other setups, and doing it by hand: [sync your repo](https://github.com/Evorsiooo/euno/blob/main/docs/sync-your-repo.md).

## Install updates and modules from Admin

On a server you started with `npm run serve` this already works and needs no key. With Docker, skip this section. On Cloudflare you set it up once, under **Settings**, **Updates**, and it covers both updates and modules.

### The repository

This is your station's copy of Euno on GitHub. In it, open **Settings**, **Actions**, **General** and allow actions. A check runs only when you install something. Then type its name here.

### The key

1. [Make a key on GitHub](https://github.com/settings/personal-access-tokens/new?name=Euno+installs&contents=write&pull_requests=write&actions=read&statuses=read&expires_in=366).
2. Under **Repository access** choose **Only select repositories** and pick your station's.
3. The rest is filled in: Contents and Pull requests (read and write), Actions and Commit statuses (read). Create it and paste it here.

## If something does not work

- **The setup code is refused:** check you typed it exactly, that it is the newest one, and that no admin exists yet.
- **You forgot your password:** another admin can give you a reset code. With no other admin, see "Lost the only admin".
- **A track uploads but does not play:** check the storage's public address and CORS rule.
- **Settings read at start**, for people who run the server: [the full list](https://github.com/Evorsiooo/euno/blob/main/docs/architecture/multi-host.md).

## Lost the only admin

This removes the admin accounts, so you can create a new one at `/setup`. Your music and settings stay.

- **Cloudflare:** in the dashboard open your database (**D1**, `euno-db`), then **Console**, paste `DELETE FROM users WHERE role = 'admin';` and press **Execute**. Your setup code works again.
- **Your own server:** run these, then read the new setup code from the log as before.

```bash
docker compose exec euno node -e "require('@libsql/client').createClient({url:'file:/app/data/euno.db'}).execute('DELETE FROM users WHERE role=\'admin\'')"
docker compose restart euno
```
