import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PipelineDefinitionDetail } from "@/lib/azdoCommands";
import { demoPipelineRuns } from "@/lib/demo/pipelines";
import { PipelinesView, toSourceBranchRef } from "./PipelinesView";
import { loadQueueRecent } from "./pipelineQueueRecent";

// The view reads the active connection (the browser demo "contoso" org), and the
// demo subscriptions seeded by loadPipelineSubscriptions() live under that org.

const { getPipelineDefinition, queuePipelineRun } = vi.hoisted(() => ({
  getPipelineDefinition: vi.fn(),
  queuePipelineRun: vi.fn(),
}));

vi.mock("@/lib/azdoCommands", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/azdoCommands")>();
  getPipelineDefinition.mockImplementation(actual.getPipelineDefinition);
  queuePipelineRun.mockImplementation(actual.queuePipelineRun);
  return {
    ...actual,
    getPipelineDefinition: (...args: unknown[]) => getPipelineDefinition(...args),
    queuePipelineRun: (...args: unknown[]) => queuePipelineRun(...args),
  };
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  getPipelineDefinition.mockClear();
  queuePipelineRun.mockClear();
});

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PipelinesView />
    </QueryClientProvider>,
  );
}

describe("PipelinesView", () => {
  it(
    "shows seeded watched pipelines and reveals run history on expand",
    async () => {
      renderView();
      // The browser demo seeds CI and Nightly as watched pipelines.
      await screen.findByText("Watched pipelines", undefined, { timeout: 8000 });
      const nightlyRow = await screen.findByRole("button", {
        name: /Nightly/,
        expanded: false,
      });
      fireEvent.click(nightlyRow);
      // Expanding loads the pipeline's run history (demo-delayed call).
      await screen.findByText(/20260613\.5/, undefined, { timeout: 8000 });
    },
    15000,
  );

  it(
    "previews a run without a selection and keeps list focus",
    async () => {
      renderView();
      await screen.findByText("Watched pipelines", undefined, { timeout: 8000 });
      // Nothing was clicked, yet the preview shows a run instead of the empty state.
      await screen.findByText("Timeline", undefined, { timeout: 8000 });
      expect(screen.queryByText("Select a run.")).toBeNull();
      expect(document.activeElement).toBe(document.body);
    },
    15000,
  );

  it(
    "keeps the detail panel when unwatching a different pipeline in the same project",
    async () => {
      // CI (definition 1) and Nightly (definition 2) both live in demo-project.
      renderView();
      await screen.findByText("Watched pipelines", undefined, { timeout: 8000 });

      // Open Nightly and select one of its runs into the detail panel.
      const nightlyRow = await screen.findByRole("button", {
        name: /Nightly/,
        expanded: false,
      });
      fireEvent.click(nightlyRow);
      const nightlyGrid = await screen.findByRole(
        "grid",
        { name: /Nightly runs/ },
        { timeout: 8000 },
      );
      const runRows = within(nightlyGrid).getAllByRole("row");
      fireEvent.click(runRows[0]);

      // The detail panel now shows a run, not the empty placeholder.
      await screen.findByText("Timeline", undefined, { timeout: 8000 });
      expect(screen.queryByText("Select a run.")).toBeNull();

      // Unwatch CI (a different pipeline in the same project).
      const removeCi = screen.getByRole("button", {
        name: /Remove CI from watched pipelines/,
      });
      fireEvent.click(removeCi);

      // The detail panel must still show the Nightly run, not be cleared.
      expect(screen.queryByText("Select a run.")).toBeNull();
      expect(screen.getByText("Timeline")).toBeTruthy();
    },
    15000,
  );

  it(
    "falls back to a free-text branch field when the pipeline has no repository info",
    async () => {
      // The browser demo's pipeline definitions report no repository, so the
      // Queue run branch field must fall back to plain text entry instead of
      // the FilterableSelect branch picker.
      renderView();
      await screen.findByText("Watched pipelines", undefined, { timeout: 8000 });

      const pipelineCombo = await screen.findByRole("combobox", { name: "Pipeline" });
      await waitFor(() => expect((pipelineCombo as HTMLInputElement).disabled).toBe(false), {
        timeout: 8000,
      });
      fireEvent.mouseDown(pipelineCombo);
      fireEvent.pointerDown(await screen.findByRole("option", { name: "CI" }));

      const queueRunButton = screen.getByRole("button", { name: "Queue run" });
      await waitFor(() => expect((queueRunButton as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(queueRunButton);

      const branchField = await screen.findByLabelText("Branch");
      // A plain input, not the FilterableSelect combobox.
      expect(branchField.getAttribute("role")).toBeNull();
      expect((branchField as HTMLInputElement).value).toBe("main");
    },
    15000,
  );

  it(
    "shows allowOverride variables as labeled inputs, pre-filled with their default, and hides non-override variables",
    async () => {
      const detail: PipelineDefinitionDetail = {
        definitionId: 1,
        name: "CI",
        triggers: [],
        variables: [
          { name: "BuildConfiguration", value: "Debug", isSecret: false, allowOverride: true },
          { name: "DeploySecret", value: null, isSecret: true, allowOverride: true },
          { name: "DeployApiKey", value: null, isSecret: true, allowOverride: false },
        ],
        repository: null,
      };
      getPipelineDefinition.mockResolvedValueOnce(detail);

      renderView();
      await screen.findByText("Watched pipelines", undefined, { timeout: 8000 });

      const pipelineCombo = await screen.findByRole("combobox", { name: "Pipeline" });
      await waitFor(() => expect((pipelineCombo as HTMLInputElement).disabled).toBe(false), {
        timeout: 8000,
      });
      fireEvent.mouseDown(pipelineCombo);
      fireEvent.pointerDown(await screen.findByRole("option", { name: "CI" }));

      const queueRunButton = screen.getByRole("button", { name: "Queue run" });
      await waitFor(() => expect((queueRunButton as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(queueRunButton);

      const buildConfigField = await screen.findByLabelText("BuildConfiguration");
      expect((buildConfigField as HTMLInputElement).type).toBe("text");
      expect((buildConfigField as HTMLInputElement).value).toBe("Debug");

      // A secret's value never ships to the client, so it starts empty and
      // renders as a password field.
      const secretField = screen.getByLabelText("DeploySecret");
      expect((secretField as HTMLInputElement).type).toBe("password");
      expect((secretField as HTMLInputElement).value).toBe("");

      // Not overridable, so it never gets an item input.
      expect(screen.queryByLabelText("DeployApiKey")).toBeNull();

      // The textarea remains, relabeled for parameters not covered by a variable.
      expect(
        screen.getByText("Additional parameters (one name=value per line, optional)"),
      ).toBeTruthy();
    },
    15000,
  );

  it(
    "rejects duplicate parameters and sends only changed variables after correction",
    async () => {
      const detail: PipelineDefinitionDetail = {
        definitionId: 1,
        name: "CI",
        triggers: [],
        variables: [
          { name: "BuildConfiguration", value: "Debug", isSecret: false, allowOverride: true },
          { name: "DeploySecret", value: null, isSecret: true, allowOverride: true },
        ],
        repository: null,
      };
      getPipelineDefinition.mockResolvedValueOnce(detail);
      queuePipelineRun.mockResolvedValueOnce({
        organizationId: "contoso",
        projectId: "demo-project",
        projectName: "Demo Project",
        buildId: 2000,
        buildNumber: "20260703.1",
        definitionId: 1,
        definitionName: "CI",
        status: "notStarted",
        result: null,
        sourceBranch: "refs/heads/main",
        reason: "manual",
        requestedFor: "Demo User",
        queueTime: "2026-07-03T00:00:00Z",
        startTime: null,
        finishTime: null,
        webUrl: "https://dev.azure.com/demo/demo/_build/results?buildId=2000",
      });

      renderView();
      await screen.findByText("Watched pipelines", undefined, { timeout: 8000 });

      const pipelineCombo = await screen.findByRole("combobox", { name: "Pipeline" });
      await waitFor(() => expect((pipelineCombo as HTMLInputElement).disabled).toBe(false), {
        timeout: 8000,
      });
      fireEvent.mouseDown(pipelineCombo);
      fireEvent.pointerDown(await screen.findByRole("option", { name: "CI" }));

      const queueRunButton = screen.getByRole("button", { name: "Queue run" });
      await waitFor(() => expect((queueRunButton as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(queueRunButton);

      const buildConfigField = await screen.findByLabelText("BuildConfiguration");
      // Change the item input away from its default; DeploySecret stays untouched.
      fireEvent.change(buildConfigField, { target: { value: "Release" } });

      const paramsTextarea = screen.getByLabelText("Parameters");
      for (const value of ["BuildConfiguration=hidden", "extra=hidden\nextra=second"]) {
        fireEvent.change(paramsTextarea, { target: { value } });
        fireEvent.click(screen.getByRole("button", { name: "Queue" }));
        expect(queuePipelineRun).not.toHaveBeenCalled();
        expect(screen.getByText(/both Variables|Duplicate parameter/).textContent).not.toContain("hidden");
      }
      fireEvent.change(paramsTextarea, { target: { value: "extra=value1" } });
      fireEvent.click(screen.getByRole("button", { name: "Queue" }));

      await waitFor(() => expect(queuePipelineRun).toHaveBeenCalled());
      const call = queuePipelineRun.mock.calls[0][0] as { parameters?: Record<string, string> };
      expect(call.parameters).toEqual({ BuildConfiguration: "Release", extra: "value1" });
    },
    15000,
  );

  it(
    "falls back to the plain textarea with its original label when the definition has no overridable variables",
    async () => {
      const detail: PipelineDefinitionDetail = {
        definitionId: 1,
        name: "CI",
        triggers: [],
        variables: [{ name: "DeployApiKey", value: null, isSecret: true, allowOverride: false }],
        repository: null,
      };
      getPipelineDefinition.mockResolvedValueOnce(detail);

      renderView();
      await screen.findByText("Watched pipelines", undefined, { timeout: 8000 });

      const pipelineCombo = await screen.findByRole("combobox", { name: "Pipeline" });
      await waitFor(() => expect((pipelineCombo as HTMLInputElement).disabled).toBe(false), {
        timeout: 8000,
      });
      fireEvent.mouseDown(pipelineCombo);
      fireEvent.pointerDown(await screen.findByRole("option", { name: "CI" }));

      const queueRunButton = screen.getByRole("button", { name: "Queue run" });
      await waitFor(() => expect((queueRunButton as HTMLButtonElement).disabled).toBe(false));
      fireEvent.click(queueRunButton);

      await screen.findByLabelText("Parameters");
      expect(screen.getByText("Parameters (one name=value per line, optional)")).toBeTruthy();
      expect(
        screen.queryByText("Additional parameters (one name=value per line, optional)"),
      ).toBeNull();
      expect(screen.queryByLabelText("DeployApiKey")).toBeNull();
    },
    15000,
  );
});

describe("toSourceBranchRef", () => {
  it("prefixes a short branch name with refs/heads/", () => {
    expect(toSourceBranchRef("main")).toBe("refs/heads/main");
    expect(toSourceBranchRef("feature/login")).toBe("refs/heads/feature/login");
  });

  it("leaves an already-qualified ref untouched", () => {
    expect(toSourceBranchRef("refs/heads/main")).toBe("refs/heads/main");
    expect(toSourceBranchRef("refs/tags/v1")).toBe("refs/tags/v1");
  });
});

describe("PipelinesView queue popover keyboard flow", () => {
  const gitBackedCi: PipelineDefinitionDetail = {
    definitionId: 1,
    name: "CI",
    triggers: [],
    variables: [],
    repository: { type: "TfsGit", id: "repo-1", name: "Repo 1" },
  };

  function deferGitDefinition() {
    let complete!: (value: PipelineDefinitionDetail) => void;
    getPipelineDefinition.mockReturnValueOnce(
      new Promise<PipelineDefinitionDetail>((resolve) => { complete = resolve; }),
    );
    return () => complete(gitBackedCi);
  }

  async function openQueuePopover() {
    renderView();
    await screen.findByText("Watched pipelines", undefined, { timeout: 8000 });
    const pipelineCombo = await screen.findByRole("combobox", { name: "Pipeline" });
    await waitFor(() => expect((pipelineCombo as HTMLInputElement).disabled).toBe(false), {
      timeout: 8000,
    });
    fireEvent.mouseDown(pipelineCombo);
    fireEvent.pointerDown(await screen.findByRole("option", { name: "CI" }));
    const queueRunButton = screen.getByRole("button", { name: "Queue run" });
    await waitFor(() => expect((queueRunButton as HTMLButtonElement).disabled).toBe(false));
    // A real click focuses the button; picking the pipeline focused its board row.
    queueRunButton.focus();
    fireEvent.click(queueRunButton);
    const dialog = await screen.findByRole("dialog", { name: /Queue CI/ });
    return { dialog, queueRunButton };
  }

  it(
    "opens on the Branch field and returns focus to Queue run when Escape closes it",
    async () => {
      const { dialog, queueRunButton } = await openQueuePopover();
      await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByLabelText("Branch")));

      fireEvent.keyDown(dialog, { key: "Escape" });

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(queueRunButton));
      expect(queuePipelineRun).not.toHaveBeenCalled();
    },
    15000,
  );

  it(
    "keeps keyboard focus on Branch when its suggestions finish loading",
    async () => {
      const complete = deferGitDefinition();
      const { dialog } = await openQueuePopover();
      const input = within(dialog).getByRole("textbox", { name: "Branch" });
      expect(document.activeElement).toBe(input);

      await act(async () => complete());

      const picker = await within(dialog).findByRole("combobox", { name: "Branch" });
      expect(document.activeElement).toBe(picker);
      fireEvent.keyDown(picker, { key: "ArrowDown" });
      expect(within(dialog).getByRole("listbox", { name: "Branch" })).toBeTruthy();
    },
    15000,
  );

  it(
    "keeps a typed branch when the repository default arrives later",
    async () => {
      const complete = deferGitDefinition();
      const { dialog } = await openQueuePopover();
      fireEvent.change(within(dialog).getByRole("textbox", { name: "Branch" }), {
        target: { value: "release/9" },
      });
      await act(async () => complete());

      const picker = await within(dialog).findByRole<HTMLInputElement>("combobox", { name: "Branch" });
      expect(picker.value).toBe("release/9");
    },
    15000,
  );

  it(
    "queues the typed branch when Ctrl+Enter is pressed with suggestions open",
    async () => {
      getPipelineDefinition.mockResolvedValueOnce(gitBackedCi);
      const { dialog } = await openQueuePopover();
      const picker = await within(dialog).findByRole("combobox", { name: "Branch" });
      fireEvent.change(picker, { target: { value: "release/9" } });
      fireEvent.keyDown(picker, { key: "Enter", ctrlKey: true });
      await waitFor(() => expect(queuePipelineRun).toHaveBeenCalled(), { timeout: 3000 });
      expect(queuePipelineRun.mock.calls[0][0]).toMatchObject({ sourceBranch: "refs/heads/release/9" });
    },
    15000,
  );

  it(
    "queues with Ctrl+Enter and remembers the branch for the next time",
    async () => {
      queuePipelineRun.mockResolvedValueOnce({
        organizationId: "contoso",
        projectId: "demo-project",
        projectName: "Demo Project",
        buildId: 2001,
        buildNumber: "2001",
        definitionId: 1,
        definitionName: "CI",
        status: "notStarted",
        result: null,
        sourceBranch: "refs/heads/release/9",
        reason: "manual",
        requestedFor: "Demo User",
        queueTime: null,
        startTime: null,
        finishTime: null,
        webUrl: "https://dev.azure.com/demo/demo/_build/results?buildId=2001",
      });
      const { dialog, queueRunButton } = await openQueuePopover();

      fireEvent.change(within(dialog).getByLabelText("Branch"), { target: { value: "release/9" } });
      fireEvent.keyDown(dialog, { key: "Enter", ctrlKey: true });

      await waitFor(() => expect(queuePipelineRun).toHaveBeenCalled());
      expect(queuePipelineRun.mock.calls[0][0]).toMatchObject({ sourceBranch: "refs/heads/release/9" });
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

      fireEvent.click(queueRunButton);
      const reopened = await screen.findByRole("dialog", { name: /Queue CI/ });
      await waitFor(() =>
        expect((within(reopened).getByLabelText("Branch") as HTMLInputElement).value).toBe("release/9"),
      );
    },
    15000,
  );

  it(
    "starts with a clean queue form when switching to another pipeline",
    async () => {
      const { dialog, queueRunButton } = await openQueuePopover();
      fireEvent.change(within(dialog).getByLabelText("Branch"), { target: { value: "release/9" } });
      fireEvent.change(within(dialog).getByLabelText("Parameters"), {
        target: { value: "environment=staging" },
      });
      fireEvent.keyDown(dialog, { key: "Escape" });

      const pipelineCombo = screen.getByRole("combobox", { name: "Pipeline" });
      fireEvent.mouseDown(pipelineCombo);
      fireEvent.pointerDown(await screen.findByRole("option", { name: "Nightly" }));
      fireEvent.click(queueRunButton);

      const nightly = await screen.findByRole("dialog", { name: "Queue Nightly" });
      expect((within(nightly).getByLabelText("Branch") as HTMLInputElement).value).toBe("main");
      expect((within(nightly).getByLabelText("Parameters") as HTMLTextAreaElement).value).toBe("");
    },
    15000,
  );

  it(
    "records a delayed run under the submitted pipeline and keeps the new form open",
    async () => {
      const run = demoPipelineRuns()[0];
      let complete!: (value: typeof run) => void;
      queuePipelineRun.mockReturnValueOnce(
        new Promise<typeof run>((resolve) => { complete = resolve; }),
      );

      const { dialog, queueRunButton } = await openQueuePopover();
      fireEvent.change(within(dialog).getByLabelText("Branch"), { target: { value: "release/9" } });
      fireEvent.keyDown(dialog, { key: "Enter", ctrlKey: true });
      await waitFor(() => expect(queuePipelineRun).toHaveBeenCalled());
      fireEvent.keyDown(dialog, { key: "Escape" });

      const pipelineCombo = screen.getByRole("combobox", { name: "Pipeline" });
      fireEvent.mouseDown(pipelineCombo);
      fireEvent.pointerDown(await screen.findByRole("option", { name: "Nightly" }));
      fireEvent.click(queueRunButton);
      const nightly = await screen.findByRole("dialog", { name: "Queue Nightly" });

      await act(async () => complete({ ...run, buildId: 2042 }));

      expect(loadQueueRecent("contoso", "demo-project", 1)?.branch).toBe("release/9");
      expect(loadQueueRecent("contoso", "demo-project", 2)).toBeNull();
      expect(screen.getByRole("dialog", { name: "Queue Nightly" })).toBe(nightly);
      expect(screen.getByText("Queued CI #2042.")).toBeTruthy();
    },
    15000,
  );
});
