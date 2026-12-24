import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { whenSettled } from "./settledFetch";

const fetched = vi.fn((row: string) => Promise.resolve(`${row} loaded`));

function Preview({ row, part = "a", list = "rows" }: { row: string; part?: string; list?: string }) {
  const query = useQuery({
    queryKey: ["preview", part, row],
    queryFn: async (context) => {
      await whenSettled({ list, id: row }, context);
      return fetched(`${row}${part}`);
    },
  });
  return <p>{query.isLoading ? "Loading" : query.data}</p>;
}

let client: QueryClient;
const show = (row: string) => <QueryClientProvider client={client}><Preview row={row} /><Preview row={row} part="b" /></QueryClientProvider>;
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.advanceTimersByTime(10_000);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  fetched.mockClear();
});
afterEach(() => vi.useRealTimers());

it("fetches a single step at once and only the last of quick ones", async () => {
  const view = render(show("1"));
  await wait(0);
  expect(fetched.mock.calls.flat()).toEqual(["1a", "1b"]);

  for (const row of ["2", "3", "4"]) {
    view.rerender(show(row));
    await wait(30);
  }
  expect(screen.getAllByText("Loading")).toHaveLength(2);
  await wait(200);
  expect(fetched.mock.calls.flat()).toEqual(["1a", "1b", "4a", "4b"]);
  expect(screen.getByText("4a loaded")).toBeTruthy();
});

it("fetches a row passed before when the selection comes back to it", async () => {
  const view = render(show("5"));
  await wait(0);
  view.rerender(show("6"));
  await wait(30);
  view.rerender(show("7"));
  await wait(400);
  expect(fetched.mock.calls.flat()).not.toContain("6a");
  view.rerender(show("6"));
  await wait(0);
  expect(screen.getByText("6a loaded")).toBeTruthy();
});

it("fetches the first row of another list at once, however soon it opens", async () => {
  const view = render(show("8"));
  await wait(30);
  view.rerender(<QueryClientProvider client={client}><Preview row="9" list="other" /></QueryClientProvider>);
  await wait(0);
  expect(screen.getByText("9a loaded")).toBeTruthy();
});

it("tells quick steps through one list apart from the rows another list selects meanwhile", async () => {
  const pair = (step: number) => (
    <QueryClientProvider client={client}><Preview row={`v${step}`} list="views" /><Preview row={`r${step}`} list="results" /></QueryClientProvider>
  );
  const view = render(pair(1));
  await wait(0);
  for (const step of [2, 3, 4]) {
    view.rerender(pair(step));
    await wait(30);
  }
  await wait(200);
  expect(fetched.mock.calls.flat()).toEqual(["v1a", "r1a", "v4a", "r4a"]);
});
