import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkItemSummary } from '@/lib/azdoCommands';
import { useWorkItemViewQuery } from './useWorkItemViewQuery';

const commands = vi.hoisted(() => ({
  getCachedWorkItemQuery: vi.fn(),
  runWorkItemQuery: vi.fn(),
}));
vi.mock('@/lib/azdoCommands', () => commands);

function row(id: number, title: string): WorkItemSummary {
  return {
    organizationId: 'org',
    projectId: 'p1',
    projectName: 'P',
    id,
    title,
    workItemType: 'Bug',
    state: 'New',
    assignedTo: null,
    changedDate: null,
    webUrl: null,
    tags: null,
  } as WorkItemSummary;
}

const view = { id: 'v1', name: 'Bugs', projectId: 'p1', wiql: 'SELECT [System.Id] FROM WorkItems' };

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(
    (overrides: Partial<Parameters<typeof useWorkItemViewQuery>[0]>) =>
      useWorkItemViewQuery({ organizationId: 'org', view, projectId: 'p1', extraColumns: [], ...overrides }),
    { wrapper, initialProps: {} },
  );
}

describe('useWorkItemViewQuery', () => {
  beforeEach(() => {
    commands.getCachedWorkItemQuery.mockReset();
    commands.runWorkItemQuery.mockReset();
  });

  it('shows the persisted rows and their fetch time until the query answers', async () => {
    const cachedRows = [row(1, 'old')];
    commands.getCachedWorkItemQuery.mockResolvedValue({
      items: cachedRows,
      fetchedAt: '2026-11-20T10:00:00.000Z',
    });
    let answer: (rows: WorkItemSummary[]) => void = () => {};
    commands.runWorkItemQuery.mockReturnValue(new Promise((resolve) => { answer = resolve; }));

    const { result } = setup();
    await waitFor(() => expect(result.current.query.data).toEqual(cachedRows));
    expect(result.current.query.isFetching).toBe(true);
    expect(result.current.dataUpdatedAt).toBe(Date.parse('2026-11-20T10:00:00.000Z'));

    const fresh = [row(1, 'new'), row(2, 'added')];
    answer(fresh);
    await waitFor(() => expect(result.current.query.data).toEqual(fresh));
    expect(result.current.query.isPlaceholderData).toBe(false);
    expect(result.current.dataUpdatedAt).toBeGreaterThan(Date.parse('2026-11-20T10:00:00.000Z'));
  });

  it('keeps the persisted rows when the query fails', async () => {
    const cachedRows = [row(1, 'old')];
    commands.getCachedWorkItemQuery.mockResolvedValue({
      items: cachedRows,
      fetchedAt: '2026-11-20T10:00:00.000Z',
    });
    commands.runWorkItemQuery.mockRejectedValue(new Error('offline'));
    const { result } = setup();
    await waitFor(() => expect(result.current.query.isError).toBe(true));
    await waitFor(() => expect(result.current.data).toEqual(cachedRows));
    expect(result.current.dataUpdatedAt).toBe(Date.parse('2026-11-20T10:00:00.000Z'));
  });

  it('waits for the query when nothing was persisted', async () => {
    commands.getCachedWorkItemQuery.mockResolvedValue(null);
    commands.runWorkItemQuery.mockResolvedValue([row(3, 'only')]);

    const { result } = setup();
    expect(result.current.query.data).toBeUndefined();
    await waitFor(() => expect(result.current.query.data).toEqual([row(3, 'only')]));
  });

  it.each([
    ['organization', { organizationId: 'other-org' }],
    ['project', { projectId: 'p2' }],
    ['WIQL', { view: { ...view, wiql: view.wiql + ' WHERE [System.Id] = 2' } }],
    ['limit', { view: { ...view, limit: 1 } }],
  ] as const)('stops showing the old rows when the %s changes within the same view', async (_, overrides) => {
    commands.getCachedWorkItemQuery.mockResolvedValue(null);
    commands.runWorkItemQuery
      .mockResolvedValueOnce([row(1, 'previous results')])
      .mockReturnValue(new Promise(() => {}));
    const { result, rerender } = setup();
    await waitFor(() => expect(result.current.query.data).toEqual([row(1, 'previous results')]));

    rerender(overrides);
    expect(result.current.query.data).toBeUndefined();
    expect(result.current.query.isPending).toBe(true);
  });

  it('keeps the rows visible when only the extra columns change', async () => {
    commands.getCachedWorkItemQuery.mockResolvedValue(null);
    commands.runWorkItemQuery
      .mockResolvedValueOnce([row(1, 'previous results')])
      .mockReturnValue(new Promise(() => {}));
    const { result, rerender } = setup();
    await waitFor(() => expect(result.current.query.data).toEqual([row(1, 'previous results')]));

    rerender({ extraColumns: ['System.Priority'] });
    expect(result.current.query.data).toEqual([row(1, 'previous results')]);
    expect(result.current.query.isPlaceholderData).toBe(true);
  });
});
