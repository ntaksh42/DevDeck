import { expect, test, type Page } from "@playwright/test";

async function openPreview(page: Page, key: string, name: string) {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  if (key !== "r") {
    await page.keyboard.press("g");
    await page.keyboard.press(key);
  }
  if (key === "p") {
    await page.locator("[data-board-header]").filter({ hasText: "CI" }).press("Enter");
    await page.getByRole("row", { name: /Failed 20260613\.4/ }).click();
    await page.keyboard.press("Enter");
  }
  const handle = page.getByRole("separator", { name: `Resize ${name} preview columns`, exact: true });
  await expect(handle).toBeVisible();
  return handle;
}

for (const [name, key] of [["Work Items", "v"], ["Pipelines", "p"]]) {
  test(`${name}: drag, persist, resize with the keyboard and reset the preview split`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    const handle = await openPreview(page, key, name);
    const ratio = () => handle.evaluate(el => {
      const row = el.parentElement!.parentElement!;
      return row.firstElementChild!.getBoundingClientRect().width / row.getBoundingClientRect().width;
    });
    await expect.poll(ratio).toBeCloseTo(0.36, 2);
    const pos = (await handle.boundingBox())!;
    const x = pos.x + pos.width / 2;
    const y = pos.y + 45;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 104, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(ratio).toBeGreaterThan(0.46);
    const saved = await ratio();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(handle).toHaveCount(0);
    await page.setViewportSize({ width: 2100, height: 900 });
    await expect.poll(ratio).toBeCloseTo(saved, 2);
    await openPreview(page, key, name);
    await expect.poll(ratio).toBeCloseTo(saved, 2);
    await handle.press("ArrowLeft");
    await expect.poll(ratio).toBeLessThan(saved - 0.01);
    await handle.press("Escape");
    await expect(handle).toBeFocused();
    await expect.poll(ratio).toBeCloseTo(0.36, 2);
    await handle.press("End");
    await expect.poll(ratio).toBeGreaterThan(0.5);
    await handle.dblclick();
    await expect.poll(ratio).toBeCloseTo(0.36, 2);
  });
}

test("Open run stays inside a narrow preview", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/?scenario=rich-text");
  const button = page.getByRole("button", { name: /^Open the failed run of/ }).first();
  await expect(button).toBeVisible();
  const { right, folded } = await button.evaluate((el) => ({
    right: el.getBoundingClientRect().right,
    folded: el.scrollHeight > el.clientHeight + 1,
  }));
  expect(right).toBeLessThanOrEqual(1024);
  expect(folded).toBe(false);
});
