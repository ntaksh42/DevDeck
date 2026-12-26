import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkItemPreview, WorkItemSummary } from "@/lib/azdoCommands";
import { loadWorkItemPreview } from "./loadWorkItemPreview";

const getWorkItemPreview = vi.hoisted(() => vi.fn());
const getWorkItemSummaries = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", () => ({ getWorkItemPreview, getWorkItemSummaries }));

const key = ["preview", 1];
const input = { organizationId: "org", projectId: "p", workItemId: 1 };

function preview(title: string | null): WorkItemPreview {
  return {
    organizationId: "org",
    id: 1,
    title: "Item",
    relations: [{ relationType: "Parent", id: 7, title, state: null, workItemType: null, webUrl: "https://example.test/7" }],
  } as unknown as WorkItemPreview;
}

const parent = { id: 7, title: "Parent item", state: "Active", workItemType: "Feature", webUrl: null } as unknown as WorkItemSummary;

function read(client: QueryClient) {
  return client.fetchQuery({ queryKey: key, queryFn: ({ queryKey }) => loadWorkItemPreview(client, queryKey, input) });
}
const cached = (client: QueryClient) => client.getQueryData<WorkItemPreview>(key);

describe("loadWorkItemPreview", () => {
  let client: QueryClient;
  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    getWorkItemPreview.mockReset().mockResolvedValue(preview(null));
    getWorkItemSummaries.mockReset().mockResolvedValue([parent]);
  });

  it("shows the item first and adds the titles when they arrive", async () => {
    let answer: (items: WorkItemSummary[]) => void = () => {};
    getWorkItemSummaries.mockReturnValue(new Promise((resolve) => (answer = resolve)));

    await read(client);
    expect(getWorkItemPreview).toHaveBeenCalledWith({ ...input, deferRelationTitles: true });
    expect(cached(client)).toMatchObject({ title: "Item", relationTitlesPending: true });

    await vi.waitFor(() => expect(getWorkItemSummaries).toHaveBeenCalledWith({ organizationId: "org", ids: [7] }));
    const { dataUpdatedAt } = client.getQueryState(key)!;
    answer([parent]);
    await vi.waitFor(() => expect(cached(client)?.relationTitlesPending).toBe(false));
    expect(cached(client)?.relations[0]).toMatchObject({
      title: "Parent item",
      state: "Active",
      workItemType: "Feature",
      webUrl: "https://example.test/7",
    });
    expect(client.getQueryState(key)?.dataUpdatedAt).toBe(dataUpdatedAt);
  });

  it("keeps the links when the titles cannot be read", async () => {
    getWorkItemSummaries.mockRejectedValue(new Error("offline"));
    await read(client);
    await vi.waitFor(() => expect(cached(client)?.relationTitlesPending).toBe(false));
    expect(cached(client)?.relations[0]).toMatchObject({ id: 7, title: null });
  });

  it("reads everything at once when a preview is shown already", async () => {
    client.setQueryData(key, preview("Old title"));
    getWorkItemPreview.mockResolvedValue(preview("New title"));
    await read(client);
    expect(getWorkItemPreview).toHaveBeenCalledWith(input);
    expect(cached(client)?.relations[0]?.title).toBe("New title");
    expect(getWorkItemSummaries).not.toHaveBeenCalled();
  });

  it("stays invalidated when it was while the titles were read", async () => {
    let answer: (items: WorkItemSummary[]) => void = () => {};
    getWorkItemSummaries.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await read(client);
    await client.invalidateQueries({ queryKey: key });
    answer([parent]);
    await vi.waitFor(() => expect(cached(client)?.relationTitlesPending).toBe(false));
    expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it("asks for no titles when nothing is linked", async () => {
    getWorkItemPreview.mockResolvedValue({ ...preview(null), relations: [] });
    await read(client);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(getWorkItemSummaries).not.toHaveBeenCalled();
  });
});
