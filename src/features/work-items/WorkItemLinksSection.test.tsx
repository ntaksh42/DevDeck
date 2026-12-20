import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import type { WorkItemPreview } from "@/lib/azdoCommands";
import { WorkItemLinksSection } from "./WorkItemLinksSection";

const addWorkItemLink = vi.hoisted(() => vi.fn());

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  addWorkItemLink,
}));

afterEach(() => {
  cleanup();
  addWorkItemLink.mockReset();
});

function renderLinks() {
  const client = new QueryClient();
  const panel = (id: number) => (
    <QueryClientProvider client={client}>
      <WorkItemLinksSection
        preview={{ organizationId: "contoso", projectId: "p1", id, relations: [] } as unknown as WorkItemPreview}
      />
    </QueryClientProvider>
  );
  return { ...render(panel(7)), panel };
}

it("starts with a fresh link draft for a different work item", () => {
  const { panel, rerender } = renderLinks();
  fireEvent.change(screen.getByRole("combobox", { name: "Link type" }), { target: { value: "Child" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Link target work item id" }), { target: { value: "22" } });

  rerender(panel(8));

  expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Link target work item id" }).value).toBe("");
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "Link type" }).value).toBe("Related");
});

it("keeps edits typed during an add and waits for the pending link before submitting again", async () => {
  let finishAdd!: () => void;
  addWorkItemLink.mockReturnValue(new Promise<void>((resolve) => {
    finishAdd = resolve;
  }));
  renderLinks();
  const target = screen.getByRole<HTMLInputElement>("textbox", { name: "Link target work item id" });
  const add = screen.getByRole<HTMLButtonElement>("button", { name: "Add" });
  fireEvent.change(target, { target: { value: "22" } });
  fireEvent.keyDown(target, { key: "Enter" });
  await waitFor(() => expect(add.disabled).toBe(true));
  expect(addWorkItemLink.mock.calls[0]?.[0]).toMatchObject({ workItemId: 7, targetId: 22 });

  fireEvent.change(target, { target: { value: "23" } });
  await act(async () => fireEvent.keyDown(target, { key: "Enter" }));
  await act(async () => finishAdd());

  expect(addWorkItemLink).toHaveBeenCalledTimes(1);
  expect(target.value).toBe("23");
});
