import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { PrThread } from "@/lib/azdoCommands";
import type { AnchoredComment } from "./commentVersions";
import { oldText, type DiffLine } from "./diffModel";
import type { DiffSide } from "./threadPlacement";

// Notes only this user sees: comments kept until the review is sent, and lines
// to come back to. They are drawn among the comment threads, so each one is also
// given a thread's shape (`noteThreads`).

/** A line in one file version, with its text to find it again after a push. */
export type NoteAnchor = { side: DiffSide; line: number; lineEnd: number | null; text: string };

export type PendingComment = {
  kind: "pending";
  id: string;
  filePath: string;
  /** Null for a comment on the whole file. */
  anchor: NoteAnchor | null;
  /** What is sent, already tied to the version it was written on. */
  comment: AnchoredComment;
};
export type LaterMark = { kind: "later"; id: string; filePath: string; anchor: NoteAnchor; note: string };
export type ReviewNote = PendingComment | LaterMark;

type Stored = { title?: string; pending: PendingComment[]; later: LaterMark[] };
const EMPTY: Stored = { pending: [], later: [] };
const PREFIX = "prDiffNotes:";
const NOTES_SAVED = "devdeck:review-notes-saved";

function load(prKey: string): Stored {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFIX + prKey) ?? "null") as Partial<Stored> | null;
    const list = <T,>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : []);
    return raw ? { title: typeof raw.title === "string" ? raw.title : undefined, pending: list(raw.pending), later: list(raw.later) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

/** False when the notes could not be saved, so the caller can say so. */
function save(prKey: string, notes: Stored): boolean {
  try {
    if (notes.pending.length + notes.later.length === 0) window.localStorage.removeItem(PREFIX + prKey);
    else window.localStorage.setItem(PREFIX + prKey, JSON.stringify(notes));
    window.dispatchEvent(new Event(NOTES_SAVED));
    return true;
  } catch {
    return false;
  }
}

const counted = new Map<string, { raw: string; count: number }>();

/** How many comments wait to be sent with this pull request's review. */
export function pendingCommentCount(prKey: string): number {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(PREFIX + prKey);
  } catch {
    // No storage: nothing was kept.
  }
  if (!raw) return 0;
  // Every row asks on every render; the text is read again only when it changed.
  const known = counted.get(prKey);
  if (known?.raw === raw) return known.count;
  const count = load(prKey).pending.length;
  counted.set(prKey, { raw, count });
  return count;
}

function onNotesSaved(listener: () => void) {
  window.addEventListener(NOTES_SAVED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(NOTES_SAVED, listener);
    window.removeEventListener("storage", listener);
  };
}

export function usePendingCommentCount(prKey: string): number {
  return useSyncExternalStore(onNotesSaved, () => pendingCommentCount(prKey));
}

/** Finds staged comments saved on this device, including entries written before titles were stored. */
export function listUnsentReviews(organizationId: string) {
  const prefix = PREFIX + organizationId + ":";
  try {
    return Object.keys(window.localStorage).flatMap((key) => {
      if (!key.startsWith(prefix)) return [];
      const match = /^([^:]+):(\d+)$/.exec(key.slice(prefix.length));
      if (!match) return [];
      const notes = load(key.slice(PREFIX.length));
      if (!notes.pending.length) return [];
      return [{ organizationId, repositoryId: match[1], pullRequestId: Number(match[2]), count: notes.pending.length, title: notes.title }];
    });
  } catch {
    return [];
  }
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** This pull request's private notes, saved as they change. */
export function useReviewNotes(prKey: string, title?: string) {
  const [notes, setNotes] = useState(() => load(prKey));
  const unsaved = useRef<Stored | null>(null);
  // Read back first: a comment sent after the review was closed is already gone from storage.
  const change = (edit: (current: Stored) => Stored) => {
    // A failed write leaves storage behind the draft still visible in this review.
    const next = edit(unsaved.current ?? load(prKey));
    unsaved.current = save(prKey, { ...next, title: title ?? next.title }) ? null : next;
    setNotes(next);
  };
  return {
    ...notes,
    saveFailed: unsaved.current !== null,
    addPending: (note: Omit<PendingComment, "kind" | "id">) =>
      change((all) => ({ ...all, pending: [...all.pending, { ...note, kind: "pending", id: newId() }] })),
    editPending: (id: string, content: string) =>
      change((all) => ({
        ...all,
        pending: all.pending.map((note) => (note.id === id ? { ...note, comment: { ...note.comment, content } } : note)),
      })),
    removePending: (id: string) => change((all) => ({ ...all, pending: all.pending.filter((note) => note.id !== id) })),
    /** Marks the line and gives the mark's id, or takes the mark off when it already has one. */
    toggleLater: (filePath: string, anchor: NoteAnchor, lines: DiffLine[]): string | null => {
      // A push moves lines, so a mark is found where it is drawn, not by its saved number.
      const here = locateNote(lines, anchor);
      const marked = notes.later.find(
        (note) => note.filePath === filePath && note.anchor.side === anchor.side && locateNote(lines, note.anchor) === here,
      );
      const id = marked ? null : newId();
      change((all) => ({
        ...all,
        later: id ? [...all.later, { kind: "later", id, filePath, anchor, note: "" }] : all.later.filter((note) => note.id !== marked?.id),
      }));
      return id;
    },
    editLater: (id: string, note: string) =>
      change((all) => ({ ...all, later: all.later.map((mark) => (mark.id === id ? { ...mark, note } : mark)) })),
    removeLater: (id: string) => change((all) => ({ ...all, later: all.later.filter((mark) => mark.id !== id) })),
  };
}
export type ReviewNotes = ReturnType<typeof useReviewNotes>;

/**
 * The line a note is on now: where it was when the text still matches, else
 * the nearest line with that text, else nowhere.
 */
export function locateNote(lines: DiffLine[], anchor: NoteAnchor): number | null {
  const onLeft = anchor.side === "left";
  const numberOf = (line: DiffLine) => (onLeft ? line.baseLine : line.targetLine);
  let nearest: { index: number; distance: number } | null = null;
  for (let index = 0; index < lines.length; index += 1) {
    const number = numberOf(lines[index]);
    if (number == null) continue;
    const distance = Math.abs(number - anchor.line);
    // A blank line has no text; its number is all there is to go by.
    if (anchor.text === "" ? distance !== 0 : (onLeft ? oldText(lines[index]) : lines[index].text) !== anchor.text) continue;
    if (!nearest || distance < nearest.distance) nearest = { index, distance };
  }
  // A blank line or a lone brace is everywhere; only its own place counts.
  if (nearest && nearest.distance > 0 && anchor.text.trim().length < 4) return null;
  return nearest?.index ?? null;
}

const threadShape = (id: number, note: ReviewNote): PrThread => ({
  id,
  status: null,
  isResolved: false,
  filePath: note.filePath,
  rightLine: null,
  rightLineEnd: null,
  leftLine: null,
  leftLineEnd: null,
  origin: null,
  comments: [],
});

const threadIds = new Map<string, number>();

/** A negative id that stays with the note, so its card never turns into another note's. */
function threadIdOf(note: ReviewNote): number {
  const key = `${note.kind}:${note.id}`;
  const known = threadIds.get(key);
  if (known) return known;
  const id = -1 - threadIds.size;
  threadIds.set(key, id);
  return id;
}

/** A file's notes as threads with negative ids, and the note behind each id. */
export function noteThreads(notes: ReviewNote[], lines: DiffLine[]) {
  const byId = new Map<number, ReviewNote>();
  const threads = notes.map((note) => {
    const id = threadIdOf(note);
    byId.set(id, note);
    const thread = threadShape(id, note);
    const index = note.anchor ? locateNote(lines, note.anchor) : null;
    if (index == null || !note.anchor) return thread;
    return note.anchor.side === "left"
      ? { ...thread, leftLine: lines[index].baseLine }
      : { ...thread, rightLine: lines[index].targetLine };
  });
  return { threads, byId };
}

export function useNoteThreads(notes: ReviewNote[], lines: DiffLine[]) {
  return useMemo(() => noteThreads(notes, lines), [notes, lines]);
}

/** The anchor of the lines `from`–`to` (indexes) on one side of the diff. */
export function anchorOf(lines: DiffLine[], from: number, to: number, side: DiffSide): NoteAnchor | null {
  const picked = lines.slice(Math.min(from, to), Math.max(from, to) + 1);
  // Removed lines exist only on the old side, whatever side is active.
  const left = side === "left" ? picked.some((line) => line.baseLine != null) : picked.every((line) => line.kind === "del");
  const onSide = picked.filter((line) => (left ? line.baseLine : line.targetLine) != null);
  const last = onSide[onSide.length - 1];
  if (!last) return null;
  const first = onSide[0];
  const numberOf = (line: DiffLine) => (left ? line.baseLine : line.targetLine) as number;
  return {
    side: left ? "left" : "right",
    line: numberOf(last),
    lineEnd: onSide.length > 1 ? numberOf(first) : null,
    text: left ? oldText(last) : last.text,
  };
}
