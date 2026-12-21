import type { RepeatedChange, RepeatedLine } from "./crossFile";
import type { DiffCorpusState } from "./useDiffCorpus";
import { PlaceLabel, ReviewSidePanel } from "./ReviewSidePanel";

const reading = (corpus: DiffCorpusState) =>
  !corpus.done ? "Reading the changed files…" : corpus.partial ? "Some files could not be read and are left out." : undefined;

/** One replacement made in many places, with the lines that also changed in another way (X). */
export function RepeatedChangesPanel({
  corpus,
  groups,
  dimmed,
  onDimmed,
  onOpen,
  onClose,
}: {
  corpus: DiffCorpusState;
  groups: RepeatedChange[];
  dimmed: boolean;
  onDimmed: (value: boolean) => void;
  onOpen: (path: string, lineIndex: number) => void;
  onClose: () => void;
}) {
  const keyOf = (group: RepeatedChange) => `${group.before}\u0000${group.after}`;
  const lines = (title: string, list: RepeatedLine[]) => (
    <section className="border-b border-border/60 py-1">
      <h3 className="px-2.5 py-1 font-medium">{title} · {list.length}</h3>
      {list.map((line) => (
        <button
          key={`${line.path}:${line.index}`}
          type="button"
          onClick={() => onOpen(line.path, line.index)}
          className="flex w-full items-baseline gap-2 px-2.5 py-0.5 text-left hover:bg-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
        >
          <span className="max-w-[40%] shrink-0 truncate text-muted-foreground"><PlaceLabel path={line.path} line={line.line} /></span>
          <span className="min-w-0 truncate font-code">{line.text.trim()}</span>
        </button>
      ))}
    </section>
  );
  return (
    <ReviewSidePanel
      title="Repeated changes"
      items={groups}
      keyOf={keyOf}
      emptyText={corpus.done ? "No replacement is made on three or more lines." : "Looking for repeated changes…"}
      status={reading(corpus)}
      hint="↑ ↓ select · Enter first line to check · Tab into the lines · Esc close"
      actions={
        <label className="flex items-center gap-1.5" title="Fades the lines where a repeated change is the only change">
          <input type="checkbox" checked={dimmed} onChange={(event) => onDimmed(event.target.checked)} />
          Dim in diff
        </label>
      }
      onOpen={(group) => {
        const line = group.mixed[0] ?? group.plain[0];
        onOpen(line.path, line.index);
      }}
      onClose={onClose}
      renderRow={(group) => (
        <>
          <span className="flex min-w-0 items-center gap-1.5 font-code">
            <span className="truncate text-destructive">{group.before}</span>→<span className="truncate text-success">{group.after}</span>
          </span>
          <span className="text-muted-foreground">
            {group.plain.length + group.mixed.length} lines
            {group.mixed.length > 0 ? <strong className="text-warning"> · {group.mixed.length} with other changes</strong> : null}
          </span>
        </>
      )}
      renderDetail={(group) => (
        <>
          {group.mixed.length > 0 ? lines("Also changed in another way", group.mixed) : null}
          {lines("Only this change", group.plain)}
        </>
      )}
    />
  );
}
