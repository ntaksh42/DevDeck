/** Runs listed under a pipeline before "Show more". */
export const PEEK_RUN_COUNT = 3;

// Panel widths at which each optional column fits beside a readable name.
const BRANCH_MIN_WIDTH = 560;
const SPARK_MIN_WIDTH = 620;

export type BoardColumns = { showBranch: boolean; showSpark: boolean; template: string };

/**
 * The columns the board header and every pipeline row share. Narrow panels drop
 * the history cells first, then the branch, so the name stays readable.
 * Width 0 means "not measured yet" and shows everything.
 */
export function boardColumns(width: number): BoardColumns {
  const showBranch = width === 0 || width >= BRANCH_MIN_WIDTH;
  const showSpark = width === 0 || width >= SPARK_MIN_WIDTH;
  const template = [
    "minmax(0,1fr)",
    showBranch ? "80px" : null,
    "88px",
    showSpark ? "62px" : null,
    "56px",
    "92px",
    "44px",
  ].filter(Boolean).join(" ");
  return { showBranch, showSpark, template };
}
