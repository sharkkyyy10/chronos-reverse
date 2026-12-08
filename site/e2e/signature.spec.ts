import { expect, test } from "@playwright/test";

test("signature verifies the right name and rejects another", async ({ page }) => {
  await page.goto("/");
  const status = page.getByTestId("sig-status");
  await expect(status).toHaveAttribute("data-state", "signed");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(status).toHaveAttribute("data-state", "verified");
  await page.getByLabel("Verify against").fill("Grace Hopper");
  await page.getByRole("button", { name: "Verify" }).click();
  await expect(status).toHaveAttribute("data-state", "rejected");
});
