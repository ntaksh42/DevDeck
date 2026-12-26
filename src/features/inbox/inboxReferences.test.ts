import { describe, expect, it } from "vitest";
import type { PrThread, WorkItemPreview } from "@/lib/azdoCommands";
import type { InboxEntry } from "./inboxPresentation";
import { commentReferences } from "./inboxReferences";

const PR_URL = "https://dev.azure.com/contoso/Platform/_git/web/pullrequest/42";
const WI_URL = "https://dev.azure.com/contoso/Platform/_workitems/edit";

function entry(overrides: Partial<InboxEntry>): InboxEntry {
  return { kind: "pr_mention", subjectId: 42, commentId: 2, hitCount: 1, webUrl: PR_URL, ...overrides } as InboxEntry;
}
const thread = (...comments: [text: string, isMine?: boolean][]) => ({
  comments: comments.map(([content, isMine = false], index) => ({ id: index + 1, content, isMine, isSystem: false })),
}) as unknown as PrThread;
/** Newest first, as the service lists them. */
const workItem = (...texts: string[]) => ({
  comments: texts.map((text, index) => ({ id: index + 1, text, renderedText: text })).reverse(),
}) as unknown as WorkItemPreview;
const prIds = (text: string, overrides: Partial<InboxEntry> = {}) =>
  [...commentReferences(entry(overrides), thread(["old #9"], [text]), null)];
const wiIds = (html: string) =>
  [...commentReferences(entry({ kind: "wi_mention", subjectId: 7, webUrl: `${WI_URL}/7` }), null, workItem("<p>old</p>", html))];

describe("commentReferences", () => {
  it("reads #123, AB#123 and links of a new pull request comment, not of older ones", () => {
    expect(prIds(`see #5, AB#6 and ${WI_URL}/7`)).toEqual([[2, [5, 6, 7]]]);
  });

  it("skips code, URL fragments, other organizations and GitHub", () => {
    expect(prIds("`#5` and\n```\n#6\n```\nhttps://x.test/a#7 https://dev.azure.com/other/p/_workitems/edit/8")).toEqual([]);
    expect(prIds("#5", { webUrl: "https://github.com/a/b/pull/42" })).toEqual([]);
  });

  it("takes only links in a work item comment, and not the item itself", () => {
    expect(wiIds(`<div>#4 <a href="${WI_URL}/5">#5</a> <a href="${WI_URL}/7">#7</a></div>`)).toEqual([[2, [5]]]);
  });

  it("knows the organization by its older host name, and a server by its host", () => {
    expect(prIds("https://contoso.visualstudio.com/Platform/_workitems/edit/5 https://other.visualstudio.com/p/_workitems/edit/6")).toEqual([[2, [5]]]);
    expect(prIds("http://ado.local:8080/x/_workitems/edit/5", { webUrl: "http://ado.local:8080/x/p/_git/r/pullrequest/42" })).toEqual([[2, [5]]]);
  });

  it("stops at three, each once, and leaves out your own comments", () => {
    expect(prIds("#1 #2 #1 #3 #4")).toEqual([[2, [1, 2, 3]]]);
    expect([...commentReferences(entry({}), thread(["a"], ["#5", true]), null)]).toEqual([]);
  });
});
