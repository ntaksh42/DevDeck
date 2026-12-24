import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AgentPanelHost } from "@/components/agent/AgentPanelHost";
import { resetAgentPanelState } from "@/components/agent/agentPanelStore";
import { useAgentSubject } from "@/components/agent/agentSubject";
import { openExternalUrl } from "@/lib/openExternal";
import * as commands from "@/lib/azdoCommands";
import { NotificationsView } from "./NotificationsView";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));

// The view reads the browser demo's seeded notification history (10 rows, 5
// unread) via `listNotifications` / `getUnreadNotificationsCount`.

afterEach(() => {
  cleanup();
});

function renderView(overrides?: {
  onOpenPullRequest?: (query: string, organizationId?: string) => void;
  onOpenView?: (view: "pipelines" | "settings") => void;
}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onOpenPullRequest = overrides?.onOpenPullRequest ?? vi.fn();
  const onOpenView = overrides?.onOpenView ?? vi.fn();
  render(
    <QueryClientProvider client={client}>
      <NotificationsView onOpenPullRequest={onOpenPullRequest} onOpenView={onOpenView} />
    </QueryClientProvider>,
  );
  return { onOpenPullRequest, onOpenView };
}

describe("NotificationsView", () => {
  it("leaves pagination keyboard events to the Load more button", async () => {
    const page = await commands.listNotifications({ limit: 100 });
    const list = vi.spyOn(commands, "listNotifications").mockResolvedValue({ ...page, hasMore: true });
    try {
      const { onOpenPullRequest, onOpenView } = renderView();
      const button = await screen.findByRole("button", { name: "Load more" });
      button.focus();
      expect(fireEvent.keyDown(button, { key: "Enter" })).toBe(true);
      expect(onOpenPullRequest).not.toHaveBeenCalled();
      expect(onOpenView).not.toHaveBeenCalled();
      const grid = screen.getByRole("grid", { name: "Notifications" });
      fireEvent.keyDown(button, { key: "ArrowDown" });
      expect(within(grid).getAllByRole("row")[0].getAttribute("aria-selected")).toBe("true");
      expect(document.activeElement).toBe(button);
      fireEvent.click(button);
      await waitFor(() => expect(list).toHaveBeenCalledWith(
        expect.objectContaining({ beforeId: page.items[page.items.length - 1]?.id }),
      ));
    } finally {
      list.mockRestore();
    }
  });

  it("shows the seeded notification history", async () => {
    renderView();
    const grid = await screen.findByRole("grid", { name: "Notifications" });
    await waitFor(() => {
      expect(within(grid).getAllByRole("row")).toHaveLength(10);
    });
  });

  it("filters to unread-only notifications", async () => {
    // Other tests in this file mark individual seeded rows read (mutating the
    // shared demo store), so this asserts the filter narrows the list rather
    // than a specific count.
    renderView();
    const grid = await screen.findByRole("grid", { name: "Notifications" });
    await waitFor(() => {
      expect(within(grid).getAllByRole("row")).toHaveLength(10);
    });

    fireEvent.click(screen.getByLabelText("Unread only"));

    await waitFor(() => {
      const count = within(grid).getAllByRole("row").length;
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThan(10);
    });

    fireEvent.click(screen.getByLabelText("Unread only"));
    await waitFor(() => {
      expect(within(grid).getAllByRole("row")).toHaveLength(10);
    });
  });

  it("moves the selection with j/k and jumps to a pull request on Enter", async () => {
    const { onOpenPullRequest } = renderView();
    const grid = await screen.findByRole("grid", { name: "Notifications" });
    await waitFor(() => {
      expect(within(grid).getAllByRole("row")).toHaveLength(10);
    });
    const rows = within(grid).getAllByRole("row");

    // The newest notification (index 0) is the seeded "prReviewRequested" for
    // PR #42; "j"/"k" roam without leaving the grid.
    fireEvent.keyDown(grid, { key: "j" });
    fireEvent.keyDown(grid, { key: "k" });
    fireEvent.keyDown(rows[0], { key: "Enter" });

    await waitFor(() => {
      expect(onOpenPullRequest).toHaveBeenCalledWith("42", "contoso");
    });
  });

  it("keeps the selected notification when a new one arrives at the top", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <NotificationsView onOpenPullRequest={vi.fn()} onOpenView={vi.fn()} />
      </QueryClientProvider>,
    );
    const grid = await screen.findByRole("grid", { name: "Notifications" });
    await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(10));
    fireEvent.keyDown(grid, { key: "j" });
    fireEvent.keyDown(grid, { key: "j" });
    const selectedText = () =>
      within(grid).getAllByRole("row").find((row) => row.getAttribute("aria-selected") === "true")?.textContent;
    const before = selectedText();
    const original = commands.listNotifications;
    const list = vi.spyOn(commands, "listNotifications").mockImplementation(async (input) => {
      const page = await original(input);
      const fresh = { ...page.items[0], id: 99_999, title: "Brand new", isRead: false };
      return { ...page, items: [fresh, ...page.items] };
    });
    try {
      await client.invalidateQueries({ queryKey: ["notifications"] });
      await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(11));
      expect(selectedText()).toBe(before);
    } finally {
      list.mockRestore();
    }
  });

  it("opens the row's webUrl externally on Ctrl+Enter regardless of jump kind", async () => {
    // The newest row resolves to an in-app pull request jump; Ctrl+Enter must
    // still use the row's own webUrl (grid convention), not the jump target.
    const { onOpenPullRequest } = renderView();
    const grid = await screen.findByRole("grid", { name: "Notifications" });
    await waitFor(() => {
      expect(within(grid).getAllByRole("row")).toHaveLength(10);
    });
    const rows = within(grid).getAllByRole("row");

    fireEvent.keyDown(rows[0], { key: "Enter", ctrlKey: true });

    await waitFor(() => {
      expect(openExternalUrl).toHaveBeenCalledWith(
        "https://dev.azure.com/contoso/Platform/_git/azdo-dashboard/pullrequest/42",
      );
    });
    expect(onOpenPullRequest).not.toHaveBeenCalled();
  });

  it("marks the selected row read with r without leaving the view", async () => {
    renderView();
    const grid = await screen.findByRole("grid", { name: "Notifications" });
    await waitFor(() => {
      expect(within(grid).getAllByRole("row")).toHaveLength(10);
    });

    fireEvent.click(screen.getByLabelText("Unread only"));
    let unreadCountBefore = 0;
    await waitFor(() => {
      unreadCountBefore = within(grid).getAllByRole("row").length;
      expect(unreadCountBefore).toBeGreaterThan(0);
      expect(unreadCountBefore).toBeLessThan(10);
    });

    const unreadRows = within(grid).getAllByRole("row");
    fireEvent.keyDown(unreadRows[0], { key: "r" });

    // Marking the selected (unread) row read drops it out of the unread-only
    // filter once the list refetches.
    await waitFor(() => {
      expect(within(grid).getAllByRole("row")).toHaveLength(unreadCountBefore - 1);
    });
  });
});

describe("NotificationsView toolbar and sections", () => {
  it("keeps focus in the list when a row marked read leaves the unread-only list", async () => {
    let items = (await commands.listNotifications({ limit: 100 })).items.slice(0, 3)
      .map((item) => ({ ...item, isRead: false }));
    const list = vi.spyOn(commands, "listNotifications").mockImplementation(async () => ({ items, hasMore: false }));
    const mark = vi.spyOn(commands, "markNotificationsRead").mockImplementation(async ({ ids }) => {
      items = items.filter((item) => !ids.includes(item.id));
    });
    try {
      renderView();
      fireEvent.click(await screen.findByLabelText("Unread only"));
      const grid = screen.getByRole("grid", { name: "Notifications" });
      await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(3));
      const row = within(grid).getAllByRole("row")[0];
      row.focus();
      fireEvent.keyDown(row, { key: "r" });
      await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(2));
      expect(document.activeElement).toBe(within(grid).getAllByRole("row")[0]);

      items = [];
      fireEvent.keyDown(within(grid).getAllByRole("row")[0], { key: "r" });
      await waitFor(() => expect(within(grid).queryAllByRole("row")).toHaveLength(0));
      expect(document.activeElement).toBe(grid);
    } finally {
      list.mockRestore();
      mark.mockRestore();
    }
  });

  it("keeps keyboard focus while loading more and hands it to the list after the last page", async () => {
    const { items } = await commands.listNotifications({ limit: 100 });
    let finish!: () => void;
    const list = vi.spyOn(commands, "listNotifications").mockImplementation(async ({ beforeId }) => {
      if (beforeId === undefined) return { items: items.slice(0, 5), hasMore: true };
      if (beforeId === items[4].id) return { items: items.slice(5, 8), hasMore: true };
      await new Promise<void>((resolve) => { finish = resolve; });
      return { items: items.slice(8), hasMore: false };
    });
    try {
      renderView();
      const button = await screen.findByRole("button", { name: "Load more" });
      const grid = screen.getByRole("grid", { name: "Notifications" });
      within(grid).getAllByRole("row")[0].focus();
      button.focus();
      fireEvent.click(button);
      await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(8));
      await new Promise((resolve) => window.setTimeout(resolve, 20));
      expect(document.activeElement).toBe(button);

      fireEvent.click(button);
      await waitFor(() => expect(button.getAttribute("aria-disabled")).toBe("true"));
      // A disabled control would drop focus to <body> in the browser.
      expect((button as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(button);
      expect(list).toHaveBeenCalledTimes(3);
      finish();
      await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(items.length));
      expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(within(grid).getAllByRole("row")[0]));
    } finally {
      list.mockRestore();
    }
  });

  it("moves yesterday's rows out of Today when the view stays open past midnight", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(2026, 11, 24, 23, 50) });
    const { items } = await commands.listNotifications({ limit: 100 });
    const createdAt = new Date(2026, 11, 24, 20, 0).toISOString();
    const list = vi.spyOn(commands, "listNotifications")
      .mockResolvedValue({ items: items.map((item) => ({ ...item, createdAt })), hasMore: false });
    try {
      renderView();
      expect((await screen.findByTestId("notification-section-header")).textContent).toContain("Today");
      vi.setSystemTime(new Date(2026, 11, 25, 0, 5));
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(screen.getByTestId("notification-section-header").textContent).toContain("Earlier");
    } finally {
      list.mockRestore();
      vi.useRealTimers();
    }
  });

  it("shows category toggle buttons with counts and filters the list", async () => {
    renderView();
    const grid = await screen.findByRole("grid", { name: "Notifications" });
    await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(10));

    const group = screen.getByRole("group", { name: "Filter by notification category" });
    const buttons = within(group).getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual([
      "All 10",
      "PR 3",
      "Work item 3",
      "Pipeline 3",
      "Sync 1",
    ]);

    fireEvent.click(within(group).getByRole("button", { name: /^Sync/ }));
    await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(1));
    expect(within(group).getByRole("button", { name: /^Sync/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("keeps the previous category's notifications from being opened while a filter loads", async () => {
    const original = commands.listNotifications;
    let loadFiltered!: () => void;
    const filtered = new Promise<void>((resolve) => { loadFiltered = resolve; });
    const list = vi.spyOn(commands, "listNotifications").mockImplementation(async (input) => {
      if (input.kinds?.length) await filtered;
      return original(input);
    });
    try {
      const { onOpenPullRequest } = renderView();
      const grid = await screen.findByRole("grid", { name: "Notifications" });
      await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(10));
      const sync = screen.getByRole("button", { name: /^Sync / });
      fireEvent.click(sync);
      fireEvent.keyDown(sync, { key: "ArrowDown" });
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Enter" });

      expect(onOpenPullRequest).not.toHaveBeenCalled();
      expect(grid.getAttribute("aria-busy")).toBe("true");
      expect(within(grid).queryAllByRole("row")).toHaveLength(0);
      loadFiltered();
      await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(1));
    } finally {
      loadFiltered();
      list.mockRestore();
    }
  });

  it("moves between category buttons with the arrow keys and returns to the list", async () => {
    renderView();
    const grid = await screen.findByRole("grid", { name: "Notifications" });
    await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(10));
    const group = screen.getByRole("group", { name: "Filter by notification category" });
    const [all, pr] = within(group).getAllByRole("button");

    all.focus();
    fireEvent.keyDown(all, { key: "ArrowRight" });
    expect(document.activeElement).toBe(pr);
    fireEvent.keyDown(pr, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(all);
    fireEvent.keyDown(all, { key: "ArrowDown" });
    expect(document.activeElement).toBe(within(grid).getAllByRole("row")[0]);
  });

  it("groups rows under section headers that j/k navigation skips", async () => {
    renderView();
    const grid = await screen.findByRole("grid", { name: "Notifications" });
    await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(10));

    const headers = screen.getAllByTestId("notification-section-header");
    expect(headers.length).toBeGreaterThan(0);
    expect(headers[0].textContent).toMatch(/^(Today|Earlier) · \d+$/);
    // Headers are not rows, so selection never lands on one.
    expect(within(grid).getAllByRole("row")).toHaveLength(10);
    expect(within(grid).getAllByTestId("notification-category-icon")).toHaveLength(10);
  });
});

describe("NotificationsView Agent context", () => {
  function Probe() {
    const subject = useAgentSubject();
    return <output data-testid="subject">{subject ? JSON.stringify(subject) : ""}</output>;
  }

  function renderWithAgent() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Probe />
        <NotificationsView onOpenPullRequest={vi.fn()} onOpenView={vi.fn()} />
        <AgentPanelHost />
      </QueryClientProvider>,
    );
  }

  afterEach(() => resetAgentPanelState());

  it("follows the selected notification's PR or work item, and none for a pipeline notification", async () => {
    renderWithAgent();
    const grid = await screen.findByRole("grid", { name: "Notifications" });
    await waitFor(() => expect(within(grid).getAllByRole("row")).toHaveLength(10));
    const subject = () => screen.getByTestId("subject").textContent ?? "";

    // Newest row: review request for PR !42 (the demo payload names the project, not its id).
    await waitFor(() =>
      expect(JSON.parse(subject())).toMatchObject({
        kind: "pull-request",
        id: 42,
        organizationId: "contoso",
        projectId: "Platform",
        repositoryId: "azdo-dashboard",
        repositoryName: "azdo-dashboard",
        // A free-text body has no title line, so the title comes from after the "kind: " prefix.
        title: "Add pull request search dashboard",
      }),
    );
    expect(document.body.textContent).toMatch(/10 items · \d+ unread/);
    fireEvent.keyDown(grid, { key: "j" });
    fireEvent.keyDown(grid, { key: "j" });
    fireEvent.keyDown(grid, { key: "j" });
    await waitFor(() => expect(JSON.parse(subject())).toMatchObject({ kind: "work-item", id: 123 }));
    fireEvent.keyDown(grid, { key: "j" });
    fireEvent.keyDown(grid, { key: "j" });
    fireEvent.keyDown(grid, { key: "j" });
    await waitFor(() => expect(subject()).toBe(""));
  });

  it("keeps the Agent drawer closed until the user opens it", async () => {
    resetAgentPanelState();
    renderWithAgent();
    await screen.findByRole("grid", { name: "Notifications" });
    expect(screen.queryByRole("complementary", { name: "Agent" })).toBeNull();
  });
});
