import type { KeyboardEvent } from "react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { fileIndex, stepIndex } from "./fileTree";
import { diffPageMove, type DiffPageMove } from "./pageDiff";
import type { CaretUnit } from "./caretMoves";
import { requestHelp } from "@/lib/helpEvents";
import { matchesCombo, resolveKeybindings } from "@/lib/keybindings";
import { toggleKeyHints } from "@/lib/keyHints";
import { isEditableTarget, isImeComposing } from "@/lib/utils";

export type PrDiffKeyboardOptions = {
  files: PrChangedFile[];
  selectedFile: PrChangedFile | null;
  isViewed: (file: PrChangedFile) => boolean;
  selectFile: (file: PrChangedFile | undefined) => void;
  toggleViewed: (file: PrChangedFile) => void;
  /** Alt+V: mark the current file viewed and step to the next unviewed file, or finish the review. */
  markViewedAndNext?: (file: PrChangedFile) => void;
  cursor: number | null;
  lineCount: number;
  /** Indexes where each run of changed lines starts. */
  starts: number[];
  moveCursor: (index: number) => void;
  /** ↑ / ↓: step line by line, keeping the column caret where possible. */
  stepLine?: (index: number) => void;
  /** ← / → (Shift to select): move the column caret by one character, or with Ctrl by one word. */
  moveCaret?: (direction: 1 | -1, extend?: boolean, unit?: CaretUnit) => void;
  /** Home / End (Shift to select): move the column caret to the start or end of the line. */
  moveCaretEdge?: (edge: "start" | "end", extend?: boolean) => void;
  /** Ctrl+C / Cmd+C: copy keyboard-selected text when no native DOM selection is active. */
  copySelection?: () => boolean;
  /** Shift+↑ / ↓: select one line further. */
  extendSelection?: (direction: 1 | -1) => void;
  /** Shift+Page Down / Page Up and Ctrl+Shift+Home / End: select that far. */
  extendPage?: (move: DiffPageMove) => void;
  /** Where ↑ / ↓ start from; the cursor without this. */
  lineFrom?: (direction: 1 | -1) => number | null;
  /** Page Down / Page Up / Space / Ctrl+Home / Ctrl+End: scroll the diff and take the cursor along. */
  pageDiff?: (move: DiffPageMove) => void;
  openComposer: () => void;
  /** L: copy the link to the selected lines; Alt+L: to the file. */
  copyLink?: (wholeFile: boolean) => void;
  openFileComposer?: () => void;
  /** R: open the reply box on the thread at the cursor line. */
  replyToThread?: () => void;
  /** Alt+R: resolve or reactivate the thread at the cursor line. */
  toggleResolveThread?: () => void;
  /** E / Alt+E: expand +20 context lines near the cursor, or fold expanded gaps. */
  expandGapNearCursor?: () => void;
  collapseGaps?: () => void;
  openSearch?: () => void;
  /** Ctrl+Shift+F: search across all changed files in the PR. */
  openGlobalSearch?: () => void;
  /** F4 / Shift+F4: the next or previous hit of the PR search, from the code. */
  stepCodeHit?: (delta: 1 | -1) => void;
  /** Alt+U / Alt+W: the unviewed and new-since-review filters. */
  toggleUnviewed?: () => void;
  toggleNew?: () => void;
  openInBrowser: () => void;
  toggleWhitespace: () => void;
  toggleFullFile: () => void;
  toggleSplit: () => void;
  /** Alt+← / Alt+→ in the split view: the half of the row the cursor and comments are on. */
  setSide?: (side: "left" | "right") => void;
  /** ↑ / ↓ where rows are not the lines in order (split view). */
  lineStep?: (direction: 1 | -1) => number | undefined;
  /** ↑ / ↓ from a cursor out of view, or on into the next file; false when the key goes to `next` as usual. */
  stepAway?: (direction: 1 | -1, next: number) => boolean;
  toggleFileList: () => void;
  /** Alt+N / Alt+P: the next or previous comment thread, across files. */
  moveThread: (direction: 1 | -1) => void;
  /** N / P: the next or previous change block, stepping into adjacent files. */
  moveChange?: (direction: 1 | -1) => void;
  focusFilter: () => void;
  /** Opens Go to file with this text; `>` lists the comments. */
  openQuickOpen: (query: string) => void;
  /** Alt+S: send the comments kept for this review. */
  submitReview?: () => void;
  /** Keys of the review tools; true when it was one of them. */
  toolKey?: (key: string, alt: boolean) => boolean;
  close: () => void;
  /** Enter: open or close the hidden closed threads on the cursor line. */
  toggleClosedAtCursor?: () => void;
};

/** The next index in `starts` after (or before) `from`, if any. */
export function nextChange(starts: number[], from: number | null, direction: 1 | -1): number | null {
  if (starts.length === 0) return null;
  if (from == null) return direction === 1 ? starts[0] : starts[starts.length - 1];
  if (direction === 1) return starts.find((start) => start > from) ?? null;
  return [...starts].reverse().find((start) => start < from) ?? null;
}

/**
 * Keys of the file review. They act only when focus is not in a text box, so
 * typing a comment never moves through files. Every key is stopped here so
 * the grid underneath does not react too.
 */
export function usePrDiffKeyboard(options: PrDiffKeyboardOptions) {
  return (event: KeyboardEvent<HTMLElement>) => {
    if (isImeComposing(event)) return;
    if (event.key === "Escape") {
      // A comment box closes itself first (it stops its own Escape).
      event.preventDefault();
      event.stopPropagation();
      options.close();
      return;
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight") && !isEditableTarget(event.target)) {
      event.stopPropagation();
      if (options.setSide) {
        event.preventDefault();
        options.setSide(event.key === "ArrowLeft" ? "left" : "right");
      }
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey &&
        event.key.toLowerCase() === "c" && !isEditableTarget(event.target) && !window.getSelection()?.toString()) {
      if (options.copySelection?.()) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && ["p", "m"].includes(event.key.toLowerCase())) {
      // Go to file, or with Ctrl+M to a comment. Stops the browser's print dialog as well.
      event.preventDefault();
      event.stopPropagation();
      options.openQuickOpen(event.key.toLowerCase() === "m" ? ">" : "");
      return;
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.shiftKey && event.key.toLowerCase() === "f") {
      if (options.openGlobalSearch) {
        event.preventDefault();
        event.stopPropagation();
        options.openGlobalSearch();
        return;
      }
    }
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
      if (options.openSearch) {
        event.preventDefault();
        event.stopPropagation();
        options.openSearch();
        return;
      }
    }
    if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
        event.key.toLowerCase() === "b" && !isEditableTarget(event.target)) {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) options.toggleFileList();
      return;
    }
    // Alt+U / Alt+W also work from the filter box, where its hint offers them.
    if (isEditableTarget(event.target) && !(event.altKey && (event.target as HTMLInputElement).type === "search")) return;
    const alt = event.altKey && !event.ctrlKey && !event.metaKey ? { u: options.toggleUnviewed, w: options.toggleNew }[event.key.toLowerCase()] : undefined;
    if (alt || (event.key === "F4" && !event.ctrlKey && !event.altKey && options.stepCodeHit)) {
      event.preventDefault();
      event.stopPropagation();
      if (alt) alt();
      else options.stepCodeHit!(event.shiftKey ? -1 : 1);
      return;
    }
    const ctrl = event.ctrlKey || event.metaKey;
    const extend = !event.altKey && event.shiftKey && event.key !== " " && options.extendPage ? diffPageMove(event.key, false, ctrl) : null;
    const page = extend ?? (!event.altKey && options.pageDiff ? diffPageMove(event.key, event.shiftKey, ctrl) : null);
    if (page) {
      event.stopPropagation();
      const target = event.target as HTMLElement;
      // Other panels scroll themselves, but a file just opened from the list is what these keys
      // are for. A focused button or link keeps its own Space.
      const inDiff = target === event.currentTarget || !!target.closest("[data-diff-scroll],[data-diff-file]");
      if (!inDiff || (event.key === " " && target.closest("button,a,summary,[role=button]"))) return;
      event.preventDefault();
      if (extend) options.extendPage!(extend);
      else options.pageDiff!(page);
      return;
    }
    if (event.ctrlKey && !event.metaKey && !event.altKey && options.moveCaret && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      event.stopPropagation();
      options.moveCaret(event.key === "ArrowLeft" ? -1 : 1, event.shiftKey, "word");
      return;
    }
    const keys = resolveKeybindings();
    const help = event.key === "F1" || matchesCombo(keys.help, event);
    // Before the Ctrl / Alt and letter branches, as either key may be rebound.
    if ((help || matchesCombo(keys.toggleKeyHints, event)) && !isEditableTarget(event.target)) {
      event.preventDefault();
      event.stopPropagation();
      if (help) requestHelp("file-review");
      else toggleKeyHints();
      return;
    }
    const { files, selectedFile, cursor } = options;
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !isEditableTarget(event.target)) {
      // Alt + a letter is the wider form of the plain key: across files, or for the whole file.
      const letter = event.key.toLowerCase();
      const run: Record<string, (() => void) | undefined> = {
        v: () => { if (selectedFile) options.markViewedAndNext?.(selectedFile); },
        n: () => options.moveThread(1),
        p: () => options.moveThread(-1),
        c: options.openFileComposer,
        r: options.toggleResolveThread,
        s: options.submitReview,
        l: () => options.copyLink?.(true),
        e: options.collapseGaps,
      };
      if (run[letter]) run[letter]();
      else if (!options.toolKey?.(letter, true)) return;
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.shiftKey && /^[a-z]$/i.test(event.key)) {
      event.stopPropagation();
      return;
    }

    const index = fileIndex(files, selectedFile);
    const step = (direction: 1 | -1, line: number) => {
      const next = options.lineStep?.(direction) ?? line;
      if (!options.stepAway?.(direction, next)) (options.stepLine ?? options.moveCursor)(next);
    };
    let handled = true;
    switch (event.key) {
      case "j":
      case "J":
        options.selectFile(files[Math.min(files.length - 1, stepIndex(index, 1))]);
        break;
      case "k":
      case "K":
        options.selectFile(files[Math.max(0, stepIndex(index, -1))]);
        break;
      case "v":
      case "V":
        if (selectedFile) options.toggleViewed(selectedFile);
        break;
      case "r":
      case "R":
        options.replyToThread?.();
        break;
      case "e":
      case "E":
        options.expandGapNearCursor?.();
        break;
      case "n":
      case "N": {
        if (options.moveChange) {
          options.moveChange(1);
          break;
        }
        const target = nextChange(options.starts, cursor, 1);
        if (target != null) options.moveCursor(target);
        break;
      }
      case "p":
      case "P": {
        if (options.moveChange) {
          options.moveChange(-1);
          break;
        }
        const target = nextChange(options.starts, cursor, -1);
        if (target != null) options.moveCursor(target);
        break;
      }
      case "Enter":
        // A focused button or link keeps its own Enter.
        if (event.target === event.currentTarget) options.toggleClosedAtCursor?.();
        else handled = false;
        break;
      case "/":
        options.focusFilter();
        break;
      case "ArrowDown": {
        const from = options.lineFrom ? options.lineFrom(1) : cursor;
        if (event.shiftKey && options.extendSelection) options.extendSelection(1);
        else step(1, Math.min(options.lineCount - 1, (from ?? -1) + 1));
        break;
      }
      case "ArrowUp": {
        const from = options.lineFrom ? options.lineFrom(-1) : cursor;
        if (event.shiftKey && options.extendSelection) options.extendSelection(-1);
        else step(-1, Math.max(0, (from ?? 1) - 1));
        break;
      }
      case "ArrowLeft":
      case "ArrowRight": {
        const dir = event.key === "ArrowLeft" ? -1 : 1;
        if (options.moveCaret) options.moveCaret(dir, event.shiftKey);
        else handled = false;
        break;
      }
      case "Home":
      case "End":
        if (options.moveCaretEdge) options.moveCaretEdge(event.key === "Home" ? "start" : "end", event.shiftKey);
        else handled = false;
        break;
      case "c":
      case "C":
        options.openComposer();
        break;
      case "l":
      case "L":
        options.copyLink?.(false);
        break;
      case "o":
      case "O":
        options.openInBrowser();
        break;
      case "d":
      case "D":
        options.toggleSplit();
        break;
      case "f":
      case "F":
        options.toggleFullFile();
        break;
      case "w":
      case "W":
        options.toggleWhitespace();
        break;
      default:
        handled = options.toolKey?.(event.key.toLowerCase(), false) ?? false;
    }
    if (handled) event.preventDefault();
    // Unhandled letters stop here too, so the app's single-key shortcuts do
    // not act on the views hidden underneath.
    event.stopPropagation();
  };
}

/** The next unviewed file after `current`, wrapping to the top of `files`. */
export function nextUnviewedFile(
  files: PrChangedFile[],
  current: PrChangedFile | null,
  isViewed: (file: PrChangedFile) => boolean,
): PrChangedFile | undefined {
  const index = fileIndex(files, current);
  const rotated = [...files.slice(stepIndex(index, 1)), ...files.slice(0, Math.max(0, Math.ceil(index)))];
  return rotated.find((file) => !isViewed(file));
}

/**
 * Where Alt+N / Alt+P go: the next thread line in this file after the
 * cursor, or else the first (last) thread of the next (previous) file that has
 * one. `fileHasThreads` tells which files qualify, in list order.
 */
export function nextThreadTarget(
  threadLines: number[],
  cursor: number | null,
  direction: 1 | -1,
  files: PrChangedFile[],
  selectedIndex: number,
  fileHasThreads: (file: PrChangedFile) => boolean,
): { line: number } | { file: PrChangedFile; edge: "first" | "last" } | null {
  const sorted = [...threadLines].sort((a, b) => a - b);
  const here =
    direction === 1
      ? sorted.find((line) => cursor == null || line > cursor)
      : [...sorted].reverse().find((line) => cursor == null || line < cursor);
  if (here != null) return { line: here };
  const count = files.length;
  for (let step = 1; step <= count; step += 1) {
    const index = ((stepIndex(selectedIndex, direction * step) % count) + count) % count;
    const file = files[index];
    if (index === selectedIndex) break;
    if (fileHasThreads(file)) return { file, edge: direction === 1 ? "first" : "last" };
  }
  return null;
}

/**
 * Where N / P go: the next (or previous) change block in this file, or else
 * the first (last) change of the next (previous) file in list order.
 */
export function nextChangeTarget(
  starts: number[],
  cursor: number | null,
  direction: 1 | -1,
  files: PrChangedFile[],
  selectedIndex: number,
): { line: number } | { file: PrChangedFile; edge: "first" | "last" } | null {
  const here = nextChange(starts, cursor, direction);
  if (here != null) return { line: here };
  const nextIndex = stepIndex(selectedIndex, direction);
  if (nextIndex >= 0 && nextIndex < files.length) {
    return { file: files[nextIndex], edge: direction === 1 ? "first" : "last" };
  }
  return null;
}
