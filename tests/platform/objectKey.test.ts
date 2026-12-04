import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { sanitizeObjectKey } from "../../platform/contracts";

describe("sanitizeObjectKey (shared by every storage adapter)", () => {
  it("accepts plain relative keys and returns them unchanged", () => {
    for (const key of ["a", "media/ab/cd.mp3", "ünï/cødé 1.ogg"]) {
      expect(sanitizeObjectKey(key)).toBe(key);
    }
  });

  it("rejects empty, absolute, backslash, traversal and control-character keys, including DEL", () => {
    for (const key of ["", "/a", "a\\b", "a//b", "a/", "./a", "a/./b", "../a", "a/../b", "a\u0000b", "a\u001fb", "a\u007fb"]) {
      expect(() => sanitizeObjectKey(key)).toThrow(/Invalid object key/);
    }
  });

  it("property: accepts exactly the keys without a bad character or bad segment", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary", maxLength: 24 }), (key) => {
        const bad =
          key.length === 0 ||
          key.startsWith("/") ||
          key.includes("\\") ||
          [...key].some((c) => c.charCodeAt(0) < 0x20 || c.charCodeAt(0) === 0x7f) ||
          key.split("/").some((seg) => seg === "" || seg === "." || seg === "..");
        if (bad) {
          expect(() => sanitizeObjectKey(key)).toThrow();
        } else {
          expect(sanitizeObjectKey(key)).toBe(key);
        }
      }),
    );
  });
});
