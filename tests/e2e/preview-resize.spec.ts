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

for (const { name, key, initial = 0.36, dragged = 0.1, narrow = 1280 } of [
  { name: "Work Items", key: "v" },
  // The Inbox details span the whole list, so the same drag is a smaller share and the columns stack later.
  { name: "Inbox", key: "i", initial: 0.5, dragged: 0.05, narrow: 700 },
  { name: "Pipelines", key: "p" },
]) {
  test(`${name}: drag, persist, resize with the keyboard and reset the preview split`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 900 });
    const handle = await openPreview(page, key, name);
    const ratio = () => handle.evaluate(el => {
      const row = el.parentElement!.parentElement!;
      return row.firstElementChild!.getBoundingClientRect().width / row.getBoundingClientRect().width;
    });
    await expect.poll(ratio).toBeCloseTo(initial, 2);
    const pos = (await handle.boundingBox())!;
    const x = pos.x + pos.width / 2;
    const y = pos.y + 45;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 104, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(ratio).toBeGreaterThan(initial + dragged);
    const saved = await ratio();
    await page.setViewportSize({ width: narrow, height: 800 });
    await expect(handle).toHaveCount(0);
    await page.setViewportSize({ width: 2100, height: 900 });
    await expect.poll(ratio).toBeCloseTo(saved, 2);
    await openPreview(page, key, name);
    await expect.poll(ratio).toBeCloseTo(saved, 2);
    await handle.press("ArrowLeft");
    await expect.poll(ratio).toBeLessThan(saved - 0.005);
    await handle.press("Escape");
    await expect(handle).toBeFocused();
    await expect.poll(ratio).toBeCloseTo(initial, 2);
    await handle.press("End");
    await expect.poll(ratio).toBeGreaterThan(initial + 0.14);
    await handle.dblclick();
    await expect.poll(ratio).toBeCloseTo(initial, 2);
  });
}
