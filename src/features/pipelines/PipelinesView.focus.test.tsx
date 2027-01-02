import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PipelinesView } from "./PipelinesView";

// The browser demo seeds CI and Nightly (demo-project) as watched pipelines.

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PipelinesView />
    </QueryClientProvider>,
  );
}

async function header(name: RegExp) {
  return screen.findByRole("button", { name, expanded: true }, { timeout: 8000 });
}

async function pickPipeline(name: RegExp) {
  fireEvent.click(await screen.findByRole("button", { name: "Add pipeline" }));
  const combo = await screen.findByRole("combobox", { name: "Pipeline" });
  await waitFor(() => expect((combo as HTMLInputElement).disabled).toBe(false), { timeout: 8000 });
  fireEvent.mouseDown(combo);
  fireEvent.pointerDown(await screen.findByRole("option", { name }));
}

describe("PipelinesView focused pipeline", () => {
  it(
    "queues the focused pipeline with Q and returns focus to its row",
    async () => {
      renderView();
      const nightly = await header(/Nightly/);
      act(() => nightly.focus());
      fireEvent.keyDown(nightly, { key: "q" });

      const dialog = await screen.findByRole("dialog", { name: /Queue Nightly/ });
      await waitFor(() => expect(document.activeElement).toBe(within(dialog).getByLabelText("Branch")));
      fireEvent.keyDown(dialog, { key: "Escape" });

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(nightly));
    },
    15000,
  );

  it(
    "watches a pipeline picked in Add pipeline, focuses its row, and unwatches it with W",
    async () => {
      renderView();
      await header(/Nightly/);
      fireEvent.click(screen.getByRole("button", { name: /Remove Nightly from watched pipelines/ }));
      await waitFor(() => expect(screen.queryByRole("button", { name: /Nightly/, expanded: true })).toBeNull());

      await pickPipeline(/^Nightly$/);
      const added = await header(/Nightly/);
      await waitFor(() => expect(document.activeElement).toBe(added));
      expect(screen.queryByRole("dialog", { name: "Add pipeline" })).toBeNull();

      fireEvent.keyDown(added, { key: "w" });

      await waitFor(() => expect(screen.queryByRole("button", { name: /Nightly/, expanded: true })).toBeNull());
    },
    15000,
  );

  it(
    "closes Add pipeline with Escape and returns focus to its button",
    async () => {
      renderView();
      await header(/Nightly/);
      const add = screen.getByRole("button", { name: "Add pipeline" });
      fireEvent.click(add);
      const dialog = screen.getByRole("dialog", { name: "Add pipeline" });
      const combo = within(dialog).getByRole("combobox", { name: "Pipeline" });
      await waitFor(() => expect(document.activeElement).toBe(combo), { timeout: 8000 });

      fireEvent.keyDown(combo, { key: "Escape" });

      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(document.activeElement).toBe(add);
    },
    15000,
  );

  it(
    "picks the pipeline typed in full, watched or not, and closes Add pipeline when focus leaves",
    async () => {
      renderView();
      await header(/Nightly/);
      const add = screen.getByRole("button", { name: "Add pipeline" });
      fireEvent.click(add);
      const combo = screen.getByRole<HTMLInputElement>("combobox", { name: "Pipeline" });
      await waitFor(() => expect(document.activeElement).toBe(combo), { timeout: 8000 });
      fireEvent.change(combo, { target: { value: "ci" } });
      const active = () => document.getElementById(combo.getAttribute("aria-activedescendant") ?? "")?.textContent;
      await waitFor(() => expect(active()).toBe("CIwatched"));

      act(() => screen.getByRole("combobox", { name: "Sort pipelines" }).focus());

      expect(screen.queryByRole("dialog")).toBeNull();
    },
    15000,
  );

  it(
    "reorders with Alt+Down in any sort and switches the sort to Manual",
    async () => {
      renderView();
      const sort = (await screen.findByRole("combobox", { name: "Sort pipelines" })) as HTMLSelectElement;
      expect(sort.value).toBe("status");
      await header(/^CI/);
      await header(/Nightly/);
      const shown = () => screen.getAllByRole("button", { expanded: true }).filter((el) => el.dataset.boardHeader);
      // Status sort moves the failed Nightly to the top once the runs load. Wait
      // for that, or the focused row can change position under the key press.
      await waitFor(() => expect(shown()[0].textContent).toMatch(/^Nightly/), { timeout: 8000 });
      const before = shown();
      const first = before[0];
      act(() => first.focus());
      fireEvent.keyDown(first, { key: "ArrowDown", altKey: true });

      await waitFor(() => expect(sort.value).toBe("manual"));
      const after = shown();
      expect(after[1]).toBe(first);
      expect(after[0]).toBe(before[1]);
    },
    15000,
  );

  it(
    "switches the preview to the focused pipeline's definition with D",
    async () => {
      renderView();
      const nightly = await header(/Nightly/);
      act(() => nightly.focus());
      fireEvent.keyDown(nightly, { key: "d" });

      await waitFor(() =>
        expect(screen.getByRole("tab", { name: "Definition" }).getAttribute("aria-selected")).toBe("true"),
      );
      await screen.findByText("Triggers", undefined, { timeout: 8000 });

      fireEvent.keyDown(nightly, { key: "d" });
      await waitFor(() =>
        expect(screen.getByRole("tab", { name: "Run" }).getAttribute("aria-selected")).toBe("true"),
      );
    },
    15000,
  );

  it(
    "opens Queue run for the previewed run's pipeline and branch from the Re-run confirmation",
    async () => {
      renderView();
      await header(/^CI/);
      const failed = await screen.findByRole("row", { name: /feature\/login/ });
      // The board stays on Nightly: the form must follow the run, not the focused row.
      act(() => screen.getByRole("button", { name: /Nightly/, expanded: true }).focus());
      fireEvent.click(failed);
      const options = await screen.findByRole("button", { name: "View options" }, { timeout: 8000 });
      await screen.findByText(/feature\/login/, { selector: "p span" }, { timeout: 8000 });
      fireEvent.keyDown(document.querySelector("[data-primary-preview]") as HTMLElement, { key: "r" });
      const bar = await screen.findByRole("alertdialog", { name: /uses the default variables/ });
      fireEvent.click(within(bar).getByRole("button", { name: "Set variables…" }));

      const dialog = await screen.findByRole("dialog", { name: "Queue CI" });
      await waitFor(() =>
        expect((within(dialog).getByLabelText("Branch") as HTMLInputElement).value).toBe("feature/login"),
      );
      fireEvent.keyDown(dialog, { key: "Escape" });
      await waitFor(() => expect(document.activeElement).toBe(options));

      // The next Queue run does not start from that run's branch.
      const ciRow = document.querySelector<HTMLElement>("[data-board-header$=' 1']") as HTMLElement;
      act(() => ciRow.focus());
      fireEvent.keyDown(ciRow, { key: "q" });
      const next = await screen.findByRole("dialog", { name: "Queue CI" });
      expect((within(next).getByLabelText("Branch") as HTMLInputElement).value).toBe("main");

      // Asked again while the form is open for the same pipeline, it starts over from the run.
      fireEvent.click(screen.getByRole("row", { name: /feature\/login/ }));
      await screen.findByText(/feature\/login/, { selector: "p span" });
      fireEvent.keyDown(document.querySelector("[data-primary-preview]") as HTMLElement, { key: "r" });
      fireEvent.click(await screen.findByRole("button", { name: "Set variables…" }));
      const branch = () => within(screen.getByRole("dialog", { name: "Queue CI" })).getByLabelText("Branch") as HTMLInputElement;
      await waitFor(() => expect(branch().value).toBe("feature/login"));
      expect(document.activeElement).toBe(branch());
    },
    15000,
  );
});
