import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import type { PipelineApprovalSummary } from "@/lib/azdoCommands";
import { PipelinesView } from "./PipelinesView";

const updatePipelineApproval = vi.hoisted(() => vi.fn());

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  updatePipelineApproval,
}));

afterEach(cleanup);

it("refreshes the project where an approval finished after switching projects", async () => {
  let finishApproval!: (value: PipelineApprovalSummary[]) => void;
  updatePipelineApproval.mockReturnValueOnce(new Promise<PipelineApprovalSummary[]>((resolve) => {
    finishApproval = resolve;
  }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PipelinesView />
    </QueryClientProvider>,
  );
  const approvals = await screen.findByRole("button", { name: /^Pending approvals/ });
  fireEvent.click(approvals);
  fireEvent.click(screen.getAllByRole("button", { name: "Approve" })[0]);
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(updatePipelineApproval.mock.calls[0]?.[0]).toMatchObject({
    projectId: "demo-project",
    status: "approved",
  }));

  fireEvent.click(screen.getByRole("button", { name: "Add pipeline" }));
  const project = screen.getByRole("combobox", { name: "Project" });
  fireEvent.mouseDown(project);
  fireEvent.pointerDown(screen.getByRole("option", { name: "Tooling" }));
  await waitFor(() => {
    expect(client.getQueryState(["pipelineApprovals", "contoso", "demo-tools"])?.status).toBe("success");
  });

  await act(async () => finishApproval([]));

  expect(client.getQueryState(["pipelineApprovals", "contoso", "demo-project"])?.isInvalidated).toBe(true);
});
