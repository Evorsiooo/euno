import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

/** The font licence (SIL OFL 1.1) asks for its text to travel with the font (design guide, section 11). */
// Found the way code finds a package, not by a path: the mutation run tests a copy with no node_modules of its own.
const find = createRequire(import.meta.url).resolve;

describe("bundled fonts", () => {
  it("each ship their licence with the app", () => {
    const notices = readFileSync("public/third-party-notices.txt", "utf8");
    const styles = readFileSync("app/styles/index.css", "utf8");
    const fonts = [...styles.matchAll(/@import "(@fontsource-variable\/[\w-]+)"/g)].map((m) => m[1] ?? "");
    expect(fonts.length).toBeGreaterThan(0);
    for (const font of fonts) expect(notices).toContain(readFileSync(find(`${font}/LICENSE`), "utf8"));
  });
});
