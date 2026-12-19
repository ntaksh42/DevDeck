import { useMemo, useState } from "react";
import type { PrThread } from "@/lib/azdoCommands";
import { readResultComment, RESULT_COMMENT_ATTR } from "@/components/agent-notes/resultComment";
import type { AnchoredComment } from "./commentVersions";
import type { DiffLine } from "./diffModel";
import type { DiffSide } from "./threadPlacement";

// Notes only this user sees: comments kept until the review is sent, lines to
// come back to, and findings of the automatic review. They are drawn among the
// comment threads, so each one is also given a thread's shape (`noteThreads`).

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
export type Finding = { kind: "finding"; id: string; filePath: string; anchor: NoteAnchor; content: string };
export type ReviewNote = PendingComment | LaterMark | Finding;

type Stored = { pending: PendingComment[]; later: LaterMark[]; dismissed: string[] };
const EMPTY: Stored = { pending: [], later: [], dismissed: [] };
const PREFIX = "prDiffNotes:";

function load(prKey: string): Stored {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFIX + prKey) ?? "null") as Partial<Stored> | null;
    const list = <T,>(value: T[] | undefined): T[] => (Array.isArray(value) ? value : []);
    return raw ? { pending: list(raw.pending), later: list(raw.later), dismissed: list(raw.dismissed) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

/** False when the notes could not be saved, so the caller can say so. */
function save(prKey: string, notes: Stored): boolean {
  try {
    if (notes.pending.length + notes.later.length + notes.dismissed.length === 0) window.localStorage.removeItem(PREFIX + prKey);
    else window.localStorage.setItem(PREFIX + prKey, JSON.stringify(notes));
    return true;
  } catch {
    return false;
  }
}

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** This pull request's private notes, saved as they change. */
export function useReviewNotes(prKey: string) {
  const [notes, setNotes] = useState(() => load(prKey));
  const [saveFailed, setSaveFailed] = useState(false);
  // Read back first: a comment sent after the review was closed is already gone from storage.
  const change = (edit: (current: Stored) => Stored) => {
    const next = edit(load(prKey));
    setSaveFailed(!save(prKey, next));
    setNotes(next);
  };
  return {
    ...notes,
    saveFailed,
    addPending: (note: Omit<PendingComment, "kind" | "id">) =>
      change((all) => ({ ...all, pending: [...all.pending, { ...note, kind: "pending", id: newId() }] })),
    editPending: (id: string, content: string) =>
      change((all) => ({
        ...all,
        pending: all.pending.map((note) => (note.id === id ? { ...note, comment: { ...note.comment, content } } : note)),
      })),
    removePending: (id: string) => change((all) => ({ ...all, pending: all.pending.filter((note) => note.id !== id) })),
    /** Marks the line and gives the mark's id, or takes the mark off when it already has one. */
    toggleLater: (filePath: string, anchor: NoteAnchor): string | null => {
      const isHere = (note: LaterMark) =>
        note.filePath === filePath && note.anchor.side === anchor.side && note.anchor.line === anchor.line;
      const id = notes.later.some(isHere) ? null : newId();
      change((all) => ({
        ...all,
        later: id ? [...all.later, { kind: "later", id, filePath, anchor, note: "" }] : all.later.filter((note) => !isHere(note)),
      }));
      return id;
    },
    editLater: (id: string, note: string) =>
      change((all) => ({ ...all, later: all.later.map((mark) => (mark.id === id ? { ...mark, note } : mark)) })),
    removeLater: (id: string) => change((all) => ({ ...all, later: all.later.filter((mark) => mark.id !== id) })),
    dismissFinding: (id: string) => change((all) => ({ ...all, dismissed: [...all.dismissed, id].slice(-300) })),
  };
}
export type ReviewNotes = ReturnType<typeof useReviewNotes>;

/** The comments an automatic review offers, read from its result HTML. */
export function readFindings(html: string | null | undefined): Finding[] {
  if (!html) return [];
  const doc = new DOMParser().parseFromString(html, "text/html");
  const findings = new Map<string, Finding>();
  for (const link of doc.querySelectorAll(`a[${RESULT_COMMENT_ATTR}]`)) {
    const comment = readResultComment(link);
    if (!comment) continue;
    const id = `${comment.filePath}|${comment.line}|${comment.content}`;
    findings.set(id, {
      kind: "finding",
      id,
      filePath: comment.filePath,
      anchor: { side: "right", line: comment.line, lineEnd: null, text: "" },
      content: comment.content,
    });
  }
  return [...findings.values()];
}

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
    // Findings carry no text; their line is all there is to go by.
    if (anchor.text === "" ? distance !== 0 : lines[index].text !== anchor.text) continue;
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

/** Findings the user has neither sent nor dismissed, and that no thread already makes. */
export function openFindings(findings: Finding[], threads: PrThread[], dismissed: string[], pending: PendingComment[]): Finding[] {
  const said = new Set(threads.flatMap((thread) => thread.comments.map((comment) => comment.content?.trim())));
  const kept = new Set(pending.map((note) => note.comment.content.trim()));
  return findings.filter(
    (finding) => !dismissed.includes(finding.id) && !said.has(finding.content.trim()) && !kept.has(finding.content.trim()),
  );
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
    text: last.text,
  };
}
