# Review: PR 63, tracks table and Library routes (Phase 4 step 2, part A)

Independent read-only review of the diff against main. Verdict: **PASS**, no blockers, after the fixes below.

VERIFIED: 10 route tests pass (now 12); LIKE search escapes `\`, `%` and `_`; every query stays under 100 values; paging by (time, id) is correct; all three routes need `library:write`; the audit holds only a track id or a count; error text is generic.

Found and fixed:
1. This review file was missing (the roadmap links it).
2. The paging test never hit the same-time tie-break. A new test adds five tracks at one moment and pages through them two at a time.
3. No test covered a station with no storage. A new test deletes a track with no storage and checks the audio row stays.
4. The missing foreign key on `stored_object_id` is deliberate; a comment in the schema now says so.
5. Search folds case for plain letters only (SQLite). Written in the roadmap as UNKNOWN. Bulk delete is audited by count only; also written there.

Left open, recorded in the roadmap: delete is not atomic with a track being added to the same stored audio at that moment (`finalize`, part B, must re-check), and a sweep for stored objects with no track is not built. The schema caps in the route (5,000 characters, 500 ids) are outer guards; the real limits are admin settings.
