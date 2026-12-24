import { describe, expect, it, vi } from "vitest";
import type { WorkItemSummary } from "@/lib/azdoCommands";
import { createWiKeyHandler, type WiKeyHandlerDeps } from "./wiGridKeyHandler";

function makeItem(overrides: Partial<WorkItemSummary> = {}): WorkItemSummary {
  return {
    organizationId: "contoso",
    projectId: "project-1",
    projectName: "Platform",
    id: 456,
    title: "Fix login",
    workItemType: "Bug",
    state: "Active",
    assignedTo: null,
    changedDate: null,
    webUrl: "https://dev.azure.com/contoso/Platform/_workitems/edit/456",
    tags: null,
    extraFields: [],
    depth: null,
    hasActivePullRequest: false,
    hasDraftPullRequest: false,
    ...overrides,
  };
}

function makeDeps(overrides: Partial<WiKeyHandlerDeps> = {}): WiKeyHandlerDeps {
  return {
    selectedIndex: 0,
    displayed: [makeItem()],
    checkedIds: new Set(),
    checkedItems: [],
    visibleColumns: ["id", "title", "state"],
    extraColumns: [],
    openFilterCol: null,
    triageScope: undefined,
    snoozeEnabled: false,
    snoozeTargetRef: { current: [] },
    rowRefs: { current: [] },
    moveSelection: vi.fn(),
    setOpenFilterCol: vi.fn(),
    setFilterAnchorRect: vi.fn(),
    setBulkAssignOpen: vi.fn(),
    setBulkStateOpen: vi.fn(),
    setBulkPriorityOpen: vi.fn(),
    setColumnMenuRect: vi.fn(),
    setCopyToast: vi.fn(),
    setFocusCommentRequest: vi.fn(),
    setResultCommentRequest: vi.fn(),
    setTriageVersion: vi.fn(),
    setSnoozeAnchorRect: vi.fn(),
    setOpenAssigneeRequest: vi.fn(),
    setOpenStateRequest: vi.fn(),
    setOpenPriorityRequest: vi.fn(),
    setOpenFieldRequest: vi.fn(),
    handleCheckboxChange: vi.fn(),
    clearCheckedIds: vi.fn(),
    selectRangeTo: vi.fn(),
    ...overrides,
  };
}

function fireKey(key: string, deps: WiKeyHandlerDeps) {
  const handler = createWiKeyHandler(deps);
  const preventDefault = vi.fn();
  handler({
    key,
    target: document.body,
    defaultPrevented: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    preventDefault,
  } as unknown as React.KeyboardEvent);
}

describe("createWiKeyHandler — copy as Markdown link", () => {
  it("copies the selected work item as a Markdown link on 'l'", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const setCopyToast = vi.fn();

    fireKey("l", makeDeps({ setCopyToast }));

    expect(writeText).toHaveBeenCalledWith(
      "[#456 Fix login](https://dev.azure.com/contoso/Platform/_workitems/edit/456)",
    );
    await Promise.resolve();
    expect(setCopyToast).toHaveBeenCalledWith("Markdown link copied");
  });

  it("does nothing when the selected item has no webUrl", () => {
    const writeText = vi.fn();
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    fireKey("L", makeDeps({ displayed: [makeItem({ webUrl: null })] }));

    expect(writeText).not.toHaveBeenCalled();
  });
});

describe("createWiKeyHandler — Ctrl+C copies the selection", () => {
  function fireCtrlC(deps: WiKeyHandlerDeps, shiftKey = false) {
    const handler = createWiKeyHandler(deps);
    handler({
      key: shiftKey ? "C" : "c",
      target: document.body,
      defaultPrevented: false,
      ctrlKey: true,
      shiftKey,
      metaKey: false,
      altKey: false,
      preventDefault: vi.fn(),
    } as unknown as React.KeyboardEvent);
  }

  it("copies every checked work item as a table", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const setCopyToast = vi.fn();
    const checkedItems = [
      makeItem({ id: 456, title: "Fix login", state: "Active" }),
      makeItem({ id: 789, title: "Add logout", state: "New" }),
    ];

    fireCtrlC(makeDeps({ checkedItems, setCopyToast }));

    // jsdom has no ClipboardItem, so the TSV fallback is what gets written.
    expect(writeText).toHaveBeenCalledWith(
      "#\tTitle\tState\n#456\tFix login\tActive\n#789\tAdd logout\tNew",
    );
    await vi.waitFor(() => expect(setCopyToast).toHaveBeenCalledWith("2 rows copied"));
  });

  it("Ctrl+Shift+C copies one Markdown link per checked work item", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const setCopyToast = vi.fn();
    const checkedItems = [
      makeItem({ id: 456, title: "Fix login", webUrl: "https://dev.azure.com/o/p/_workitems/edit/456" }),
      makeItem({ id: 789, title: "Add logout", webUrl: "https://dev.azure.com/o/p/_workitems/edit/789" }),
    ];

    fireCtrlC(makeDeps({ checkedItems, setCopyToast }), true);

    expect(writeText).toHaveBeenCalledWith(
      "[#456 Fix login](https://dev.azure.com/o/p/_workitems/edit/456)\n[#789 Add logout](https://dev.azure.com/o/p/_workitems/edit/789)",
    );
    await vi.waitFor(() => expect(setCopyToast).toHaveBeenCalledWith("2 links copied"));
  });

  it("falls back to the focused row when nothing is checked", () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    fireCtrlC(makeDeps({ checkedItems: [] }));

    expect(writeText).toHaveBeenCalledWith("#\tTitle\tState\n#456\tFix login\tActive");
  });
});

describe("createWiKeyHandler — snooze", () => {
  it("opens snooze for every checked work item", () => {
    const checkedItems = [makeItem({ id: 456 }), makeItem({ id: 789 })];
    const snoozeTargetRef = { current: [] as WorkItemSummary[] };
    const setSnoozeAnchorRect = vi.fn();

    fireKey("z", makeDeps({
      checkedItems,
      snoozeEnabled: true,
      snoozeTargetRef,
      setSnoozeAnchorRect,
    }));

    expect(snoozeTargetRef.current).toEqual(checkedItems);
    expect(setSnoozeAnchorRect).toHaveBeenCalledTimes(1);
  });
});

describe("createWiKeyHandler — result comment mode", () => {
  it("requests the Result panel comment mode on 'r'", () => {
    const setResultCommentRequest = vi.fn();
    fireKey("r", makeDeps({ setResultCommentRequest }));
    expect(setResultCommentRequest).toHaveBeenCalledTimes(1);
  });
});

describe("createWiKeyHandler — edit shortcuts while another dock tab hides the preview", () => {
  it.each([
    ["s", "setOpenStateRequest"],
    ["a", "setOpenAssigneeRequest"],
    ["p", "setOpenPriorityRequest"],
    ["f", "setOpenFieldRequest"],
  ] as const)("brings the preview up before %s opens its picker", async (key, setter) => {
    const calls: string[] = [];
    const reveal = (event: Event) => {
      calls.push(`reveal ${(event as CustomEvent<string>).detail}`);
      event.preventDefault();
    };
    window.addEventListener("azdodeck:reveal-panel", reveal);
    try {
      fireKey(key, makeDeps({ [setter]: vi.fn(() => calls.push("open")) }));
      await vi.waitFor(() => expect(calls).toEqual(["reveal preview", "open"]));
    } finally {
      window.removeEventListener("azdodeck:reveal-panel", reveal);
    }
  });
});
