import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import {
  appSettingsSchema,
  REVIEW_STALE_THRESHOLD_DAY_OPTIONS,
  WORK_ITEM_STALE_THRESHOLD_DAY_OPTIONS,
  type AppSettings,
  type UpdateAppSettingsInput,
} from "@/lib/azdoCommands";
import { ReviewStaleThresholdSettings, WorkItemStaleThresholdSettings } from "./StaleThresholdSettings";

const { getAppSettings, updateAppSettings } = vi.hoisted(() => ({
  getAppSettings: vi.fn(),
  updateAppSettings: vi.fn(),
}));

vi.mock("@/lib/azdoCommands", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/azdoCommands")>()),
  getAppSettings,
  updateAppSettings,
}));

afterEach(cleanup);

it("preserves both threshold edits when saving the second while the first is pending", async () => {
  let stored = appSettingsSchema.parse({ reviewResultFolderPath: null });
  const reviewDays = REVIEW_STALE_THRESHOLD_DAY_OPTIONS.find((days) => days !== stored.reviewStaleThresholdDays)!;
  const workItemDays = WORK_ITEM_STALE_THRESHOLD_DAY_OPTIONS.find((days) => days !== stored.workItemStaleThresholdDays)!;
  let finishFirstSave!: () => void;
  getAppSettings.mockImplementation(async () => stored);
  updateAppSettings.mockImplementation(async (input: UpdateAppSettingsInput) => {
    stored = appSettingsSchema.parse(input);
    return stored;
  });
  updateAppSettings.mockImplementationOnce((input: UpdateAppSettingsInput) =>
    new Promise<AppSettings>((resolve) => {
      finishFirstSave = () => {
        stored = appSettingsSchema.parse(input);
        resolve(stored);
      };
    }),
  );
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ReviewStaleThresholdSettings />
      <WorkItemStaleThresholdSettings />
    </QueryClientProvider>,
  );

  const review = screen.getByRole<HTMLSelectElement>("combobox", { name: "Stale review threshold" });
  const workItem = screen.getByRole<HTMLSelectElement>("combobox", { name: "Stale work item threshold" });
  await waitFor(() => expect(review.disabled).toBe(false));
  fireEvent.change(review, { target: { value: String(reviewDays) } });
  await waitFor(() => expect(updateAppSettings).toHaveBeenCalledTimes(1));
  await act(async () => fireEvent.change(workItem, { target: { value: String(workItemDays) } }));

  await act(async () => finishFirstSave());
  await screen.findByText("Stale work item threshold saved.");
  expect(stored).toMatchObject({
    reviewStaleThresholdDays: reviewDays,
    workItemStaleThresholdDays: workItemDays,
  });
});
