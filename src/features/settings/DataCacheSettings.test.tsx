import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { DataCacheSettings } from "./DataCacheSettings";

afterEach(cleanup);

it("keeps mounted views connected to the cache after clearing it", async () => {
  const client = new QueryClient();
  let organizations = "one";
  const load = vi.fn(async () => organizations);
  function Sidebar() {
    const query = useQuery({ queryKey: ["organizations"], queryFn: load, staleTime: Infinity });
    return <p>sidebar: {query.data}</p>;
  }
  client.setQueryData(["old", "closed preview"], "x");
  render(
    <QueryClientProvider client={client}>
      <Sidebar />
      <DataCacheSettings />
    </QueryClientProvider>,
  );
  await screen.findByText("sidebar: one");

  organizations = "two";
  fireEvent.click(screen.getByRole("button", { name: "Clear data cache" }));
  await screen.findByText("sidebar: two");
  expect(client.getQueryData(["old", "closed preview"])).toBeUndefined();

  // A later change reaches the sidebar as well.
  organizations = "three";
  await act(() => client.invalidateQueries({ queryKey: ["organizations"] }));
  await waitFor(() => screen.getByText("sidebar: three"));
});
