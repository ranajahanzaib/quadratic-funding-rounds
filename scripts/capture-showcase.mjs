import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.QF_SHOWCASE_URL ?? "http://localhost:3000";
const directory = "docs/screenshots";
await mkdir(directory, { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(baseURL);
  await page.getByText(/Connected · Chain 31337/).waitFor();
  await page.getByRole("heading", { name: "Project contributions" }).waitFor();
  await page.locator(".recharts-bar").first().waitFor();
  await page.screenshot({
    path: directory + "/overview.png",
    animations: "disabled",
  });

  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page
    .getByRole("button", { name: /Community Library Digitization/ })
    .waitFor();
  await page.locator(".project-card img").first().waitFor();
  await page
    .locator(".project-card img")
    .first()
    .evaluate((image) => image.decode());
  await page.screenshot({
    path: directory + "/projects.png",
    animations: "disabled",
  });

  await page.getByRole("button", { name: "Matching Simulator" }).click();
  await page.getByRole("heading", { name: "Explore matching" }).waitFor();
  await page.screenshot({
    path: directory + "/simulator.png",
    animations: "disabled",
  });

  await page.getByRole("button", { name: "Distribution Verifier" }).click();
  const selector = page.getByRole("combobox", { name: "Round to verify" });
  await selector.locator("option").nth(1).waitFor({ state: "attached" });
  await selector.selectOption({ index: 1 });
  if (process.env.QF_SHOWCASE_MANIFEST) {
    await page
      .getByLabel("Manifest JSON")
      .setInputFiles(process.env.QF_SHOWCASE_MANIFEST);
    await page
      .getByRole("button", { name: "Verify against configured chain" })
      .click();
  } else {
    await page.getByRole("button", { name: "Reconstruct and verify" }).click();
  }
  await page
    .getByText("Chain snapshot and allocation verified.")
    .waitFor({ timeout: 60000 });
  await page
    .getByText("Chain snapshot and allocation verified.")
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: directory + "/verification.png",
    animations: "disabled",
  });
  if (errors.length) throw new Error("Browser errors: " + errors.join("; "));
  console.log("Showcase screenshots saved in " + directory);
} finally {
  await browser.close();
}
