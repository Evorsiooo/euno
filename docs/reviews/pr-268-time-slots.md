# Review: DJ time slots (PR 268)

Two independent read-only reviews before the pull request.

- First: **fail**, three blocking findings. All fixed.
- Second: **pass**, on the fixed code. One rounding fix followed it.

After the second review the branch was combined with the screen layout work, the Invite button moved to the Live page bar, and a doubled "already live elsewhere" notice was removed. These later changes were checked by the builder with tests and screenshots, not by a second reviewer pass.

Not checked: real voice providers, the Cloudflare coordinator runtime, AI control from end to end.

Known limits: people who sign in from another website cannot be put on a show, so they cannot go live. Any DJ can still add songs that Auto-DJ will play.
