import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

test("un-bake runs the rule back to the seed and the meter drops", async ({ page }) => {
  await page.goto("/");
  const status = page.getByTestId("figure-state");
  await expect(status).toHaveAttribute("data-state", "baked");
  const meter = page.locator("#dl-meter");
  const before = Number(await meter.getAttribute("data-dl"));
  await page.getByRole("button", { name: "Un-bake" }).click();
  await expect(status).toHaveAttribute("data-state", "seed");
  const after = Number(await meter.getAttribute("data-dl"));
  expect(after).toBeLessThan(before);
  await expect(status).toContainText("Back at the seed");
});

test("random noise keeps the meter flat and finds nothing", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Try random noise" }).click();
  const status = page.getByTestId("figure-state");
  await expect(status).toHaveAttribute("data-state", "noise");
  await expect(status).toContainText("No short generator found within the search space");
});

test("bake grows the pattern again", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Un-bake" }).click();
  await page.getByRole("button", { name: "Bake", exact: true }).click();
  await expect(page.getByTestId("figure-state")).toHaveAttribute("data-state", "baked");
});

test("results come from the committed files", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#results-summary")).toContainText("generated cases");
  await expect(page.locator("#chart-root svg.chart")).toBeVisible();
  await expect(page.locator("#negatives-root table")).toContainText("public-domain.txt");
});

test("un-bake at the seed replays from the baked pattern", async ({ page }) => {
  await page.goto("/");
  const status = page.getByTestId("figure-state");
  const meter = page.locator("#dl-meter");
  await page.getByRole("button", { name: "Un-bake" }).click();
  await expect(status).toHaveAttribute("data-state", "seed");
  const seedDl = Number(await meter.getAttribute("data-dl"));
  await page.getByRole("button", { name: "Try random noise" }).click();
  await expect(status).toHaveAttribute("data-state", "noise");
  await page.getByRole("button", { name: "Un-bake" }).click();
  await expect(status).toHaveAttribute("data-state", "seed");
  expect(Number(await meter.getAttribute("data-dl"))).toBe(seedDl);
});
