import { readStoredJson, storageKey, writeStoredJson } from "@/lib/storage";
import type { SelectedMention } from "@/features/work-items/workItemMentions";

export type CommentDraft = { text: string; mentions: SelectedMention[] };

const KEY = storageKey("azdodeck:commentDrafts", 1);
/** The drafts written longest ago go first. */
const MAX_DRAFTS = 100;

function load(): Record<string, CommentDraft> {
  return readStoredJson<Record<string, CommentDraft>>(
    KEY,
    (raw) => (raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, CommentDraft>) : undefined),
    {},
  );
}

export function loadCommentDraft(name: string): CommentDraft | null {
  const draft = load()[name];
  if (typeof draft?.text !== "string" || !draft.text.trim()) return null;
  return { text: draft.text, mentions: Array.isArray(draft.mentions) ? draft.mentions : [] };
}

/** Saves the draft, or forgets it when it is empty. */
export function saveCommentDraft(name: string, draft: CommentDraft | null): void {
  const drafts = load();
  const keep = draft && draft.text.trim() ? draft : null;
  if (!keep && !(name in drafts)) return;
  delete drafts[name];
  const entries = Object.entries(drafts);
  if (keep) entries.push([name, keep]);
  writeStoredJson(KEY, Object.fromEntries(entries.slice(-MAX_DRAFTS)));
}
