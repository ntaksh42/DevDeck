import { describe, expect, it } from "vitest";

import { parsePaletteUrl } from "./paletteUrl";

const orgs = [
  { id: "org-1", baseUrl: "https://dev.azure.com/contoso" },
  { id: "org-2", baseUrl: "https://fabrikam.visualstudio.com" },
];

describe("parsePaletteUrl", () => {
  it.each([
    ["https://dev.azure.com/contoso/Web/_git/site/pullrequest/123", "pullRequest", 123, "org-1"],
    ["https://dev.azure.com/Contoso/My%20Project/_git/site/pullrequest/7/?_a=files", "pullRequest", 7, "org-1"],
    ["  https://dev.azure.com/contoso/Web/_workitems/edit/456/  ", "workItem", 456, "org-1"],
    ["https://dev.azure.com/contoso/_workitems/edit/9", "workItem", 9, "org-1"],
    ["https://dev.azure.com/contoso/Web/_boards/board/t/Team/Stories?workitem=42", "workItem", 42, "org-1"],
    ["https://dev.azure.com/contoso/Web/_build/results?buildId=789&view=logs", "pipelineRun", 789, "org-1"],
    ["https://fabrikam.visualstudio.com/Ops/_git/api/pullrequest/5", "pullRequest", 5, "org-2"],
    ["https://dev.azure.com/fabrikam/Ops/_workitems/edit/3", "workItem", 3, "org-2"],
  ])("reads %s", (text, kind, id, organizationId) => {
    expect(parsePaletteUrl(text, orgs)).toMatchObject({ kind, id, organizationId });
  });

  it("names an organization that is not registered", () => {
    expect(
      parsePaletteUrl("https://dev.azure.com/other/Web/_workitems/edit/1", orgs),
    ).toMatchObject({ kind: "workItem", organizationId: null, organizationName: "other" });
  });

  it.each([
    "pr:123",
    "123",
    "https://example.com/contoso/Web/_git/site/pullrequest/1",
    "https://dev.azure.com/contoso/Web/_git/site",
    "https://dev.azure.com/contoso/Web/_git/site/pullrequest/abc",
    "https://dev.azure.com/contoso/Web/_build?definitionId=4",
    "https://dev.azure.com/contoso/Demo/_wiki/wikis/Demo.wiki/1/Guide?workitem=123",
    "https://fabrikam.visualstudio.com/Ops/_WIKI/wikis/Ops.wiki?workitem=42",
    "https://dev.azure.com/contoso/%E0%A4%A/_workitems/edit/1",
  ])("ignores %s", (text) => {
    expect(parsePaletteUrl(text, orgs)).toBeNull();
  });
});
