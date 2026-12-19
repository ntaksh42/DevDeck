import type { KeyboardEvent } from "react";
import type { PrChangedFile } from "@/lib/azdoCommands";
import { isEditableTarget, isImeComposing } from "@/lib/utils";

export type PrDiffKeyboardOptions = {
  files: PrChangedFile[];
  selectedFile: PrChangedFile | null;
  isViewed: (file: PrChangedFile) => boolean;
  selectFile: (file: PrChangedFile | undefined) => void;
  toggleViewed: (file: PrChangedFile) => void;
  cursor: number | null;
  lineCount: number;
  /** Indexes where each run of changed lines starts. */
  starts: number[];
  moveCursor: (index: number) => void;
  openComposer: () => void;
  openInBrowser: () => void;
  toggleWhitespace: () => void;
  close: () => void;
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
    if (isEditableTarget(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;

    const { files, selectedFile, cursor } = options;
    const index = selectedFile ? files.findIndex((file) => file.path === selectedFile.path) : -1;
    let handled = true;
    switch (event.key) {
      case "j":
      case "J":
        options.selectFile(files[Math.min(files.length - 1, index + 1)]);
        break;
      case "k":
      case "K":
        options.selectFile(files[Math.max(0, index - 1)]);
        break;
      case "]": {
        // The next unviewed file after this one, wrapping to the top.
        const rotated = [...files.slice(index + 1), ...files.slice(0, Math.max(0, index))];
        options.selectFile(rotated.find((file) => !options.isViewed(file)));
        break;
      }
      case "v":
      case "V":
        if (selectedFile) options.toggleViewed(selectedFile);
        break;
      case "n":
      case "N": {
        const target = nextChange(options.starts, cursor, 1);
        if (target != null) options.moveCursor(target);
        break;
      }
      case "p":
      case "P": {
        const target = nextChange(options.starts, cursor, -1);
        if (target != null) options.moveCursor(target);
        break;
      }
      case "ArrowDown":
        options.moveCursor(Math.min(options.lineCount - 1, (cursor ?? -1) + 1));
        break;
      case "ArrowUp":
        options.moveCursor(Math.max(0, (cursor ?? 1) - 1));
        break;
      case "c":
      case "C":
        options.openComposer();
        break;
      case "o":
      case "O":
        options.openInBrowser();
        break;
      case "w":
      case "W":
        options.toggleWhitespace();
        break;
      default:
        handled = false;
    }
    if (handled) event.preventDefault();
    // Unhandled letters stop here too, so the app's single-key shortcuts do
    // not act on the views hidden underneath.
    event.stopPropagation();
  };
}
