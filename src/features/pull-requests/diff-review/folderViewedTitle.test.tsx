import { expect, it } from "vitest";
import { openReview } from "./reviewTestHarness";

it("says a folder checkbox marks only the listed files while any filter is on", async () => {
  const { review, press } = await openReview();
  const title = () => review.getAllByRole("checkbox", { name: /Viewed folder/ })[0].getAttribute("title");
  expect(title()).toContain("Mark all files in this folder");
  press("u", { altKey: true });
  expect(title()).toMatch(/Mark the \d+ listed files? in this folder/);
});
