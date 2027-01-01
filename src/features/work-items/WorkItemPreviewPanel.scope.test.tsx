import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getWorkItemPreview, listClassificationNodes, type WorkItemPreview } from "@/lib/azdoCommands";
import { workItemQueryKeys } from "./queryKeys";
import { WorkItemPreviewPanel } from "./WorkItemPreviewPanel";

const backend = vi.hoisted(() => ({
  updateWorkItemComment: null as null | (() => Promise<never>),
  listWorkItemTypeStates: null as null | (() => Promise<never>),
  updateWorkItemFields: null as null | (() => Promise<unknown>),
  deleteWorkItemComment: vi.fn(),
}));
vi.mock("@/lib/azdoCommands", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/azdoCommands")>();
  return {
    ...actual,
    updateWorkItemComment: (input: Parameters<typeof actual.updateWorkItemComment>[0]) =>
      backend.updateWorkItemComment?.() ?? actual.updateWorkItemComment(input),
    listWorkItemTypeStates: (input: Parameters<typeof actual.listWorkItemTypeStates>[0]) =>
      backend.listWorkItemTypeStates?.() ?? actual.listWorkItemTypeStates(input),
    updateWorkItemFields: (input: Parameters<typeof actual.updateWorkItemFields>[0]) =>
      backend.updateWorkItemFields?.() ?? actual.updateWorkItemFields(input),
    deleteWorkItemComment: backend.deleteWorkItemComment,
  };
});

beforeEach(() => {
  window.localStorage.clear();
  backend.updateWorkItemComment = null;
  backend.listWorkItemTypeStates = null;
  backend.updateWorkItemFields = null;
  backend.deleteWorkItemComment.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

async function renderPreview() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const preview = await getWorkItemPreview({ organizationId: "contoso", projectId: "demo-project", workItemId: 123 });
  const panel = (item: WorkItemPreview) => (
    <QueryClientProvider client={client}>
      <WorkItemPreviewPanel
        customPreviewFields={[]}
        onCustomPreviewFieldsChange={() => {}}
        preview={item}
        previewError={null}
        previewLoading={false}
        selectedItem={{
          ...item,
          extraFields: [], depth: null, hasActivePullRequest: false, hasDraftPullRequest: false,
        }}
      />
    </QueryClientProvider>
  );
  return { ...render(panel(preview)), client, panel, preview };
}

it.each([
  { id: 187 },
  { organizationId: "other-organization" },
])("discards the title draft when the selection changes to %o", async (replacement) => {
  const { panel, preview, rerender } = await renderPreview();
  fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Edit title" }), {
    target: { value: "Draft for the original work item" },
  });

  rerender(panel({ ...preview, ...replacement, title: "Another work item" }));

  expect(screen.queryByRole("textbox", { name: "Edit title" })).toBeNull();
  expect(screen.getByRole("button", { name: "Edit title" }).textContent).toBe("Another work item");
});

it.each([
  { control: "Change area path", option: "Platform\\Mobile", replacement: { id: 187 } },
  { control: "Change iteration path", option: "Platform\\Sprint 24", replacement: { organizationId: "other-organization" } },
])("closes $control when the selected item changes", async ({ control, option, replacement }) => {
  const { client, panel, preview, rerender } = await renderPreview();
  const trigger = screen.getByRole("button", { name: control });
  const options = () => within(trigger.parentElement!).queryAllByTitle(option).filter((item) => item !== trigger);
  fireEvent.click(trigger);
  await waitFor(() => expect(options()).toHaveLength(1));

  const next = { ...preview, ...replacement, title: "Another work item" };
  client.setQueryData(["classificationNodes", next.organizationId, next.projectId],
    await listClassificationNodes({ organizationId: next.organizationId, projectId: next.projectId }));
  const previewPane = screen.getByLabelText("Work item preview");
  previewPane.focus();
  rerender(panel(next));

  expect(options()).toHaveLength(0);
  expect(document.activeElement).toBe(previewPane);
});

it("keeps the edited comment open when saving it fails", async () => {
  backend.updateWorkItemComment = () =>
    new Promise((_, reject) => window.setTimeout(() => reject({ message: "comment is locked" }), 20));
  await renderPreview();
  fireEvent.click(screen.getAllByRole("button", { name: /^Edit comment/ })[0]);
  const editor = screen.getByRole("textbox", { name: /^Edit comment/ });
  fireEvent.change(editor, { target: { value: "A long rewrite" } });
  fireEvent.keyDown(editor, { key: "Enter", ctrlKey: true });

  await screen.findByText("comment is locked");
  expect((screen.getByRole("textbox", { name: /^Edit comment/ }) as HTMLTextAreaElement).value).toBe("A long rewrite");
});

it("closes the comment editor once the save succeeds", async () => {
  await renderPreview();
  fireEvent.click(screen.getAllByRole("button", { name: /^Edit comment/ })[0]);
  const editor = screen.getByRole("textbox", { name: /^Edit comment/ });
  fireEvent.change(editor, { target: { value: "Shorter" } });
  fireEvent.keyDown(editor, { key: "Enter", ctrlKey: true });
  await waitFor(() => expect(screen.queryByRole("textbox", { name: /^Edit comment/ })).toBeNull());
});

it("asks before deleting a comment", async () => {
  await renderPreview();
  fireEvent.click(screen.getAllByRole("button", { name: /^Delete comment/ })[0]);
  expect(backend.deleteWorkItemComment).not.toHaveBeenCalled();
  fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
  await waitFor(() => expect(backend.deleteWorkItemComment).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Work item preview")));
});

it("shows and focuses the Reason editor on R while its field is folded, and returns focus", async () => {
  await renderPreview();
  const pane = screen.getByLabelText("Work item preview");
  pane.focus();
  expect(screen.getByRole("button", { name: /^\+\d+ ▾$/ })).toBeTruthy();
  fireEvent.keyDown(pane, { key: "r" });

  const input = screen.getByPlaceholderText("Reason");
  expect(input.closest(".hidden")).toBeNull();
  expect(document.activeElement).toBe(input);
  fireEvent.keyDown(input, { key: "Escape" });
  const trigger = screen.getByRole("button", { name: "Change reason" });
  expect(document.activeElement).toBe(trigger);
  expect(trigger.closest(".hidden")).toBeNull();
});

it("says why the states could not be loaded", async () => {
  backend.listWorkItemTypeStates = () => Promise.reject({ message: "token expired" });
  await renderPreview();
  fireEvent.click(screen.getByRole("button", { name: "Change state" }));
  expect(await screen.findByText("token expired")).toBeTruthy();
});

it("keeps pull requests, attachments and links after an edit, whose response has none", async () => {
  const { client, preview } = await renderPreview();
  expect(preview.pullRequests.length).toBeGreaterThan(0);
  const key = workItemQueryKeys.preview(preview.organizationId, preview.projectId, preview.id, "");
  client.setQueryData(key, { ...preview, relationsUnavailable: true });
  backend.updateWorkItemFields = async () => ({
    ...preview, title: "Renamed", relations: [], pullRequests: [], attachments: [], comments: [],
    relationsUnavailable: false, commentsUnavailable: true,
  });
  fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
  const input = screen.getByRole("textbox", { name: "Edit title" });
  fireEvent.change(input, { target: { value: "Renamed" } });
  fireEvent.keyDown(input, { key: "Enter" });

  await waitFor(() => expect(client.getQueryData<WorkItemPreview>(key)?.title).toBe("Renamed"));
  expect(client.getQueryData(key)).toEqual({ ...preview, title: "Renamed", relationsUnavailable: true });
});

it("closes the reaction picker on a click elsewhere", async () => {
  await renderPreview();
  fireEvent.click(screen.getAllByRole("button", { name: "Add reaction" })[0]);
  expect(screen.getByRole("menu", { name: "Reactions" })).toBeTruthy();
  fireEvent.pointerDown(screen.getByLabelText("Work item preview"));
  expect(screen.queryByRole("menu", { name: "Reactions" })).toBeNull();
});

it("keeps a rejected title for retry and lets Escape discard it", async () => {
  await renderPreview();
  backend.updateWorkItemFields = async () => { throw new Error("title update failed"); };
  fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
  const input = screen.getByRole("textbox", { name: "Edit title" });
  fireEvent.change(input, { target: { value: "Title to retry" } });
  fireEvent.keyDown(input, { key: "Enter" });

  await screen.findByText(/title update failed/);
  fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
  const reopened = screen.getByRole<HTMLInputElement>("textbox", { name: "Edit title" });
  expect(reopened.value).toBe("Title to retry");
  fireEvent.keyDown(reopened, { key: "Escape" });
  fireEvent.click(screen.getByRole("button", { name: "Edit title" }));
  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Edit title" }).value).not.toBe("Title to retry");
});
