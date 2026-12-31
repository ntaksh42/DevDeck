import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useAppEvents } from "./useAppEvents";

const handlers = vi.hoisted(() => new Map<string, () => void>());
vi.mock("@/lib/tauriEvents", () => ({
  subscribeTauriEvent: (name: string, handler: () => void) => {
    handlers.set(name, handler);
    return () => handlers.delete(name);
  },
}));

describe("useAppEvents", () => {
  it("leaves an open PR preview to sync:updated on an Inbox update", () => {
    const client = new QueryClient();
    client.setQueryData(["prReview", "org", "repo", 1], "old");
    const queryFn = vi.fn(() => new Promise<string>(() => {}));
    const unsubscribe = new QueryObserver(client, {
      queryKey: ["prReview", "org", "repo", 1],
      queryFn,
      staleTime: Infinity,
    }).subscribe(() => {});
    renderHook(() => useAppEvents(client));

    handlers.get("action-inbox:updated")?.();

    expect(queryFn).not.toHaveBeenCalled();
    unsubscribe();
  });
});
