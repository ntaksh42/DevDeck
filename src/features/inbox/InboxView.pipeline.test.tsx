import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { resetAgentPanelState } from "@/components/agent/agentPanelStore";
import { NAVIGATE_PIPELINE_RUN_EVENT } from "@/lib/crossLinks";
import { resetDemoInbox } from "@/lib/demo/actionInbox";
import { failureLines } from "./InboxPipelinePanel";
import { openList, renderView, rowFor } from "./inboxViewTestUtils";

vi.mock("@/lib/openExternal", () => ({ openExternalUrl: vi.fn() }));

beforeEach(() => resetDemoInbox());
afterEach(() => { cleanup(); resetAgentPanelState(); });

describe("Inbox failed pipelines", () => {
  it("shows the failed step with its errors and opens the run", async () => {
    const opened = vi.fn();
    window.addEventListener(NAVIGATE_PIPELINE_RUN_EVENT, opened);
    renderView();
    const list = await openList();
    const row = rowFor(list, "20260613.4");
    expect(row.textContent).toContain("Pipeline");
    expect(row.textContent).toContain("Failed CI feature/login · #20260613.4");
    fireEvent.click(row);
    const preview = within(screen.getByRole("region", { name: "Selected item" }));
    expect(await preview.findByText("Build › Publish › Push to registry")).toBeTruthy();
    expect(await preview.findByText(/unauthorized: authentication required/)).toBeTruthy();
    fireEvent.keyDown(list, { key: "Enter", shiftKey: true });
    expect((opened.mock.calls[0][0] as CustomEvent).detail).toMatchObject({ projectId: "demo-project", buildId: 1002 });
    window.removeEventListener(NAVIGATE_PIPELINE_RUN_EVENT, opened);
  });
});

describe("failureLines", () => {
  it("keeps the marked errors without their timestamps, or the end of a log without any", () => {
    expect(failureLines(["2026-06-13T10:02:14.40Z ##[error]denied", "2026-06-13T10:02:14.50Z Finishing"]))
      .toEqual({ lines: ["denied"], errors: true });
    const plain = Array.from({ length: 25 }, (_, index) => `line ${index}`);
    const shown = failureLines(plain);
    expect(shown.errors).toBe(false);
    expect(shown.lines).toHaveLength(20);
    expect(shown.lines[19]).toBe("line 24");
  });
});
