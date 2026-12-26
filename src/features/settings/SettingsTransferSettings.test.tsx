import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applySettingsImport } from "@/lib/settingsTransfer";
import { SettingsTransferSettings } from "./SettingsTransferSettings";

vi.mock("@/lib/settingsTransfer", async (original) => {
  const actual = await original<typeof import("@/lib/settingsTransfer")>();
  return {
    ...actual,
    parseSettingsImport: () => ({
      ok: true,
      entries: {
        "azdodeck:theme": "dark",
        "azdodeck:keybindings:v1": '{"x":"y"}',
        "azdodeck:layout:sidebarWidth": "300",
      },
      skipped: 1,
    }),
    applySettingsImport: vi.fn((entries: Record<string, string>) =>
      "azdodeck:keybindings:v1" in entries ? 0 : 1,
    ),
  };
});

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.mocked(applySettingsImport).mockClear();
});

it("previews categories, lets users skip key bindings, and retries failed settings", async () => {
  window.localStorage.setItem("azdodeck:theme", "light");
  render(<SettingsTransferSettings />);
  fireEvent.change(screen.getByLabelText("Settings file to import"), {
    target: { files: [{ name: "settings.json", text: async () => "{}" }] },
  });
  await screen.findByRole("region", { name: "Import preview" });
  expect(screen.getByText(/1 invalid or unsupported/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Import selected (3) and reload" }));
  await screen.findByText("Saved 2/3. Failed: azdodeck:keybindings:v1");
  fireEvent.click(screen.getByRole("button", { name: "Retry failed settings" }));
  expect(applySettingsImport).toHaveBeenCalledTimes(4);
  expect(applySettingsImport).toHaveBeenLastCalledWith({ "azdodeck:keybindings:v1": '{"x":"y"}' });
});

it("skips unchecked categories when importing", async () => {
  render(<SettingsTransferSettings />);
  fireEvent.change(screen.getByLabelText("Settings file to import"), {
    target: { files: [{ name: "settings.json", text: async () => "{}" }] },
  });
  await screen.findByRole("region", { name: "Import preview" });
  fireEvent.click(screen.getByLabelText(/Key bindings/));
  fireEvent.click(screen.getByRole("button", { name: "Import selected (2) and reload" }));
  expect(applySettingsImport).toHaveBeenCalledTimes(2);
  expect(applySettingsImport).not.toHaveBeenCalledWith({ "azdodeck:keybindings:v1": '{"x":"y"}' });
});
