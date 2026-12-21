import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { applyPullRequestSuggestion, type PrThread } from "@/lib/azdoCommands";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { buildDiffLines } from "./diffModel";
import { DiffSnippet } from "./DiffSnippet";
import { SuggestionBlock } from "./SuggestionBlock";

vi.mock("@/lib/azdoCommands", async original => ({
  ...await original<typeof import("@/lib/azdoCommands")>(),
  applyPullRequestSuggestion: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({ pushToast: vi.fn(), NOTICE_TOAST_MS: 1 }));

const thread: PrThread = {
  id: 1, status: "active", isResolved: false, filePath: "/a", comments: [],
  rightLine: 2, rightLineEnd: 3, leftLine: null, leftLineEnd: null,
};

function setup(patch: Partial<PrThread> = {}, code: string | null = "let x = 2;") {
  const client = new QueryClient();
  const props = {
    thread: { ...thread, ...patch }, code, pr: demoReviewPullRequests()[0],
    lines: buildDiffLines("", "first\nlet x = 1;\nlast\n\n"), onLatest: true, supported: true, onApplied: vi.fn(),
  };
  const view = (changes: Partial<typeof props>) => <QueryClientProvider client={client}>
    <SuggestionBlock {...props} {...changes} />
  </QueryClientProvider>;
  const { rerender } = render(view({}));
  return { update: (changes: Partial<typeof props>) => rerender(view(changes)), props, client };
}

it("does not offer a commit without a file path", () => {
  setup({ filePath: null });
  expect(screen.queryByText("Apply")).toBeNull();
});

it("previews but prevents unsupported, stale, incomplete and already applied changes", () => {
  const { update } = setup({ rightLineEnd: null });
  update({ supported: false });
  expect(screen.queryByText("Apply")).toBeNull();
  update({ onLatest: false });
  expect(screen.getByText(/Open the latest/)).toBeTruthy();
  update({ code: "let x = 1;", onLatest: false });
  expect(screen.getByText("Already in the file")).toBeTruthy();
  update({ code: "let x = 1;" });
  expect(screen.queryByText("Apply")).toBeNull();
  update({ thread: { ...thread, rightLine: null } });
  expect(screen.queryByText("Apply")).toBeNull();
  update({ thread: { ...thread, rightLineEnd: 20 } });
  expect(screen.queryByText("Apply")).toBeNull();
});

it("allows cancellation and retries a failed commit with the original text", async () => {
  const { props, client } = setup();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const commit = vi.mocked(applyPullRequestSuggestion);
  commit.mockClear().mockRejectedValueOnce(new Error("stale head")).mockResolvedValueOnce("abcdef123456");
  const click = (text: string) => fireEvent.click(screen.getByRole("button", { name: text }));
  click("Apply");
  expect(screen.getByText(/line 2–3/)).toBeTruthy();
  click("Cancel");
  expect(commit).not.toHaveBeenCalled();
  click("Apply");
  click("Commit");
  expect((await screen.findByRole("alert")).textContent).toContain("stale head");
  expect(props.onApplied).not.toHaveBeenCalled();
  click("Apply");
  click("Commit");
  await waitFor(() => expect(props.onApplied).toHaveBeenCalledOnce());
  expect(commit).toHaveBeenLastCalledWith(expect.objectContaining({
    filePath: "/a", startLine: 2, endLine: 3, expected: "let x = 1;\nlast", replacement: props.code,
  }));
  expect(invalidate).toHaveBeenCalledOnce();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows a blank line explicitly before deleting it", () => {
  setup({ rightLine: 4, rightLineEnd: 4 }, null);
  fireEvent.click(screen.getByText("Apply"));
  expect(screen.getByText(/line 4,.*\(blank\)/)).toBeTruthy();
  fireEvent.click(screen.getByText("Cancel"));
});

it("highlights the selected row and only the changed words", () => {
  const lines = buildDiffLines("red apple on a long table here\n", "green apple on a long table there\n");
  const { container } = render(<DiffSnippet lines={lines} highlight={lines[0]} />);
  expect(container.querySelector("pre > div")?.className).toContain("shadow");
  expect(container.querySelector("span span")?.textContent).toBe("red");
});
