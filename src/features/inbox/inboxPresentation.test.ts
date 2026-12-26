import { describe, expect, it } from "vitest";
import type { InboxItem } from "@/lib/azdoCommands";
import {
  extractInboxLinks,
  workItemIdOfUrl,
  inboxKindLabel,
  inboxRowSubject,
  isThreadItem,
  matchesInboxFilter,
  matchesInboxGroup,
  shortRefName,
} from "./inboxPresentation";

function item(overrides: Partial<InboxItem> = {}): InboxItem {
  return {
    id: 1,
    organizationId: "org",
    kind: "pr_mention",
    subjectId: 42,
    projectId: "p",
    projectName: "Platform",
    repositoryId: "r",
    repositoryName: "api-gateway",
    threadId: 1,
    commentId: 1,
    title: "Fix null handling",
    author: "Tanaka",
    snippet: "@you please check",
    webUrl: null,
    state: "open",
    snoozedUntil: null,
    detectedAt: "2026-10-10T00:00:00Z",
    doneAt: null,
    filePath: null,
    line: null,
    hitCount: 1,
    insight: null,
    ...overrides,
  };
}

it("identifies work items by path, ignoring query and fragment references", () => {
  const project = "https://dev.azure.com/contoso/Platform";
  const webUrl = project + "/_workitems/edit/123";
  const wiki = project + "/_wiki/wikis/Guide";
  expect(workItemIdOfUrl(wiki + "?page=/_workitems/edit/456", webUrl)).toBeNull();
  expect(workItemIdOfUrl(wiki + "#/_workitems/edit/456", webUrl)).toBeNull();
  expect(workItemIdOfUrl(webUrl + "?page=/_workitems/edit/456", webUrl)).toBe(123);
});

describe("extractInboxLinks", () => {
  it("keeps IPv6 hosts, ports and paths without consuming surrounding brackets", () => {
    const urls = ["https://[2001:db8::1]/guide", "http://[::1]:8080/help", "https://[::1]", "https://example.org"];
    const links = extractInboxLinks(urls.map((url) => `[${url}]`));
    expect(links.map((link) => link.kind === "external" && link.url)).toEqual(urls);
  });

  it("finds work items, pull requests and urls in order without duplicates", () => {
    const links = extractInboxLinks([
      "see AB#3120 and https://learn.microsoft.com/azure/null.",
      "also !455, AB#3120 again, https://learn.microsoft.com/azure/null",
    ]);
    expect(links.map((link) => link.label)).toEqual([
      "AB#3120",
      "learn.microsoft.com/azure/null",
      "!455",
    ]);
    expect(links[1]).toMatchObject({
      kind: "external",
      url: "https://learn.microsoft.com/azure/null",
    });
  });

  it("returns nothing for empty input and ignores non-links", () => {
    expect(extractInboxLinks([null, undefined, "plain text, no links #12"])).toEqual([]);
  });

  it("does not treat a path segment as a pull request mention", () => {
    expect(extractInboxLinks(["https://dev.azure.com/o/p/_git/r/pullrequest/9!x"])).toHaveLength(1);
  });

  it("keeps balanced parentheses in urls while trimming surrounding sentence parens", () => {
    const links = extractInboxLinks([
      "https://en.wikipedia.org/wiki/Function_(mathematics)",
      "https://dev.azure.com/o/p/_wiki/wikis/p.wiki/12/Release-(v2)",
      "[spec](https://example.com/a_(b)/c)",
      "(https://example.com/plain)",
      "(see https://example.com/nested_(a_(b)))",
      "(https://example.com/after) trailing",
      "[full](https://example.com/doc（v1）)",
    ]);
    expect(links.map((link) => (link.kind === "external" ? link.url : link.label))).toEqual([
      "https://en.wikipedia.org/wiki/Function_(mathematics)",
      "https://dev.azure.com/o/p/_wiki/wikis/p.wiki/12/Release-(v2)",
      "https://example.com/a_(b)/c",
      "https://example.com/plain",
      "https://example.com/nested_(a_(b))",
      "https://example.com/after",
      "https://example.com/doc%EF%BC%88v1%EF%BC%89",
    ]);
  });
});

describe("inboxRowSubject", () => {
  it("names the PR or work item by id and title so the row says what it is about", () => {
    expect(inboxRowSubject(item())).toBe("!42 Fix null handling");
    expect(inboxRowSubject(item({ kind: "wi_mention", subjectId: 7, title: "Login is slow" }))).toBe(
      "#7 Login is slow",
    );
  });

  it("falls back to the repository or project when there is no title", () => {
    expect(inboxRowSubject(item({ title: "" }))).toBe("!42 api-gateway");
  });
});

describe("inbox presentation helpers", () => {
  it("labels known kinds and falls back to the raw kind", () => {
    expect(inboxKindLabel("pr_mention")).toBe("Mention");
    expect(inboxKindLabel("wi_mention")).toBe("WI mention");
    expect(inboxKindLabel("pr_review_request")).toBe("Review");
    expect(inboxKindLabel("future_kind")).toBe("future_kind");
  });

  it("shortens branch refs", () => {
    expect(shortRefName("refs/heads/feature/x")).toBe("feature/x");
    expect(shortRefName("main")).toBe("main");
  });

  it("filters across title, author, snippet, repository and PR number", () => {
    const target = item();
    expect(matchesInboxFilter(target, "")).toBe(true);
    expect(matchesInboxFilter(target, "null")).toBe(true);
    expect(matchesInboxFilter(target, "TANAKA")).toBe(true);
    expect(matchesInboxFilter(target, "gateway")).toBe(true);
    expect(matchesInboxFilter(target, "!42")).toBe(true);
    expect(matchesInboxFilter(target, "billing")).toBe(false);
  });

  it("finds a work item by #id, as its row shows it", () => {
    const target = item({ kind: "wi_mention", subjectId: 123 });
    expect(matchesInboxFilter(target, "#123")).toBe(true);
    expect(matchesInboxFilter(target, "!123")).toBe(false);
  });
});

describe("team mentions and work item replies", () => {
  it("files them with other mentions and replies and keeps team mentions answerable in their thread", () => {
    expect(matchesInboxGroup({ kind: "pr_group_mention" }, "mentions")).toBe(true);
    expect(matchesInboxGroup({ kind: "wi_reply" }, "replies")).toBe(true);
    expect(matchesInboxGroup({ kind: "wi_reply" }, "mentions")).toBe(false);
    expect(inboxKindLabel("pr_group_mention")).toBe("Team");
    expect(inboxKindLabel("wi_reply")).toBe("WI reply");
    expect(isThreadItem({ kind: "pr_group_mention" })).toBe(true);
  });
});

describe("Waiting rows (an overdue reply reminder)", () => {
  it("are labelled Waiting, have their own group and keep their PR thread", () => {
    expect(inboxKindLabel("pr_waiting")).toBe("Waiting");
    expect(inboxKindLabel("wi_waiting")).toBe("Waiting");
    expect(matchesInboxGroup(item({ kind: "pr_waiting" }), "waiting")).toBe(true);
    expect(matchesInboxGroup(item({ kind: "wi_waiting" }), "mentions")).toBe(false);
    expect(isThreadItem({ kind: "pr_waiting" })).toBe(true);
    expect(isThreadItem({ kind: "wi_waiting" })).toBe(false);
  });
});

it("lists kinds of older versions under All only", () => {
  expect(matchesInboxGroup({ kind: "pr_returned" }, "all")).toBe(true);
  for (const group of ["mentions", "replies", "waiting"] as const) {
    expect(matchesInboxGroup({ kind: "pr_returned" }, group)).toBe(false);
  }
});
