import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PipelineApprovalSummary } from "@/lib/azdoCommands";
import { savePipelineSubscriptions } from "./pipelineSubscriptionsStorage";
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
afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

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

/** Presses a request's button, then the same choice in the confirmation. */
function decide(button: HTMLElement, name = "Approve") {
  fireEvent.click(button);
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name }));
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
    decide(first);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Approve" })).toHaveLength(1));
    await waitFor(() => expect(focusedOn()).toMatch(/Deploy b.*\|Approve/));

    decide(document.activeElement as HTMLElement);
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
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Ship it" } });
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(mocks.updatePipelineApproval).toHaveBeenCalledTimes(1));
    fireEvent.click(buttons[1]);
    // Neither Escape nor folding the list while it is being sent drops the comment.
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    fireEvent.mouseDown(document.body);
    await act(async () => fail(new Error("Approval rejected by server")));

    expect(await screen.findByText("Approval rejected by server")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Pending approvals/ }));
    // The confirmation keeps the comment for another try.
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("Ship it");
    expect(mocks.updatePipelineApproval).toHaveBeenCalledTimes(1);
  }, 15000);

  it("asks before deciding, starting on Cancel, and Escape goes back to the button", async () => {
    const [first] = await openApprovals();
    fireEvent.click(first);
    const bar = screen.getByRole("alertdialog", { name: /Approve and let the run continue/ });
    expect(document.activeElement).toBe(within(bar).getByRole("button", { name: "Cancel" }));

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
    await waitFor(() => expect(focusedOn()).toMatch(/Deploy a.*\|Approve/));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(mocks.updatePipelineApproval).not.toHaveBeenCalled();
  }, 15000);

  it("sends the comment with a rejection", async () => {
    mocks.updatePipelineApproval.mockResolvedValue([]);
    await openApprovals();
    fireEvent.click(screen.getAllByRole("button", { name: "Reject" })[1]);
    const comment = screen.getByRole("textbox", { name: "Comment (optional)" });
    fireEvent.change(comment, { target: { value: " Wait for the fix " } });
    fireEvent.keyDown(comment, { key: "Enter" });
    await waitFor(() =>
      expect(mocks.updatePipelineApproval).toHaveBeenCalledWith({
        organizationId: "contoso",
        projectId: "demo-project",
        approvalId: "b",
        status: "rejected",
        comment: "Wait for the fix",
      }),
    );
  }, 15000);

  it("lists the approvals of every watched project and decides each in its own", async () => {
    savePipelineSubscriptions([
      { organizationId: "contoso", projectId: "demo-project", projectName: "Demo Project", definitionId: 1, definitionName: "CI" },
      { organizationId: "contoso", projectId: "demo-tools", projectName: "Tooling", definitionId: 2, definitionName: "Nightly" },
      { organizationId: "other", projectId: "elsewhere", projectName: "Elsewhere", definitionId: 3, definitionName: "Other" },
    ]);
    // The same id in both projects: a decision must not reach the other one.
    mocks.listPipelineApprovals.mockImplementation(async () => [approval("a")]);
    mocks.updatePipelineApproval.mockResolvedValue([]);
    await openApprovals();
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Approve" })).toHaveLength(2));
    expect(screen.getByText("Tooling", { selector: "li p" })).toBeTruthy();
    expect(mocks.listPipelineApprovals).not.toHaveBeenCalledWith(expect.objectContaining({ projectId: "elsewhere" }));

    decide(screen.getAllByRole("button", { name: "Approve" })[1]);
    await waitFor(() =>
      expect(mocks.updatePipelineApproval).toHaveBeenCalledWith(expect.objectContaining({ projectId: "demo-tools" })),
    );
  }, 15000);
});
