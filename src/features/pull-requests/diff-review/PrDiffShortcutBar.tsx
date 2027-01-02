import { composerKeyHints, type KeyHint, KeyHintItems, useFocusedElement } from "@/components/KeyHintList";
import { Kbd } from "@/components/ShortcutHint";
import { requestHelp } from "@/lib/helpEvents";
import { toggleKeyHints, useKeyHintsEnabled } from "@/lib/keyHints";
import { isEditableTarget } from "@/lib/utils";

/** Core daily shortcuts only (all others live in Help via F1). */
const SHORTCUTS: KeyHint[] = [
  { keys: ["J", "K"], label: "File" },
  { keys: ["N", "P"], label: "Change" },
  { keys: ["V", "Alt+V"], label: "Viewed" },
  { keys: ["C"], label: "Comment" },
  { keys: ["R"], label: "Reply" },
  { keys: ["Ctrl+P"], label: "Go to file" },
  { keys: ["Ctrl+M"], label: "Find comment" },
  { keys: ["/"], label: "Filter" },
  { keys: ["Ctrl+Shift+F"], label: "Search PR" },
  { keys: ["Alt+J", "Alt+K"], label: "Next / previous PR" },
];

/** The boxes with keys of their own, by their `data-key-hints`. */
const BOX_HINTS: Record<string, KeyHint[]> = {
  filter: [{ keys: ["↑", "↓"], label: "Pick a file" }, { keys: ["Enter"], label: "Open" }, { keys: ["Esc"], label: "Clear, then back to the diff" }],
  find: [{ keys: ["Enter"], label: "Next" }, { keys: ["Shift+Enter"], label: "Previous" }, { keys: ["Esc"], label: "Close" }],
};

/** What the keys do where the focus is: in a text box, the letters type. */
function hintsFor(focused: Element | null): KeyHint[] {
  if (!isEditableTarget(focused) || focused?.matches("select, [type=checkbox], [type=radio]")) return SHORTCUTS;
  const box = focused as HTMLElement;
  return composerKeyHints(box) ?? BOX_HINTS[box.dataset.keyHints ?? ""] ?? [{ keys: ["Esc"], label: "Close" }];
}

function KeyHints() {
  return <KeyHintItems hints={hintsFor(useFocusedElement())} />;
}

const BUTTON = "shrink-0 rounded px-1 hover:bg-accent hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";

/** One line of key hints, as many as fit whole (all are in the app's Help), and the open comment count. */
export function PrDiffShortcutBar({ unresolved, onNextUnresolved }: {
  unresolved: number;
  onNextUnresolved: () => void;
}) {
  // The row stays without the hints, so that the diff does not move.
  const showHints = useKeyHintsEnabled();
  return (
    <footer className="flex h-8 shrink-0 items-center gap-x-3.5 whitespace-nowrap border-t border-border bg-card px-3 text-xs text-muted-foreground">
      {/* One row high: hints that do not fit wrap out of sight instead of being cut. */}
      <div data-key-hint-row className="flex h-5 min-w-0 flex-1 flex-wrap items-center gap-x-3.5 overflow-hidden leading-5">
        {showHints ? <KeyHints /> : null}
      </div>
      <button type="button" onClick={toggleKeyHints} className={BUTTON}>
        <Kbd>?</Kbd> {showHints ? "Hide hints" : "Show hints"}
      </button>
      <button type="button" onClick={() => requestHelp("file-review")} className={BUTTON}>
        <Kbd>F1</Kbd> All keys
      </button>
      <button
        type="button"
        disabled={unresolved === 0}
        onClick={onNextUnresolved}
        title="Go to the next active comment (Alt+N / Alt+P)"
        className="inline-flex h-6 shrink-0 items-center rounded border border-input bg-field px-2 text-link hover:bg-accent disabled:border-transparent disabled:bg-transparent disabled:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      >
        {unresolved} active {unresolved === 1 ? "comment" : "comments"}{unresolved > 0 ? " →" : ""}
      </button>
    </footer>
  );
}
