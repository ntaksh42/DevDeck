import type { ReactNode } from "react";

/** A pull request label. `children` holds what can be done with it, such as removing it. */
export function LabelChip({ name, children }: { name: string; children?: ReactNode }) {
  return (
    <span className="inline-flex max-w-full items-center gap-0.5 rounded border border-transparent bg-violet-100 px-1.5 py-0.5 text-2xs text-violet-800 dark:bg-violet-950 dark:text-violet-200 [overflow-wrap:anywhere]">
      {name}
      {children}
    </span>
  );
}
