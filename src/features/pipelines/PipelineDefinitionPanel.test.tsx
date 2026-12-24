import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PipelineDefinitionDetail } from "@/lib/azdoCommands";
import { PipelineDefinitionPanel } from "./PipelineDefinitionPanel";

const getPipelineDefinition = vi.fn();
const updatePipelineDefinition = vi.fn();

vi.mock("@/lib/azdoCommands", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/azdoCommands")>();
  return {
    ...actual,
    getPipelineDefinition: (...args: unknown[]) => getPipelineDefinition(...args),
    updatePipelineDefinition: (...args: unknown[]) => updatePipelineDefinition(...args),
  };
});

afterEach(() => {
  cleanup();
  getPipelineDefinition.mockReset();
  updatePipelineDefinition.mockReset();
});

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PipelineDefinitionPanel
        organizationId="contoso"
        projectId="demo-project"
        definitionId={1}
        definitionName="CI"
      />
    </QueryClientProvider>,
  );
}

describe("PipelineDefinitionPanel", () => {
  it("renders triggers and masks secret variable values", async () => {
    const detail: PipelineDefinitionDetail = {
      definitionId: 1,
      name: "CI",
      triggers: [
        { triggerType: "continuousIntegration", branchFilters: ["+refs/heads/main"], pathFilters: [] },
      ],
      variables: [
        { name: "BuildConfiguration", value: "Debug", isSecret: false, allowOverride: true },
        { name: "DeployApiKey", value: null, isSecret: true, allowOverride: false },
      ],
      repository: null,
    };
    getPipelineDefinition.mockResolvedValue(detail);

    renderPanel();

    await waitFor(() => {
      expect(screen.getByText("Continuous integration")).toBeTruthy();
    });
    expect(screen.getByText("+refs/heads/main")).toBeTruthy();
    expect(screen.getByText("Debug")).toBeTruthy();
    // The secret's value is masked and never rendered verbatim.
    expect(screen.getByText("••••••")).toBeTruthy();
    expect(screen.getByText("Secret")).toBeTruthy();
  });

  it("shows empty states when no triggers or variables exist", async () => {
    getPipelineDefinition.mockResolvedValue({
      definitionId: 1,
      name: "CI",
      triggers: [],
      variables: [],
      repository: null,
    } satisfies PipelineDefinitionDetail);

    renderPanel();

    await waitFor(() => {
      expect(screen.getByText("No triggers configured.")).toBeTruthy();
    });
    expect(screen.getByText("No variables defined.")).toBeTruthy();
  });

  describe("editing", () => {
    const detail: PipelineDefinitionDetail = {
      definitionId: 1,
      name: "CI",
      triggers: [
        { triggerType: "continuousIntegration", branchFilters: ["+refs/heads/main"], pathFilters: [] },
      ],
      variables: [
        { name: "BuildConfiguration", value: "Debug", isSecret: false, allowOverride: true },
        { name: "DeployApiKey", value: null, isSecret: true, allowOverride: false },
      ],
      repository: null,
    };

    async function openEditForm() {
      getPipelineDefinition.mockResolvedValue(detail);
      renderPanel();
      await waitFor(() => {
        expect(screen.getByText("Continuous integration")).toBeTruthy();
      });
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
      });
    }

    it("saves an edited variable without touching the untouched CI trigger", async () => {
      updatePipelineDefinition.mockResolvedValue(detail);
      await openEditForm();

      fireEvent.change(screen.getByLabelText("Variable 1 value"), {
        target: { value: "Release" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() => expect(updatePipelineDefinition).toHaveBeenCalled());
      expect(updatePipelineDefinition).toHaveBeenCalledWith({
        organizationId: "contoso",
        projectId: "demo-project",
        definitionId: 1,
        variables: [{ name: "BuildConfiguration", value: "Release", allowOverride: true }],
        ciTrigger: null,
      });
      // Returns to view mode showing the Edit button again.
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Edit" })).toBeTruthy();
      });
    });

    it("does not render an editable field for the secret variable", async () => {
      await openEditForm();

      const secretRow = screen.getByText("DeployApiKey").closest("div");
      expect(secretRow).not.toBeNull();
      expect(within(secretRow as HTMLElement).queryAllByRole("textbox")).toHaveLength(0);
      expect(screen.getByText("(secret)")).toBeTruthy();
      // Only the non-secret variable gets an editable name/value pair.
      expect(screen.getAllByLabelText(/Variable \d+ name/)).toHaveLength(1);
    });

    it("keeps the form open and shows an error when saving fails", async () => {
      updatePipelineDefinition.mockRejectedValue(new Error("Update rejected"));
      await openEditForm();

      fireEvent.click(screen.getByRole("button", { name: "Save" }));

      const alert = await screen.findByRole("alert");
      expect(alert.textContent).toBe("Update rejected");
      // Still in edit mode: Save/Cancel remain, Edit is not shown.
      expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
    });

    it("saves against the revision the form opened with and edits the current one after a refusal", async () => {
      updatePipelineDefinition.mockRejectedValueOnce(new Error("changed after you opened it"));
      getPipelineDefinition.mockResolvedValueOnce({ ...detail, revision: 7 });
      const newer = { ...detail, revision: 8, variables: [{ ...detail.variables[0], value: "Changed" }] };
      getPipelineDefinition.mockResolvedValue(newer);
      renderPanel();
      fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
      const save = screen.getByRole("button", { name: "Save" });

      fireEvent.click(save);
      await screen.findByText("changed after you opened it");
      await waitFor(() => expect(getPipelineDefinition).toHaveBeenCalledTimes(2));
      // The draft is still based on the old revision, so a second try is refused too.
      updatePipelineDefinition.mockRejectedValueOnce(new Error("still changed"));
      fireEvent.click(save);
      await screen.findByText("still changed");
      expect(updatePipelineDefinition.mock.calls.map(([input]) => input.baseRevision)).toEqual([7, 7]);

      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
      expect((screen.getByLabelText("Variable 1 value") as HTMLInputElement).value).toBe("Changed");
      updatePipelineDefinition.mockResolvedValueOnce(newer);
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(updatePipelineDefinition.mock.lastCall?.[0].baseRevision).toBe(8));
    });

    it("ignores Escape while a save is in flight so its failure stays visible", async () => {
      let failSave!: (error: Error) => void;
      updatePipelineDefinition.mockReturnValueOnce(new Promise((_, reject) => { failSave = reject; }));
      await openEditForm();
      const value = screen.getByLabelText("Variable 1 value");
      fireEvent.change(value, { target: { value: "Release" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(updatePipelineDefinition).toHaveBeenCalled());

      fireEvent.keyDown(value, { key: "Escape" });
      await act(async () => failSave(new Error("Update rejected")));

      expect((await screen.findByRole("alert")).textContent).toBe("Update rejected");
      expect((screen.getByLabelText("Variable 1 value") as HTMLInputElement).value).toBe("Release");
    });

    it("moves focus to the next variable, then to Add variable, when rows are removed", async () => {
      await openEditForm();
      fireEvent.click(screen.getByRole("button", { name: "Add variable" }));
      fireEvent.click(screen.getByRole("button", { name: "Remove variable BuildConfiguration" }));
      expect(document.activeElement).toBe(screen.getByLabelText("Variable 1 name"));
      fireEvent.click(screen.getByRole("button", { name: "Remove variable 1" }));
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add variable" }));
    });

    it("closes the editor on selection change and applies an in-flight save to its original pipeline", async () => {
      const client = new QueryClient();
      let finishSave!: (detail: PipelineDefinitionDetail) => void;
      updatePipelineDefinition.mockReturnValueOnce(
        new Promise<PipelineDefinitionDetail>((resolve) => { finishSave = resolve; }),
      );
      const next: PipelineDefinitionDetail = {
        ...detail, definitionId: 2, name: "Nightly", variables: [],
      };
      for (const definition of [detail, next]) {
        client.setQueryData(["pipelineDefinition", "contoso", "demo-project", definition.definitionId], definition);
      }
      const panel = (definition: PipelineDefinitionDetail) => (
        <QueryClientProvider client={client}>
          <PipelineDefinitionPanel
            organizationId="contoso"
            projectId="demo-project"
            definitionId={definition.definitionId}
            definitionName={definition.name}
          />
        </QueryClientProvider>
      );
      const { rerender } = render(panel(detail));
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText("Variable 1 value"), { target: { value: "CI draft" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(updatePipelineDefinition).toHaveBeenCalledWith(
        expect.objectContaining({ definitionId: 1 }),
      ));

      rerender(panel(next));

      expect(screen.getByRole("heading", { name: "Nightly" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
      expect(screen.getByText("No variables defined.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      const saved = {
        ...detail,
        variables: detail.variables.map((variable) =>
          variable.isSecret ? variable : { ...variable, value: "CI draft" },
        ),
      };
      await act(async () => finishSave(saved));
      expect(client.getQueryData(["pipelineDefinition", "contoso", "demo-project", 1])).toEqual(saved);
      expect(client.getQueryData(["pipelineDefinition", "contoso", "demo-project", 2])).toEqual(next);
      expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    });
  });
});
