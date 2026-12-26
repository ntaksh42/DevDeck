import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { demoThreadsFor } from "@/lib/demo/prReview";
import type { PrThread } from "@/lib/azdoCommands";
import {
  buildWorkItemFromThreadDescription,
  CreateWorkItemFromThread,
  defaultWorkItemTitleFromThread,
  ThreadMoreMenu,
} from "./CreateWorkItemFromThread";

const api = vi.hoisted(() => ({ createWorkItem: vi.fn() }));
vi.mock("@/lib/azdoCommands", async (original) => ({
  ...(await original<typeof import("@/lib/azdoCommands")>()),
  createWorkItem: api.createWorkItem,
}));

const pr = demoReviewPullRequests()[0];
const sample = demoThreadsFor(pr.pullRequestId)[0];
const thread: PrThread = {
  ...sample,
  id: 55,
  filePath: "/src/auth.ts",
  rightLine: 10,
  rightLineEnd: 12,
  comments: [{ ...sample.comments[0], isSystem: false, content: "Extract token parser in a follow-up.\nMore detail." }],
};

afterEach(() => {
  api.createWorkItem.mockReset();
});

it("prefills title, comment body, file path, and link", () => {
  expect(defaultWorkItemTitleFromThread(thread)).toBe("Extract token parser in a follow-up.");
  const description = buildWorkItemFromThreadDescription(thread, "https://dev.azure.com/o/p/_git/r/pullrequest/1");
  expect(description).toContain("Extract token parser in a follow-up.");
  expect(description).toContain("/src/auth.ts:10");
  expect(description).toContain("line=10");
});

it("does not duplicate the work item when replying fails after creation", async () => {
  api.createWorkItem.mockResolvedValue({ id: 9010, title: "Extract token parser in a follow-up." });
  const onReply = vi.fn().mockRejectedValueOnce(new Error("reply offline")).mockResolvedValueOnce(undefined);
  const onDone = vi.fn();

  render(
    <CreateWorkItemFromThread
      target={{ organizationId: "org", projectId: "proj", readOnly: false }}
      thread={thread}
      baseUrl="https://dev.azure.com/o/p/_git/r/pullrequest/1"
      onReply={onReply}
      onDone={onDone}
    />,
  );

  fireEvent.click(screen.getByRole("button", { name: "Create & reply" }));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("#9010");
  expect(alert.textContent).toContain("reply offline");
  expect(api.createWorkItem).toHaveBeenCalledOnce();
  expect(onDone).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Retry reply (#9010)" }));
  await waitFor(() => expect(onDone).toHaveBeenCalledOnce());
  expect(api.createWorkItem).toHaveBeenCalledOnce();
  expect(onReply).toHaveBeenCalledTimes(2);
  expect(onReply).toHaveBeenLastCalledWith("Created follow-up work item AB#9010: Extract token parser in a follow-up.");
});

it("closes on Escape and shows why the menu item is disabled in read-only mode", () => {
  const onDone = vi.fn();
  const onCreate = vi.fn();
  const { rerender } = render(
    <CreateWorkItemFromThread
      target={{ organizationId: "org", projectId: "proj", readOnly: false }}
      thread={thread}
      baseUrl={null}
      onReply={vi.fn()}
      onDone={onDone}
    />,
  );
  fireEvent.keyDown(screen.getByRole("textbox", { name: "Work item title" }), { key: "Escape" });
  expect(onDone).toHaveBeenCalledOnce();

  rerender(<ThreadMoreMenu readOnly onCreateWorkItem={onCreate} onClosed={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Thread actions" }));
  const item = screen.getByRole("menuitem", { name: /Create work item/ });
  expect(item.getAttribute("aria-disabled")).toBe("true");
  expect(screen.getByText(/read-only mode/i)).toBeTruthy();
  fireEvent.click(item);
  expect(onCreate).not.toHaveBeenCalled();
});
