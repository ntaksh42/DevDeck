import { PR_MARKS, togglePrMark, useShownPrMarks } from "./prMarkSettings";

/** Checkboxes in the Columns menu for the pull request marks on grid rows. */
export function PrMarkSection() {
  const shown = useShownPrMarks();
  return (
    <div role="group" aria-label="Pull request marks" className="border-t border-border py-1">
      <div className="px-2 py-1 text-xs font-semibold text-foreground">Pull request marks</div>
      {PR_MARKS.map((mark) => (
        <label
          key={mark}
          className="flex cursor-pointer select-none items-center justify-between gap-2 rounded px-2 py-1 text-xs hover:bg-secondary"
        >
          <span className="flex-1">{mark}</span>
          <input
            type="checkbox"
            data-colvis-item="true"
            aria-label={mark}
            checked={shown(mark)}
            onChange={() => togglePrMark(mark)}
            className="h-3 w-3"
          />
        </label>
      ))}
    </div>
  );
}
