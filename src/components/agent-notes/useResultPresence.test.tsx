import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useResultPresence } from "./useResultPresence";

const listResultItemIds = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", () => ({ listResultItemIds }));

it("reports which items have a result file and reloads a preview when its file appears", async () => {
  let ids = [101];
  listResultItemIds.mockImplementation(async () => ids);
  const readPreview = vi.fn(async () => "html");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const hook = renderHook(
    () => {
      useQuery({ queryKey: ["workItemResultPreview", 102], queryFn: readPreview });
      return [useResultPresence("work-item", 101), useResultPresence("work-item", 102)];
    },
    { wrapper },
  );
  expect(hook.result.current).toEqual([undefined, undefined]);
  await waitFor(() => expect(hook.result.current).toEqual([true, false]));
  expect(readPreview).toHaveBeenCalledTimes(1);

  ids = [101, 102];
  await client.refetchQueries({ queryKey: ["workItemResultPreview", "ids"] });
  await waitFor(() => expect(hook.result.current).toEqual([true, true]));
  await waitFor(() => expect(readPreview).toHaveBeenCalledTimes(2));
  client.clear();
});
