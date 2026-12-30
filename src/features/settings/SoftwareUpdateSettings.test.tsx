import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { checkForUpdate } from "@/lib/softwareUpdate";
import { AUTO_CHECK_INTERVAL_MS, SoftwareUpdateSettings } from "./SoftwareUpdateSettings";

const flag = vi.hoisted(() => ({ auto: false }));
vi.mock("@/lib/runtime", () => ({ isTauriRuntime: () => true }));
vi.mock("@/lib/softwareUpdate", () => ({
  // The updater plugin rejects with a plain string.
  checkForUpdate: vi.fn(async () => {
    throw "Could not fetch a valid release JSON from the remote";
  }),
  installUpdateAndRelaunch: vi.fn(),
  isUpdaterConfigured: () => true,
}));
vi.mock("@/lib/useExperimentalFlags", () => ({ useExperimentalFlag: () => flag.auto }));

afterEach(() => {
  cleanup();
  flag.auto = false;
  window.localStorage.clear();
  vi.mocked(checkForUpdate).mockClear();
});

describe("SoftwareUpdateSettings", () => {
  it("shows the updater's own reason when a check fails", async () => {
    render(<SoftwareUpdateSettings />);
    fireEvent.click(screen.getByRole("button", { name: /Check for updates/ }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not fetch a valid release JSON from the remote",
    );
  });

  it("throttles automatic checks by last successful timestamp while allowing manual checks", async () => {
    flag.auto = true;
    vi.mocked(checkForUpdate).mockResolvedValue(null);
    const { unmount } = render(<SoftwareUpdateSettings />);
    await waitFor(() => expect(checkForUpdate).toHaveBeenCalledTimes(1));
    unmount();

    // Remounting right away does not trigger another automatic check.
    render(<SoftwareUpdateSettings />);
    await Promise.resolve();
    expect(checkForUpdate).toHaveBeenCalledTimes(1);

    // Manual check always runs.
    fireEvent.click(screen.getByRole("button", { name: /Check for updates/ }));
    await waitFor(() => expect(checkForUpdate).toHaveBeenCalledTimes(2));

    // Once the interval elapses, mounting checks again.
    cleanup();
    window.localStorage.setItem(
      "azdodeck:softwareUpdate:lastCheckAt",
      String(Date.now() - AUTO_CHECK_INTERVAL_MS - 1000),
    );
    render(<SoftwareUpdateSettings />);
    await waitFor(() => expect(checkForUpdate).toHaveBeenCalledTimes(3));
  });
});
