import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PipelineRunSummary } from "@/lib/azdoCommands";
import { PipelineSubscriptionsBoard } from "./PipelineSubscriptionsBoard";
import type { PipelineSubscription } from "./pipelineSubscriptionsStorage";

const listPipelineRuns = vi.fn();

vi.mock("@/lib/azdoCommands", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/azdoCommands")>();
  return {
    ...actual,
    listPipelineRuns: (...args: unknown[]) => listPipelineRuns(...args),
  };
});

function run(overrides: Partial<PipelineRunSummary> & { buildId: number }): PipelineRunSummary {
  return {
    organizationId: "contoso",
    projectId: "demo-project",
    projectName: "Demo Project",
    buildNumber: String(overrides.buildId),
    definitionId: 1,
    definitionName: "Pipeline",
    status: "completed",
    result: "succeeded",
    sourceBranch: "refs/heads/main",
    reason: "manual",
    requestedFor: "Demo User",
    queueTime: "2026-06-13T00:00:00Z",
    startTime: "2026-06-13T00:00:00Z",
    finishTime: "2026-06-13T00:05:00Z",
    webUrl: "https://dev.azure.com/contoso/demo-project/_build/results?buildId=" + overrides.buildId,
    ...overrides,
  };
}

const subscriptions: PipelineSubscription[] = [
  {
    organizationId: "contoso",
    projectId: "demo-project",
    projectName: "Demo Project",
    definitionId: 1,
    definitionName: "CI",
  },
  {
    organizationId: "contoso",
    projectId: "demo-project",
    projectName: "Demo Project",
    definitionId: 2,
    definitionName: "Nightly",
  },
];

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function renderBoard(selectedBuildId: number | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PipelineSubscriptionsBoard
        organizationId="contoso"
        subscriptions={subscriptions}
        selectedBuildId={selectedBuildId}
        onSelectRun={() => {}}
        onRemove={() => {}}
      />
    </QueryClientProvider>,
  );
}

function gridByLabel(label: string): HTMLElement {
  const grid = document.querySelector<HTMLElement>(`[role='grid'][aria-label='${label}']`);
  if (!grid) throw new Error(`grid not found: ${label}`);
  return grid;
}

describe("runs listed under a pipeline", () => {
  beforeEach(() => {
    listPipelineRuns.mockImplementation(async ({ definitionId }: { definitionId: number }) =>
      [5, 4, 3, 2, 1].map((n) => run({ buildId: definitionId * 100 + n, definitionId })),
    );
  });
  const rows = (label: string) => gridByLabel(label).querySelectorAll<HTMLElement>("[role='row']");

  it("lists the three newest runs, the rest on request, and folds back to three", async () => {
    renderBoard(null);
    await waitFor(() => expect(rows("CI runs")).toHaveLength(3));

    const more = screen.getAllByRole("button", { name: "Show 2 more" })[0];
    act(() => more.focus());
    fireEvent.click(more);
    await waitFor(() => expect(rows("CI runs")).toHaveLength(5));
    expect(document.activeElement).toBe(rows("CI runs")[2]);

    const ci = screen.getByRole("button", { name: /^CI/, expanded: true });
    fireEvent.click(ci);
    expect(document.querySelector("[aria-label='CI runs']")).toBeNull();
    fireEvent.click(ci);
    expect(rows("CI runs")).toHaveLength(3);
  });

  it("keeps the selected run listed when it is older than the newest three", async () => {
    renderBoard(101);
    await waitFor(() => expect(rows("CI runs")).toHaveLength(4));
  });

  it("tabs only into the runs of the pipeline the actions are about", async () => {
    renderBoard(null);
    await waitFor(() => expect(rows("Nightly runs")).toHaveLength(3));
    const tabStops = (label: string) =>
      [...gridByLabel(label).querySelectorAll<HTMLElement>("[tabindex], button")].filter((el) => el.tabIndex === 0);
    expect(tabStops("CI runs").length).toBeGreaterThan(0);
    expect(tabStops("Nightly runs")).toHaveLength(0);

    // Focus reaching another pipeline's run moves the actions to it.
    act(() => rows("Nightly runs")[0].focus());
    await waitFor(() => expect(tabStops("Nightly runs").length).toBeGreaterThan(0));
    expect(tabStops("CI runs")).toHaveLength(0);
  });
});
