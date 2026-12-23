import { describe, expect, it } from "vitest";
import { customPagesFrom } from "../../app/customPages";

const Page = () => null;

describe("a station's own pages", () => {
  it("are found by file name, titled by their export, and skipped when they hold no page", () => {
    const pages = customPagesFrom({
      "./custom/pages/about-us.tsx": { default: Page, title: "About us" },
      "./custom/pages/rules.tsx": { default: Page },
      "./custom/pages/notes.tsx": {},
      "./custom/pages/Not Valid.TSX": { default: Page },
    });
    expect([...pages.keys()]).toEqual(["/p/about-us", "/p/rules"]);
    expect(pages.get("/p/about-us")?.title).toBe("About us");
    expect(pages.get("/p/rules")?.title).toBe("rules");
  });
});
