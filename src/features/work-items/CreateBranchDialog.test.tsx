import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { WorkItemPreview } from "@/lib/azdoCommands";
import { defaultBranchName } from "./branchName";
import { CreateBranchDialog } from "./CreateBranchDialog";

const createWorkItemBranch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", async (original) => ({
  ...(await original<typeof import("@/lib/azdoCommands")>()),
  createWorkItemBranch,
}));

afterEach(cleanup);
beforeEach(() => {
  window.localStorage.clear();
  createWorkItemBranch.mockReset();
});

const preview = {
  organizationId: "contoso", projectId: "mobile", id: 187, title: "Fix crash on launch", workItemType: "Bug",
} as WorkItemPreview;

function mount(onClose = vi.fn(), onOuterKey = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <div onKeyDown={onOuterKey}>
        <CreateBranchDialog preview={preview} onClose={onClose} />
      </div>
    </QueryClientProvider>,
  );
  return { onClose, onOuterKey };
}

describe("defaultBranchName", () => {
  it("builds a name that is safe for Git from any title", () => {
    const name = (title: string, workItemType: string | null = "Bug") => defaultBranchName({ id: 7, title, workItemType });
    expect(name("Fix: crash (Android 14)!")).toBe("bug/7-fix-crash-android-14");
    expect(name("Café", "User Story")).toBe("user-story/7-cafe");
    expect(name("起動時に落ちる")).toBe("bug/7");
    expect(name("x", null)).toBe("work-item/7-x");
    expect(name(`${"a".repeat(49)} b`)).toBe(`bug/7-${"a".repeat(49)}`);
  });
});

describe("CreateBranchDialog", () => {
  it("opens on the project's repository and default branch, and creates with Ctrl+Enter", async () => {
    createWorkItemBranch.mockResolvedValue({ branchName: "bug/187-fix-crash-on-launch", linkError: null });
    const { onClose, onOuterKey } = mount();
    const repository = screen.getByLabelText("Repository") as HTMLSelectElement;
    expect(document.activeElement).toBe(repository);
    await waitFor(() => expect(repository.value).toBe("android-app"));
    await waitFor(() => expect((screen.getByLabelText("Based on") as HTMLInputElement).value).toBe("main"));
    fireEvent.keyDown(repository, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createWorkItemBranch.mock.calls[0][0]).toMatchObject({
      workItemId: 187, repositoryId: "android-app", baseBranch: "main",
      branchName: "bug/187-fix-crash-on-launch", linkOnly: false,
    });
    expect(onOuterKey).not.toHaveBeenCalled();
  });

  it("keeps the created branch and retries only the link when linking failed", async () => {
    createWorkItemBranch
      .mockResolvedValueOnce({ branchName: "bug/187-x", linkError: "403" })
      .mockResolvedValueOnce({ branchName: "bug/187-x", linkError: null });
    const { onClose } = mount();
    await waitFor(() => expect((screen.getByRole("button", { name: "Create branch" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Create branch" }));
    const retry = await screen.findByRole("button", { name: "Retry link" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(createWorkItemBranch.mock.calls[1][0].linkOnly).toBe(true);
  });

  it("stays open on Escape while the branch is being created", async () => {
    let finish = (_: unknown) => {};
    createWorkItemBranch.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { onClose } = mount();
    const create = screen.getByRole("button", { name: "Create branch" }) as HTMLButtonElement;
    await waitFor(() => expect(create.disabled).toBe(false));
    fireEvent.click(create);
    await waitFor(() => expect(create.disabled).toBe(true));
    fireEvent.keyDown(create, { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
    finish({ branchName: "bug/187-x", linkError: "403" });
    expect(await screen.findByRole("button", { name: "Retry link" })).toBeTruthy();
  });
});
