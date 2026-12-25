import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PipelineApprovalSummary } from "@/lib/azdoCommands";
import { PipelinesView } from "./PipelinesView";

const mocks = vi.hoisted(() => ({
  listPipelineApprovals: vi.fn(),
  updatePipelineApproval: vi.fn(),
}));

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  ...mocks,
}));

function approval(id: string): PipelineApprovalSummary {
  return {
    id,
    status: "pending",
    instructions: `Deploy ${id}`,
    minRequiredApprovers: 1,
    executionOrder: null,
    createdOn: null,
    assignedApprovers: [],
    pipelineName: null,
    runName: null,
  };
}

const KEY = ["pipelineApprovals", "contoso", "demo-project"];
let pending: PipelineApprovalSummary[];
let client: QueryClient;

beforeEach(() => {
  pending = [approval("a"), approval("b")];
  mocks.listPipelineApprovals.mockImplementation(async () => pending);
  mocks.updatePipelineApproval.mockReset();
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(cleanup);

async function openApprovals() {
  render(
    <QueryClientProvider client={client}>
      <PipelinesView />
    </QueryClientProvider>,
  );
  await screen.findAllByRole("button", { name: /CI|Nightly/, expanded: false }, { timeout: 8000 });
  fireEvent.click(await screen.findByRole("button", { name: /^Pending approvals/ }));
  return screen.getAllByRole("button", { name: "Approve" });
}

function focusedOn() {
  const element = document.activeElement as HTMLElement;
  return element.dataset.boardHeader ? "board" : `${element.closest("li")?.textContent}|${element.textContent}`;
}

describe("pending approvals", () => {
  it("moves focus to the next request, then to the board, as requests are decided", async () => {
    mocks.updatePipelineApproval.mockImplementation(async (input: { approvalId: string }) => {
      pending = pending.filter(({ id }) => id !== input.approvalId);
      return [];
    });
    const [first] = await openApprovals();
    fireEvent.click(first);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Approve" })).toHaveLength(1));
    await waitFor(() => expect(focusedOn()).toMatch(/Deploy b.*\|Approve/));

    fireEvent.click(document.activeElement as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Approve" })).toBeNull());
    await waitFor(() => expect(focusedOn()).toBe("board"));
  }, 15000);

  it("does not open by itself or take focus when a request arrives after the last one was decided", async () => {
    await openApprovals();
    act(() => client.setQueryData(KEY, []));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Pending approvals/ })).toBeNull());
    const search = screen.getByRole<HTMLInputElement>("combobox", { name: "Pipeline" });
    // Disabled, and so not focusable, until the pipelines have loaded.
    await waitFor(() => expect(search.disabled).toBe(false));
    act(() => search.focus());

    act(() => client.setQueryData(KEY, [approval("c")]));

    await screen.findByRole("button", { name: /^Pending approvals/ });
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(document.activeElement).toBe(search);
  }, 15000);

  it("holds the other decisions until one finishes, so its failure is shown", async () => {
    let fail!: (error: Error) => void;
    mocks.updatePipelineApproval.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    const buttons = await openApprovals();
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(mocks.updatePipelineApproval).toHaveBeenCalledTimes(1));
    fireEvent.click(buttons[1]);
    await act(async () => fail(new Error("Approval rejected by server")));

    expect(await screen.findByText("Approval rejected by server")).toBeTruthy();
    expect(mocks.updatePipelineApproval).toHaveBeenCalledTimes(1);
  }, 15000);
});
