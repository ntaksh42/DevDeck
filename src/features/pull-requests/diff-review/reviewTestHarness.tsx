import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { openPrDiffReview } from "./openPrDiffReview";
import { PrDiffReviewHost } from "./PrDiffReviewHost";

beforeEach(() => {
  localStorage.clear();
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollTo = vi.fn();
});

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  Reflect.deleteProperty(HTMLElement.prototype, "scrollTo");
});

export async function openReview(path?: string, pr = demoReviewPullRequests()[0]) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>
    <button>Review</button>
    <PrDiffReviewHost />
  </QueryClientProvider>);
  const trigger = screen.getByText("Review");
  trigger.focus();
  act(() => openPrDiffReview(pr, path));
  const dialog = await screen.findByRole("dialog", { name: /Review files/ });
  await waitFor(() => expect(dialog.querySelector("[data-diff-line]")).toBeTruthy());
  const press = (key: string, options = {}) => fireEvent.keyDown(dialog, { key, ...options });
  return { dialog, press, trigger, review: within(dialog) };
}
