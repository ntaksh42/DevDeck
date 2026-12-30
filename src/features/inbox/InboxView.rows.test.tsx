import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { resetDemoInbox } from "@/lib/demo/actionInbox";
import * as presentation from "./inboxPresentation";
import { openList, renderView, rowFor } from "./inboxViewTestUtils";

vi.mock("./inboxPresentation", async (original) => {
  const actual = await original<typeof import("./inboxPresentation")>();
  // A selection move asks for a type label from the rows only, so its calls count row renders.
  return { ...actual, inboxTypeLabel: vi.fn(actual.inboxTypeLabel) };
});

beforeEach(() => {
  localStorage.clear();
  resetDemoInbox();
});

it("renders only the two rows a selection move touches", async () => {
  renderView();
  const list = await openList();
  fireEvent.click(rowFor(list, "!42"));
  await screen.findByRole("heading", { name: /!42/ });
  vi.mocked(presentation.inboxTypeLabel).mockClear();

  fireEvent.keyDown(list, { key: "j" });
  await screen.findByRole("heading", { name: /#123/ });
  await waitFor(() => expect(rowFor(list, "#123").getAttribute("aria-selected")).toBe("true"));
  await screen.findByRole("button", { name: "Comment…" });

  expect(vi.mocked(presentation.inboxTypeLabel)).toHaveBeenCalledTimes(2);
});
