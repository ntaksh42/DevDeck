import { buildDiffLines, type DiffLine } from "./diffModel";
import type { MovedBlock, RepeatedChange, RepeatedLine } from "./crossFile";
import { DiffSnippet } from "./DiffSnippet";
import type { DiffCorpusState } from "./useDiffCorpus";
import { PlaceLabel, ReviewSidePanel } from "./ReviewSidePanel";

const reading = (corpus: DiffCorpusState) =>
  !corpus.done ? "Reading the changed files…" : corpus.partial ? "Some files could not be read and are left out." : undefined;

export const blockKey = (block: MovedBlock) => `${block.from.path}:${block.from.start}`;

function textOf(corpus: DiffCorpusState, side: MovedBlock["from"], kind: DiffLine["kind"]): string {
  const lines = (corpus.lines.get(side.path) ?? []).slice(side.start, side.end + 1);
  return lines.filter((line) => line.kind === kind).map((line) => `${line.text}\n`).join("");
}

/** The moved code compared with itself, so only what changed on the way stands out. */
export function movedBlockLines(corpus: DiffCorpusState, block: MovedBlock): DiffLine[] {
  const first = (side: MovedBlock["from"], key: "baseLine" | "targetLine") => corpus.lines.get(side.path)?.[side.start]?.[key] ?? 1;
  const oldStart = first(block.from, "baseLine");
  const newStart = first(block.to, "targetLine");
  return buildDiffLines(textOf(corpus, block.from, "del"), textOf(corpus, block.to, "add"), { ignoreWhitespace: true }).map((line) => ({
    ...line,
    baseLine: line.baseLine == null ? null : line.baseLine + oldStart - 1,
    targetLine: line.targetLine == null ? null : line.targetLine + newStart - 1,
  }));
}

/** Code that went from one file to another (D). */
export function MovedCodePanel({
  corpus,
  blocks,
  initial,
  onOpen,
  onClose,
}: {
  corpus: DiffCorpusState;
  blocks: MovedBlock[];
  initial?: MovedBlock;
  onOpen: (path: string, lineIndex: number) => void;
  onClose: () => void;
}) {
  const lineOf = (side: MovedBlock["from"]) => {
    const line = corpus.lines.get(side.path)?.[side.start];
    return line?.targetLine ?? line?.baseLine;
  };
  return (
    <ReviewSidePanel
      title="Moved code"
      items={blocks}
      keyOf={blockKey}
      initialKey={initial && blockKey(initial)}
      emptyText={corpus.done ? "No code moved between files." : "Looking for moved code…"}
      status={reading(corpus)}
      hint="↑ ↓ select · Enter go to the new place · O go to the old place · Esc close"
      onOpen={(block) => onOpen(block.to.path, block.to.start)}
      onClose={onClose}
      onKey={(key, block) => {
        if (key !== "o") return false;
        onOpen(block.from.path, block.from.start);
        return true;
      }}
      renderRow={(block) => (
        <>
          <span className="flex min-w-0 items-center gap-1.5">
            <PlaceLabel path={block.from.path} line={lineOf(block.from)} />
            <span aria-label="moved to">→</span>
            <PlaceLabel path={block.to.path} line={lineOf(block.to)} />
          </span>
          <span className="text-muted-foreground">
            {block.lines} lines · {block.changed === 0 ? "nothing changed" : `${block.changed} changed on the way`}
          </span>
        </>
      )}
      renderDetail={(block) => <DiffSnippet lines={movedBlockLines(corpus, block)} label="Moved code, before and after" />}
    />
  );
}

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
          <span className="min-w-0 truncate font-mono">{line.text.trim()}</span>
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
          <span className="flex min-w-0 items-center gap-1.5 font-mono">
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
