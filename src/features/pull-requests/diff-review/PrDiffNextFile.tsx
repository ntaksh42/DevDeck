import type { PrChangedFile } from "@/lib/azdoCommands";
import { nextUnviewedFile } from "./usePrDiffKeyboard";

export function PrDiffNextFile({
  file,
  files,
  isViewed,
  tight = false,
  onNext,
}: {
  file: PrChangedFile;
  files: PrChangedFile[];
  isViewed: (file: PrChangedFile) => boolean;
  /** No room for the key hint. */
  tight?: boolean;
  onNext: () => void;
}) {
  const next = nextUnviewedFile(files, file, isViewed);
  const viewed = isViewed(file);
  if (!next && viewed) return null;
  return (
    <button
      type="button"
      onClick={onNext}
      title={next ? `Open ${next.path} (Shift+V)` : "Mark this file viewed (Shift+V)"}
      className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-primary/40 bg-primary/10 px-2 text-xs text-link hover:bg-primary/20"
    >
      {viewed ? "Next unviewed" : next ? "Viewed & next" : "Mark viewed"}{next && " →"}
      {tight ? null : <kbd className="hidden rounded border border-border bg-muted px-1 text-2xs xl:inline">Shift+V</kbd>}
    </button>
  );
}
