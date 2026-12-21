# Sync your repo (how to update your station)

Euno never updates your site by itself. When Admin shows **Update available**, bring the new code into your own copy of the repository, then redeploy.

## 1. Read the release notes

They are in the notice and on the release page it links to. Look for anything you have to do by hand.

## 2. Bring in the new code

Merging the release tag brings exactly what the notice describes.

**If GitHub shows your repository as a fork** (this brings the newest code, which can include changes not yet released): open it on GitHub, choose **Sync fork**, then **Update branch** ([GitHub's guide](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/working-with-forks/syncing-a-fork), read 2026-12-21). If GitHub reports conflicts, it offers a pull request to resolve them.

**Otherwise** (a plain copy), use git on your computer:

```bash
git clone <address of your repository>
cd <its folder>
git remote add upstream https://github.com/Evorsiooo/euno.git
git fetch upstream --tags
git merge v1.2.3   # the tag of the release in the notice
git push
```

If git says the histories are unrelated, add `--allow-unrelated-histories` to the merge line. UNKNOWN: whether a copy made by the Cloudflare deploy button shares history with Euno; a first real deploy settles it.

## 3. If there are conflicts

- Keep your own values in `wrangler.jsonc`: the deploy button writes your database and bucket names and ids there ([Cloudflare's guide](https://developers.cloudflare.com/workers/platform/deploy-buttons/), read 2026-12-21).
- Keep your own changes in `app/custom/`, and check that they still work.

## 4. Redeploy

Deploy as you did the first time. On Cloudflare with the deploy button, Workers Builds builds your repository; if a push does not start a build, run `npm run build` then `npx wrangler deploy`, or start a build in the Cloudflare dashboard. UNKNOWN until a first real update: that a push starts the build with no further setup.

The database updates itself on the first request after a deploy. You do not run migrations.

## 5. Check

Open Admin. The notice should be gone. Sign in and play a track.
