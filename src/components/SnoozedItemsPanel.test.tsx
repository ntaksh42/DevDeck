import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { clearToasts, getSnapshot } from "@/lib/toast";
import { SnoozedItemsPanel } from "./SnoozedItemsPanel";

const listSnoozedItems = vi.hoisted(() => vi.fn());
const unsnoozeItem = vi.hoisted(() => vi.fn());
vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  listSnoozedItems,
  unsnoozeItem,
}));

let keys: string[];
beforeEach(() => {
  keys = ["first", "second"];
  listSnoozedItems.mockImplementation(async () =>
    keys.map((itemKey) => ({
      itemKey, title: itemKey, subtitle: null, webUrl: null, snoozeUntil: "2099-01-01T00:00:00Z",
    })),
  );
  unsnoozeItem.mockImplementation(async ({ itemKey }: { itemKey: string }) => {
    keys = keys.filter((key) => key !== itemKey);
  });
});
afterEach(() => {
  cleanup();
  clearToasts();
});

function renderPanel() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <div data-primary-grid="true" tabIndex={0} aria-label="grid" />
      <SnoozedItemsPanel organizationId="org" itemType="pull_request" onUnsnoozed={() => {}} />
    </QueryClientProvider>,
  );
}

function press(button: HTMLElement) {
  button.focus();
  fireEvent.click(button);
}

it("moves focus to the next item, then the grid, as items are unsnoozed", async () => {
  renderPanel();
  await screen.findByText("first");
  press(screen.getAllByRole("button", { name: "Unsnooze" })[0]);
  await waitFor(() => expect(screen.queryByText("first")).toBeNull());
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Unsnooze" })),
  );

  press(screen.getByRole("button", { name: "Unsnooze" }));
  await screen.findByText("No snoozed items.");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("grid")));
});

it("reports a failed unsnooze", async () => {
  unsnoozeItem.mockRejectedValue(new Error("database is locked"));
  renderPanel();
  await screen.findByText("first");
  press(screen.getAllByRole("button", { name: "Unsnooze" })[0]);
  await waitFor(() => expect(getSnapshot()[0]?.message).toContain("database is locked"));
});
