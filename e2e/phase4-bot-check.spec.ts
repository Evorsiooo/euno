import { expect, test } from "@playwright/test";
import { openPage } from "./uiHelpers";

/** The bot check in the browser (ADR 0004): the provider's script is loaded only when the station asks. */
test("signing in runs the check when the station asks, and sends again with its answer", async ({ page }) => {
  const answers: (string | undefined)[] = [];
  let scripts = 0;
  // A stand-in for the provider's script, which answers at once.
  await page.route("https://challenges.cloudflare.com/**", (route) => {
    scripts += 1;
    return route.fulfill({ contentType: "text/javascript", body: 'window.turnstile = { render: (box, options) => { setTimeout(() => options.callback("answer-for-" + options.sitekey), 0); return "1"; }, remove: () => {} };' });
  });
  await page.route("**/api/auth/sign-in", (route) => {
    const answer = route.request().headers()["x-bot-check"];
    answers.push(answer);
    return answer === undefined
      ? route.fulfill({ status: 403, json: { ok: false, error: { code: "BOT_CHECK", message: "Request failed." }, siteKey: "public-key" } })
      : route.fulfill({ json: { ok: true, user: { username: "sam", role: "listener" } } });
  });
  await openPage(page, "/sign-in", { width: 375, height: 740 }, "light");
  expect(scripts).toBe(0);
  await page.getByLabel("Username").fill("sam");
  await page.getByLabel("Password").fill("a long password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(answers).toEqual([undefined, "answer-for-public-key"]);
  expect(scripts).toBe(1);
});
