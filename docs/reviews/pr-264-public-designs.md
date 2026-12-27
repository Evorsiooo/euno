# PR 264: public page designs as modules

Independent read-only review, 2026-12-27. It measured pages in a real browser and tried to get hostile style sheets past the build check.

## Round 1: BLOCK

- The style check for a design's sheet could be got round (nested rules, sibling selectors, comment markers in strings, `@IMPORT`, `image-set`, `var()` positions, global at-rules).
- Night line, Listings and Desktop did not follow the station's block order.
- Desktop's dock covered Play on a small phone.
- A new browser test named a design that does not exist.
- Also: Night line's Play vanished with a near-black accent, a logo for light showed on its black, and a replay's page ignored the design.

All fixed: the sheet is now parsed as CSS, the designs follow the order, a replay's page wears the design, and "Up next" starts off so shows are not named twice.

## Round 2: PASS, three warnings, fixed after

- An escaped property name passed the check: escapes are now refused anywhere in a sheet.
- A line break inside quotes hid rules from the check: now refused.
- The dock could still cover Play on a phone with a long station name: it now stays put only on a wide and tall window.

## Not checked

Real phones; every accent colour in every design; dialogs under each design. A station's own colours for backgrounds and text are replaced by Night line, Listings and Desktop (Appearance says so).
