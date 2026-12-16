import { describe, expect, it } from "vitest";
import { nextStepId, setupItemsFromAnswer } from "../../app/features/setup/model/items";

describe("setup checklist answers", () => {
  it("keeps the server's order, adds the labels and drops an id it does not know", () => {
    const items = setupItemsFromAnswer({ items: [{ id: "limits", done: false }, { id: "nope", done: true }, { id: "admin", done: true }] });
    expect(items?.map((i) => [i.id, i.done])).toEqual([["limits", false], ["admin", true]]);
    expect(items?.[0]?.label).toBe("Choose your limits");
  });

  it("refuses an answer of another shape", () => {
    expect(setupItemsFromAnswer(null)).toBeNull();
    expect(setupItemsFromAnswer({ items: "x" })).toBeNull();
    expect(setupItemsFromAnswer({ items: [{ id: "admin", done: "yes" }] })).toBeNull();
    // Nothing known must not look like a finished setup.
    expect(setupItemsFromAnswer({ items: [] })).toBeNull();
    expect(setupItemsFromAnswer({ items: [{ id: "unknown", done: true }] })).toBeNull();
  });

  it("names the first step that is not done, or none", () => {
    const some = setupItemsFromAnswer({ items: [{ id: "admin", done: true }, { id: "limits", done: false }] }) ?? [];
    expect(nextStepId(some)).toBe("limits");
    expect(nextStepId(some.map((i) => ({ ...i, done: true })))).toBeNull();
    expect(nextStepId([])).toBeNull();
  });
});
