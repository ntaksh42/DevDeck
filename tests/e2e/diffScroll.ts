import { expect, type Locator, type Page } from "@playwright/test";

export type DiffFixture = {
  /** Number of lines of each file; the files are named /big/f00.ts, /big/f01.ts and so on. */
  files: number[];
  /** Every n-th line is long enough to wrap; 0 for none. */
  longEvery?: number;
  /** Milliseconds until the lines of a file arrive, as from Azure DevOps; one number for all files or one for each. */
  delay?: number | number[];
  prefs?: Record<string, unknown>;
  viewport?: { width: number; height: number };
  /** Settings' UI scale in percent. */
  uiScale?: number;
  /** The file with a comment on the whole of it, which stands above its lines. */
  commentOn?: number;
  /** Comments on lines: the file, the line counted from 0, whether it is resolved, and the number of paragraphs. */
  comments?: { file: number; line: number; resolved?: boolean; paragraphs?: number }[];
};

export const bigFile = (index: number) => `/big/f${String(index).padStart(2, "0")}.ts`;

/** Opens a review with files made up for the test, on the first of them. */
export async function openBigDiff(page: Page, { files, longEvery = 0, delay = 0, prefs = {}, viewport, uiScale, commentOn, comments = [] }: DiffFixture) {
  if (viewport) await page.setViewportSize(viewport);
  await page.addInitScript(([prefs, uiScale]) => {
    localStorage.setItem("prDiffReviewPrefs", JSON.stringify(prefs));
    if (uiScale) localStorage.setItem("azdodeck:uiScale", String(uiScale));
    // React's development build logs every drawn component to the profiler, which stops a large diff for seconds.
    Object.defineProperty(console, "timeStamp", { value: undefined });
  }, [{ version: 3, ...prefs }, uiScale] as const);
  await page.route("**/demo/prReview.ts*", async (route) => {
    const response = await route.fetch();
    const source = await response.text();
    const body = source
      .replace(/function demoPrFilesFor\([^)]*\)\s*\{/, `$&
        return ${JSON.stringify(files.map((_, index) => ({ path: bigFile(index), changeType: "edit", originalPath: null })))};`)
      .replace(/function demoPrFileDiff\(input\)\s*\{/, `$&
        const at = ${JSON.stringify(files.map((_, index) => bigFile(index)))}.indexOf(input?.filePath);
        if (at >= 0) {
          const text = (word) => Array.from({length: ${JSON.stringify(files)}[at]}, (_, i) =>
            (i % 40 === 20 ? word : "line") + " " + at + ":" + i + (${longEvery} && i % ${longEvery || 1} === 0 ? " word".repeat(60 + i % 5 * 60) : "")).join("\\n");
          const diff = {filePath: input.filePath, baseContent: text("old"), targetContent: text("new"), baseUnavailableReason: null, targetUnavailableReason: null};
          const delay = [${delay}][at] ?? [${delay}][0];
          return delay ? new Promise((resolve) => setTimeout(() => resolve(diff), delay)) : diff;
        }`)
      .replace(/const threads(?:: PrThread\[\])? = \[/, commentOn == null ? "$&" : `$&{id: 900, status: "active", isResolved: false, filePath: "${bigFile(commentOn)}", rightLine: null, rightLineEnd: null, leftLine: null, leftLineEnd: null,
        comments: [{id: 1, parentCommentId: 0, content: "On the file", author: "Riley Reviewer", publishedDate: "2026-05-22T09:00:00Z", isSystem: false, isMine: false, likesCount: 0, isLikedByMe: false}]},`)
      .replace(/const threads(?:: PrThread\[\])? = \[/, `$&${comments.map(({ file, line, resolved = false, paragraphs = 1 }, index) => `${JSON.stringify({
        id: 910 + index, status: resolved ? "fixed" : "active", isResolved: resolved, filePath: bigFile(file), rightLine: line + 1, rightLineEnd: line + 1, leftLine: null, leftLineEnd: null,
        comments: [{ id: 1, parentCommentId: 0, content: Array.from({ length: paragraphs }, () => `Comment on ${file}:${line}`).join("\n\n"), author: "Riley Reviewer", publishedDate: "2026-05-22T09:00:00Z", isSystem: false, isMine: false, likesCount: 0, isLikedByMe: false }],
      })},`).join("")}`);
    // A renamed demo function would leave the small demo files, and the tests would pass on those.
    expect(body.match(/\/big\/f00\.ts/g)).toHaveLength((commentOn === 0 ? 3 : 2) + comments.filter(({ file }) => file === 0).length);
    await route.fulfill({ response, body });
  });
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true }).focus();
  await page.keyboard.press("v");
  const review = page.getByRole("dialog", { name: /Review files of pull request/ });
  const pane = review.locator("[data-diff-scroll]");
  await showFile(pane, review, 0);
  return { review, pane };
}

/** Selects a file in the list and waits for its own lines, not those of the file before. */
export async function showFile(pane: Locator, review: Locator, index: number) {
  await review.locator(`[data-diff-file="${bigFile(index)}"]`).click();
  await expect(pane.getByText(new RegExp(`^(line|new) ${index}:\\d+`)).first()).toBeAttached();
  await review.focus();
}

type Scroll = {
  /** Pixels to scroll by; or, with `to`, the places to go to as a share of the whole height. */
  by?: number;
  times?: number;
  to?: number[];
  /** Frames to watch after each step, for what is drawn late. */
  settle?: number;
};
export type Painted = {
  /** Frames that showed an empty space or "Loading…" where lines belong. */
  blank: string[];
  /** Lines on screen that moved by something other than the scrolling. */
  moved: string[];
  /** How many lines were compared with the frame before. */
  compared: number;
  /** The most lines in the page at once. */
  mostLines: number;
};

/**
 * Scrolls step by step and looks at every frame as it is painted. A
 * ResizeObserver reads after the app's own work for the frame; a timer or the
 * next animation frame would miss a blank frame that is filled right after.
 */
export function watchScroll(pane: Locator, { by = 0, times = 1, to, settle = 0 }: Scroll): Promise<Painted> {
  return pane.evaluate(async (el, { by, times, to, settle }) => {
    const marker = document.body.appendChild(document.createElement("div"));
    marker.style.cssText = "position:fixed;width:1px;height:1px;visibility:hidden";
    let onPaint: (() => void) | null = null;
    const observer = new ResizeObserver(() => { onPaint?.(); onPaint = null; });
    observer.observe(marker);
    const painted = () => new Promise<ReturnType<typeof look>>((resolve) => {
      requestAnimationFrame(() => {
        onPaint = () => resolve(look());
        marker.style.width = marker.style.width === "1px" ? "2px" : "1px";
      });
    });
    const look = () => {
      const view = el.getBoundingClientRect();
      const lines = new Map<string, { row: HTMLElement; top: number }>();
      let blank = 0;
      for (let y = view.top + 2; y < view.bottom - 20; y += 16) {
        const hit = document.elementFromPoint(view.left + 150, y) as HTMLElement | null;
        if (!hit || hit === el || hit.textContent === "Loading…" || (hit.ariaHidden === "true" && hit.style.height)) blank += 1;
        const line = hit?.closest<HTMLElement>("[data-diff-line]");
        const file = line?.closest<HTMLElement>("[data-diff-section]")?.dataset.diffSection ?? "";
        if (line) lines.set(`${file}:${line.dataset.diffLine}`, { row: line, top: line.getBoundingClientRect().top });
      }
      return { lines, blank };
    };
    const result = { blank: [] as string[], moved: [] as string[], compared: 0, mostLines: 0 };
    let before = (await painted()).lines;
    for (let step = 0; step < (to?.length ?? times); step += 1) {
      const from = el.scrollTop;
      el.scrollTop = to ? (el.scrollHeight - el.clientHeight) * to[step] : from + by;
      let scrolled = (el.scrollTop - from) * (el.currentCSSZoom || 1);
      for (let frame = 0; frame <= settle; frame += 1) {
        const { lines, blank } = await painted();
        const at = `step ${step} frame ${frame} at ${Math.round(el.scrollTop)}`;
        if (blank || lines.size === 0) result.blank.push(`${at}: ${blank} points`);
        // From the lines seen before, so that one thrown out of the view is noticed as well.
        const view = el.getBoundingClientRect();
        for (const [line, { row, top }] of before) {
          const expected = top - scrolled;
          if (expected < view.top + 40 || expected > view.bottom - 40) continue;
          result.compared += 1;
          const off = row.isConnected ? row.getBoundingClientRect().top - expected : Infinity;
          if (Math.abs(off) > 1.5) result.moved.push(`${at}: ${line} by ${Math.round(off)}`);
        }
        result.mostLines = Math.max(result.mostLines, el.querySelectorAll("[data-diff-line]").length);
        before = lines;
        scrolled = 0;
      }
    }
    observer.disconnect();
    marker.remove();
    return result;
  }, { by, times, to, settle });
}

/** The first whole line in view and how far below the top edge it is. */
export function topLine(pane: Locator) {
  return pane.evaluate((el) => {
    const edge = el.getBoundingClientRect().top + 32;
    const row = [...el.querySelectorAll<HTMLElement>("[data-diff-line]")].find((line) => line.getBoundingClientRect().top >= edge);
    const file = row?.closest<HTMLElement>("[data-diff-section]")?.dataset.diffSection ?? "";
    return { line: `${file}:${row?.dataset.diffLine}`, top: row ? row.getBoundingClientRect().top - edge : NaN };
  });
}
