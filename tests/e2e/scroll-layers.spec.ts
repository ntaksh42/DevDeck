import { expect, test, type Page } from "@playwright/test";

// At 100% display scaling Chromium repaints a whole scroll area for every
// scrolled frame unless its background is opaque, which stutters on a 4K
// screen. `--surface` in src/index.css gives scroll areas the background they
// sit on; this checks the result in every view.

const VIEWS: Record<string, { keys: string[]; layout?: string }> = {
  "My Reviews": { keys: [] },
  "PR diff": { keys: ["v"] },
  "PR C# / C++ dependencies": { keys: ["v", "Shift+u"] },
  "My Pull Requests": { keys: ["g", "m"] },
  "PR search": { keys: ["g", "s"] },
  Inbox: { keys: ["g", "i"] },
  "My Work Items": { keys: ["g", "w"] },
  "Work Item Views": { keys: ["g", "v"] },
  "Work Item Views board": { keys: ["g", "v"], layout: "board" },
  "Work Item Views insights": { keys: ["g", "v"], layout: "insights" },
  "Work item search": { keys: ["g", "f"] },
  Pipelines: { keys: ["g", "p"] },
  Notifications: { keys: ["g", "n"] },
  Settings: { keys: ["Control+,"] },
  Agent: { keys: ["Control+j"] },
  Help: { keys: ["?"] },
  "Command palette": { keys: ["Control+k"] },
};

/** Areas smaller than this are cheap to repaint. */
const MIN_HEIGHT = 200;

/** Makes every scroll area on screen overflow, each by another amount, and names it. */
function overflowAll(page: Page) {
  return page.evaluate((minHeight) => {
    const names: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      // dockview's own frames never scroll: the panels fill them. Sideways areas are as tall as their content.
      if (el.matches(".dv-view, textarea, .overflow-x-auto:not(.overflow-y-auto)") || !/auto|scroll/.test(getComputedStyle(el).overflowY)) continue;
      if (el.clientHeight < minHeight || el.clientWidth < 100 || !el.checkVisibility()) continue;
      const filler = document.createElement("div");
      filler.style.cssText = `flex: none; width: 1px; height: ${3000 + names.length * 41}px`;
      el.append(filler);
      el.dataset.scrollArea = String(names.length);
      names.push(`${el.closest("[aria-label]")?.getAttribute("aria-label")}: ${el.className}`);
    }
    return names;
  }, MIN_HEIGHT);
}

for (const [view, { keys, layout }] of Object.entries(VIEWS)) {
  test(`${view} scrolls on layers of its own at 100% display scaling`, async ({ page }) => {
    await page.addInitScript((layout) => {
      if (!layout) return;
      localStorage.setItem("azdodeck:workItemViewLayout:scroll-test", layout);
      localStorage.setItem("azdodeck:workItemQueryViews", JSON.stringify([
        { id: "scroll-test", name: "Scroll test", projectId: "platform", pinned: true, wiql: "SELECT [System.Id] FROM WorkItems", extraColumns: [] },
      ]));
    }, layout);
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.goto("/?scenario=rich-text");
    const grid = page.getByRole("grid", { name: "My review pull requests" });
    if (view === "PR C# / C++ dependencies") await grid.getByRole("row", { name: /Migrate token signing/ }).click();
    else await grid.getByRole("row", { selected: true }).focus();
    for (const key of keys) await page.keyboard.press(key);
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => devicePixelRatio)).toBe(1);

    const cdp = await page.context().newCDPSession(page);
    let heights: number[] = [];
    cdp.on("LayerTree.layerTreeDidChange", ({ layers }) => { if (layers) heights = layers.map((layer) => layer.height); });
    await cdp.send("DOM.enable");
    await cdp.send("LayerTree.enable");
    const names = await overflowAll(page);
    expect(names.length).toBeGreaterThan(1);
    // A scroll area with a layer of its own has one as tall as its content.
    await expect.poll(async () => {
      const contents = await page.evaluate((count) => Array.from({ length: count }, (_, index) => {
        const el = document.querySelector(`[data-scroll-area="${index}"]`);
        if (!el) return null;
        el.scrollTop = el.scrollTop ? 0 : 40;
        return el.scrollHeight;
      }), names.length);
      return names.filter((_, index) => contents[index] == null || !heights.some((height) => Math.abs(height - contents[index]!) <= 2));
    }).toEqual([]);
  });
}
