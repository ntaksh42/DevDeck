import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { applySettingsImport } from "@/lib/settingsTransfer";
import { SettingsTransferSettings } from "./SettingsTransferSettings";

vi.mock("@/lib/settingsTransfer", () => ({
  parseSettingsImport: () => ({ ok: true, entries: { a: "1", b: "2", c: "3" }, skipped: 0 }),
  applySettingsImport: vi.fn((entries: Record<string, string>) => "b" in entries ? 0 : 1),
}));
vi.mock("@/components/ConfirmDialog", () => ({
  useConfirm: () => ({ confirm: ({ onConfirm }: { onConfirm: () => void }) => onConfirm() }),
}));
afterEach(cleanup);

it("shows a partial import and retries only the failed key", async () => {
  render(<SettingsTransferSettings />);
  fireEvent.change(screen.getByLabelText("Settings file to import"), {
    target: { files: [{ text: async () => "{}" }] },
  });
  await screen.findByText("Saved 2/3. Failed: b");
  fireEvent.click(screen.getByRole("button", { name: "Retry failed settings" }));
  expect(applySettingsImport).toHaveBeenCalledTimes(4);
  expect(applySettingsImport).toHaveBeenLastCalledWith({ b: "2" });
});
