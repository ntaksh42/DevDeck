import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { getWorkItemPreviewLinks, type WorkItemPreview } from "@/lib/azdoCommands";
import { PreviewLinksRetry } from "./PreviewLinksRetry";
import { workItemQueryKeys } from "./queryKeys";

vi.mock("@/lib/azdoCommands", () => ({
  getWorkItemPreviewLinks: vi.fn(),
  commandErrorMessage: () => "Unavailable",
}));
afterEach(cleanup);

it("retries only the failed links and preserves current preview fields", async () => {
  const client = new QueryClient();
  const key = workItemQueryKeys.preview("org", "project", 7, "extra");
  const preview = { id: 7, organizationId: "org", projectId: "project", relationsUnavailable: true } as WorkItemPreview;
  client.setQueryData(key, { ...preview, title: "new title" });
  vi.mocked(getWorkItemPreviewLinks).mockResolvedValue({ attachments: [], relations: [], pullRequests: [] });
  render(<QueryClientProvider client={client}><PreviewLinksRetry preview={preview} onRestored={vi.fn()} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Retry links" }));
  await waitFor(() => expect(client.getQueryData(key)).toMatchObject({ title: "new title", relationsUnavailable: false }));
  expect(getWorkItemPreviewLinks).toHaveBeenCalledWith({ organizationId: "org", projectId: "project", workItemId: 7 });
});
