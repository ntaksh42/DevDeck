import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PullRequestSearch } from "./PullRequestSearch";
import { demoPullRequests } from "@/lib/demo/prData";
import { searchPullRequests } from "@/lib/azdoCommands";

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  searchPullRequests: vi.fn().mockRejectedValue(new Error("Unexpected local-cache lookup")),
}));
afterEach(cleanup);

it("opens a live PR summary even when the PR is absent from the local cache", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pullRequest = { ...demoPullRequests().pullRequests[0], pullRequestId: 90001, title: "Unsynced PR" };
  render(<QueryClientProvider client={client}>
    <PullRequestSearch externalSearch={{ query: "90001", requestId: 1, organizationId: "contoso", pullRequest }} />
  </QueryClientProvider>);
  const grid = await screen.findByRole("grid", { name: "Pull request search results" });
  expect(await within(grid).findByText("Unsynced PR")).toBeTruthy();
  expect(searchPullRequests).not.toHaveBeenCalled();
});

it("does not present a failed initial search as a successful empty result", async () => {
  vi.mocked(searchPullRequests).mockRejectedValue(new Error("All projects failed"));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><PullRequestSearch /></QueryClientProvider>);
  const search = screen.getByRole("button", { name: "Search" });
  await waitFor(() => expect(search.hasAttribute("disabled")).toBe(false));
  fireEvent.click(search);
  expect(await screen.findByText("All projects failed")).toBeTruthy();
  expect(screen.queryByText("No pull requests matched.")).toBeNull();
  expect(screen.queryByText(/^No matches yet/)).toBeNull();
  expect(await screen.findByText("Search failed. Run Search to try again.")).toBeTruthy();
});

async function searchThree() {
  const rows = demoPullRequests().pullRequests.slice(0, 1).flatMap((pr) =>
    ["Alpha", "Beta", "Gamma"].map((title, index) => ({ ...pr, pullRequestId: 700 + index, title })));
  vi.mocked(searchPullRequests).mockReset().mockResolvedValue({ pullRequests: rows, warnings: [], truncated: false, total: 3 } as never);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><PullRequestSearch /></QueryClientProvider>);
  const search = screen.getByRole("button", { name: "Search" });
  await waitFor(() => expect(search.hasAttribute("disabled")).toBe(false));
  fireEvent.change(screen.getByRole("textbox", { name: "Search" }), { target: { value: "query" } });
  fireEvent.click(search);
  return screen.findByRole("grid", { name: "Pull request search results" });
}

it("counts the text filter on the results and clears it without searching again", async () => {
  const grid = await searchThree();
  await within(grid).findByText("Alpha");
  fireEvent.click(screen.getByRole("button", { name: /Filter results/ }));
  const filter = await screen.findByRole("textbox", { name: "Filter shown pull requests" });
  fireEvent.change(filter, { target: { value: "beta" } });
  expect(await screen.findByText("1 of 3 items")).toBeTruthy();
  fireEvent.change(filter, { target: { value: "nothing" } });
  fireEvent.click(await within(grid).findByRole("button", { name: "Clear filters" }));
  expect(await within(grid).findByText("Alpha")).toBeTruthy();
  expect((screen.getByRole("textbox", { name: "Search" }) as HTMLInputElement).value).toBe("query");
  expect(searchPullRequests).toHaveBeenCalledTimes(1);
});

it("clears a half-typed person when the filters are reset", async () => {
  await searchThree();
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  const author = () => screen.getByRole("combobox", { name: "Author" }) as HTMLInputElement;
  fireEvent.change(author(), { target: { value: "zz" } });
  fireEvent.click(screen.getByRole("button", { name: "Reset" }));
  expect(author().value).toBe("");
});

it("keeps the focus in the filter bar when a chip is removed", async () => {
  await searchThree();
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  fireEvent.click(screen.getByRole("button", { name: "Use me as author" }));
  fireEvent.click(screen.getByRole("button", { name: /Apply/ }));
  const chip = await screen.findByRole("button", { name: "Remove author filter" });
  chip.focus();
  fireEvent.click(chip);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Change status filter" })));
  expect(screen.queryByRole("button", { name: "Remove author filter" })).toBeNull();
});
