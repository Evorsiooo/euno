# Review: PR 90, the Node host serves the web pages

Independent read-only review of head `abec2c8`.

## Verdict: PASS with warnings

Merge once both E2E jobs are green. No visual change.

## Path handling (VERIFIED on the built server)

Tried: plain, encoded, double-encoded and backslash `..`, `//etc/passwd`, hidden files, a NUL byte, a broken escape, a 5,000 character name and `/assets/..%2findex.html`. Nothing outside `dist/client` was sent; each gave the app page or 404. `/api` answers as before, and first-admin setup works with the changed `fetch` call. `POST /sign-in` gives 404.

## Warnings

- **No compression.** The built scripts are 2.2 MB in all (the main one 556 KB) and are sent as they are. Cloudflare compresses them itself; this host does not unless a proxy in front does. Compressing text files here, or writing it down as the proxy's job, would fix it.
- **No security headers** (frame, content type sniffing) on the pages. The Cloudflare host adds none either, so this is not new; `/embed` must stay frameable.
- Files outside `assets/` are `no-cache` with no `ETag` or date, so they are sent in full each time. Today that is only the small `index.html`.

## Checked

- Typecheck, lint pass; 1,132 tests pass (1 skipped); `npm run build:node` builds pages and server.
- CI: lint, unit tests and build pass; both E2E jobs still running at review time.
- Not checked: a Docker build (no Docker service here), a real hosted server.
