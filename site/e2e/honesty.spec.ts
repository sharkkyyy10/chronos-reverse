import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";

test("honesty mode: a random file reports no short generator", async ({ page }) => {
  await page.goto("/");
  await page.locator("#file-input").setInputFiles({
    name: "noise.bin",
    mimeType: "application/octet-stream",
    buffer: randomBytes(32 * 1024),
  });
  const out = page.getByTestId("file-result");
  await expect(out).toHaveAttribute("data-state", "not-found", { timeout: 30_000 });
  await expect(out).toContainText("No short generator found in this search space.");
});

test("a generated file is recognised in the browser", async ({ page, request }) => {
  const vectors = await (await request.get("/data/vectors.json")).json();
  const hex: string = vectors.search[0].data_hex;
  await page.goto("/");
  await page.locator("#file-input").setInputFiles({
    name: "rule30.bin",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(hex, "hex"),
  });
  const out = page.getByTestId("file-result");
  await expect(out).toHaveAttribute("data-state", "found", { timeout: 30_000 });
  await expect(out).toContainText("Generator found.");
});

test("files over 64 kB are refused politely", async ({ page }) => {
  await page.goto("/");
  await page.locator("#file-input").setInputFiles({
    name: "big.bin",
    mimeType: "application/octet-stream",
    buffer: Buffer.alloc(70 * 1024),
  });
  await expect(page.getByTestId("file-result")).toHaveAttribute("data-state", "too-large");
});
