import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useWorkItemViewQuery } from './useWorkItemViewQuery';

const commands = vi.hoisted(() => ({ getCachedWorkItemQuery: vi.fn(), runWorkItemQuery: vi.fn() }));
vi.mock('@/lib/azdoCommands', () => commands);
afterEach(() => vi.useRealTimers());

it('runs only the view stopped on while views go by quickly, and shows the saved rows of each', async () => {
  vi.useFakeTimers();
  vi.advanceTimersByTime(60_000);
  commands.getCachedWorkItemQuery.mockImplementation(async ({ wiql }) => ({ items: [{ id: 1, title: `saved ${wiql}` }], fetchedAt: '2026-11-20T10:00:00Z' }));
  commands.runWorkItemQuery.mockImplementation(async ({ wiql }) => [{ id: 1, title: `fresh ${wiql}` }]);
  const client = new QueryClient();
  const { result, rerender } = renderHook(
    (n: number) => useWorkItemViewQuery({
      organizationId: 'org', projectId: 'p1', extraColumns: [], view: { id: `v${n}`, name: `V${n}`, projectId: 'p1', wiql: `q${n}` },
    }),
    { initialProps: 1, wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> },
  );
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const title = () => result.current.query.data?.[0]?.title;
  await wait(10);
  expect(title()).toBe('fresh q1');
  for (const n of [2, 3, 4]) {
    rerender(n);
    await wait(50);
    expect(title()).toBe(`saved q${n}`);
  }
  await wait(200);
  expect(title()).toBe('fresh q4');
  expect(commands.runWorkItemQuery.mock.calls.map(([input]) => input.wiql)).toEqual(['q1', 'q4']);
});
