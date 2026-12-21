import { useMemo } from "react";
import { intralineChanges, type DiffLine } from "./diffModel";

const ROW: Record<DiffLine["kind"], string> = { context: "", add: "bg-success/10", del: "bg-destructive/10" };
const MARK: Record<DiffLine["kind"], string> = { context: "", add: "rounded-sm bg-success/25", del: "rounded-sm bg-destructive/25" };
const SIGN: Record<DiffLine["kind"], string> = { context: "", add: "+", del: "−" };

/** A few diff lines in a panel or a card: numbers, signs and what changed inside a line. */
export function DiffSnippet({ lines, highlight, label }: { lines: DiffLine[]; highlight?: DiffLine | null; label?: string }) {
  const marks = useMemo(() => intralineChanges(lines), [lines]);
  return (
    <pre aria-label={label} className="overflow-x-auto py-1 font-code text-xs leading-[1.5]">
      {lines.map((line, index) => (
        <div key={index} className={`flex ${ROW[line.kind]} ${line === highlight ? "shadow-[inset_3px_0_0_hsl(var(--primary))]" : ""}`}>
          <span className="w-10 shrink-0 select-none pr-1.5 text-right tabular-nums text-muted-foreground">
            {line.targetLine ?? line.baseLine ?? ""}
          </span>
          <span aria-hidden="true" className={`w-4 shrink-0 select-none text-center font-semibold ${line.kind === "del" ? "text-destructive" : "text-success"}`}>
            {SIGN[line.kind]}
          </span>
          <span className="min-w-0 whitespace-pre-wrap pr-2 [overflow-wrap:anywhere] [tab-size:4]">{marked(line, marks.get(index))}</span>
        </div>
      ))}
    </pre>
  );
}

function marked(line: DiffLine, ranges: [number, number][] | undefined) {
  if (!ranges?.length) return line.text || " ";
  const pieces = [];
  let at = 0;
  for (const [from, to] of ranges) {
    if (from > at) pieces.push(line.text.slice(at, from));
    pieces.push(<span key={from} className={MARK[line.kind]}>{line.text.slice(from, to)}</span>);
    at = to;
  }
  pieces.push(line.text.slice(at));
  return pieces;
}
