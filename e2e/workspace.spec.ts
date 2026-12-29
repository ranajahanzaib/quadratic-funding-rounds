import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
test("workspace navigation and matching", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Community overview" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Matching Simulator" }).click();
  await expect(
    page.getByRole("heading", { name: "Explore matching" }),
  ).toBeVisible();
  await page.getByLabel("Matching pool (base units)").fill("123");
  await expect(page.getByText("Unallocated: 0")).toBeVisible();
  await page.getByRole("button", { name: "Distribution Verifier" }).click();
  await expect(page.getByLabel("Manifest JSON")).toBeVisible();
});
test("overview accessibility", async ({ page }) => {
  await page.goto("/");
  const scan = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(scan.violations).toEqual([]);
});
