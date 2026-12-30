import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPEN_AGENT_PANEL_EVENT, useAgentSubject, type OpenAgentPanelDetail } from "@/components/agent/agentSubject";
import { useAgentListScope } from "@/components/agent/agentListScope";
import { closeAgentPanel, resetAgentPanelState } from "@/components/agent/agentPanelStore";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { defaultScheduler, notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { openExternalUrl } from "@/lib/openExternal";
import { NAVIGATE_PULL_REQUEST_EVENT } from "@/lib/crossLinks";
import { demoListInboxItems, demoSetInboxItemState, resetDemoInbox } from "@/lib/demo/actionInbox";
import { InboxView } from "./InboxView";
import type { InboxEntry } from "./inboxPresentation";
import { openList, renderView, rowFor, storedRows } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));

// The view reads the browser demo's seeded Inbox: stored items for PR !42
// (mention), !103 (reply), !189 (mention), !210 (returned for another review) and work item
// #123 (mention), plus the demo's pending pipeline approvals, which the view
// derives and lists too.

beforeEach(() => {
  localStorage.clear();
  resetDemoInbox();
  vi.mocked(openExternalUrl).mockClear();
});

afterEach(() => {
  cleanup();
  // The Agent panel's open state is app-wide; a test that opens it must not leak.
  resetAgentPanelState();
});

describe("InboxView", () => {
  it("groups stored items by kind by default, newest first within each kind", async () => {
    renderView();
    const list = await openList();
    const rows = storedRows(list);
    expect(rows[0].textContent).toContain("Mention");
    expect(rows[0].textContent).toContain("!42 Add pull request search dashboard");
    // The repository is not in the row text; it moved to the subject's tooltip.
    expect(rows[0].querySelector('[title^="azdo-dashboard"]')).toBeTruthy();
    expect(rows[1].textContent).toContain("WI mention");
    expect(rows[1].textContent).toContain("#123 ");
    expect(rows[2].textContent).toContain("!189 ");
    expect(rows[3].textContent).toContain("Failed");
    expect(rows[4].textContent).toContain("Reply");
    expect(rows[4].textContent).toContain("!103 ");
    expect(rows[5].textContent).toContain("Assigned");
    expect(rows[6].textContent).toContain("Review");
  });

  it("keeps the selected conversation when a sync changes the rows above it", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <InboxView />
      </QueryClientProvider>,
    );
    const list = await openList();
    fireEvent.click(rowFor(list, "!103"));
    await waitFor(() => expect(rowFor(list, "!103").getAttribute("aria-selected")).toBe("true"));
    // The top row is handled elsewhere (e.g. answered on the web) and the next sync drops it.
    const top = demoListInboxItems().find((item) => item.subjectId === 42)!;
    demoSetInboxItemState({ ids: [top.id], state: "done" });
    await act(() => client.invalidateQueries({ queryKey: ["actionInbox"] }));
    await waitFor(() => expect(storedRows(list)).toHaveLength(6));
    expect(rowFor(list, "!103").getAttribute("aria-selected")).toBe("true");
  });

  it("keeps a mouse selection made in the same update as new Inbox rows", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><InboxView /></QueryClientProvider>);
    const list = await openList();
    const next = rowFor(list, "!189");
    const queryKey = ["actionInbox", "list", "open", ""];
    const rows = client.getQueryData<InboxEntry[]>(queryKey)!;

    notifyManager.setScheduler((notify) => notify());
    try {
      act(() => {
        client.setQueryData(queryKey, [{ ...rows[0], id: 999_999, title: "New activity" }, ...rows]);
        fireEvent.click(next);
      });
    } finally {
      notifyManager.setScheduler(defaultScheduler);
    }

    expect(storedRows(list)).toHaveLength(8);
    expect(next.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("heading", { name: /!189/ })).toBeTruthy();
  });

  it("shows how many comments wait in a conversation when there are several", async () => {
    renderView();
    const list = await openList();
    expect(within(rowFor(list, "!42")).getByTitle("2 comments waiting in this conversation").textContent).toBe("2 new");
    expect(within(rowFor(list, "!103")).queryByTitle(/comments waiting/)).toBeNull();
  });

  it("shows the item count and Done / Snoozed buttons in the status bar", async () => {
    renderView();
    await openList();
    await waitFor(() => {
      expect(screen.getByText("7 items")).toBeTruthy();
    });
    expect(screen.getByRole("button", { name: "Snoozed 0" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Done 0" })).toBeTruthy();
    // The old Inbox / Snoozed / Done tabs and the key-hint footer are gone.
    expect(screen.queryByRole("tab", { name: /Done/ })).toBeNull();
    expect(screen.queryByText(/E done · Z snooze/)).toBeNull();
    expect(screen.getByRole("button", { name: "Show keyboard shortcuts for this view" })).toBeTruthy();
  });

  it("returns from the Done list with the chip and with Escape", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    fireEvent.keyDown(list, { key: "e" });
    fireEvent.click(await screen.findByRole("button", { name: "Done 1" }));

    const done = await screen.findByRole("listbox", { name: "Inbox items" });
    await waitFor(() => {
      expect(within(done).getAllByRole("option")).toHaveLength(1);
    });
    fireEvent.click(screen.getByRole("button", { name: /Back to open list/ }));
    await waitFor(() => {
      expect(storedRows(screen.getByRole("listbox", { name: "Inbox items" }))).toHaveLength(6);
    });
    expect(screen.queryByRole("button", { name: /Back to open list/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Done 1" }));
    const again = await screen.findByRole("listbox", { name: "Inbox items" });
    await waitFor(() => {
      expect(within(again).getAllByRole("option")).toHaveLength(1);
    });
    fireEvent.keyDown(again, { key: "Escape" });
    await waitFor(() => {
      expect(storedRows(screen.getByRole("listbox", { name: "Inbox items" }))).toHaveLength(6);
    });
  });

  it("keeps a keyboard target while loading a different Inbox tab", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(await screen.findByRole("button", { name: "Done 0" }));

    expect(screen.getByRole("listbox", { name: "Inbox items" })).toBe(list);
    expect(list.getAttribute("aria-busy")).toBe("true");
    expect(storedRows(list)).toHaveLength(0);
    list.focus();
    fireEvent.keyDown(list, { key: "Escape" });
    await waitFor(() => expect(storedRows(list)).toHaveLength(7));
    expect(list.contains(document.activeElement)).toBe(true);
  });

  it("selects with j/k and shows the item in the preview", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!103"));

    expect(await screen.findByRole("heading", { name: /!103/ })).toBeTruthy();
    expect(rowFor(list, "!103").getAttribute("aria-selected")).toBe("true");

    fireEvent.keyDown(list, { key: "j" });
    await waitFor(() => {
      expect(rowFor(list, "!103").getAttribute("aria-selected")).toBe("false");
    });
    fireEvent.keyDown(list, { key: "k" });
    await waitFor(() => {
      expect(rowFor(list, "!103").getAttribute("aria-selected")).toBe("true");
    });
  });

  it("finishes the selected item with e and lists it under Done", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    fireEvent.keyDown(list, { key: "e" });

    await waitFor(() => {
      expect(storedRows(list)).toHaveLength(6);
    });
    expect(storedRows(list).some((row) => row.textContent?.includes("!42"))).toBe(false);

    fireEvent.click(await screen.findByRole("button", { name: "Done 1" }));
    const done = await screen.findByRole("listbox", { name: "Inbox items" });
    await waitFor(() => {
      expect(within(done).getAllByRole("option")).toHaveLength(1);
    });
    expect(within(done).getByRole("option").textContent).toContain("!42 Add pull request search dashboard");

    // e on a Done item reopens it.
    fireEvent.keyDown(done, { key: "e" });
    await waitFor(() => {
      expect(within(done).queryAllByRole("option")).toHaveLength(0);
    });
    fireEvent.click(screen.getByRole("button", { name: /^Done \d+$/ }));
    const reopened = await screen.findByRole("listbox", { name: "Inbox items" });
    await waitFor(() => {
      expect(storedRows(reopened)).toHaveLength(7);
    });
  });

  it("snoozes through the shared menu and moves the item to the Snoozed tab", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));

    fireEvent.keyDown(list, { key: "z" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /In 3 days/ }));

    await waitFor(() => {
      expect(storedRows(list)).toHaveLength(6);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Snoozed 1" }));
    const snoozed = await screen.findByRole("listbox", { name: "Inbox items" });
    await waitFor(() => {
      expect(within(snoozed).getAllByRole("option")).toHaveLength(1);
    });

    // z on a snoozed item wakes it.
    fireEvent.keyDown(snoozed, { key: "z" });
    await waitFor(() => {
      expect(within(snoozed).queryAllByRole("option")).toHaveLength(0);
    });
  });

  it.each([
    { key: "z", name: "Snooze until" },
    { key: "w", name: "Remind if no reply by" },
  ])("closes $name when a sync removes the entry that opened it", async ({ key, name }) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><InboxView /></QueryClientProvider>);
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    fireEvent.keyDown(list, { key });
    expect(await screen.findByRole("menu", { name })).toBeTruthy();

    const selected = demoListInboxItems().find((item) => item.subjectId === 42)!;
    demoSetInboxItemState({ ids: [selected.id], state: "done" });
    await act(() => client.invalidateQueries({ queryKey: ["actionInbox"] }));
    await waitFor(() => expect(storedRows(list)).toHaveLength(6));

    expect(screen.queryByRole("menu", { name })).toBeNull();
    await waitFor(() => expect(list.contains(document.activeElement)).toBe(true));
  });

  it("opens the selected pull request in the browser with Ctrl+Enter and o", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    const url = "https://dev.azure.com/contoso/Platform/_git/azdo-dashboard/pullrequest/42";

    fireEvent.keyDown(list, { key: "Enter", ctrlKey: true });
    fireEvent.keyDown(list, { key: "o" });

    await waitFor(() => {
      expect(openExternalUrl).toHaveBeenCalledTimes(2);
    });
    expect(openExternalUrl).toHaveBeenCalledWith(url);
  });

  it("opens the pull request inside DevDeck with Shift+Enter", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    const listener = vi.fn();
    window.addEventListener(NAVIGATE_PULL_REQUEST_EVENT, listener);

    fireEvent.keyDown(list, { key: "Enter", shiftKey: true });

    expect(listener).toHaveBeenCalledTimes(1);
    const detail = (listener.mock.calls[0][0] as CustomEvent).detail;
    expect(detail).toMatchObject({
      pullRequestId: 42,
      repositoryId: "azdo-dashboard",
      thread: { filePath: "/src/app/dashboard.ts", line: 7 },
    });
    window.removeEventListener(NAVIGATE_PULL_REQUEST_EVENT, listener);
  });

  it("opens the browser from the preview and toolbar with Ctrl+Enter", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    await screen.findByRole("heading", { name: /!42/ });
    fireEvent.keyDown(screen.getByRole("region", { name: "Selected item" })!, { key: "Enter", ctrlKey: true });
    fireEvent.keyDown(await screen.findByRole("button", { name: /^Open diff/ }), { key: "Enter", ctrlKey: true });
    expect(openExternalUrl).toHaveBeenCalledTimes(2);
    expect(openExternalUrl).toHaveBeenCalledWith("https://dev.azure.com/contoso/Platform/_git/azdo-dashboard/pullrequest/42");
  });

  it("focuses the reply box with Ctrl+M like Focus comment elsewhere", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    await screen.findByRole("button", { name: /^Reply to / });
    fireEvent.keyDown(list, { key: "m", ctrlKey: true });
    const input = await screen.findByPlaceholderText(/^Reply to /);
    await waitFor(() => expect(document.activeElement).toBe(input));
  });

  it("replies in place with M and Ctrl+Enter, then finishes the item", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    await screen.findByRole("button", { name: /^Reply to / });
    fireEvent.keyDown(list, { key: "m" });
    const input = await screen.findByPlaceholderText(/^Reply to /);
    await waitFor(() => expect(document.activeElement).toBe(input));
    fireEvent.change(input, { target: { value: "Confirmed the null handling." } });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    await waitFor(() => {
      expect(storedRows(list).some((row) => row.textContent?.includes("!42"))).toBe(false);
    });
    expect(openExternalUrl).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(within(list).getByRole("option", { selected: true })));
    // The row leaves at once; the stored state lands with the refetch.
    expect(await screen.findByRole("button", { name: "Done 1" })).toBeTruthy();
  });

  it("replies, resolves and finishes the item with Ctrl+Shift+Enter", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!189"));
    fireEvent.click(await screen.findByRole("button", { name: /^Reply to / }));
    const input = await screen.findByPlaceholderText(/^Reply to /);
    expect(screen.getByRole("button", { name: "Reply + Resolve" }).title).toContain("Ctrl+Shift+Enter");
    fireEvent.change(input, { target: { value: "Added the test." } });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true, shiftKey: true });
    await waitFor(() => {
      expect(storedRows(list).some((row) => row.textContent?.includes("!189"))).toBe(false);
    });
    expect(await screen.findByText("Resolved + done")).toBeTruthy();
    // Wait for the stored state so it does not land after the next test resets the demo.
    expect(await screen.findByRole("button", { name: "Done 1" })).toBeTruthy();
  });

  it("keeps the reply draft per item when switching to another inbox thread", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    fireEvent.click(await screen.findByRole("button", { name: /^Reply to / }));
    fireEvent.change(await screen.findByPlaceholderText(/^Reply to /), { target: { value: "For PR 42 only" } });
    fireEvent.click(rowFor(list, "!189"));
    await screen.findByRole("heading", { name: /!189/ });
    // The other thread starts clean and collapsed.
    expect(await screen.findByRole("button", { name: /^Reply to / })).toBeTruthy();
    expect(screen.queryByDisplayValue("For PR 42 only")).toBeNull();
    // Returning to !42 restores its saved draft.
    fireEvent.click(rowFor(list, "!42"));
    expect(await screen.findByDisplayValue("For PR 42 only")).toBeTruthy();
  });

  it("resolves the selected thread in place and finishes the item", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    fireEvent.click(await screen.findByRole("button", { name: /^Resolve \+ Done/ }));
    await waitFor(() => {
      expect(storedRows(list).some((row) => row.textContent?.includes("!42"))).toBe(false);
    });
    expect(openExternalUrl).not.toHaveBeenCalled();
    expect(await screen.findByRole("button", { name: "Done 1" })).toBeTruthy();
  });

  it("shows a mentioned work item and finishes it by commenting", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "#123"));

    expect(await screen.findByRole("heading", { name: /#123/ })).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Comment…" }));
    const input = await screen.findByPlaceholderText("Comment…");
    fireEvent.change(input, { target: { value: "Only the onboarding flow is affected." } });
    fireEvent.click(screen.getByRole("button", { name: "Comment + Done" }));

    await waitFor(() => {
      expect(storedRows(list).some((row) => row.textContent?.includes("#123"))).toBe(false);
    });
    expect(await screen.findByRole("button", { name: "Done 1" })).toBeTruthy();
  });

  it("replies to a work item comment with the quote in a separate bar and mentions its author", async () => {
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "#123"));

    const replyButtons = await screen.findAllByRole("button", { name: "Reply" });
    // Oldest first, as in a pull request thread.
    fireEvent.click(replyButtons[replyButtons.length - 2]);

    const input = (await screen.findByPlaceholderText("Reply…")) as HTMLTextAreaElement;
    expect(input.value).toBe("@Alice Johnson ");
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(screen.getByText("Replying to Alice Johnson")).toBeTruthy();
    expect(screen.getByText(/LGTM — shipped this in the last sprint/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await screen.findByRole("button", { name: "Comment…" })).toBeTruthy();
  });

  it("opens the shared Agent panel on the selected pull request with q", async () => {
    const opened: OpenAgentPanelDetail[] = [];
    const listener = (event: Event) => opened.push((event as CustomEvent<OpenAgentPanelDetail>).detail);
    window.addEventListener(OPEN_AGENT_PANEL_EVENT, listener);
    renderView();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));

    fireEvent.keyDown(list, { key: "q" });
    window.removeEventListener(OPEN_AGENT_PANEL_EVENT, listener);
    expect(opened).toHaveLength(1);
    expect(opened[0].subject).toMatchObject({ kind: "pull-request", id: 42 });
    // The shared panel docks into the Inbox workspace as its own tab.
    expect(await screen.findByRole("complementary", { name: "Agent" })).toBeTruthy();
    act(() => closeAgentPanel());
  });

  it("filters the list by text", async () => {
    renderView();
    const list = await openList();

    fireEvent.keyDown(list, { key: "/" });
    const input = await screen.findByLabelText("Filter inbox items");
    fireEvent.change(input, { target: { value: "android" } });

    await waitFor(() => {
      expect(within(list).getAllByRole("option")).toHaveLength(1);
    });
    expect(within(list).getByRole("option").textContent).toContain("!189 ");
  });
});

describe("InboxView Agent context", () => {
  function Probe() {
    const subject = useAgentSubject();
    const scope = useAgentListScope();
    return (
      <>
        <output data-testid="subject">{subject ? JSON.stringify(subject) : ""}</output>
        <output data-testid="list">{scope ? `${scope.id}:${scope.count}` : ""}</output>
      </>
    );
  }
  function renderWithProbe() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Probe />
        <InboxView />
      </QueryClientProvider>,
    );
  }
  const published = () => screen.getByTestId("subject").textContent ?? "";

  it("publishes the selected entry's pull request with its thread, and the work item for a WI entry", async () => {
    renderWithProbe();
    const list = await openList();
    fireEvent.click(rowFor(list, "!42"));
    await waitFor(() => expect(published()).toContain('"kind":"pull-request"'));
    const pr = JSON.parse(published());
    expect(pr).toMatchObject({ id: 42, repositoryName: "azdo-dashboard" });
    expect(pr.threadId).toBeGreaterThan(0);

    fireEvent.click(rowFor(list, "#123"));
    await waitFor(() => expect(JSON.parse(published())).toMatchObject({ kind: "work-item", id: 123 }));
  });

  it("offers the visible entries as the Inbox list, following the text filter", async () => {
    renderWithProbe();
    const list = await openList();
    await waitFor(() => expect(screen.getByTestId("list").textContent).toMatch(/^inbox:\d+$/));
    const total = Number(screen.getByTestId("list").textContent?.split(":")[1]);
    expect(total).toBe(within(list).getAllByRole("option").length);

    fireEvent.keyDown(list, { key: "/" });
    fireEvent.change(await screen.findByLabelText("Filter inbox items"), { target: { value: "android" } });
    await waitFor(() => expect(screen.getByTestId("list").textContent).toBe("inbox:1"));
  });
});
