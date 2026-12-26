import { describe, expect, it } from "vitest";
import { markdownMentionsToEditable } from "./mentionEditDraft";
import { mentionsInText, renderAzureMentionMarkdown, selectMention } from "./workItemMentions";

const person = (n: number) => ({
  id: `0000000${n}-0000-0000-0000-000000000000`,
  displayName: "佐藤 太郎",
  uniqueName: `sato${n}@example.com`,
});
const [first, second] = [person(1), person(2)];

describe("selectMention with namesakes", () => {
  it("mentions the person picked last once the earlier mention is deleted", () => {
    const right = selectMention(selectMention([], first).mentions, second);
    expect(right.label).toBe("佐藤 太郎 (sato2@example.com)");
    expect(renderAzureMentionMarkdown(`@${right.label} 確認`, right.mentions)).toBe(`@<${second.id}> 確認`);
    expect(mentionsInText(`@${right.label} 確認`, right.mentions).map((mention) => mention.id)).toEqual([second.id]);
  });

  it("tells two namesakes in one comment apart, also when one was cut and pasted back", () => {
    const one = selectMention([], first);
    const two = selectMention(one.mentions, second);
    const text = `@${two.label} @${one.label} 確認`;
    expect(renderAzureMentionMarkdown(text, two.mentions)).toBe(`@<${second.id}> @<${first.id}> 確認`);
    // Picked again, each keeps the text it already has.
    expect(selectMention(two.mentions, second).label).toBe(two.label);
    expect(selectMention(two.mentions, first).label).toBe(one.label);
  });

  it("leaves a namesake that cannot be mentioned as text", () => {
    const two = selectMention(selectMention([], first).mentions, { ...second, id: "not-a-guid" });
    expect(renderAzureMentionMarkdown(`@${two.label}`, two.mentions)).toBe(`@${two.label}`);
  });

  it("keeps both people when a posted comment is edited", () => {
    const stored = `@<${first.id}> @<${second.id}>`;
    const names = new Map([first, second].map(({ id, displayName }) => [id, displayName]));
    const draft = markdownMentionsToEditable(stored, names);
    expect(renderAzureMentionMarkdown(draft.text, draft.mentions)).toBe(stored);
  });
});
