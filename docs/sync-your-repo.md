# Sync your repo (how to update your station)

Euno never updates your site by itself. When Admin shows **Update available**, bring the new code into your own copy of the repository, then redeploy.

**Your own server set up with `docker compose`?** Use the three commands under [Keep your station up to date](setup.md#keep-your-station-up-to-date) instead of this page.

## 1. Read the release notes

They are in the notice and on the release page it links to. Look for anything you have to do by hand.

## 2. Bring in the new code

Merge the tag of the release named in the notice, so you get exactly what the notice describes. This is the same for a fork and for a plain copy. Do not use GitHub's **Sync fork** button: it brings the newest code, including changes that are not released yet.

On your computer, with your own tag in place of `v1.2.3`:

```bash
git clone <address of your repository>
cd <its folder>
git remote add upstream https://github.com/Evorsiooo/euno.git
git fetch upstream --tags
git merge v1.2.3
git push
```

If git says the histories are unrelated, add `--allow-unrelated-histories` to the merge line. UNKNOWN: whether a copy made by the Cloudflare deploy button shares history with Euno; a first real deploy settles it.

## 3. If there are conflicts

- Keep your own values in `wrangler.jsonc`: the deploy button writes your database name and id there ([Cloudflare's guide](https://developers.cloudflare.com/workers/platform/deploy-buttons/), read 2026-12-21).
- Keep your own changes in `app/custom/`, and check that they still work.

## 4. Redeploy

Deploy as you did the first time. On Cloudflare with the deploy button, Workers Builds builds your repository; if a push does not start a build, run `npm run build` then `npx wrangler deploy`, or start a build in the Cloudflare dashboard. On a repository connected by hand in the dashboard, a push does start a build (seen 2026-12-26). UNKNOWN: the same for a copy made by the deploy button.

In a container you started yourself with `docker run`, build the image again (`docker build -t euno .`) and start a new container with the same data volume and settings. With `docker compose`, see the line at the top.

The database updates itself on the first request after a deploy (on Node, at start). You do not run migrations.

## 5. Check

Open Admin. The notice should be gone. Sign in and play a track.
