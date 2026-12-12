import { describe, expect, it } from "vitest";
import { LONG, LONG_UNBROKEN, SHORT } from "../../app/widgets/showcase/sample-text";

describe("showcase sample texts", () => {
  it("uses a 3-character and two 60-character texts", () => {
    expect(SHORT).toHaveLength(3);
    expect(LONG).toHaveLength(60);
    expect(LONG_UNBROKEN).toHaveLength(60);
  });

  it("keeps one text with spaces and one without", () => {
    expect(LONG).toContain(" ");
    expect(LONG_UNBROKEN).not.toMatch(/\s/);
  });
});
