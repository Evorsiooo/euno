# Putting your station on another website

Any website can show your station's player. You paste a small snippet; the station does the rest.

## The player (iframe)

Replace `https://radio.example.com` with your station's address and paste this where you want the player:

```html
<iframe
  src="https://radio.example.com/embed"
  title="Radio player"
  width="100%"
  height="120"
  style="border: 0; max-width: 640px;"
  allow="autoplay"
  loading="lazy"
></iframe>
```

- It is one compact row (track, mode, Play, "Open station") and works from 320 px wide. You choose the frame size.
- The theme (light, dark or follow the visitor's device) and how often it refreshes (every 15 seconds by default; a longer time uses fewer requests) are admin settings in the `embed` group.
- While the page is in a background tab the player stops asking the station for updates.

## The now-playing data

Your own page can read what is on air without the iframe:

```
GET https://radio.example.com/api/now-playing
```

It answers with JSON: `mode` (`live`, `auto_dj` or `offline`), `voiceLive`, and `track` (`title` and `artist`, or `null`). It is public, cached and open to every website, so reading it from a page needs no sign-in. Most requests are answered from the cache, but a request that reaches the station's server still counts against a free hosting plan, so please read it no more often than every 15 seconds, and only while your page is visible. A longer interval protects the free plan. A query string does not change the answer.

## What is not settled yet (UNKNOWN until a real run)

- Whether your host lets other sites frame `/embed`. This repository sets no frame-blocking header; a host or proxy in front of the station may add one.
- How phones treat audio that starts inside a frame.
- The Play button inside the frame arrives with the schedule route (Phase 4 step 3); until then the frame shows what is on air with an "Open station" link.

If the station has its bot check switched on, a player of your own on another website cannot join live voice (the music is unaffected). The iframe player is not affected.

## Sign your site's users in to the station

If you run the station and another website, people signed in there can be signed in to the station without a second password.

1. Set `CROSS_ORIGIN_SSO_SECRET` on the station's host (32 characters or more) and give your website's server the same value. Never put it in a web page.
2. Your server makes a JSON Web Token signed with HS256 and that secret:

| Claim | Value |
|---|---|
| `iss`, `aud` | `euno`, `euno-api` (or your `CROSS_ORIGIN_SSO_ISSUER` and `_AUDIENCE`) |
| `sub` | your own id for the person |
| `role` | `admin`, `dj` or `listener` |
| `channels` | `"all"` |
| `iat`, `exp` | now, and when the sign-in should end (seconds) |

3. Send the person to `https://<station>/sign-in/sso#token=<the token>`. They press "Continue".

Their session ends at `exp` at the latest (and at the station's session lifetime). Make `exp` as short as suits you: until it passes, the same token works again.
