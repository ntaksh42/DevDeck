import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it } from "vitest";
import { getWorkItemPreview, listClassificationNodes, type WorkItemPreview } from "@/lib/azdoCommands";
import { WorkItemPreviewPanel } from "./WorkItemPreviewPanel";

afterEach(cleanup);

async function renderPreview() {
  const client = new QueryClient();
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
