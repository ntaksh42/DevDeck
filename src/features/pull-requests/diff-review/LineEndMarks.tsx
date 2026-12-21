import type { DiffLine } from "./diffModel";

/** Remarks after a line's code. CSS draws the text, so it is neither copied nor counted in comment columns. */
export function LineEndMarks({ line }: { line: DiffLine }) {
  return line.noNewline ? (
    <span
      role="img"
      aria-label="No newline at end of file"
      title="No newline at end of file"
      className="ml-2 select-none rounded bg-warning/15 px-1 font-sans text-2xs text-warning before:content-['No_newline_at_end']"
    />
  ) : null;
}
