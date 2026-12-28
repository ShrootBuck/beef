import { expect, test } from "@playwright/test";

test("dialogs dismiss on the backdrop, Escape and Close", async ({ page }) => {
  await page.goto("/");
  const dialog = page.getByRole("dialog");
  const guide = page.getByRole("button", { name: "How it works" });
  await expect(
    page.getByRole("button", { name: "Sign in with Apple" }),
  ).toBeEnabled();
  await guide.click();
  await dialog.getByRole("heading").first().click();
  await dialog.click({ position: { x: 30, y: 18 } });
  await expect(dialog).toBeVisible();
  await page.mouse.click(8, 8);
  await expect(dialog).toHaveCount(0);
  await guide.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await guide.click();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
});
test("tap outside a mobile dialog", async ({ browser, baseURL }) => {
  const page = await browser.newPage({
    baseURL,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: "Sign in with Apple" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Privacy" }).tap();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.touchscreen.tap(5, 5);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.close();
});
