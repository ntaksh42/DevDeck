import type { ReactNode } from "react";

/**
 * Left padding that puts a section's text under its heading's text (band,
 * padding, chevron, gap). Boxes such as comments and inputs keep the band edge.
 */
export const PREVIEW_TEXT_INSET = "pl-[1.65rem]";

export function PreviewBand({ action, children }: { action?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-2 my-1 flex flex-wrap items-center gap-1 border-b border-l-4 border-border border-l-primary bg-card px-1.5 py-0.5 text-sm font-semibold leading-5 text-foreground">
      <h3 className="min-w-0 flex-auto truncate">{children}</h3>
      {action ? <div className="shrink-0 normal-case">{action}</div> : null}
    </div>
  );
}
