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
  return screen.findByRole("button", { name, expanded: false }, { timeout: 8000 });
}

async function pickPipeline(name: string) {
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
    "shows a picked unwatched pipeline as a temporary row and watches it with W",
    async () => {
      renderView();
      await header(/Nightly/);
      fireEvent.click(screen.getByRole("button", { name: /Remove Nightly from watched pipelines/ }));
      await waitFor(() => expect(screen.queryByRole("button", { name: /Nightly/, expanded: false })).toBeNull());

      await pickPipeline("Nightly");
      const temp = await header(/Nightly/);
      expect(temp.closest("[data-temp-row]")).not.toBeNull();
      await waitFor(() => expect(document.activeElement).toBe(temp));
      expect(screen.getByRole("button", { name: "Watch" }).getAttribute("aria-description")).toBe("Nightly");

      fireEvent.keyDown(temp, { key: "w" });

      await waitFor(() => expect(screen.getByRole("button", { name: "Watching" })).toBeTruthy());
      const watched = await header(/Nightly/);
      expect(watched.closest("[data-temp-row]")).toBeNull();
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
      const shown = () => screen.getAllByRole("button", { expanded: false }).filter((el) => el.dataset.boardHeader);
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
});
