import { expect, type Page } from "@playwright/test";

export { signedIn } from "./sessionMock";

/**
 * Shared pieces of the Phase 3 browser specs (`phase3-layout.spec.ts`, `phase3-keyboard.spec.ts`).
 * Everything here runs in the page, so the same code measures Chromium and WebKit.
 */

/** Window widths from the roadmap exit gate. */
export const WIDTHS = [320, 375, 768, 1280] as const;
export const THEMES = ["light", "dark"] as const;
export type Theme = (typeof THEMES)[number];
/** Same value as `tablet` in `app/styles/tokens.css` (48 rem). */
export const TABLET_PX = 768;

/** The test texts the showcase uses (`app/widgets/showcase/sample-text.ts`), repeated here so a page can be stressed from outside. */
export const SHORT = "Mix";
export const LONG_UNBROKEN = "Averyveryverylongfilenamewithoutanyspacesatalltoseewrappingg";
export const LONG = "Friday night mix with the guests from the whole west coast!!";

/** The pages the specs visit: every shell, a second-level Admin page (menu children open), the embed frame, an unknown address and the showcase. */
export const FRAME_PAGES = [
  { name: "public home", path: "/" },
  { name: "public schedule", path: "/schedule" },
  { name: "studio", path: "/studio" },
  { name: "admin", path: "/admin" },
  { name: "admin settings page", path: "/admin/settings/limits" },
  { name: "embed", path: "/embed" },
  { name: "unknown address", path: "/no-such-page" },
] as const;
export const SHOWCASE_PATH = "/design-showcase";

export async function openPage(page: Page, path: string, size: { width: number; height?: number }, theme: Theme, reducedMotion = false): Promise<void> {
  await page.setViewportSize({ width: size.width, height: size.height ?? 720 });
  await page.emulateMedia({ colorScheme: theme, reducedMotion: reducedMotion ? "reduce" : "no-preference" });
  await page.goto(path, { waitUntil: "load" });
  // The app fills #root after the scripts load. Fonts change text widths, so wait for them too.
  await page.waitForFunction(() => (document.querySelector("#root")?.childElementCount ?? 0) > 0);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect(page.locator("#root")).toBeVisible();
  // A screen that reads its data on load (the setup checklist on /admin) swaps a skeleton for content, and the focusable
  // controls change with it. Wait until no skeleton is left, so a spec that tags or counts controls sees the settled page.
  await page.waitForFunction(() => document.querySelector('[role="status"][aria-label^="Loading"]') === null);
  // The account menu fills in when the session read answers. Wait for that, so a spec that counts controls right after
  // loading does not see the menu appear half way (a Sign in link or the signed-in list replaces the placeholder).
  // Asked after the skeletons, because a screen that has just been fetched may read the session again.
  await page.waitForFunction(() => {
    const slot = document.querySelector('[data-slot="shell.account"]');
    return slot === null || slot.querySelector('nav[aria-label="Account"]') !== null;
  });
}

/**
 * Replaces the text of every short label on a frame page with `text`, to stress wrapping: menu entries, the station name, the page title.
 * React does not redraw these nodes unless the page changes, so the text stays for the measurement.
 */
export async function stressFrameText(page: Page, text: string): Promise<number> {
  return page.evaluate((value) => {
    const targets = document.querySelectorAll<HTMLElement>("nav a span, header p, aside > p, main h1, main h2, main p");
    for (const el of targets) {
      if (el.children.length === 0) el.textContent = value;
    }
    return targets.length;
  }, text);
}

export type Finding = { kind: string; detail: string };

/** Small measuring helpers that live in the page, so each check below stays short. Installed once per measurement. */
type Probe = {
  label: (el: Element) => string;
  overflowX: (el: Element) => string;
  scrolls: (el: Element) => boolean;
  clips: (el: Element) => boolean;
  hidden: (el: Element) => boolean;
  inScroller: (el: Element) => boolean;
  inflow: (el: Element) => boolean;
};
declare global {
  interface Window {
    __probe: Probe;
  }
}

async function installProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const overflowX = (el: Element) => getComputedStyle(el).overflowX;
    const scrolls = (el: Element) => ["auto", "scroll"].includes(overflowX(el));
    const clips = (el: Element) => ["hidden", "clip"].includes(overflowX(el));
    const hidden = (el: Element) => {
      const s = getComputedStyle(el);
      if (s.display === "none" || s.visibility === "hidden") return true;
      if (el.closest(".sr-only, [aria-hidden='true']") !== null) return true;
      // A one-pixel clipped box is a screen-reader-only text, including the ones the headless library adds itself.
      const r = el.getBoundingClientRect();
      return r.width <= 1 && r.height <= 1 && s.overflow !== "visible";
    };
    const inScroller = (el: Element) => {
      for (let p = el.parentElement; p !== null; p = p.parentElement) {
        if (scrolls(p) || clips(p)) return true;
      }
      return false;
    };
    const inflow = (el: Element) => {
      const s = getComputedStyle(el);
      if (s.display === "none" || s.position === "absolute" || s.position === "fixed" || s.visibility === "hidden") return false;
      if (el.matches(".sr-only, [aria-hidden='true'], script, style")) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const label = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${String(el.className).split(" ").slice(0, 3).join(".")}`;
    window.__probe = { label, overflowX, scrolls, clips, hidden, inScroller, inflow };
  });
}

/** Page-level width checks (a): no sideways overflow, and the page is as wide as the window. */
export async function measureWidth(page: Page): Promise<{ windowWidth: number; clientWidth: number; scrollWidth: number; bodyWidth: number; overflowing: string[] }> {
  await installProbe(page);
  return page.evaluate(() => {
    const probe = window.__probe;
    const root = document.documentElement;
    const sticksOut = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      if (r.right <= root.clientWidth + 0.5 && r.left >= -0.5) return false;
      // Inside a scroll or clip container the container itself is checked; fixed and screen-reader-only boxes do not count.
      return !probe.inScroller(el) && getComputedStyle(el).position !== "fixed" && !probe.hidden(el);
    };
    const overflowing = Array.from(document.body.querySelectorAll("*"))
      .filter(sticksOut)
      .map((el) => `${probe.label(el)} [${Math.round(el.getBoundingClientRect().left)}..${Math.round(el.getBoundingClientRect().right)}]`);
    return {
      windowWidth: window.innerWidth,
      clientWidth: root.clientWidth,
      scrollWidth: root.scrollWidth,
      bodyWidth: Math.round(document.body.getBoundingClientRect().width),
      overflowing: overflowing.slice(0, 8),
    };
  });
}

/** Text that is cut off: a line outside the window, or outside a parent that clips (`overflow: hidden` or `clip`). */
async function findCutOffText(page: Page): Promise<Finding[]> {
  return page.evaluate(() => {
    const probe = window.__probe;
    const vw = document.documentElement.clientWidth;
    const findings: { kind: string; detail: string }[] = [];
    const ancestors = (el: Element) => {
      const list: Element[] = [];
      for (let p: Element | null = el; p !== null && p !== document.documentElement; p = p.parentElement) list.push(p);
      return list;
    };
    const lineProblems = (r: DOMRect, text: string, parent: Element, chain: Element[]) => {
      const scrolled = chain.some((p) => probe.scrolls(p));
      if (!scrolled && (r.left < -0.5 || r.right > vw + 0.5)) findings.push({ kind: "text outside window", detail: `"${text.slice(0, 30)}" in ${probe.label(parent)} [${Math.round(r.left)}..${Math.round(r.right)}] window ${vw}` });
      for (const c of chain.filter((p) => probe.clips(p))) {
        const cr = c.getBoundingClientRect();
        if (r.left < cr.left - 0.5 || r.right > cr.right + 0.5 || r.top < cr.top - 0.5 || r.bottom > cr.bottom + 0.5) findings.push({ kind: "text clipped", detail: `"${text.slice(0, 30)}" cut by ${probe.label(c)}` });
      }
    };
    const check = (node: Node) => {
      const text = node.textContent?.trim() ?? "";
      const parent = node.parentElement;
      if (text === "" || parent === null || probe.hidden(parent)) return;
      const range = document.createRange();
      range.selectNodeContents(node);
      const chain = ancestors(parent);
      for (const r of Array.from(range.getClientRects())) {
        if (r.width > 0 && r.height > 0) lineProblems(r, text, parent, chain);
      }
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) check(node);
    return findings;
  });
}

/**
 * Two in-flow siblings whose boxes cross by more than 1 px in both directions. Positioned (absolute, fixed) boxes are
 * left out, and so is what scrolls under a bar stuck to the bottom of the window (the public player): that is its job,
 * and the Home tests check that it stays on screen.
 */
async function findOverlaps(page: Page): Promise<Finding[]> {
  return page.evaluate(() => {
    const probe = window.__probe;
    const findings: { kind: string; detail: string }[] = [];
    const cross = (a: DOMRect, b: DOMRect) => [Math.min(a.right, b.right) - Math.max(a.left, b.left), Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)] as const;
    // Only a later sibling stuck to the bottom: the content before it passes under it while the page scrolls.
    const covers = (bar: Element) => getComputedStyle(bar).position === "sticky" && getComputedStyle(bar).bottom === "0px";
    const checkParent = (parent: Element) => {
      const kids = Array.from(parent.children).filter(probe.inflow);
      for (let i = 0; i < kids.length; i += 1) {
        for (let j = i + 1; j < kids.length; j += 1) {
          const [a, b] = [kids[i], kids[j]];
          if (a === undefined || b === undefined || covers(b)) continue;
          const [dx, dy] = cross(a.getBoundingClientRect(), b.getBoundingClientRect());
          if (dx > 1 && dy > 1) findings.push({ kind: "overlap", detail: `${probe.label(a)} and ${probe.label(b)} in ${probe.label(parent)} cross by ${Math.round(dx)}x${Math.round(dy)}` });
        }
      }
    };
    for (const parent of document.body.querySelectorAll("*")) {
      if (!probe.hidden(parent)) checkParent(parent);
    }
    return findings;
  });
}

/** Grid columns: no more distinct left edges than columns, and equal tracks give equal widths. */
async function findGridMisalignment(page: Page): Promise<Finding[]> {
  return page.evaluate(() => {
    const probe = window.__probe;
    const findings: { kind: string; detail: string }[] = [];
    const checkGrid = (grid: Element) => {
      const columns = getComputedStyle(grid).gridTemplateColumns.split(" ");
      if (columns.length < 2) return;
      const kids = Array.from(grid.children).filter(probe.inflow);
      const edges = new Set(kids.map((k) => Math.round(k.getBoundingClientRect().left)));
      if (edges.size > columns.length) findings.push({ kind: "grid misaligned", detail: `${probe.label(grid)} has ${edges.size} left edges for ${columns.length} columns` });
      // One that spans the whole row (an opened card) is as wide as the grid, not as a column.
      const whole = Math.round(grid.getBoundingClientRect().width);
      const widths = new Set(kids.map((k) => Math.round(k.getBoundingClientRect().width)).filter((width) => width !== whole));
      if (columns.every((c) => c === columns[0]) && widths.size > 1) findings.push({ kind: "grid misaligned", detail: `${probe.label(grid)} equal columns have widths ${[...widths].join(", ")}` });
    };
    for (const el of document.body.querySelectorAll("*")) {
      if (getComputedStyle(el).display === "grid" && !probe.hidden(el)) checkGrid(el);
    }
    return findings;
  });
}

/** Box checks (b): cut-off text, overlapping siblings and misaligned grid columns. Returns what it found (an empty list is a pass). */
export async function measureBoxes(page: Page): Promise<Finding[]> {
  await installProbe(page);
  return [...(await findCutOffText(page)), ...(await findOverlaps(page)), ...(await findGridMisalignment(page))];
}

/**
 * Touch sizes (guide section 6): every visible control is at least 44 px high (32 in Admin and Studio with a mouse) and wide, measured on the control or,
 * for a box that is only a small mark inside a bigger row, on that row. Returns the controls that are smaller.
 */
export async function measureTargets(page: Page): Promise<Finding[]> {
  await installProbe(page);
  const min = await page.evaluate(() => (document.querySelector('[data-shell="admin"], [data-shell="studio"]') !== null && window.matchMedia("(pointer: fine)").matches ? 32 : 44));
  return page.evaluate((MIN) => {
    const probe = window.__probe;
    const selector = "a[href], button, input:not([type=hidden]), select, textarea, [role=slider], [role=tab], [role=switch], [role=checkbox], [role=radio], [role=button]";
    // A control inside a bigger row is measured with the row: a label row for a checkbox, the whole control row for a slider.
    const ownerOf = (el: Element): Element => {
      if (!el.matches("input[type=range]")) return el.closest("label") ?? el;
      let owner: Element = el;
      for (let p = el.parentElement; p !== null; p = p.parentElement) {
        if (p.hasAttribute("data-orientation") && !p.hasAttribute("role")) owner = p;
      }
      return owner;
    };
    const findings: { kind: string; detail: string }[] = [];
    const seen = new Set<Element>();
    for (const el of document.body.querySelectorAll(selector)) {
      const own = el.getBoundingClientRect();
      // Hidden inputs and inline links inside a sentence (exempt under WCAG 2.5.8) are not measured.
      if (probe.hidden(el) || (own.width <= 1 && own.height <= 1) || getComputedStyle(el).display === "inline") continue;
      const owner = ownerOf(el);
      if (seen.has(owner)) continue;
      seen.add(owner);
      const box = owner.getBoundingClientRect();
      if (box.height + 0.5 < MIN || box.width + 0.5 < MIN) {
        findings.push({ kind: "small target", detail: `${el.tagName.toLowerCase()} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" is ${Math.round(box.width)}x${Math.round(box.height)}` });
      }
    }
    return findings;
  }, min);
}

/** The embed frame reads the station's now-playing answer; tests answer it so the frame is filled. */
export async function stubNowPlaying(page: Page): Promise<void> {
  // Something to play, so the frame's Play button is on before the controls are counted.
  await page.route("**/api/timeline*", (route) =>
    route.fulfill({ json: { ok: true, serverTimeUtcMs: Date.now(), tracks: {}, items: [{ channelId: "default", itemId: "a", trackId: "a", mediaUrl: "/a.wav", startUtcMs: Date.now(), durationMs: 60_000, cueInMs: 0, integratedLufs: null, truePeakDb: null, isJingle: false }] } }),
  );
  await page.route("**/api/now-playing**", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, nowPlaying: { mode: "auto_dj", voiceLive: false, track: { title: "Slow Morning", artist: "The Quiet Hours" } } }) }),
  );
}

/**
 * Buttons standing side by side closer than 8 px (design guide section 6: 8 px or more between neighbours).
 * Tab strips and segmented choices are one control with several parts, so they are left out; so are rows of a list
 * stacked one under another.
 */
export async function measureSpacing(page: Page): Promise<Finding[]> {
  await installProbe(page);
  return page.evaluate(() => {
    const probe = window.__probe;
    const buttons = Array.from(document.body.querySelectorAll("button, [role=button]"))
      .filter((el) => !probe.hidden(el) && el.closest('[role="tablist"], [role="radiogroup"]') === null)
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter(({ box }) => box.width > 1 && box.height > 1);
    const name = (el: Element): string => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30);
    const findings: { kind: string; detail: string }[] = [];
    for (const a of buttons) {
      for (const b of buttons) {
        if (a === b || a.el.parentElement !== b.el.parentElement) continue;
        const shared = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        const gap = b.box.left - a.box.right;
        if (shared > Math.min(a.box.height, b.box.height) / 2 && gap > -0.5 && gap < 7.5) findings.push({ kind: "close neighbours", detail: `"${name(a.el)}" and "${name(b.el)}" are ${Math.round(gap)} px apart` });
        // One under the other, as separate buttons. Rows of a list and tabs are one control each and sit edge to edge.
        const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const below = b.box.top - a.box.bottom;
        if (across > Math.min(a.box.width, b.box.width) / 2 && below > -0.5 && below < 7.5 && !a.el.classList.contains("border-b")) findings.push({ kind: "close neighbours", detail: `"${name(a.el)}" is ${Math.round(below)} px above "${name(b.el)}"` });
      }
    }
    return findings;
  });
}

/** An address such as `/schedule` opens the public page part way down. Read it from the top, where the stage's Play stands in for the bar. */
export async function readFromTop(page: Page): Promise<void> {
  await page.keyboard.press("Shift");
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.getByRole("region", { name: "Player", exact: true })).toHaveCount(0);
}
