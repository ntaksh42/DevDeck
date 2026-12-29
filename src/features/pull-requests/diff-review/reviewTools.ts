import type { PrChangedFile } from "@/lib/azdoCommands";
import type { ReviewPanel } from "./ReviewPanels";
import type { ReviewTool } from "./ReviewToolsMenu";

/** A tool with the plain key that runs it; `key` is null when the key is handled elsewhere or there is none. */
export type KeyedTool = ReviewTool & { key: string | null; shift?: boolean };

/** Every tool of the review: the keyboard runs them all, the Tools menu lists the grouped ones. */
export function reviewTools(input: {
  panel: ReviewPanel | null;
  setPanel: (panel: ReviewPanel | null) => void;
  counts: { later: number };
  /** There is a line under the cursor. */
  canMark: boolean;
  markdown: boolean;
  counterpart: PrChangedFile | null;
  newPush: boolean;
  canStep: boolean;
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
  togglePrComments?: () => void;
  /** Null without reviewers to show. */
  toggleVotes?: (() => void) | null;
  stepCommit: (direction: 1 | -1) => void;
}): KeyedTool[] {
  const { counts, canMark, counterpart } = input;
  // Tools that a header button or the View menu also offers stay out of the Tools menu (no group).
  return [
    { group: "This line", label: "Definition", keys: "F12", key: null, disabled: !canMark, run: input.openDefinition },
    { group: "This line", label: "Callers", keys: "Shift+F12", key: null, disabled: !canMark, run: input.openCallers },
    { group: "This line", label: "Line history", keys: "H", key: "h", disabled: !canMark, run: input.openHistory },
    { group: "This line", label: "Ask the agent about the lines", keys: "I", key: "i", disabled: !canMark, run: input.askAgent },
    { group: "This line", label: "Check this line later", keys: "B", key: "b", disabled: !canMark, run: input.toggleLater },
    { group: "Across files", label: "Repeated changes", keys: "X", key: "x", run: () => input.setPanel({ kind: "repeated" }) },
    { group: "Across files", label: "Show new changes", keys: "", key: null, disabled: !input.newPush, run: input.showNewPush },
    { group: "Across files", label: "C# / C++ dependencies", keys: "Shift+U", key: "u", shift: true, run: () => input.setPanel({ kind: "graph" }) },
    { group: "My notes", label: "My comments: then and now", keys: "", key: null, run: () => input.setPanel({ kind: "mine" }) },
    { group: "My notes", label: "Lines to check later", keys: "Shift+B", key: "b", shift: true, count: counts.later, run: () => input.setPanel({ kind: "later" }) },
    { label: "Switch between code and test", keys: "T", key: "t", disabled: !counterpart, run: input.openCounterpart },
    { label: "Rendered Markdown", keys: "G", key: "g", disabled: !input.markdown, run: input.toggleRendered },
    { label: "All files on one page", keys: "A", key: "a", run: input.toggleAllFiles },
    { label: "Fold comments to one line", keys: "Z", key: "z", run: input.toggleFoldComments },
    { label: "Show or hide closed comments", keys: "Q", key: "q", run: input.toggleClosed },
    { group: "My notes", label: "PR comments", keys: "Shift+M", key: "m", shift: true, run: () => input.togglePrComments?.() },
    { label: "Reviewer votes", keys: "Y", key: "y", disabled: !input.toggleVotes, run: () => input.toggleVotes?.() },
    { label: "Previous commit", keys: ",", key: ",", disabled: !input.canStep, run: () => input.stepCommit(-1) },
    { label: "Next commit", keys: ".", key: ".", disabled: !input.canStep, run: () => input.stepCommit(1) },
  ];
}

/** Runs the tool behind a key; true when the key belongs to one, also while it is disabled. */
export function toolForKey(tools: KeyedTool[], key: string, shift: boolean): boolean {
  const tool = tools.find((candidate) => candidate.key === key && !!candidate.shift === shift);
  if (!tool) return false;
  if (!tool.disabled) tool.run();
  return true;
}
