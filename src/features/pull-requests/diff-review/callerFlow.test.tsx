import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { PrCallers, type SymbolSearch } from "./PrCallers";

const api = vi.hoisted(() => ({
  listPullRequestChanges: vi.fn(), getPullRequestFileDiff: vi.fn(), searchPrCallerFiles: vi.fn(),
}));
vi.mock("@/lib/azdoCommands", async original => ({ ...await original<typeof import("@/lib/azdoCommands")>(), ...api }));
const changes = { targetCommitId: "target", files: [
  { path: "/local", changeType: "edit" }, { path: "/gone", changeType: "delete" },
] };
const remote = { branch: "main", commit: "base", paths: ["local", "other"], partial: false };
beforeEach(() => {
  vi.resetAllMocks();
  api.listPullRequestChanges.mockResolvedValue(changes);
  api.searchPrCallerFiles.mockResolvedValue(remote);
  api.getPullRequestFileDiff.mockResolvedValue({ targetContent: "before\nrun()\nafter" });
});

function open(find?: SymbolSearch, names = ["run", "read"]) {
  const close = vi.fn(), onChange = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <PrCallers pr={demoReviewPullRequests()[0]} name="run" names={names} find={find} onChange={onChange} close={close} />
  </QueryClientProvider>);
  const panel = screen.getByRole("complementary");
  const key = (key: string, shiftKey = false) => fireEvent.keyDown(panel, { key, shiftKey });
  return { key, close, onChange, panel };
}

it("combines PR and unchanged branch files, wrapping the selection", async () => {
  const { panel, key, close, onChange } = open();
  expect(document.activeElement).toBe(panel);
  expect(screen.getByRole("status").textContent).toContain("Searching");
  await screen.findByText("/other:2");
  await screen.findByText("/local:2");
  expect(api.getPullRequestFileDiff).toHaveBeenCalledTimes(2);
  key("ArrowUp");
  expect(screen.getByText("main · /other:2")).toBeTruthy();
  key("ArrowDown");
  expect(screen.getByText("PR · /local:2")).toBeTruthy();
  fireEvent.click(screen.getByText("/other:2"));
  expect(screen.getByText("main · /other:2")).toBeTruthy();
  key("F12");
  key("F12", true);
  expect(onChange.mock.calls).toEqual([["read"]]);
  key("Escape");
  expect(close).toHaveBeenCalledOnce();
});

it("switches definitions and tolerates branch search failure", async () => {
  api.searchPrCallerFiles.mockRejectedValue(new Error("offline"));
  api.getPullRequestFileDiff.mockResolvedValue({ targetContent: "run()\nrun() {\n}" });
  const { key, onChange } = open("definition");
  await screen.findByText("/local:2");
  expect(screen.getByRole("status").textContent).toContain("Code Search is unavailable");
  key("F12");
  expect(onChange).toHaveBeenCalledWith("read");
});

it("reports failure to load the PR", async () => {
  api.listPullRequestChanges.mockRejectedValue(new Error("offline"));
  const { key, onChange } = open("definition", []);
  key("F12");
  expect(onChange).not.toHaveBeenCalled();
  await screen.findByText(/Failed to load pull request/);
});

it("marks absent commits, unreadable files and fetch failures as partial", async () => {
  api.searchPrCallerFiles.mockResolvedValue({ ...remote, commit: null });
  api.listPullRequestChanges.mockResolvedValue({ ...changes, files: [...changes.files, { path: "/extra", changeType: "add" }] });
  api.getPullRequestFileDiff.mockResolvedValueOnce({ targetContent: null }).mockRejectedValueOnce(new Error("missing"));
  open();
  await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/No matches.*Partial results/));
  expect(api.getPullRequestFileDiff).toHaveBeenCalledTimes(2);
});

it("limits hits per source", async () => {
  api.getPullRequestFileDiff.mockResolvedValue({ targetContent: "run();\n".repeat(80) });
  api.searchPrCallerFiles.mockResolvedValue({ ...remote, paths: [] });
  open();
  await screen.findByText("/local:50");
  expect(screen.queryByText("/local:51")).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("Partial results");
});
