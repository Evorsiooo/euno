# PR 262: calls and chat on the Live page, and a check of every module screen

Independent read-only review of `67727b95`. **First verdict: BLOCK**, fixed in the same pull request.

- BLOCK (VERIFIED), fixed: a module part with nothing to show (a quiet request list) still counted as filling its column, leaving an empty column beside the DJ desk. A column now counts as filled only by the co-host panel or a part that draws something; a browser test covers it.
- WARN, fixed: the Simple view change had no test; one now checks the message box and the Calls heading at 1280x720.
- WARN, fixed: a slot written in another key order could slip past the spec; the count of entries read is now checked against the manifests.
- WARN, fixed: `docs/ux-spec.md` section 9.2 said `studio.panel` is only under the music.
- NOTE (INFERRED): the fit check looks past the right edge only, not left or vertical clipping.
- VERIFIED by the reviewer: no sideways scroll from 1100 to 1920 wide; the suite stays valid with modules removed. WebKit was left to CI.
