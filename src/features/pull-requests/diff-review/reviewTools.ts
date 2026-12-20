import type { PrChangedFile } from "@/lib/azdoCommands";
import type { MovedBlock } from "./crossFile";
import type { ReviewPanel } from "./ReviewPanels";
import type { ReviewTool } from "./ReviewToolsMenu";

/** A tool with the plain key that runs it; `key` is null when the key is handled elsewhere. */
export type KeyedTool = ReviewTool & { key: string | null; shift?: boolean };

/** Every tool of the review: the menu lists them and the keyboard runs them from the same table. */
export function reviewTools(input: {
  panel: ReviewPanel | null;
  setPanel: (panel: ReviewPanel | null) => void;
  counts: { pending: number; later: number; moved: number };
  /** There is a line under the cursor. */
  canMark: boolean;
  markdown: boolean;
  counterpart: PrChangedFile | null;
  newPush: boolean;
  canStep: boolean;
  movedHere: () => MovedBlock | undefined;
  toggleLater: () => void;
  openHistory: () => void;
  openDefinition: () => void;
  openCallers: () => void;
  openCounterpart: () => void;
  askAgent: () => void;
  toggleRendered: () => void;
  toggleAllFiles: () => void;
  toggleFoldComments: () => void;
  showNewPush: () => void;
  toggleClosed: () => void;
  stepCommit: (direction: 1 | -1) => void;
  submitReview: () => void;
}): KeyedTool[] {
  const { counts, canMark, counterpart } = input;
  return [
    { label: "My comments: then and now", keys: "M", key: "m", run: () => input.setPanel({ kind: "mine" }) },
    { label: "Submit review", keys: "Shift+S", key: null, count: counts.pending, run: input.submitReview },
    { label: "Check this line later", keys: "B", key: "b", disabled: !canMark, run: input.toggleLater },
    { label: "Lines to check later", keys: "Shift+B", key: "b", shift: true, count: counts.later, run: () => input.setPanel({ kind: "later" }) },
    { label: "Ask the agent about the lines", keys: "I", key: "i", disabled: !canMark, run: input.askAgent },
    { label: "Moved code", keys: "D", key: "d", count: counts.moved, run: () => input.setPanel({ kind: "moved", initial: input.movedHere() }) },
    { label: "Repeated changes", keys: "X", key: "x", run: () => input.setPanel({ kind: "repeated" }) },
    { label: "Line history", keys: "H", key: "h", disabled: !canMark, run: input.openHistory },
    { label: "Definition", keys: "F12", key: null, disabled: !canMark, run: input.openDefinition },
    { label: "Callers", keys: "Shift+F12", key: null, disabled: !canMark, run: input.openCallers },
    { label: counterpart ? "Switch between code and test" : "No matching test in this PR", keys: "T", key: "t", disabled: !counterpart, run: input.openCounterpart },
    { label: "Rendered Markdown", keys: "G", key: "g", disabled: !input.markdown, run: input.toggleRendered },
    { label: "All files on one page", keys: "A", key: "a", run: input.toggleAllFiles },
    { label: "Fold comments to one line", keys: "Z", key: "z", run: input.toggleFoldComments },
    { label: "Show or hide closed comments", keys: "Q", key: "q", run: input.toggleClosed },
    { label: "Previous commit", keys: ",", key: ",", disabled: !input.canStep, run: () => input.stepCommit(-1) },
    { label: "Next commit", keys: ".", key: ".", disabled: !input.canStep, run: () => input.stepCommit(1) },
    { label: "Show new changes", keys: "U", key: "u", disabled: !input.newPush, run: input.showNewPush },
  ];
}

/** Runs the tool behind a key; true when the key belongs to one, also while it is disabled. */
export function toolForKey(tools: KeyedTool[], key: string, shift: boolean): boolean {
  const tool = tools.find((candidate) => candidate.key === key && !!candidate.shift === shift);
  if (!tool) return false;
  if (!tool.disabled) tool.run();
  return true;
}
