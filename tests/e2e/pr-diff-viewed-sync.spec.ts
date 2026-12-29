import { expect, test } from "@playwright/test";

const files = (page: import("@playwright/test").Page) => page.getByRole("dialog", { name: /Review files/ });
const box = (page: import("@playwright/test").Page, name: string) => files(page).getByRole("checkbox", { name: `Viewed: ${name}` });
const marks = () => {
  const key = Object.keys(localStorage).find((one) => one.startsWith("demoViewedFiles:"));
  return key ? (JSON.parse(localStorage.getItem(key)!) as { path: string }[]).map((file) => file.path) : [];
};

test("V marks the file in Azure DevOps too, and a mark taken off there is off here", async ({ page }) => {
  const open = async () => {
    await page.goto("/");
    await page.getByRole("grid", { name: "My review pull requests" }).getByText("!101").waitFor();
    await page.keyboard.press("v");
    await files(page).locator("[data-diff-line]").first().waitFor();
  };
  await open();
  await box(page, "/src/app/dashboard.ts").click();
  await box(page, "/src/app/config.ts").click();
  await expect.poll(() => page.evaluate(marks)).toEqual(["/src/app/dashboard.ts", "/src/app/config.ts"]);

  // The web UI takes one of them off.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((one) => one.startsWith("demoViewedFiles:"))!;
    localStorage.setItem(key, JSON.stringify(JSON.parse(localStorage.getItem(key)!).slice(1)));
  });
  await open();
  await expect(box(page, "/src/app/dashboard.ts")).toHaveAttribute("aria-checked", "false");
  await expect(box(page, "/src/app/config.ts")).toHaveAttribute("aria-checked", "true");
});
