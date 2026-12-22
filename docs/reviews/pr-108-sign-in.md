# Review: PR 108 (sign-in from outside, session ended prompt, form and focus fixes)

## Re-check at `f5d3be9`: PASS with warnings

All three warnings are fixed.

- Focus after removal: **the box can be ticked.** VERIFIED in Chromium: after deleting an account, focus goes to the next person (or the one before, for the last row; or the page content when no row is left), whether the list answers at once or after 600 ms, by mouse or keyboard.
- Return address after outside sign-in: fixed, and only screens of this app are accepted (test and code).
- User-Agent: a generic one is now sent (test). UNKNOWN with a real provider.
- One rare case left: if the person clicks plain text inside the dialog before confirming and the list answers instantly, focus goes to the page content. Harmless.
- Typecheck, lint, DB bundle check pass. 1275 unit tests pass (1 skipped). 221 sign-in, account, users, schedule, Live and keyboard browser tests pass in Chromium. Merges cleanly with main.
- CI: unit, lint, build pass. E2E Chromium and WebKit still running. Merge only once they are green.

## First review (history)


Head `240268b`. Independent, read-only.

**Verdict: PASS with warnings.** No security blocker found. Merge once E2E CI is green.

### Warnings

1. **Focus after a delete usually lands on the page area, not the next person.** VERIFIED in Chromium: with the list answering within 150 ms, focus goes to `main`; only at 250 ms or more does it reach "Manage cat". The test waits 600 ms, which hides this. The list reloads while the dialog is still closing.
2. **After "session ended", outside sign-in does not return to the same screen.** The provider button drops the `next` address, so the person lands on their role's home. ux-spec says they return. From code.
3. **GitHub as a plain OAuth provider would probably fail.** The user-info request sends no `User-Agent`, and GitHub refuses such requests. INFERRED, not tried. A generic `User-Agent` header fixes it.
4. Minor: the hand-over screen does not say who you will be signed in as. Someone who can make tokens on the other website could send their own link and hope the person presses Continue.

### Roadmap boxes

| Box | Tick? |
|---|---|
| Cross-site signed-in person: passes by role, no local password menu | Yes |
| Custom sign-in providers | Yes (tested with a fake provider only) |
| Euno screens accept a cross-site token sign-in | Yes |
| Forms: errors, empty forms, skip link, display font (R pr-55) | Yes |
| "Session ended" prompt on admin screens (R pr-57) | Yes |
| Focus after a row or account is removed (R pr-57) | **No**, after warning 1 |
| Account dialog from the phone drawer returns focus (R pr-56) | Yes (Chromium; real phones UNKNOWN) |

### Security checks

- Hand-over: HS256 only, signature, issuer, audience and expiry checked. The session never outlasts the token. A form post from another site is refused (415). The token is in the address fragment and removed at once.
- Outside provider: PKCE S256, `state` matched against a `__Host-` HttpOnly cookie, https addresses only, redirects not followed, no secrets in logs, everyone not listed is a listener, half-set configuration stops the start.
- `next` accepts only screens of this app.
- Both sign-in routes are rate limited with admin settings.
- Known and recorded in the ADR: a token works again until it expires, and an outside role change applies at the next sign-in.

### Checked

- Typecheck, lint, DB bundle check pass. 1272 unit tests pass (1 skipped). Merges cleanly with main.
- Chromium: sign-in, account, users and keyboard specs pass (197 with temporary probes).
- Screenshots viewed: fit on desktop and phone.
- CI: unit, lint, build pass. **E2E Chromium and WebKit still running.**
- UNKNOWN: any real provider or real other website.
