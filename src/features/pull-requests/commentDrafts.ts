import { readStoredJson, storageKey, writeStoredJson } from "@/lib/storage";
import type { SelectedMention } from "@/features/work-items/workItemMentions";

export type CommentDraft = { text: string; mentions: SelectedMention[] };
type DraftListener = (draft: CommentDraft | null, source: object | undefined, submitted: boolean) => void;

const KEY = storageKey("azdodeck:commentDrafts", 1);
/** The drafts written longest ago go first. */
const MAX_DRAFTS = 100;
const listeners = new Map<string, Set<DraftListener>>();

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

export function subscribeCommentDraft(name: string, listener: DraftListener): () => void {
  let set = listeners.get(name);
  if (!set) {
    set = new Set();
    listeners.set(name, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) listeners.delete(name);
  };
}

/** Saves the draft, or forgets it when it is empty, and notifies other mounted composers sharing `name`. */
export function saveCommentDraft(name: string, draft: CommentDraft | null, source?: object, submitted = false): void {
  const drafts = load();
  const keep = draft && draft.text.trim() ? draft : null;
  if (!keep && !(name in drafts)) {
    if (submitted) listeners.get(name)?.forEach((listener) => listener(null, source, true));
    return;
  }
  delete drafts[name];
  const entries = Object.entries(drafts);
  if (keep) entries.push([name, keep]);
  writeStoredJson(KEY, Object.fromEntries(entries.slice(-MAX_DRAFTS)));
  listeners.get(name)?.forEach((listener) => listener(keep, source, submitted));
}
