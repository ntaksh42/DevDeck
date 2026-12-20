import type { DiffLine } from "./diffModel";
import type { ElsewhereLine } from "./crossFile";

/** Remarks after a line's code. CSS draws the text, so it is neither copied nor counted in comment columns. */
export function LineEndMarks({ line, moved }: { line: DiffLine; moved?: ElsewhereLine }) {
  const was = line.kind === "add" ? moved?.edit?.was : null;
  return (
    <>
      {was ? (
        <span
          role="img"
          aria-label={`Was ${was} before the move`}
          data-was={was}
          className="ml-3 select-none rounded bg-destructive/10 px-1 text-2xs text-destructive before:content-['was_'_attr(data-was)]"
        />
      ) : null}
      {line.noNewline ? (
        <span
          role="img"
          aria-label="No newline at end of file"
          title="No newline at end of file"
          className="ml-2 select-none rounded bg-warning/15 px-1 font-sans text-2xs text-warning before:content-['No_newline_at_end']"
        />
      ) : null}
    </>
  );
}
