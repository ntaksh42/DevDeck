// Helpers for bug reproduction scripts: open the browser demo, outline the broken
// spot in red with a caption, and take a screenshot.
import { chromium } from "@playwright/test";

const MARK = "data-bug-hunt-mark";

/** Runs `fn(page, errors)`; `errors` collects page errors and console errors. */
export async function withApp(url, fn) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.goto(url, { timeout: 120_000 });
    await page.waitForLoadState("networkidle");
    return await fn(page, errors);
  } finally {
    await browser.close();
  }
}

/** Outlines `locator` in red. The overlay does not move focus or take clicks. */
export async function mark(locator, caption) {
  await locator.scrollIntoViewIfNeeded();
  await locator.evaluate(
    (element, { attribute, caption }) => {
      const rect = element.getBoundingClientRect();
      const add = (style, text) => {
        const node = document.createElement("div");
        node.setAttribute(attribute, "");
        // A manual popover sits in the top layer, above modal dialogs.
        node.popover = "manual";
        Object.assign(
          node.style,
          { position: "fixed", inset: "auto", margin: "0", border: "0", padding: "0", overflow: "visible", background: "transparent", pointerEvents: "none" },
          style,
        );
        node.textContent = text;
        document.body.append(node);
        node.showPopover();
        return node;
      };
      add(
        {
          left: `${rect.left - 3}px`,
          top: `${rect.top - 3}px`,
          width: `${rect.width + 6}px`,
          height: `${rect.height + 6}px`,
          boxSizing: "border-box",
          border: "3px solid #e11d48",
          borderRadius: "4px",
        },
        "",
      );
      if (!caption) return;
      const label = add(
        { background: "#e11d48", color: "#fff", font: "bold 14px sans-serif", padding: "3px 8px", borderRadius: "4px" },
        caption,
      );
      const below = rect.bottom + 6;
      const top = below + label.offsetHeight < window.innerHeight ? below : rect.top - label.offsetHeight - 6;
      label.style.top = `${Math.max(0, top)}px`;
      label.style.left = `${Math.max(0, Math.min(rect.left - 3, window.innerWidth - label.offsetWidth))}px`;
    },
    { attribute: MARK, caption },
  );
}

/** Takes a screenshot, then removes every mark so the next step starts clean. */
export async function shoot(page, path) {
  await page.screenshot({ path });
  await page.evaluate((attribute) => {
    document.querySelectorAll(`[${attribute}]`).forEach((node) => node.remove());
  }, MARK);
  console.log(`screenshot → ${path}`);
}
