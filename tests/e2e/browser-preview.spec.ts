import { expect, test } from "@playwright/test";

test.describe("browser preview", () => {
  test("lets an agent exercise the main demo-data workflows", async ({ page }) => {
    await page.goto("/");
    const main = page.getByRole("main");
    const sidebar = page.getByRole("complementary").first();

    await expect(main.getByRole("heading", { name: "My Reviews" })).toBeVisible();
    await expect(main.getByRole("grid", { name: "My review pull requests" }).getByRole("row", { selected: true })).toBeVisible();
    await sidebar.getByRole("button", { name: "Search" }).first().click();
    await expect(main.getByRole("heading", { name: "Pull Requests" })).toBeVisible();
    // The PR My Reviews opened on is offered before the first search.
    await expect(main.getByRole("heading", { name: "Recently viewed" })).toBeVisible();

    await main.getByRole("button", { name: "Search" }).click();
    await expect(main.getByRole("grid", { name: "Pull request search results" }).getByText("Add pull request search dashboard")).toBeVisible();
    await expect(main.getByText("Platform / azdo-dashboard")).toBeVisible();

    await page.getByRole("button", { name: "My Reviews" }).click();
    await expect(main.getByRole("heading", { name: "My Reviews" })).toBeVisible();
    await expect(main.getByRole("grid", { name: "My review pull requests" })).toBeVisible();
    const reviewGrid = main.getByRole("grid", { name: "My review pull requests" });
    await expect(
      reviewGrid.getByText("Add rate limiting middleware to all endpoints"),
    ).toBeVisible();
    await expect(main.getByText(/6 items\s*·\s*2 not voted/)).toBeVisible();
    await expect(main.getByRole("tab", { name: "Rejected" })).toHaveCount(0);

    // The PR review panel shows the selected PR with vote actions and comments.
    // Voting is a "Your vote" combobox (Approve/Suggestions/Wait/Reject/No vote).
    await expect(main.getByRole("combobox", { name: "Your vote" })).toBeVisible();
    await main.locator("[data-pr-comments-toggle]").click();
    await expect(main.getByText("Could you add a test for the empty case?")).toBeVisible();

    // The local review-result preview lives on the Result tab.
    await main.getByRole("tab", { name: "Result" }).click();
    await expect(main.getByRole("button", { name: "Open the result in your browser" })).toHaveAttribute(
      "title",
      /review-PR101\.html/,
    );
    await expect(page.getByRole("separator", { name: "Resize navigation" })).toBeVisible();
    await expect(main.getByRole("separator", { name: "Resize Conversation" })).toBeVisible();

    await main.getByRole("button", { name: "Sort by PR#" }).click();
    await expect(reviewGrid.getByRole("row").first()).toContainText("!98");
    await main.getByRole("button", { name: "Sort by PR#" }).click();
    await expect(reviewGrid.getByRole("row").first()).toContainText("!101");

    // Sections expand by clicking their header (My Reviews groups PRs by the
    // reviewer's next action). Expanding "Waiting for author" reveals its PR
    // while the still-collapsed "Rejected" section keeps its PR hidden.
    await main.getByRole("button", { name: /^Waiting for author/ }).click();
    await expect(main.getByText("Fix crash on back press during payment flow")).toBeVisible();
    await expect(main.getByText("Upgrade EKS cluster to 1.29", { exact: true })).toHaveCount(0);

    await main.getByRole("button", { name: /^Approved by you/ }).click();
    await expect(main.getByText("Dark mode support for settings screen")).toBeVisible();
    await expect(main.getByText("Add OpenTelemetry tracing support")).toBeVisible();
    await expect(main.getByText("Upgrade EKS cluster to 1.29", { exact: true })).toHaveCount(0);
    await main.getByRole("button", { name: /^Rejected by you/ }).click();

    // The filter is folded into the Reviews tab strip until opened.
    await main.getByRole("button", { name: "Filter reviews" }).click();
    await main.getByPlaceholder("Filter by repo, title, author…").fill("auth");
    await expect(reviewGrid.getByText("Migrate token signing to RS256")).toBeVisible();
    await expect(reviewGrid.getByText("Add rate limiting middleware to all endpoints")).toHaveCount(0);

    await main.getByPlaceholder("Filter by repo, title, author…").fill("");
    await main.getByLabel("Show Drafts").check();
    // Draft PRs land in their own collapsed "Drafts" section; expand it to see them.
    await main.getByRole("button", { name: /^Drafts/ }).click();
    await expect(main.getByText("Draft", { exact: true })).toBeVisible();

    await sidebar.getByRole("button", { name: "Search" }).nth(1).click();
    await main.getByPlaceholder("Search work items…").fill("onboarding");
    await main.getByRole("button", { name: "Search" }).click();
    const editTitle = main.getByRole("button", { name: "Edit title" });
    await expect(editTitle).toContainText("Validate onboarding with PAT credentials");
    await editTitle.focus();
    await page.keyboard.press("Enter");
    const titleInput = main.getByRole("textbox", { name: "Edit title" });
    await expect(titleInput).toBeFocused();
    await titleInput.fill("Discard this draft");
    await page.keyboard.press("Escape");
    await expect(editTitle).toBeFocused();
    await expect(editTitle).toContainText("Validate onboarding with PAT credentials");
    await expect(main.getByRole("separator", { name: "Resize Preview" })).toBeVisible();
    await expect(
      main.frameLocator('iframe[title="Description"]').getByText("Fetch detail fields from Azure DevOps"),
    ).toBeVisible();
    const commentInput = main.getByRole("textbox", { name: "Comment" });
    await commentInput.fill("@Ali");
    await page.locator("[data-floating-overlay]").getByRole("button", { name: /Alice Johnson/ }).click();
    await commentInput.fill("@Alice Johnson please check");
    await main.getByRole("button", { name: "Post comment" }).click();
    await expect(main.getByText("Comment posted")).toBeVisible();

    await page.getByRole("button", { name: "Settings" }).click();
    await expect(main.getByRole("heading", { name: "Connections" })).toBeVisible();
    await expect(main.getByRole("heading", { name: "Review result previews" })).toBeVisible();
    await expect(main.getByRole("heading", { name: "Sync health" })).toBeVisible();
    await expect(main.getByText("Pull requests / My Reviews")).toBeVisible();
    await expect(main.getByText("https://dev.azure.com/contoso").first()).toBeVisible();
  });

  test("renders rich Azure DevOps work item content through the demo harness", async ({
    page,
  }) => {
    await page.goto("/?scenario=rich-text");
    const main = page.getByRole("main");
    const sidebar = page.getByRole("complementary").first();

    await sidebar.getByRole("button", { name: "Search" }).nth(1).click();
    await main.getByPlaceholder("Search work items…").fill("onboarding");
    await main.getByRole("button", { name: "Search" }).click();

    await expect(
      main.frameLocator('iframe[title="Description"]').getByText("rich Azure DevOps content"),
    ).toBeVisible();
    await expect(
      main.frameLocator('iframe[title="Description"]').getByText("Renders through fetch_work_item_image"),
    ).toBeVisible();
  });

  test("can exercise large demo datasets", async ({ page }) => {
    await page.goto("/?scenario=large-data");
    const main = page.getByRole("main");
    const sidebar = page.getByRole("complementary").first();

    await sidebar.getByRole("button", { name: "Search" }).first().click();
    await main.getByRole("button", { name: "Search" }).click();

    await expect(
      main.getByRole("grid", { name: "Pull request search results" }).getByText("Add pull request search dashboard #1", { exact: true }),
    ).toBeVisible();
    await expect(
      main.getByText("Refactor authentication flow with OAuth 2.0 PKCE #2", {
        exact: true,
      }),
    ).toBeVisible();
  });

  test("can mention the current demo user when posting a work item comment", async ({
    page,
  }) => {
    await page.goto("/");
    const main = page.getByRole("main");
    const sidebar = page.getByRole("complementary").first();

    await sidebar.getByRole("button", { name: "Search" }).nth(1).click();
    await main.getByPlaceholder("Search work items…").fill("onboarding");
    await main.getByRole("button", { name: "Search" }).click();

    const commentInput = main.getByRole("textbox", { name: "Comment" });
    await commentInput.fill("@Demo");
    await page.locator("[data-floating-overlay]").getByRole("button", { name: /Demo User/ }).click();
    await expect(commentInput).toHaveValue(/^@Demo User /);

    await commentInput.fill("@Demo User checking mention flow");
    await main.getByRole("button", { name: "Post comment" }).click();
    await expect(main.getByText("Comment posted")).toBeVisible();
  });
});

test("adds a searched field as a Work Item View column from the Columns menu", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "My Reviews" })).toBeVisible();
  await page.keyboard.press("g");
  await page.keyboard.press("v");

  await main.getByRole("button", { name: "Columns" }).click();
  const menu = page.getByRole("menu", { name: "Visible columns" });
  const search = menu.getByLabel("Search fields to add as columns");
  await search.focus();
  await search.fill("prio");
  await expect(menu.getByRole("button", { name: /Severity/ })).toHaveCount(0);
  await search.press("Enter");

  await expect(main.getByRole("columnheader", { name: "Priority" })).toBeVisible();
  await expect(menu.getByLabel("Remove column Microsoft.VSTS.Common.Priority")).toBeChecked();
  await expect(search).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(page.locator('[data-primary-grid="true"]')).toBeFocused();
});

test("snoozes a Work Item View row with Z and updates its board and pinned count", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("azdodeck:workItemQueryViews", JSON.stringify([{
      id: "snooze-test",
      name: "Snooze test",
      projectId: "platform",
      pinned: true,
      wiql: "SELECT [System.Id] FROM WorkItems",
    }]));
  });
  await page.goto("/");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "My Reviews" })).toBeVisible();
  await page.keyboard.press("g");
  await page.keyboard.press("v");

  const grid = page.locator('[data-primary-grid="true"]');
  const firstRow = grid.getByRole("row").first();
  await firstRow.click();
  await expect(firstRow).toBeFocused();
  const rowCount = await grid.getByRole("row").count();
  const rowLabel = await firstRow.getByRole("checkbox").getAttribute("aria-label");
  const itemNumber = rowLabel?.replace("Select ", "") ?? "";
  const pinned = page.getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: /^Snooze test(?:, |$)/ });
  await expect(pinned).toHaveAccessibleName(/^Snooze test, \d+$/);
  const originalCount = Number((await pinned.getAttribute("aria-label"))?.split(", ")[1]);

  await page.keyboard.press("z");
  const menu = page.getByRole("menu", { name: "Snooze until" });
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toHaveCount(0);
  await expect(grid.getByRole("row")).toHaveCount(rowCount - 1);
  await expect
    .poll(() => grid.evaluate((node) => node.contains(document.activeElement)))
    .toBe(true);

  await expect(pinned).toHaveAccessibleName(`Snooze test, ${originalCount - 1}`);
  await main.getByRole("button", { name: "Board", exact: true }).click();
  const board = main.getByRole("group", { name: /^Work item board/ });
  await expect(board).toBeVisible();
  await expect(board.getByRole("button", { name: itemNumber, exact: true })).toHaveCount(0);
  await main.getByRole("button", { name: "List", exact: true }).click();

  await main.getByRole("button", { name: /^Snoozed \d+$/ }).click();
  const unsnooze = main.getByRole("button", { name: "Unsnooze" });
  await expect(unsnooze).toHaveCount(1);
  await unsnooze.click();
  await main.getByRole("button", { name: /^Snoozed \d+$/ }).click();
  await expect(grid.getByRole("row")).toHaveCount(rowCount);
  await expect(pinned).toHaveAccessibleName(`Snooze test, ${originalCount}`);
  await main.getByRole("button", { name: "Board", exact: true }).click();
  await expect(board.getByRole("button", { name: itemNumber, exact: true })).toBeVisible();
});

test("asks the agent about selected result text with R then C", async ({ page }) => {
  await page.goto("/");
  const main = page.getByRole("main");
  const reviewGrid = main.getByRole("grid", { name: "My review pull requests" });
  await reviewGrid.getByText("Add rate limiting middleware to all endpoints").click();
  await page.keyboard.press("r");
  const frame = page.locator("[data-agent-result-frame='true']");
  await expect(main.getByText("1 needs you")).toBeVisible();
  await expect(frame).toBeFocused();

  // The help shortcut still reaches the app while the result has focus.
  await page.keyboard.press("?");
  const closeHelp = page.getByRole("button", { name: "Close keyboard shortcuts" });
  await expect(closeHelp).toBeVisible();
  await closeHelp.click();
  await frame.focus();

  // C on a block opens the Agent panel with the block quoted.
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("c");
  const panel = page.getByRole("complementary", { name: "Agent" });
  await expect(panel.getByText("Quoting")).toBeVisible();
  const input = panel.getByPlaceholder(/^Ask (about|the agent)/);
  await expect(input).toBeFocused();
  await input.fill("Please re-check this paragraph.");
  await page.keyboard.press("Control+Enter");
  // The note is saved (the browser demo cannot start the agent itself).
  await expect(panel.getByText("Please re-check this paragraph.").first()).toBeVisible();
  // Below 1440px the Agent panel tabs with the Result pane; switch back to verify the open count.
  await main.getByRole("tab", { name: "Result" }).click();
  await expect(main.getByText("2 open")).toBeVisible();
});

test("replies to, deletes and resolves notes from the Agent panel keyboard", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^My Items/ }).click();
  const main = page.getByRole("main");
  await main.getByText("Validate onboarding with PAT credentials").first().click();
  // The Agent panel starts closed; Ctrl+J opens it.
  await page.keyboard.press("Control+j");
  const panel = page.getByRole("complementary", { name: "Agent" });
  await expect(panel).toBeVisible();
  // Each conversation is one row of the list; Enter opens it over the panel and Esc goes back.
  const row = (text: string) => panel.locator("button[data-agent-conversation]").filter({ hasText: text });
  const chat = panel.locator("[data-agent-chat]");

  const open = row("Include the batch tenants too");
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(chat).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();

  // A reply on a done note reopens it.
  const done = row("Check the rollout against the main branch");
  await done.focus();
  await page.keyboard.press("r");
  const reply = panel.getByPlaceholder(/^Reply…/);
  await expect(reply).toBeFocused();
  await reply.fill("Please also check release.");
  await page.keyboard.press("Control+Enter");
  await expect(chat.getByText("Please also check release.")).toBeVisible();
  await chat.focus();
  await page.keyboard.press("Escape");
  await expect(done.getByText("Open", { exact: true })).toBeVisible();

  // Delete, then undo.
  await open.focus();
  await page.keyboard.press("Delete");
  await expect(panel.getByText("Deleted.")).toBeVisible();
  await expect(open).toHaveCount(0);
  await panel.getByRole("button", { name: "Undo (Ctrl+Z)" }).click();
  await expect(open).toBeVisible();

  // X resolves.
  await open.focus();
  await page.keyboard.press("x");
  await expect(open.getByText("Done", { exact: true })).toBeVisible();
});

test("opens the collapsed Work Items dock to half the column after a reload", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto("/");
  const main = page.getByRole("main");
  const selectPr = () =>
    main
      .getByRole("grid", { name: "My review pull requests" })
      .getByText("Add rate limiting middleware to all endpoints")
      .click();
  const groupHeight = (title: string) =>
    page.evaluate(
      (name) =>
        [...document.querySelectorAll(".dv-groupview")]
          .find((group) => group.querySelector(".dv-tab")?.textContent === name)
          ?.getBoundingClientRect().height ?? 0,
      title,
    );
  await selectPr();

  // Moving the dock while collapsed keeps it collapsed.
  await main.getByRole("button", { name: "Move Work Items panel" }).click();
  await page
    .getByRole("menu", { name: "Move Work Items" })
    .getByRole("menuitem", { name: "Split below Conversation" })
    .click();
  await expect.poll(() => groupHeight("Work Items")).toBeLessThan(30);
  // The layout is saved on a debounce; reload once the move is persisted.
  await expect
    .poll(() =>
      page.evaluate(() => {
        type Node = { type: string; data: Node[] | { views: string[] } };
        const views = (node: Node): string[] =>
          node.type === "leaf" ? (node.data as { views: string[] }).views : (node.data as Node[]).flatMap(views);
        // True once the saved layout has Work Items in the same split as Conversation.
        const sharesSplit = (node: Node): boolean =>
          node.type === "branch" &&
          ((node.data as Node[]).some((child) => child.type === "leaf" && views(child).includes("linkedWorkItems"))
            ? (node.data as Node[]).some((child) => views(child).includes("review"))
            : (node.data as Node[]).some(sharesSplit));
        return Object.keys(localStorage).some((key) => {
          if (!key.endsWith(":schema:v3")) return false;
          const root = JSON.parse(localStorage.getItem(key) ?? "{}")?.grid?.root;
          return !!root && sharesSplit(root);
        });
      }),
    )
    .toBe(true);

  await page.reload();
  await selectPr();
  await main.getByRole("button", { name: "Show linked work items" }).click();
  await expect
    .poll(async () => Math.abs((await groupHeight("Work Items")) - (await groupHeight("Conversation"))))
    .toBeLessThan(40);
});
