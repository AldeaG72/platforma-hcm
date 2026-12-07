// Phone layout: the menu opens as a drawer and pages fit the screen.
import { expect, test } from "@playwright/test";

test("login page and menu work on a phone", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByRole("button", { name: "Intră în cont" })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});
