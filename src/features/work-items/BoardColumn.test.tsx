import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { WorkItemSummary } from "@/lib/azdoCommands";
import { BoardColumnView } from "./BoardColumn";

it("paints distant cards synchronously and clamps the window when results shrink", () => {
  const items = Array.from({ length: 300 }, (_, id) =>
    ({ id, title: "Card " + id, extraFields: [], tags: "" } as unknown as WorkItemSummary));
  const noop = vi.fn();
  const column = (count: number) => (
    <BoardColumnView list="list" column={{ state: "New", items: items.slice(0, count) }} columnIndex={0}
      selectedKey={null} draggingKey={null} dropActive={false} registerCard={noop}
      onSelectCard={noop} onDragStartCard={noop} onDragEndCard={noop}
      onDragOverColumn={noop} onDragLeaveColumn={noop} onDropColumn={noop} />
  );
  const view = render(column(300));
  const list = view.getByRole("listbox");
  act(() => {
    list.scrollTop = 25000;
    list.dispatchEvent(new Event("scroll"));
    expect.soft(list.textContent).toContain("Card 255");
  });
  view.rerender(column(30));
  expect(list.textContent).toContain("Card 29");
});

it("marks a card with the color of its work item type", () => {
  const noop = vi.fn();
  const item = { id: 1, title: "Crash", workItemType: "Bug", extraFields: [], tags: "" } as unknown as WorkItemSummary;
  const view = render(
    <BoardColumnView list="list" column={{ state: "New", items: [item] }} columnIndex={0}
      selectedKey={null} draggingKey={null} dropActive={false} registerCard={noop}
      onSelectCard={noop} onDragStartCard={noop} onDragEndCard={noop}
      onDragOverColumn={noop} onDragLeaveColumn={noop} onDropColumn={noop} />,
  );
  const mark = view.getByText("Bug").previousElementSibling as HTMLElement;
  expect(mark.style.backgroundColor).toMatch(/^rgb/);
});
