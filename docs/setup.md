# Set up your station

This guide goes from nothing to a station on air. You do not need to write code. The same text opens inside your station, on the pages it is about.

Choose where your station will live:

- **Cloudflare** (recommended): free to start, nothing to install, all in your web browser.
- **Your own server**: a rented or home computer that runs Docker.

Cloudflare, your own server and the outside services below change their screens now and then. If a button is not where this guide says, their own help pages are linked at each step.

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

On the server, run these three lines. Put your own domain in the last one.

```bash
git clone https://github.com/Evorsiooo/euno.git
cd euno
DOMAIN=radio.example.com docker compose up -d
```

The first run takes a few minutes. Then read your setup code:

```bash
docker compose logs euno
```

Look for the line that starts with `euno: setup code`. To choose the code yourself instead, add `SETUP_CODE=your-private-text` in front of `docker compose`.

Your music and database are kept in a Docker volume named `euno-data`. Back it up.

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

Type your station's name and tagline, and pick your time zone. Show times on the schedule use this zone. Listeners see the name on every page. The logo can wait.

## Add storage for your music

Skip this on your own server unless you want files kept somewhere else: the server's disk is already in use.

Storage is a folder at an outside company where your music files sit. Euno works with any storage that speaks "S3", a common way of talking to file storage. The steps below use **Cloudflare R2**, which has a free monthly allowance.

### 1. Make a bucket

A bucket is your folder.

1. In the [Cloudflare dashboard](https://dash.cloudflare.com/) open **R2 object storage**. The first time, Cloudflare asks you to add R2 to your account through a checkout page; it may ask for a payment card ([Cloudflare's guide](https://developers.cloudflare.com/r2/get-started/)).
2. Press **Create bucket**, give it a name such as `my-station`, and create it.

### 2. Give it a public address

Listeners download music from this address.

1. Open your bucket, then **Settings**.
2. If your domain is in Cloudflare: under **Custom Domains** press **Add** and type a name such as `media.example.com`.
3. No domain: under **Public Development URL** press **Enable**. Cloudflare limits this address and means it for trying things out, not for a real audience ([Cloudflare's guide](https://developers.cloudflare.com/r2/buckets/public-buckets/)).
4. Copy the address, starting with `https://`.

### 3. Let your station use it

A browser blocks your site from the bucket until the bucket says it is allowed. This is called a CORS rule.

1. In the bucket's **Settings**, under **CORS Policy**, press **Add CORS policy**.
2. Choose the **JSON** tab, replace what is there with this rule, and save ([Cloudflare's guide](https://developers.cloudflare.com/r2/buckets/cors/)).

```json
[{ "AllowedOrigins": ["https://your-site.example"], "AllowedMethods": ["GET", "PUT"], "AllowedHeaders": ["content-type", "if-none-match", "range"] }]
```

If your station later moves to another address, change the address in the rule too.

### 4. Make a key

The key is the password your station uses to put files in the bucket.

1. Go back to **R2 object storage**. Next to **API Tokens**, press **Manage**.
2. Press **Create Account API token** (or **Create User API token**).
3. For permissions choose **Object Read & Write**, limit it to your bucket, and create it ([Cloudflare's guide](https://developers.cloudflare.com/r2/api/tokens/)).
4. Copy the **Access Key ID** and the **Secret Access Key** now. The secret is shown only once.

### 5. Add it to your station

In your station open **Settings**, **Storage**, and press **Add storage**. Choose **Cloudflare R2** and type:

- **Account ID**: in Cloudflare, press Ctrl+K (Cmd+K on a Mac), type "Copy account ID" and pick it ([Cloudflare's guide](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)).
- **Bucket**: the bucket's name.
- **Public address**: the address from step 2.
- **Access key ID** and **Secret access key**: from step 4.

For another company, choose **Other S3 storage** and copy the service address and region from their help pages.

Then press **Test connection**, upload one song in the Library and press Play on it. If it does not play, check the public address and the CORS rule.

## Choose your limits

Free plans stop or charge after a certain use each month. Tick the free plans you use (or **Select all free plans**) and confirm. Euno then counts its own use and warns you early. The numbers Euno counts can differ from your provider's figures.

## Make a fallback playlist

1. Upload some tracks in the **Library** first.
2. Open **Playlists**, make one, and choose the kind **Fallback**.
3. Add at least one track. Add many, so listeners do not hear the same songs too often.

## Set up live voice

Without this, music plays but nobody can talk on air. Set up one service. You can add more: when the first runs low, the station moves to the next. In your station open **Settings**, **Voice**, open a service, and type its details.

None of these has been tried by Euno on a real account yet.

### Daily (the fewest steps)

1. Make an account at [Daily](https://dashboard.daily.co/).
2. Open **Developers** and copy the **API key** ([Daily's guide](https://docs.daily.co/docs/rest-api/authentication)). Only an account admin can see it.
3. Paste it under **Daily voice**.

### LiveKit

1. Make a project at [LiveKit Cloud](https://cloud.livekit.io/).
2. In the project's settings, create an API key. Copy the key and the secret; the secret is shown only once.
3. Copy the project address that starts with `wss://`.
4. Paste all three under **LiveKit voice**.

### Cloudflare

1. In the Cloudflare dashboard open **RealtimeKit** and press **Create App** ([Cloudflare's guide](https://developers.cloudflare.com/realtime/realtimekit/quickstart/)). Copy the app's ID.
2. In the app's preset editor, make four presets of the **Audio** type, one each for the host, a co-host, a guest and a listener. Hosts, co-hosts and guests may speak; listeners only listen.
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
3. In your station open **Settings**, **Advanced**, **Bot check**. Paste the **Site key** and **Secret key** and type your password.
4. Then, on the same page, open **Security** and switch the bot check on.

If wrong keys ever lock you out, set `BOT_CHECK` to `off` where your setup code is set, sign in, fix the keys, then remove it.

## Sign in with another account

This is optional, and only useful if your people already have accounts somewhere (an "OAuth" or "OpenID Connect" provider).

1. At that provider, register your station and give this return address: `https://your-site.example/api/auth/external/callback`.
2. In your station open **Settings**, **Advanced**, **Sign in with another account**. Type the client ID and secret they give you, and either the issuer address or the three addresses.
3. To decide who becomes an admin or DJ, name the field that holds a person's role and the values that count.

## Keep your station up to date

Admin shows **Update available** when there is a new version. Follow [sync your repo](https://github.com/Evorsiooo/euno/blob/main/docs/sync-your-repo.md).

## If something does not work

- **The setup code is refused:** check you typed it exactly, and that no admin exists yet.
- **You forgot your password:** another admin can give you a reset code. If there is no other admin, see [decision 4](https://github.com/Evorsiooo/euno/blob/main/docs/decisions/0004-control-plane-concurrency-and-auth.md).
- **A track uploads but does not play:** check the storage's public address and CORS rule.
- **Settings read at start**, for people who run the server: [the full list](https://github.com/Evorsiooo/euno/blob/main/docs/architecture/multi-host.md).
