import { describe, expect, it } from "vitest";
import { threadWebUrl } from "./PrThreadCard";

describe("threadWebUrl", () => {
  it("points the PR web page at the thread", () => {
    expect(threadWebUrl("https://dev.azure.com/org/proj/_git/repo/pullrequest/101", 7)).toBe(
      "https://dev.azure.com/org/proj/_git/repo/pullrequest/101?_a=overview&discussionId=7",
    );
  });

  it("gives no link for a missing or non-PR URL", () => {
    expect(threadWebUrl(null, 7)).toBeNull();
    expect(threadWebUrl("https://dev.azure.com/org/proj/_workitems/edit/5", 7)).toBeNull();
  });
});
