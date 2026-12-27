# Sync your repo (how to update your station)

Euno never updates your site by itself. When Admin shows **Update available**, you have three ways to install it:

- [The button, on your own server](#the-button-on-your-own-server).
- [The button, with your station on GitHub](#the-button-with-your-station-on-github).
- [By hand](#by-hand).

**Your own server set up with `docker compose`?** None of these: use the three commands under [Keep your station up to date](setup.md#keep-your-station-up-to-date).

With both buttons, Admin asks for your Euno password (not your GitHub one) each time, and a new version that does not build is not installed. Your settings, music and accounts are not touched.

## The button, on your own server

This works on a server you run from the source code folder. There is no GitHub account or key to set up.

```bash
npm ci
npm run build:node
npm run serve
```

Start it with `npm run serve`, not `npm run start:node`. Then in **Admin, Settings, Updates**, type your Euno password and press **Install**. The server builds the new version beside the running one, switches to it and restarts. If the new version does not start, the old one is put back.

- A file changed both by you and by the new release stops the update, and Admin names the file.
- One copy of the server only: with `INSTANCE_COUNT` above 1 there is no install from Admin.
- Keep the database and uploaded files in `data/` (the default) or outside the folder; anything else inside it is copied on every install. Links (symlinks) inside the folder are not supported.
- Changes the new version made to the database stay if the old version is put back.
- It needs Linux or macOS with `npm` and `tar`, and room on the disk for a second copy of the folder. Tested on Linux only. UNKNOWN: how much memory a build needs on a small server.
- It does not work in a Docker container, which holds no source code: build the image again instead ([By hand](#by-hand)).

## The button, with your station on GitHub

This works when your site is built from your own GitHub repository, for example by Cloudflare Workers Builds. **Admin, Settings, Updates** walks you through it:

1. Make a GitHub key for your station's repository only, with the permissions the page lists.
2. In your repository, open **Settings, Actions, General** and allow actions.
3. Save the repository and the key on the page.

When you press **Install**, Euno puts the new version in a pull request. A check called **Station check** builds it on GitHub. Only if it passes is it merged, and your host then builds the site. You can close the page: the server carries it on. On a host that stops the server between visits, for example [Cloud Run with its default billing](https://docs.cloud.google.com/run/docs/configuring/billing-settings) (read 2026-12-27), it carries on while the page is open.

- A copy made before this feature needs one update by hand first, because it does not have the Station check file yet.
- Updates do not change the files in `.github/`. If a release notes a change there, make it by hand.
- On a private repository the check uses your GitHub Actions minutes ([GitHub's billing page](https://docs.github.com/en/billing/concepts/product-billing/github-actions), read 2026-12-26). It runs only when you install something.
- The key expires after a year. Make a new one and save it on the same page.
- NOT TESTED yet against a real GitHub repository.

Adding a module works the same two ways ([add a module](../modules/README.md#add-a-module)).

## By hand

### 1. Read the release notes

They are in the notice and on the release page it links to. Look for anything you have to do by hand.

### 2. Bring in the new code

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

### 3. If there are conflicts

- Keep your own values in `wrangler.jsonc`: the deploy button writes your database name and id there ([Cloudflare's guide](https://developers.cloudflare.com/workers/platform/deploy-buttons/), read 2026-12-21).
- Keep your own changes in `app/custom/`, and check that they still work.

### 4. Redeploy

Deploy as you did the first time. On Cloudflare with the deploy button, Workers Builds builds your repository; if a push does not start a build, run `npm run build` then `npx wrangler deploy`, or start a build in the Cloudflare dashboard. On a repository connected by hand in the dashboard, a push does start a build (seen 2026-12-26). UNKNOWN: the same for a copy made by the deploy button.

In a container you started yourself with `docker run`, build the image again (`docker build -t euno .`) and start a new container with the same data volume and settings. With `docker compose`, see the line at the top.

The database updates itself on the first request after a deploy (on Node, at start). You do not run migrations.

### 5. Check

Open Admin. The notice should be gone. Sign in and play a track.
