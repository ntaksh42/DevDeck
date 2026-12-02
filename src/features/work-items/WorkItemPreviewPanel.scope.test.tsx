import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it } from "vitest";
import { getWorkItemPreview, type WorkItemPreview } from "@/lib/azdoCommands";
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
  return { ...render(panel(preview)), panel, preview };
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
