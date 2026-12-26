import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getSavedQuery, listProjectQueries } from "@/lib/azdoCommands";
import { workItemQueryKeys } from "./queryKeys";
import { WorkItemViewsPanel } from "./WorkItemViewsPanel";
import type { WorkItemQueryView } from "./workItemViewsStorage";

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  listWorkItemProjects: vi.fn(async () => [{ projectId: "p1", projectName: "Platform" }]),
  countWorkItemQuery: vi.fn(async () => 3),
  getCachedWorkItemQuery: vi.fn(async () => null),
  runWorkItemQuery: vi.fn(async () => []),
  listWorkItemFields: vi.fn(async () => []),
  listProjectQueries: vi.fn(),
  getSavedQuery: vi.fn(),
}));
vi.mock("@/lib/useActiveConnection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/useActiveConnection")>()),
  useActiveOrganizationId: () => "org",
}));
vi.mock("./WorkItemsGrid", () => ({ WorkItemsGrid: () => null }));

const wiql = (type: string) => `SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType] = '${type}'`;
const QUERY_ID = "11111111-2222-3333-4444-555555555555";
const QUERY_URL = `https://dev.azure.com/org/Platform/_queries/query/${QUERY_ID}`;
let views: WorkItemQueryView[] = [];

function Panel() {
  const [current, setViews] = useState<WorkItemQueryView[]>([
    { id: "a", name: "Alpha", projectId: "p1", wiql: wiql("Epic") },
  ]);
  views = current;
  return <WorkItemViewsPanel views={current} setViews={setViews} />;
}

async function openDialog(
  key: "n" | "e",
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } }),
) {
  render(
    <QueryClientProvider client={client}>
      <Panel />
    </QueryClientProvider>,
  );
  await act(async () => undefined);
  fireEvent.keyDown(screen.getByRole("option", { name: /Alpha/ }), { key });
}

/** Makes the saved query load only when the returned function is called. */
function holdSavedQuery() {
  let finish: (query: { id: string; name: string; wiql: string }) => void = () => undefined;
  vi.mocked(getSavedQuery).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
  return () => act(async () => finish({ id: QUERY_ID, name: "From web", wiql: wiql("Bug") }));
}

const name = () => (screen.getByLabelText("Name") as HTMLInputElement).value;
const wiqlBox = () => screen.getByLabelText("WIQL") as HTMLTextAreaElement;
const save = () => screen.getByRole("button", { name: "Save" });
const urlInput = () => screen.getByLabelText(/Azure DevOps URL/);

async function pick(query: string) {
  fireEvent.click(await screen.findByRole("option", { name: new RegExp(query) }));
}

beforeEach(() => {
  window.localStorage.clear();
  vi.mocked(getSavedQuery).mockReset();
  vi.mocked(listProjectQueries).mockReset().mockResolvedValue([
    { id: "q1", name: "Open bugs", folderPath: "Shared Queries", isPublic: true, wiql: wiql("Bug") },
    { id: "q2", name: "Open tasks", folderPath: "Shared Queries", isPublic: true, wiql: wiql("Task") },
    { id: "q3", name: "Broken", folderPath: "Shared Queries", isPublic: true, wiql: null },
  ]);
});
afterEach(cleanup);

describe("ViewEditorDialog", () => {
  it("fetches the project's queries only when their tab is opened", async () => {
    await openDialog("n");
    expect(listProjectQueries).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("tab", { name: "From existing query" }));
    await waitFor(() => expect(listProjectQueries).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(document.activeElement?.id).toBe("view-project-query-filter"));
  });

  it("closes the list after a pick, focuses Save, and can change the pick", async () => {
    await openDialog("n");
    fireEvent.click(screen.getByRole("tab", { name: "From existing query" }));
    await pick("Open bugs");
    expect(screen.queryByRole("listbox", { name: "Azure DevOps queries" })).toBeNull();
    expect(name()).toBe("Open bugs");
    expect(wiqlBox().value).toBe(wiql("Bug"));
    await waitFor(() => expect(document.activeElement).toBe(save()));

    fireEvent.click(screen.getByRole("button", { name: "Change query" }));
    await waitFor(() => expect(document.activeElement?.id).toBe("view-project-query-filter"));
    await pick("Open tasks");
    expect(name()).toBe("Open tasks");
    expect(wiqlBox().value).toBe(wiql("Task"));
  });

  it("keeps a typed name and refuses a query without WIQL", async () => {
    await openDialog("n");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Mine" } });
    fireEvent.click(screen.getByRole("tab", { name: "From existing query" }));
    const before = wiqlBox().value;
    await pick("Broken");
    expect(screen.getByText(/"Broken" has no WIQL/)).toBeTruthy();
    expect(wiqlBox().value).toBe(before);
    await pick("Open bugs");
    expect(name()).toBe("Mine");
  });

  it("does not save until the pasted URL has loaded, then focuses Save", async () => {
    const finish = holdSavedQuery();
    await openDialog("n");
    const input = urlInput();
    input.focus();
    fireEvent.change(input, { target: { value: QUERY_URL } });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Mine" } });
    fireEvent.click(save());
    expect(screen.getByRole("alert").textContent).toMatch(/still loading/);
    expect(views).toHaveLength(1);

    await finish();
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(save()));
    fireEvent.click(save());
    expect(views[1]).toMatchObject({ name: "Mine", wiql: wiql("Bug"), projectId: "p1" });
  });

  it("does not take focus from another field when the URL finishes loading", async () => {
    const finish = holdSavedQuery();
    await openDialog("n");
    fireEvent.change(urlInput(), { target: { value: QUERY_URL } });
    screen.getByLabelText("Name").focus();
    await finish();
    await waitFor(() => expect(name()).toBe("From web"));
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
  });

  it("keeps the query picked while a pasted URL was still loading", async () => {
    const finish = holdSavedQuery();
    await openDialog("n");
    fireEvent.change(urlInput(), { target: { value: QUERY_URL } });
    fireEvent.click(screen.getByRole("tab", { name: "From existing query" }));
    await pick("Open tasks");
    await finish();
    expect(name()).toBe("Open tasks");
    expect(wiqlBox().value).toBe(wiql("Task"));
    fireEvent.click(save());
    expect(views[1]).toMatchObject({ name: "Open tasks", wiql: wiql("Task") });
  });

  it("leaves the name alone and opens the WIQL when the URL has no query text", async () => {
    vi.mocked(getSavedQuery).mockResolvedValue({ id: QUERY_ID, name: "Team A", wiql: null });
    await openDialog("n");
    fireEvent.click(screen.getByRole("tab", { name: "From existing query" }));
    await pick("Open bugs");
    fireEvent.change(urlInput(), { target: { value: QUERY_URL } });
    expect(await screen.findByText(/No WIQL found/)).toBeTruthy();
    expect(name()).toBe("Open bugs");
    expect(wiqlBox().closest("details")?.open).toBe(true);
    fireEvent.click(save());
    expect(screen.getByRole("alert").textContent).toMatch(/could not be loaded/);
    expect(views).toHaveLength(1);
  });

  it("replaces a stale cached copy of the URL's query with the refetched one", async () => {
    const finish = holdSavedQuery();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(
      workItemQueryKeys.savedQuery("org", "p1", QUERY_ID),
      { id: QUERY_ID, name: "From web", wiql: wiql("Task") },
      { updatedAt: 1 },
    );
    await openDialog("n", client);
    fireEvent.change(urlInput(), { target: { value: QUERY_URL } });
    await waitFor(() => expect(wiqlBox().value).toBe(wiql("Task")));
    fireEvent.click(save());
    expect(views).toHaveLength(1);
    await finish();
    await waitFor(() => expect(wiqlBox().value).toBe(wiql("Bug")));
  });

  it("opens the WIQL and drops the loading error when the URL fails to load", async () => {
    let fail: (error: Error) => void = () => undefined;
    vi.mocked(getSavedQuery).mockReturnValue(new Promise((_, reject) => { fail = reject; }));
    await openDialog("n");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Mine" } });
    fireEvent.change(urlInput(), { target: { value: QUERY_URL } });
    fireEvent.click(save());
    expect(screen.getByRole("alert").textContent).toMatch(/still loading/);
    await act(async () => fail(new Error("not found")));
    expect(await screen.findByText(/Fetch error/)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(wiqlBox().closest("details")?.open).toBe(true);
  });

  it("imports a URL whose id is written in capitals", async () => {
    const id = "abcdef11-2222-3333-4444-555555555555";
    vi.mocked(getSavedQuery).mockResolvedValue({ id, name: "From web", wiql: wiql("Bug") });
    await openDialog("n");
    fireEvent.change(urlInput(), { target: { value: QUERY_URL.replace(QUERY_ID, id.toUpperCase()) } });
    await waitFor(() => expect(wiqlBox().value).toBe(wiql("Bug")));
  });

  it("does not move focus again while a loaded URL is edited", async () => {
    vi.mocked(getSavedQuery).mockResolvedValue({ id: QUERY_ID, name: "From web", wiql: wiql("Bug") });
    await openDialog("n");
    const input = urlInput();
    input.focus();
    fireEvent.change(input, { target: { value: QUERY_URL } });
    await waitFor(() => expect(document.activeElement).toBe(save()));
    input.focus();
    fireEvent.change(input, { target: { value: `${QUERY_URL}/` } });
    await act(async () => undefined);
    expect(document.activeElement).toBe(input);
  });

  it("folds the WIQL for a new view and opens it when it is needed", async () => {
    await openDialog("n");
    const details = () => wiqlBox().closest("details") as HTMLDetailsElement;
    expect(details().open).toBe(false);
    fireEvent.click(screen.getByRole("tab", { name: "Build conditions" }));
    expect(details().open).toBe(true);
    cleanup();
    await openDialog("e");
    expect(details().open).toBe(true);
  });
});
