import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { usePrDiffData } from "./usePrDiffData";

const seen = vi.hoisted(() => ({ commit: null as string | null }));
vi.mock("@/lib/lastSeen", () => ({ commitSeenBefore: () => seen.commit }));
vi.mock("@/lib/azdoCommands", async (original) => ({
  ...(await original<typeof import("@/lib/azdoCommands")>()),
  listPullRequestChanges: () => Promise.resolve({ targetCommitId: "t", sourceCommitId: "s", files: [] }),
  listPullRequestChangesSince: () => new Promise(() => {}),
}));

function render() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(() => usePrDiffData({ pullRequestId: 1 } as ReviewPullRequestSummary, { kind: "all" }), { wrapper });
}

// An empty set keeps the New filter from opening an unchanged file while the comparison loads.
it("lists nothing as new while the comparison loads", async () => {
  seen.commit = "before";
  const { result } = render();
  await waitFor(() => expect(result.current.whole).toBeDefined());
  expect(result.current.comparedPaths?.size).toBe(0);
  expect(result.current.newUnavailable).toBeNull();
});

it("does not apply New without an earlier reviewed version", () => {
  seen.commit = null;
  const { result } = render();
  expect(result.current.comparedPaths).toBeUndefined();
  expect(result.current.newUnavailable).toContain("no earlier reviewed version");
});
