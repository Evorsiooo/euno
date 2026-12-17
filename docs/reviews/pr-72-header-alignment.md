# Review: PR 72, align the station name row with the page header

Independent read-only review. Verdict: **PASS** after fixes (no blockers; two warnings).

VERIFIED by reading: the side menu name row and the page bar have the same minimum height (4.5rem, a spacing token) and the same top from tablet width; tall tools (44 px buttons) do not break it; the new test would fail without the change (old rows were about 61 px and 53 px).

Warnings, fixed:
1. With no vertical padding a wrapped page bar sat flush against its borders. It now keeps `py-2`.
2. A fixed-height name row would spill into the menu for a very long station name. It is now a minimum height with padding, so it grows.
3. The test only visited title-only pages. It now also visits the DJs and users page (tools and a button in the bar).

Not run by the reviewer: Playwright (not installed there). The browser tests run in CI, Chromium and WebKit.
