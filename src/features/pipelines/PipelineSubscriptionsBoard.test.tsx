import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useAgentSubject } from "@/components/agent/agentSubject";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PipelineRunSummary } from "@/lib/azdoCommands";
import { PipelineSubscriptionsBoard } from "./PipelineSubscriptionsBoard";
import { pipelineSubscriptionHistoryQueryKey, type PipelineSubscription } from "./pipelineSubscriptionsStorage";

const listPipelineRuns = vi.fn();
const openExternalUrl = vi.fn();

vi.mock("@/lib/azdoCommands", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/azdoCommands")>();
  return {
    ...actual,
    listPipelineRuns: (...args: unknown[]) => listPipelineRuns(...args),
  };
});

vi.mock("@/lib/openExternal", () => ({
  openExternalUrl: (...args: unknown[]) => openExternalUrl(...args),
}));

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

beforeEach(() => {
  openExternalUrl.mockReset();
  openExternalUrl.mockResolvedValue(undefined);
  listPipelineRuns.mockReset();
  listPipelineRuns.mockImplementation(
    async (input: { definitionId: number }) =>
      input.definitionId === 1
        ? [run({ buildId: 101, definitionId: 1, definitionName: "CI" })]
        : [run({ buildId: 202, definitionId: 2, definitionName: "Nightly" })],
  );
});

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

describe("PipelineSubscriptionsBoard primary grid marker", () => {
  it("marks the expanded grid containing the selected run, not just the first", async () => {
    renderBoard(202);

    fireEvent.click(await screen.findByRole("button", { name: /CI/, expanded: false }));
    fireEvent.click(await screen.findByRole("button", { name: /Nightly/, expanded: false }));

    let nightlyGrid!: HTMLElement;
    let ciGrid!: HTMLElement;
    await waitFor(() => {
      nightlyGrid = gridByLabel("Nightly runs");
      ciGrid = gridByLabel("CI runs");
      expect(ciGrid.querySelectorAll("[role='row']").length).toBeGreaterThan(0);
      expect(nightlyGrid.querySelectorAll("[role='row']").length).toBeGreaterThan(0);
    });

    await waitFor(() => {
      // The marker must live on the grid that holds the selected run (Nightly),
      // so focusPrimaryGrid() returns focus to the selected row.
      expect(nightlyGrid.getAttribute("data-primary-grid")).toBe("true");
      expect(ciGrid.getAttribute("data-primary-grid")).toBeNull();
    });

    // The selected row carries aria-selected so focusPrimaryGrid() lands on it.
    const selectedRow = nightlyGrid.querySelector("[role='row'][aria-selected='true']");
    expect(selectedRow).not.toBeNull();
  });

  it("polls a collapsed pipeline with an in-progress run every 30 seconds, not at the fast interval", async () => {
    vi.useFakeTimers();
    try {
      // CI (def 1) stays collapsed and has a run in progress; only an
      // expanded pipeline polls on the fast active interval (15s).
      listPipelineRuns.mockImplementation(async (input: { definitionId: number }) =>
        input.definitionId === 1
          ? [run({ buildId: 101, definitionId: 1, definitionName: "CI", status: "inProgress" })]
          : [run({ buildId: 202, definitionId: 2, definitionName: "Nightly" })],
      );

      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={client}>
          <PipelineSubscriptionsBoard
            organizationId="contoso"
            subscriptions={subscriptions}
            selectedBuildId={null}
            onSelectRun={() => {}}
            onRemove={() => {}}
          />
        </QueryClientProvider>,
      );

      // Let the initial fetches resolve (one per subscription).
      await vi.advanceTimersByTimeAsync(0);
      const ciCallsAfterInitial = listPipelineRuns.mock.calls.filter(
        ([input]) => input.definitionId === 1,
      ).length;

      // Past the active interval (15s) but short of the one for its stage (30s).
      await vi.advanceTimersByTimeAsync(20_000);
      const ciCallsAfterActiveWindow = listPipelineRuns.mock.calls.filter(
        ([input]) => input.definitionId === 1,
      ).length;
      expect(ciCallsAfterActiveWindow).toBe(ciCallsAfterInitial);

      await vi.advanceTimersByTimeAsync(12_000);
      const callsOf = (id: number) => listPipelineRuns.mock.calls.filter(([input]) => input.definitionId === id).length;
      expect(callsOf(1)).toBe(ciCallsAfterInitial + 1);
      // The one that is not running keeps the idle interval (60s).
      expect(callsOf(2)).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to the first expanded grid when the selection is elsewhere", async () => {
    renderBoard(999);

    fireEvent.click(await screen.findByRole("button", { name: /CI/, expanded: false }));
    fireEvent.click(await screen.findByRole("button", { name: /Nightly/, expanded: false }));

    // Wait for both grids' runs to load before asserting on the marker.
    let ciGrid!: HTMLElement;
    let nightlyGrid!: HTMLElement;
    await waitFor(() => {
      ciGrid = gridByLabel("CI runs");
      nightlyGrid = gridByLabel("Nightly runs");
      expect(ciGrid.querySelectorAll("[role='row']").length).toBeGreaterThan(0);
      expect(nightlyGrid.querySelectorAll("[role='row']").length).toBeGreaterThan(0);
    });

    await waitFor(() => {
      expect(ciGrid.getAttribute("data-primary-grid")).toBe("true");
      expect(nightlyGrid.getAttribute("data-primary-grid")).toBeNull();
    });
  });

  it("surfaces a running summary when a watched pipeline's latest run is in progress", async () => {
    // CI (def 1) has an in-progress latest run; Nightly (def 2) is completed.
    listPipelineRuns.mockImplementation(async (input: { definitionId: number }) =>
      input.definitionId === 1
        ? [run({ buildId: 101, definitionId: 1, definitionName: "CI", status: "inProgress" })]
        : [run({ buildId: 202, definitionId: 2, definitionName: "Nightly" })],
    );

    renderBoard(null);

    // The header pill counts only the running pipeline, not every subscription.
    expect(await screen.findByText("1 running")).toBeTruthy();
  });

  it("hides the running summary when no watched pipeline is executing", async () => {
    renderBoard(null);

    // Both defaults are completed, so the "running" pill must not appear.
    await screen.findByRole("button", { name: /CI/, expanded: false });
    await waitFor(() => {
      expect(screen.queryByText(/running$/)).toBeNull();
    });
  });

  it("moves a running watched pipeline to the top while preserving relative order otherwise", async () => {
    // Release (def 3) is watched last but is currently running; it must
    // display first, ahead of CI and Nightly, which keep their watch order.
    const threeSubs: PipelineSubscription[] = [
      ...subscriptions,
      {
        organizationId: "contoso",
        projectId: "demo-project",
        projectName: "Demo Project",
        definitionId: 3,
        definitionName: "Release",
      },
    ];
    listPipelineRuns.mockImplementation(async (input: { definitionId: number }) => {
      if (input.definitionId === 3) {
        return [run({ buildId: 303, definitionId: 3, definitionName: "Release", status: "inProgress" })];
      }
      if (input.definitionId === 1) {
        return [run({ buildId: 101, definitionId: 1, definitionName: "CI" })];
      }
      return [run({ buildId: 202, definitionId: 2, definitionName: "Nightly" })];
    });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PipelineSubscriptionsBoard
          organizationId="contoso"
          subscriptions={threeSubs}
          selectedBuildId={null}
          onSelectRun={() => {}}
          onRemove={() => {}}
        />
      </QueryClientProvider>,
    );

    await screen.findByText("1 running");

    await waitFor(() => {
      const names = Array.from(
        document.querySelectorAll<HTMLElement>("button[aria-expanded]"),
      ).map((button) => button.textContent ?? "");
      expect(names).toHaveLength(3);
      expect(names[0]).toContain("Release");
      expect(names[1]).toContain("CI");
      expect(names[2]).toContain("Nightly");
    });
  });

  it("opens the focused run in the browser on Ctrl+Enter", async () => {
    renderBoard(null);

    fireEvent.click(await screen.findByRole("button", { name: /CI/, expanded: false }));

    let row!: HTMLElement;
    await waitFor(() => {
      const ciGrid = gridByLabel("CI runs");
      row = ciGrid.querySelector<HTMLElement>("[role='row']")!;
      expect(row).not.toBeNull();
    });

    fireEvent.keyDown(row, { key: "Enter", ctrlKey: true });

    expect(openExternalUrl).toHaveBeenCalledWith(
      "https://dev.azure.com/contoso/demo-project/_build/results?buildId=101",
    );
  });
});

describe("PipelineSubscriptionsBoard status pills and sorting", () => {
  function failedCi() {
    // CI's latest run failed; Nightly's succeeded.
    listPipelineRuns.mockImplementation(async (input: { definitionId: number }) =>
      input.definitionId === 1
        ? [run({ buildId: 101, definitionId: 1, definitionName: "CI", result: "failed" })]
        : [run({ buildId: 202, definitionId: 2, definitionName: "Nightly" })],
    );
  }

  it("counts pipelines whose latest run failed and filters to them when the pill is pressed", async () => {
    failedCi();
    renderBoard(null);

    const pill = await screen.findByRole("button", { name: /1 failed/ });
    expect(pill.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(pill);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Nightly/, expanded: false })).toBeNull();
    });
    expect(screen.getByRole("button", { name: /CI/, expanded: false })).toBeTruthy();
    expect(pill.getAttribute("aria-pressed")).toBe("true");

    // Pressing again clears the filter.
    fireEvent.click(pill);
    expect(await screen.findByRole("button", { name: /Nightly/, expanded: false })).toBeTruthy();
  });

  it("floats failed pipelines above succeeded ones by default and remembers a chosen sort", async () => {
    // Nightly is watched second but failed; it must sort ahead of the succeeded CI.
    listPipelineRuns.mockImplementation(async (input: { definitionId: number }) =>
      input.definitionId === 2
        ? [run({ buildId: 202, definitionId: 2, definitionName: "Nightly", result: "failed" })]
        : [run({ buildId: 101, definitionId: 1, definitionName: "CI" })],
    );
    renderBoard(null);
    await screen.findByRole("button", { name: /1 failed/ });
    const names = () =>
      Array.from(document.querySelectorAll<HTMLElement>("button[aria-expanded]")).map((b) => b.textContent ?? "");
    await waitFor(() => expect(names()[0]).toContain("Nightly"));

    fireEvent.change(screen.getByLabelText("Sort pipelines"), { target: { value: "name" } });
    await waitFor(() => expect(names()[0]).toContain("CI"));
    expect(window.localStorage.getItem("azdodeck:view:pipelinesSort:v1")).toBe("name");
  });

  it("applies the run filters passed from the filter bar to every pipeline's history query", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <PipelineSubscriptionsBoard
          organizationId="contoso"
          subscriptions={subscriptions}
          selectedBuildId={null}
          filters={{ branch: " main ", result: "failed", requestedForMe: true }}
          onSelectRun={() => {}}
          onRemove={() => {}}
        />
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(listPipelineRuns).toHaveBeenCalledWith(
        expect.objectContaining({ branch: "main", result: "failed", requestedForMe: true }),
      );
    });
  });

  it("shows the keyboard legend only once a run is selected", async () => {
    renderBoard(null);
    await screen.findByRole("button", { name: /CI/, expanded: false });
    expect(screen.queryByText(/first failure/)).toBeNull();
    cleanup();

    renderBoard(101);
    expect(await screen.findByText(/first failure/)).toBeTruthy();
  });
});

describe("PipelineSubscriptionsBoard Agent subject", () => {
  function Probe() {
    const subject = useAgentSubject();
    return <output data-testid="subject">{subject ? JSON.stringify(subject) : ""}</output>;
  }
  function renderWithProbe(selectedBuildId: number | null) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <Probe />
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
  const published = () => screen.getByTestId("subject").textContent ?? "";

  it("follows the focused watched pipeline's latest run until a run's details are open", async () => {
    renderWithProbe(null);
    expect(published()).toBe("");
    const nightly = await screen.findByRole("button", { name: /Nightly/, expanded: false });
    // Wait until the pipeline's runs have loaded: its badge shows the latest result.
    await waitFor(() => expect(screen.getAllByText(/Succeeded|Success/i).length).toBeGreaterThan(0));
    act(() => nightly.focus());
    await waitFor(() =>
      expect(JSON.parse(published())).toMatchObject({
        kind: "pipeline-run",
        id: 202,
        organizationId: "contoso",
        projectId: "demo-project",
      }),
    );
    expect(JSON.parse(published()).title).toContain("Nightly");

    act(() => screen.getByRole("button", { name: /CI/, expanded: false }).focus());
    await waitFor(() => expect(JSON.parse(published())).toMatchObject({ id: 101 }));
  });

  it("leaves the subject to the run details when a run is selected", async () => {
    renderWithProbe(202);
    const nightly = await screen.findByRole("button", { name: /Nightly/, expanded: false });
    act(() => nightly.focus());
    expect(published()).toBe("");
  });
});

describe("PipelineSubscriptionsBoard refresh", () => {
  const ciKey = pipelineSubscriptionHistoryQueryKey("contoso", "demo-project", 1);

  function renderWithClient(props: Partial<ComponentProps<typeof PipelineSubscriptionsBoard>> = {}) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const board = (extra: typeof props) => (
      <QueryClientProvider client={client}>
        <PipelineSubscriptionsBoard
          organizationId="contoso"
          subscriptions={subscriptions}
          selectedBuildId={null}
          onSelectRun={() => {}}
          onRemove={() => {}}
          {...props}
          {...extra}
        />
      </QueryClientProvider>
    );
    return { client, ...render(board({})), board };
  }

  it("keeps the run rows when a poll fails", async () => {
    const { client } = renderWithClient();
    fireEvent.click(await screen.findByRole("button", { name: /^CI/, expanded: false }));
    await waitFor(() => gridByLabel("CI runs"));
    const row = gridByLabel("CI runs").querySelector<HTMLElement>("[role='row']")!;
    act(() => row.focus());

    listPipelineRuns.mockRejectedValue(new Error("Service unavailable"));
    await act(() => client.refetchQueries({ queryKey: ciKey }));

    await screen.findByTitle("Service unavailable");
    expect(document.activeElement).toBe(row);
  });

  it("holds the target while a form acts on it, even if another pipeline starts running", async () => {
    const onTargetChange = vi.fn();
    const { client, rerender, board } = renderWithClient({ onTargetChange });
    const target = () => onTargetChange.mock.lastCall?.[0]?.sub.definitionName;
    await waitFor(() => expect(onTargetChange.mock.lastCall?.[0]?.latest).toBeTruthy());
    expect(target()).toBe("CI");

    rerender(board({ holdTarget: true }));
    act(() => client.setQueryData(
      pipelineSubscriptionHistoryQueryKey("contoso", "demo-project", 2),
      [run({ buildId: 203, definitionId: 2, status: "inProgress", result: null })],
    ));
    await screen.findByRole("button", { name: /1 running/ });
    expect(target()).toBe("CI");

    // Not even when a status filter hides the row.
    fireEvent.click(screen.getByRole("button", { name: /1 running/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^CI/, expanded: false })).toBeNull());
    expect(target()).toBe("CI");
  });

  it("holds the pipeline shown when the form opened, not a hidden one focused earlier", async () => {
    listPipelineRuns.mockImplementation(async (input: { definitionId: number }) => [
      run({ buildId: 100 + input.definitionId, result: input.definitionId === 1 ? "succeeded" : "failed" }),
    ]);
    const onTargetChange = vi.fn();
    const { rerender, board } = renderWithClient({ onTargetChange });
    const target = () => onTargetChange.mock.lastCall?.[0]?.sub.definitionName;
    const failed = await screen.findByRole("button", { name: /1 failed/ });
    act(() => screen.getByRole("button", { name: /^CI/, expanded: false }).focus());
    expect(target()).toBe("CI");
    fireEvent.click(failed);
    expect(target()).toBe("Nightly");

    rerender(board({ holdTarget: true }));
    expect(target()).toBe("Nightly");
  });
});
