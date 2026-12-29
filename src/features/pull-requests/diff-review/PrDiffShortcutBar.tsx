import { Fragment, useEffect, useState, type ReactNode } from "react";
import { requestHelp } from "@/lib/helpEvents";
import { isEditableTarget } from "@/lib/utils";

type Hint = { keys: string[]; label: string };

/** Core daily shortcuts only (all others live in Help via ?). */
const SHORTCUTS: Hint[] = [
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
const BOX_HINTS: Record<string, Hint[]> = {
  filter: [{ keys: ["↑", "↓"], label: "Pick a file" }, { keys: ["Enter"], label: "Open" }, { keys: ["Esc"], label: "Clear, then back to the diff" }],
  find: [{ keys: ["Enter"], label: "Next" }, { keys: ["Shift+Enter"], label: "Previous" }, { keys: ["Esc"], label: "Close" }],
};

/** What the keys do where the focus is: in a text box, the letters type. */
function hintsFor(focused: Element | null): Hint[] {
  if (!isEditableTarget(focused) || focused?.matches("select, [type=checkbox], [type=radio]")) return SHORTCUTS;
  const box = focused as HTMLElement;
  // A comment box says what its keys do (CommentComposer).
  const own = box.closest<HTMLElement>("[data-composer-keys]")?.dataset.composerKeys;
  if (own) return JSON.parse(own) as Hint[];
  return BOX_HINTS[box.dataset.keyHints ?? ""] ?? [{ keys: ["Esc"], label: "Close" }];
}

function useKeyHints(): Hint[] {
  const [hints, setHints] = useState(SHORTCUTS);
  useEffect(() => {
    const refresh = () => setHints(hintsFor(document.activeElement));
    refresh();
    // On focusout the focus has not arrived anywhere yet, and it may arrive nowhere.
    let timer = 0;
    const onLeave = () => { window.clearTimeout(timer); timer = window.setTimeout(refresh, 0); };
    document.addEventListener("focusin", refresh);
    document.addEventListener("focusout", onLeave);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("focusin", refresh);
      document.removeEventListener("focusout", onLeave);
    };
  }, []);
  return hints;
}

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-sm border border-border bg-muted px-1 font-mono text-2xs text-foreground">{children}</kbd>;
}

function KeyHints() {
  return useKeyHints().map((hint) => (
    <span key={hint.label} className="h-5">
      {hint.keys.map((key) => (
        <Fragment key={key}>
          <Kbd>{key}</Kbd>{" "}
        </Fragment>
      ))}
      {hint.label}
    </span>
  ));
}

/** One line of key hints, as many as fit whole (all are in the app's Help), and the open comment count. */
export function PrDiffShortcutBar({ showHints, unresolved, onNextUnresolved }: {
  /** The View menu's Key hints; the row stays, so that the diff does not move. */
  showHints: boolean;
  unresolved: number;
  onNextUnresolved: () => void;
}) {
  return (
    <footer className="flex h-8 shrink-0 items-center gap-x-3.5 whitespace-nowrap border-t border-border bg-card px-3 text-xs text-muted-foreground">
      {/* One row high: hints that do not fit wrap out of sight instead of being cut. */}
      <div data-key-hint-row className="flex h-5 min-w-0 flex-1 flex-wrap items-center gap-x-3.5 overflow-hidden leading-5">
        {showHints ? <KeyHints /> : null}
      </div>
      <button
        type="button"
        onClick={() => requestHelp("file-review")}
        className="shrink-0 rounded px-1 hover:bg-accent hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Kbd>?</Kbd> All keys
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
