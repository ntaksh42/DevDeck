import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { demoReviewPullRequests } from "@/lib/demo/prData";
import { openPrDiffReview } from "./openPrDiffReview";
import { PrDiffReviewHost } from "./PrDiffReviewHost";
import { forgetPlaces } from "./reviewPlace";
import { viewedSent } from "./viewedSync";

beforeEach(() => {
  localStorage.clear();
  // Here, as the review of the last test closes only after its afterEach.
  forgetPlaces();
  HTMLElement.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.scrollTo = vi.fn();
});

afterEach(async () => {
  // A mark still on its way would show in the next test.
  await viewedSent();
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

/** jsdom lays nothing out: puts the file sections one under another, 300px each, the first at the top. */
export function layOutSections(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>("[data-diff-section]").forEach((section, index) => {
    section.getBoundingClientRect = () => new DOMRect(0, index * 300, 200, 300);
  });
}
