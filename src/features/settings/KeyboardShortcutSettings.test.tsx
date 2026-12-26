import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { KeyboardShortcutSettings } from "./KeyboardShortcutSettings";

afterEach(cleanup);

describe("KeyboardShortcutSettings", () => {
  it("rejects modified Go to view keys and lets the user retry", () => {
    render(<KeyboardShortcutSettings />);
    const button = screen.getByRole("button", { name: /Shortcut for Pipelines / });
    fireEvent.click(button);
    for (const modifier of ["ctrlKey", "altKey", "metaKey"]) {
      fireEvent.keyDown(button, { key: "y", [modifier]: true });
      expect(screen.getByRole("alert").textContent).toContain("Ctrl");
      expect(screen.getByRole("button", { name: "Save shortcuts" })).toHaveProperty("disabled", true);
    }
    fireEvent.keyDown(button, { key: "Y", shiftKey: true });
    expect(button.textContent).toBe("Y");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("keeps focus on the shortcut when Escape cancels a rebind", () => {
    render(<KeyboardShortcutSettings />);
    const button = screen
      .getAllByRole("button", { name: /\(Enter to rebind\)$/ })
      .find((candidate) => !(candidate as HTMLButtonElement).disabled) as HTMLButtonElement;
    button.focus();
    fireEvent.click(button);
    expect(button.getAttribute("aria-label")).toMatch(/Esc to cancel/);

    fireEvent.keyDown(button, { key: "Escape" });
    expect(button.getAttribute("aria-label")).toMatch(/Enter to rebind/);
    expect(document.activeElement).toBe(button);
  });
});
