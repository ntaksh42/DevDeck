import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it } from "vitest";
import type { WorkItemPreview } from "@/lib/azdoCommands";
import { WorkItemLinksSection } from "./WorkItemLinksSection";

afterEach(cleanup);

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
