# 0015. Vague, Generic User-Facing Messages

- **Status:** Accepted
- **Date:** 2026-12-02

## Context

Generated text and error messages tend to say too much. Adrien reported an earlier AI-written admin sign-in page that read "Emergency Super-User Log In". Wording like that tells a stranger what exists and where to poke. This is a design-quality issue, not only a bug (project rules).

## Decision

1. **Everything a visitor, listener or signed-out person can see is vague and generic.** Errors say that something went wrong and what the person can do next ("Something went wrong. Try again."; "Sign-in failed."), never why in technical terms.
2. **Never shown to users:** stack traces, file paths, route names, table or column names, SQL, library or vendor names, provider ids, environment or secret names, hints that a special or hidden path exists (for example "emergency", "super-user", "backdoor", "debug", "internal"), and whether an account or setting exists (same message for wrong user and wrong password).
3. **Detail goes only to server logs,** with a request id the person can quote. Admin screens may show more detail only to authenticated admins, and never secrets.
4. **Setup and admin copy follows the same rule:** plain names for features ("Sign in"), no privileged-sounding labels.
5. **Enforced, not hoped for:**
   - AGENTS.md and CONTRIBUTING.md carry the rule and a review checklist item.
   - The independent reviewer brief includes "look for leaky copy" in every review.
   - A test scans user-facing strings (UI text, API error bodies) for the forbidden patterns above and fails the build. The first version is a simple deny-list; its exact form is a task detail.

## Alternatives & Tradeoffs

- **Rely on review alone (rejected):** easy to miss, so a scan is added.
- **Verbose errors in production for easier support (rejected):** the request id in the logs gives support what it needs.

## Consequences & Verification

- Harder to debug from the browser alone; logs must be good and carry a request id.
- Tests: the string scan, plus route tests that failed requests return the generic body with no internal detail and identical responses for unknown user and wrong password.
- This PR adds the rule to docs only; no code changes here.
