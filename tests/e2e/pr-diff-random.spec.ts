// Mixes the actions of the file review at random and checks after each one what must always hold.
//
// The seeds are fixed, so CI runs the same actions every time. To look for new failures:
//   DIFF_RANDOM_SEEDS=100-140 DIFF_RANDOM_STEPS=80 pnpm exec playwright test -c playwright.worktree.config.ts pr-diff-random.spec --retries=0
// A failure prints the actions up to it; DIFF_RANDOM_SEEDS=3 DIFF_RANDOM_ACTIONS="j d c Escape" runs just those, on that seed's layout.
import { expect, test, type Page } from "@playwright/test";
import { openBigDiff } from "./diffScroll";
import { movesCursor, pickAction, placeOf, problemsNow, randomFrom, runAction } from "./diffRandom";

const seeds = (process.env.DIFF_RANDOM_SEEDS ?? "1-6").split(",").flatMap((part) => {
  const [first, last = first] = part.split("-").map(Number);
  return Array.from({ length: last - first + 1 }, (_, index) => first + index);
});
const steps = Number(process.env.DIFF_RANDOM_STEPS ?? 40);
const replay = process.env.DIFF_RANDOM_ACTIONS?.trim().split(/\s+/);
/** Above what a busy machine takes (4.4 s was measured); the freeze this looks for lasted 15 s. */
const LONGEST_TASK_MS = 8000;

test.describe.configure({ timeout: 60_000 + (replay?.length ?? steps) * 3000 });

const done: string[] = [];
let layout = 0;
test.afterEach(({}, info) => {
  if (info.status !== info.expectedStatus) console.log(`Replay "${info.title}" with DIFF_RANDOM_SEEDS=${layout} DIFF_RANDOM_ACTIONS="${done.join(" ")}"`);
});

/** Runs the given actions, or without them as many random ones as `steps`. */
async function useReview(page: Page, seed: number, given?: string[]) {
  done.length = 0;
  layout = seed;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  await page.addInitScript(() => {
    new PerformanceObserver((list) => {
      const { dataset } = document.documentElement;
      for (const task of list.getEntries()) dataset.longest = String(Math.max(Number(dataset.longest ?? 0), task.duration));
    }).observe({ type: "longtask" });
  });
  const { review } = await openBigDiff(page, {
    files: [300, 40, 900, 5, 1500], longEvery: 9, delay: [0, 150, 0, 300, 50], commentOn: 2,
    prefs: { split: seed % 2 === 0, allFiles: seed % 3 === 0, wrapLines: seed % 4 < 2 },
  });
  await page.evaluate(() => { delete document.documentElement.dataset.longest; });

  const random = randomFrom(seed);
  for (let step = 0; step < (given?.length ?? steps); step += 1) {
    const place = await placeOf(page);
    const action = given?.[step] ?? pickAction(random, place, done.at(-1));
    done.push(action);
    await test.step(action, async () => {
      await runAction(page, action);
      const cursorInView = place === "diff" && movesCursor(action);
      await expect.poll(() => problemsNow(page, cursorInView), { message: `after ${step + 1} actions, the last ${action}` }).toEqual([]);
      expect(errors).toEqual([]);
      const longest = await page.evaluate(() => Number(document.documentElement.dataset.longest ?? 0));
      expect(longest, "the window did not answer for this many ms").toBeLessThan(LONGEST_TASK_MS);
    });
  }

  // Whatever is open closes with Esc, and the list behind has the focus again.
  for (let press = 0; press < 12 && await review.isVisible(); press += 1) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(100);
  }
  await expect(review).toBeHidden();
  await expect(page.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true })).toBeFocused();
}

for (const seed of seeds) {
  test(`any mix of actions leaves the file review usable (seed ${seed})`, ({ page }) => useReview(page, seed, replay));
}

// Failures the random runs found, kept as their shortest actions.
const FIXED = [
  { name: "selecting from a line that is folded away shows it", seed: 3, actions: "file:0.7 Shift+ArrowUp" },
  { name: "opening another file from a comment box keeps the focus", seed: 13, actions: "Alt+c type:line file:0.41" },
  { name: "going to the next file beside an open comment box keeps the focus", seed: 1, actions: "c line:0.28 j" },
  { name: "hiding the file list from a focused file keeps the focus", seed: 1, actions: "file:0.36 Control+b" },
  { name: "keys in the overview stay out of the views behind the review", seed: 1, actions: "Alt+o Control+f Control+p Control+g Control+n Alt+ArrowLeft" },
];
for (const { name, seed, actions } of FIXED) {
  test(name, ({ page }) => useReview(page, seed, actions.split(" ")));
}
