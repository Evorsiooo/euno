import type { Page } from "@playwright/test";

/**
 * Studio and Admin pages show only to an account that may open them, so a spec that visits one says who is signed in.
 * A route a test adds itself comes later and wins.
 */
export async function signedIn(page: Page, role: "admin" | "dj" | "listener" = "admin"): Promise<void> {
  await page.route("**/api/auth/session", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, user: { username: "sam", role } }) }));
}

/** The session is over from here on: a signed-in browser would be sent past the sign-in screen. */
export async function signedOut(page: Page): Promise<void> {
  await page.route("**/api/auth/session", (route) => route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ ok: false }) }));
}
