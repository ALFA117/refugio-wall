import { test, expect, type Locator } from "@playwright/test";

// A real end-to-end pass through the pages that carry the site's actual purpose: the
// leaderboard loads, the language toggle works, the playable demo loads, and a real guardian
// profile resolves. Sample data is always present (no KV env vars in CI), so this never
// depends on live data existing.

// Effective opacity (the element's own times every ancestor's). Playwright's toBeVisible()
// counts an element at opacity 0 as visible, so a fade-in that never finishes would pass it.
const opacityOf = (loc: Locator) =>
  loc.evaluate((el) => {
    let o = 1;
    for (let n: Element | null = el; n; n = n.parentElement) o *= Number(getComputedStyle(n).opacity);
    return o;
  });

test("home loads with the leaderboard and language toggle", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("h1")).toContainText("Guardians");
  const langToggle = page.getByRole("button", { name: "Switch language" });
  await expect(langToggle).toBeVisible();
  await langToggle.click();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
});

test("demo page loads and shows the play button", async ({ page }) => {
  await page.goto("/demo");
  const play = page.getByRole("button", { name: /play/i }).first();
  await expect(play).toBeVisible();
  // The entrance fade must actually finish: a second `animate` prop once overrode it and left
  // the main call to action at opacity 0 for every visitor without reduced motion.
  await expect.poll(() => opacityOf(play)).toBe(1);
});

test("a real guardian profile resolves", async ({ page }) => {
  await page.goto("/guardians/emberkeeper.eth");
  await expect(page.locator("h1")).toHaveText("emberkeeper.eth");
  // The rank line under the name reads "Rank #1 of N" — anchored so "#10" can't pass for "#1".
  await expect(page.getByText(/^Rank #1 of \d+$/)).toBeVisible();
});

test("an unknown guardian shows a 404 with a suggestion when close", async ({ page }) => {
  await page.goto("/guardians/nightowll");
  await expect(page.getByText("No such guardian")).toBeVisible();
  await expect(page.getByRole("link", { name: "nightowl" })).toBeVisible();
});

test("/guardians full roster page lists everyone", async ({ page }) => {
  await page.goto("/guardians");
  await expect(page.locator("ol > li")).toHaveCount(10);
});

test("/stats shows aggregate numbers", async ({ page }) => {
  await page.goto("/stats");
  await expect(page.getByText("Guardians", { exact: false }).first()).toBeVisible();
});

test("/compare lets you pick two guardians and shows a delta", async ({ page }) => {
  await page.goto("/compare?a=emberkeeper.eth&b=nightowl");
  await expect(page.getByText(/is ahead by/)).toBeVisible();
});

test.describe("first-visit onboarding", () => {
  // Overrides the suite-wide pre-seeded storage state (see playwright.config.ts) — this is
  // the one test that specifically needs a truly fresh, never-seen-it-before session.
  test.use({ storageState: { cookies: [], origins: [] } });

  test("shows once, walks through 3 steps, and does not block the page after dismissal", async ({ page }) => {
    await page.goto("/");
    const dialog = page.getByRole("dialog", { name: "This is the Wall" });
    await expect(dialog).toBeVisible();

    await dialog.getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("dialog", { name: "Try it yourself" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Next" }).click();
    await expect(page.getByRole("dialog", { name: "Explore further" })).toBeVisible();

    await page.getByRole("dialog").getByRole("button", { name: "Got it" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    // A real click on the language toggle must land now that nothing is covering it.
    await page.getByRole("button", { name: "Switch language" }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
  });

  test("Skip dismisses immediately and does not reappear on reload", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("dialog").getByRole("button", { name: "Skip" }).click();
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.reload();
    await expect(page.getByRole("dialog")).toBeHidden();
  });
});

test.describe("prefers-reduced-motion", () => {
  // framer-motion knows the preference on the client's first render but the server can't, so
  // reduced-motion visitors used to hit a hydration error on / and /demo, and get the roster
  // and profile stuck at the server's `opacity: 0` (present in the DOM, but blank on screen).
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("pages hydrate without errors", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    for (const path of ["/", "/demo", "/guardians", "/stats", "/guardians/emberkeeper.eth"]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
    }
    expect(errors).toEqual([]);
  });

  test("the roster and a profile are actually shown, not left faded out", async ({ page }) => {
    await page.goto("/guardians");
    await expect.poll(() => opacityOf(page.locator("ol > li").first())).toBe(1);
    await expect.poll(() => opacityOf(page.locator("ol > li").last())).toBe(1);

    await page.goto("/guardians/emberkeeper.eth");
    await expect.poll(() => opacityOf(page.locator("h1"))).toBe(1);
  });
});
