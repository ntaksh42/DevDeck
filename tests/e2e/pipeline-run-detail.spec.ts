import { expect, test, type Page } from "@playwright/test";

async function openPipelines(page: Page) {
  await page.goto("/");
  await page.getByRole("grid", { name: "My review pull requests" }).waitFor();
  await page.keyboard.press("g");
  await page.keyboard.press("p");
  await expect(page.locator("[data-board-header]").first()).toBeVisible();
}

/** Opens the failed CI run in the preview with the keyboard alone. */
async function openFailedCiRun(page: Page) {
  const ci = page.locator("[data-board-header]").filter({ hasText: "CI" });
  // Each pipeline lists its newest runs without being opened.
  await expect(ci).toHaveAttribute("aria-expanded", "true");
  const grid = page.getByRole("grid", { name: "CI runs" });
  const failed = grid.getByRole("row", { name: /Failed 20260613\.4/ });
  await failed.click();
  await expect(failed).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Enter");
  const preview = page.getByRole("tabpanel", { name: "Preview" });
  await expect(preview).toContainText("feature/login · pullRequest");
  return { grid, failed, preview };
}

test("watched pipeline headers move with J / K / Home / End and Enter folds a pipeline", async ({ page }) => {
  await openPipelines(page);
  const headers = page.locator("[data-board-header]");
  await expect(headers).toHaveText([/Nightly/, /CI/]);
  await headers.first().focus();
  await page.keyboard.press("j");
  await expect(headers.nth(1)).toBeFocused();
  await page.keyboard.press("k");
  await expect(headers.nth(0)).toBeFocused();
  await page.keyboard.press("End");
  await expect(headers.nth(1)).toBeFocused();
  await page.keyboard.press("Home");
  await expect(headers.nth(0)).toBeFocused();

  // The board is one roving tab stop: only one header is tabbable.
  await expect(headers.nth(0)).toHaveAttribute("tabindex", "0");
  await expect(headers.nth(1)).toHaveAttribute("tabindex", "-1");

  const ci = headers.nth(1);
  await ci.focus();
  const expanded = await ci.getAttribute("aria-expanded");
  await page.keyboard.press("Enter");
  await expect(ci).toHaveAttribute("aria-expanded", expanded === "true" ? "false" : "true");
  await page.keyboard.press("Enter");
  await expect(ci).toHaveAttribute("aria-expanded", expanded ?? "false");
});

test("F jumps to the first failed step and its log; Esc returns to the run row", async ({ page }) => {
  await openPipelines(page);
  const { failed, preview } = await openFailedCiRun(page);

  await page.keyboard.press("f");
  const step = preview.getByRole("treeitem", { name: /Push to registry/ });
  await expect(step).toHaveAttribute("aria-selected", "true");
  await expect(step).toBeFocused();
  await expect(preview.getByRole("heading", { name: "Log — Push to registry" })).toBeVisible();
  await expect(preview).toContainText("##[error]unauthorized: authentication required");

  // Errors/warnings only keeps the failure lines and drops the rest.
  const errorsOnly = preview.getByRole("button", { name: /Errors\/warnings only/ });
  await errorsOnly.click();
  await expect(preview).toContainText("##[error]Process completed with exit code 1.");
  await expect(preview).not.toContainText("Login Succeeded");
  await errorsOnly.click();
  await expect(preview).toContainText("Login Succeeded");

  await step.focus();
  await page.keyboard.press("Escape");
  await expect(failed).toBeFocused();
});

test("R asks before re-running; Esc keeps the run and Enter on Re-run queues it", async ({ page }) => {
  await openPipelines(page);
  const { preview } = await openFailedCiRun(page);
  await preview.getByRole("tree", { name: "Run timeline" }).getByRole("treeitem").first().focus();

  await page.keyboard.press("r");
  const bar = page.getByRole("alertdialog", { name: /^Queue a new run of CI on feature\/login\?/ });
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bar).toBeHidden();
  await expect(page.getByRole("button", { name: "View options" })).toBeFocused();

  await preview.getByRole("tree", { name: "Run timeline" }).getByRole("treeitem").first().focus();
  await page.keyboard.press("r");
  await expect(bar.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(bar.getByRole("button", { name: "Set variables…" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(bar.getByRole("button", { name: "Re-run" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bar).toBeHidden();
  await expect(page.getByRole("button", { name: "View options" })).toBeFocused();

  // X on a finished run does not offer to cancel it.
  await preview.getByRole("tree", { name: "Run timeline" }).getByRole("treeitem").first().focus();
  await page.keyboard.press("x");
  await expect(page.getByRole("alertdialog", { name: "Cancel this run?" })).toBeHidden();
});

test("a failed run shows its log right under the Timeline, above Tests and Artifacts", async ({ page }) => {
  await openPipelines(page);
  const { preview } = await openFailedCiRun(page);
  const log = preview.getByRole("heading", { name: "Log — Push to registry" });
  await expect(log).toBeVisible();
  const top = async (name: RegExp) => (await preview.getByText(name).first().boundingBox())?.y ?? 0;
  const logY = (await log.boundingBox())?.y ?? 0;
  expect(logY).toBeGreaterThan(await top(/^Timeline$/));
  expect(logY).toBeLessThan(await top(/^Tests \(/));
  expect(logY).toBeLessThan(await top(/^Artifacts \(/));
});

test("T on a failed stage row asks which jobs to retry; Esc returns to the row", async ({ page }) => {
  await openPipelines(page);
  const { preview } = await openFailedCiRun(page);
  const tree = preview.getByRole("tree", { name: "Run timeline" });
  const build = tree.getByRole("treeitem", { name: /Build/ }).first();
  await expect(build.getByRole("button", { name: "Retry stage Build" })).toBeVisible();

  await build.focus();
  await page.keyboard.press("t");
  const bar = page.getByRole("alertdialog", { name: "Retry stage Build in this run?" });
  await expect(bar.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(bar).toBeHidden();
  await expect(build).toBeFocused();

  await page.keyboard.press("t");
  await page.keyboard.press("Tab");
  await expect(bar.getByRole("button", { name: "Retry all jobs" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(bar.getByRole("button", { name: "Retry failed jobs" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bar).toBeHidden();
  await expect(build).toBeFocused();
});

test("Delete on a pipeline header stops watching it", async ({ page }) => {
  await openPipelines(page);
  const headers = page.locator("[data-board-header]");
  const nightly = headers.filter({ hasText: "Nightly" });
  await nightly.focus();
  await page.keyboard.press("Delete");
  await expect(headers).toHaveText([/CI/]);
  await expect(page.getByRole("button", { name: "Remove Nightly from watched pipelines" })).toHaveCount(0);
});

test("queues a run from the keyboard: pick a pipeline, Esc cancels, Ctrl+Enter queues", async ({ page }) => {
  await openPipelines(page);
  const add = page.getByRole("button", { name: "Add pipeline" });
  const picker = page.getByRole("combobox", { name: "Pipeline", exact: true });
  const queueRun = page.getByRole("button", { name: "Queue run" });

  await add.press("Enter");
  // The search takes the focus once the pipeline definitions have loaded.
  await expect(picker).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("listbox", { name: "Pipeline" })).toBeVisible();
  await page.keyboard.type("Nightly");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Add pipeline" })).toBeHidden();
  // Picking a pipeline focuses its row, which Queue run then targets.
  await expect(page.locator("[data-board-header]").filter({ hasText: "Nightly" })).toBeFocused();
  await expect(queueRun).toHaveAttribute("aria-description", "Nightly");

  await queueRun.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Queue Nightly" });
  const branch = dialog.getByRole("textbox", { name: "Branch" });
  await expect(branch).toBeFocused();
  await expect(branch).toHaveValue("main");
  await expect(dialog.getByRole("textbox", { name: "BuildConfiguration" })).toHaveValue("Release");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(queueRun).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(branch).toBeFocused();
  await branch.fill("release/2.0");
  await page.keyboard.press("Control+Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Queued Nightly #1005." })).toBeVisible();
});

test("keeps Branch focused and queues typed text with Azure Repos suggestions", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      pipelineDefinitionReady: new Promise<void>((resolve) => {
        window.addEventListener("release-pipeline-definition", () => resolve(), { once: true });
      }),
    });
  });
  await page.route((url) => url.pathname === "/src/lib/commands/pipelines.ts", async (route) => {
    const response = await route.fetch();
    const command = 'const result = await invokeCommand("get_pipeline_definition", { input });';
    const source = await response.text();
    expect(source).toContain(command);
    const body = source.replace(
      command,
      `${command}
      await window.pipelineDefinitionReady;
      result.repository = { id: "demo-repo", name: "Demo Repo", type: "TfsGit" };`,
    );
    await route.fulfill({ response, body });
  });
  await openPipelines(page);
  await page.getByRole("button", { name: "Add pipeline" }).press("Enter");
  const pipeline = page.getByRole("combobox", { name: "Pipeline", exact: true });
  await expect(pipeline).toBeFocused();
  await pipeline.press("ArrowDown");
  await pipeline.pressSequentially("CI");
  await pipeline.press("Enter");
  await expect(page.locator("[data-board-header]").filter({ hasText: "CI" })).toBeFocused();
  await page.getByRole("button", { name: "Queue run" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Queue CI" });
  await expect(dialog.getByRole("textbox", { name: "Branch" })).toBeFocused();

  await page.evaluate(() => window.dispatchEvent(new Event("release-pipeline-definition")));
  const branch = dialog.getByRole("combobox", { name: "Branch" });
  await expect(branch).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(dialog.getByRole("option", { name: "develop" })).toBeVisible();

  await branch.fill("release/9");
  await page.keyboard.press("Control+Enter");
  await expect(page.getByText("Queued CI #1005.")).toBeVisible();
  await page.getByRole("button", { name: "Queue run" }).press("Enter");
  await expect(branch).toHaveValue("release/9");
});

test("Set variables… on Re-run opens the queue form for that run's branch and returns focus on Esc", async ({ page }) => {
  await openPipelines(page);
  const { preview } = await openFailedCiRun(page);
  await preview.getByRole("tree", { name: "Run timeline" }).getByRole("treeitem").first().focus();
  await page.keyboard.press("r");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");

  const dialog = page.getByRole("dialog", { name: "Queue CI" });
  await expect(dialog.getByRole("textbox", { name: "Branch" })).toBeFocused();
  await expect(dialog.getByRole("textbox", { name: "Branch" })).toHaveValue("feature/login");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "View options" })).toBeFocused();
});

test("an approval is confirmed with the keyboard before it is sent", async ({ page }) => {
  await openPipelines(page);
  const banner = page.getByRole("button", { name: /^Pending approvals/ });
  await banner.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Approve" }).first()).toBeFocused();
  await page.keyboard.press("Enter");

  const bar = page.getByRole("alertdialog", { name: /Approve and let the run continue/ });
  await expect(bar.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Approve" }).first()).toBeFocused();

  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.type("Looks good");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(bar.getByRole("button", { name: "Approve" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(banner).toContainText("(1)");
  await expect(page.getByRole("button", { name: "Approve" })).toBeFocused();
});

async function longLog(page: Page) {
  await page.route("**/demo/dispatchExt.ts*", async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/return demoPipelineLogTail\(.*;/,
      'return {truncated:false, firstLine:1, lines:Array.from({length:200},(_,i)=>" abc".repeat(120)+(i===10?"needle":""))};');
    await route.fulfill({ response, body });
  });
  await openPipelines(page);
  const { preview } = await openFailedCiRun(page);
  const log = preview.getByLabel("Log output");
  await expect(log.locator("[data-line-no]")).toHaveCount(200);
  await log.evaluate(el => { el.style.flex = "none"; el.style.height = "320px"; });
  const wrap = preview.getByRole("button", {name:"Wrap", exact:true});
  if (await wrap.getAttribute("aria-pressed") === "true") await wrap.click();
  await log.focus();
  await log.evaluate(el => { el.scrollTop = el.scrollHeight; });
  await expect(preview.getByRole("button", {name:"Follow"})).toHaveAttribute("aria-pressed","true");
  return log;
}

test("log follows the tail across wrap and resize", async ({page}) => {
  const log = await longLog(page);
  const gap = () => log.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop);
  await log.press("w");
  await expect.poll(gap).toBeLessThan(2);
  await log.evaluate(el => { el.style.height = "230px"; });
  await expect.poll(gap).toBeLessThan(2);
});

test("log search reveals the match horizontally", async ({page}) => {
  const log = await longLog(page);
  await log.press("/");
  await expect(page.locator("input:focus")).toBeVisible();
  await page.locator("input:focus").fill("needle");
  await expect(log.locator("mark")).toBeInViewport({ratio:0.95});
});
