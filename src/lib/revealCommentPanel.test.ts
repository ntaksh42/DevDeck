import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { focusWorkItemCommentInput } from "./utils";

/** A dock whose preview tab was hidden: the event is taken once, the content mounts later. */
function hiddenPreview() {
  window.addEventListener("azdodeck:reveal-panel", (event) => event.preventDefault(), { once: true });
}

function mountInput() {
  const input = document.createElement("textarea");
  input.dataset.workItemCommentInput = "true";
  document.body.append(input);
  return input;
}

describe("revealCommentPanel", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("focuses an input that mounts several frames after its panel is shown", () => {
    hiddenPreview();
    expect(focusWorkItemCommentInput()).toBe(true);
    vi.advanceTimersByTime(100);
    const input = mountInput();
    vi.advanceTimersByTime(50);
    expect(document.activeElement).toBe(input);
  });

  it("does not take the focus once the user pressed another key", () => {
    hiddenPreview();
    focusWorkItemCommentInput();
    vi.advanceTimersByTime(100);
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "j" }));
    mountInput();
    vi.advanceTimersByTime(100);
    expect(document.activeElement).toBe(document.body);
  });
});
