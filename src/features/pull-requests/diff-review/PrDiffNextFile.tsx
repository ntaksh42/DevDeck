import type { PrChangedFile } from "@/lib/azdoCommands";
import { nextUnviewedFile } from "./usePrDiffKeyboard";

/** Viewed and the way on in one control: the next unviewed file, or after the last one the end of the review. */
export function PrDiffNextFile({
  file,
  files,
  isViewed,
  tight = false,
  waiting = false,
  canFinish,
  onToggle,
  onNext,
}: {
  file: PrChangedFile;
  files: PrChangedFile[];
  isViewed: (file: PrChangedFile) => boolean;
  /** No room for the key hints. */
  tight?: boolean;
  /** The file is still loading: what was not on screen is not to be marked. */
  waiting?: boolean;
  /** Every other file of the pull request is viewed, also the ones outside the filter. */
  canFinish: boolean;
  onToggle: () => void;
  /** Mark this file viewed and go on. */
  onNext: () => void;
}) {
  const next = nextUnviewedFile(files, file, isViewed);
  const viewed = isViewed(file);
  const kbd = "rounded-sm border border-border bg-muted px-1 font-mono text-2xs text-muted-foreground";
  const label = next ? "Next file" : canFinish ? "Finish review" : "Mark viewed";
  const title = `${next ? `Mark viewed and open ${next.path}` : canFinish ? "Mark viewed and open Submit review" : "Mark this file viewed"} (Shift+V)`;
  return (
    <div className="inline-flex h-7 shrink-0 overflow-hidden whitespace-nowrap rounded-md border border-input text-xs">
      <label className="flex items-center gap-1.5 bg-field px-2 hover:bg-accent" title="Toggle viewed (V)">
        <input type="checkbox" checked={viewed} onChange={onToggle} />
        Viewed {tight ? null : <kbd className={kbd}>V</kbd>}
      </label>
      {next || canFinish || !viewed ? (
        <button
          type="button"
          aria-disabled={waiting || undefined}
          onClick={() => { if (!waiting) onNext(); }}
          title={title}
          className="inline-flex items-center gap-1 border-l border-input bg-primary/10 px-2 text-link hover:bg-primary/20 focus-visible:-outline-offset-2 aria-disabled:opacity-60"
        >
          {label}{next || canFinish ? " →" : ""}
          {tight ? null : <kbd className={`hidden xl:inline ${kbd}`}>Shift+V</kbd>}
        </button>
      ) : null}
    </div>
  );
}
