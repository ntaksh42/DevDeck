import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { countWorkItemQuery } from "@/lib/azdoCommands";
import { WorkItemViewsPanel } from "./WorkItemViewsPanel";
import { viewCountHistory } from "./workItemViewsDisplayStorage";
import type { WorkItemQueryView } from "./workItemViewsStorage";

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  listWorkItemProjects: vi.fn(async () => [{ projectId: "p1", projectName: "Platform" }]),
  countWorkItemQuery: vi.fn(),
  getCachedWorkItemQuery: vi.fn(async () => null),
  runWorkItemQuery: vi.fn(async () => []),
  listWorkItemFields: vi.fn(async () => []),
  listProjectQueries: vi.fn(async () => []),
}));
const activeOrganization = vi.hoisted(() => ({ id: "org" }));
vi.mock("@/lib/useActiveConnection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/useActiveConnection")>()),
  useActiveOrganizationId: () => activeOrganization.id,
}));
vi.mock("./WorkItemsGrid", () => ({ WorkItemsGrid: () => null }));

const WIQL = "SELECT [System.Id] FROM WorkItems WHERE [System.Id] > 1 ORDER BY [System.Id]";
const view = (id: string, name: string): WorkItemQueryView => ({ id, name, projectId: "p1", wiql: WIQL });

function Panel({ initial }: { initial: WorkItemQueryView[] }) {
  const [views, setViews] = useState(initial);
  return <WorkItemViewsPanel views={views} setViews={setViews} />;
}

async function renderPanel(initial = [view("a", "Alpha"), view("b", "Beta"), view("c", "Gamma")]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Panel initial={initial} />
    </QueryClientProvider>,
  );
  await act(async () => undefined);
}

const viewOptions = () =>
  within(screen.getByRole("listbox", { name: "Saved work item views" })).getAllByRole("option");

beforeEach(() => {
  window.localStorage.clear();
  activeOrganization.id = "org";
  vi.mocked(countWorkItemQuery).mockReset().mockResolvedValue(3);
});
afterEach(cleanup);

describe("WorkItemViewsPanel", () => {
  it("edits the selected view after an Add dialog was cancelled", async () => {
    await renderPanel();
    fireEvent.keyDown(viewOptions()[0], { key: "n" });
    fireEvent.keyDown(screen.getByRole("dialog", { name: "Add View" }), { key: "Escape" });
    fireEvent.keyDown(viewOptions()[0], { key: "e" });
    expect(screen.getByRole("dialog", { name: "Edit View" })).toBeTruthy();
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Alpha");
  });

  it("confirms a delete, then selects and focuses the neighbouring view", async () => {
    await renderPanel();
    fireEvent.keyDown(viewOptions()[0], { key: "ArrowRight" });
    fireEvent.keyDown(viewOptions()[1], { key: "Delete" });
    const dialog = screen.getByRole("alertdialog", { name: "Delete view" });
    expect(viewOptions()).toHaveLength(3);
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));

    expect(viewOptions()).toHaveLength(2);
    await waitFor(() => expect(document.activeElement).toBe(viewOptions()[1]));
    expect(document.activeElement?.textContent).toContain("Gamma");
    expect(document.activeElement?.getAttribute("aria-selected")).toBe("true");
  });

  it("does not open completions on focus, so Tab leaves the WIQL unchanged", async () => {
    await renderPanel();
    fireEvent.keyDown(viewOptions()[0], { key: "e" });
    const wiql = screen.getByLabelText("WIQL") as HTMLTextAreaElement;
    fireEvent.focus(wiql);
    fireEvent.keyDown(wiql, { key: "Tab" });
    expect(wiql.value).toBe(WIQL);

    // A finished word has nothing to complete either: Enter is a line break.
    fireEvent.change(wiql, { target: { value: `${WIQL} ` } });
    expect(screen.queryByRole("listbox", { name: "WIQL completions" })).toBeNull();
  });

  it("drops the test count of a query that was edited while it ran", async () => {
    await renderPanel();
    fireEvent.keyDown(viewOptions()[0], { key: "e" });
    let finish: (count: number) => void = () => undefined;
    vi.mocked(countWorkItemQuery).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Test" }));
    expect(screen.getByText("Running test query…")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("WIQL"), { target: { value: `${WIQL} DESC` } });
    await act(async () => finish(42));
    expect(screen.queryByText(/42 matching/)).toBeNull();
  });

  it("keeps the count history of the organization that is not active", async () => {
    await renderPanel([view("a", "Alpha")]);
    await waitFor(() => expect(viewCountHistory("org:a")).toEqual([3]));
    cleanup();
    activeOrganization.id = "other";
    await renderPanel([view("a", "Alpha")]);
    await waitFor(() => expect(viewCountHistory("other:a")).toEqual([3]));
    expect(viewCountHistory("org:a")).toEqual([3]);
  });
});
