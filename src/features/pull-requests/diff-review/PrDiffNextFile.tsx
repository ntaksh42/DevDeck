import type { PrChangedFile } from "@/lib/azdoCommands";
import { nextUnviewedFile } from "./usePrDiffKeyboard";

/** The line after a file's diff: marks the file viewed and opens the next one left to read (Shift+V). */
export function PrDiffNextFile({
  file,
  files,
  stats,
  isViewed,
  onNext,
}: {
  file: PrChangedFile;
  files: PrChangedFile[];
  stats: ReadonlyMap<string, { added: number; removed: number }>;
  isViewed: (file: PrChangedFile) => boolean;
  onNext: () => void;
}) {
  const next = nextUnviewedFile(files, file, isViewed);
  const viewed = isViewed(file);
  if (!next && viewed) return <p className="sticky left-0 w-fit px-3 py-3 text-xs text-muted-foreground">All files viewed</p>;
  const left = files.filter((candidate) => candidate.path !== file.path && !isViewed(candidate)).length;
  const counts = next ? stats.get(next.path) : undefined;
  return (
    <div className="sticky left-0 flex w-fit max-w-full items-center gap-2 px-3 py-3 text-xs">
      <button
        type="button"
        onClick={onNext}
        title={next ? `Open ${next.path} (Shift+V)` : "Mark this file viewed (Shift+V)"}
        className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-md border border-input bg-field px-2.5 hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="shrink-0">{viewed ? "Next unviewed" : next ? "Mark viewed and open" : "Mark viewed"}</span>
        {next ? <span className="truncate font-mono font-medium">{next.path.split("/").pop()}</span> : null}
        <kbd className="shrink-0 rounded-sm border border-border bg-muted px-1 font-mono text-2xs text-muted-foreground">Shift+V</kbd>
      </button>
      {counts ? (
        <span className="shrink-0 tabular-nums">
          <span className="text-success">+{counts.added}</span> <span className="text-destructive">−{counts.removed}</span>
        </span>
      ) : null}
      <span className="shrink-0 text-muted-foreground">{left > 0 ? `${left} left after this` : "Last file"}</span>
    </div>
  );
}
