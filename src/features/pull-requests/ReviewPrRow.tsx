import { Fragment, forwardRef } from 'react';
import type { ReviewPullRequestSummary } from '@/lib/azdoCommands';
import { focusPrimaryPreview } from '@/lib/utils';
import { openExternalUrl } from '@/lib/openExternal';
import { renderPrCell } from './myReviewsCells';
import { PR_GRID_ROW_HEIGHT, type SortKey } from './myReviewsTypes';
import { gridRowStateClass } from '@/lib/gridRowState';

type ReviewPrRowProps = {
  pr: ReviewPullRequestSummary;
  selected: boolean;
  focused: boolean;
  returned: boolean;
  updated?: boolean;
  columnTemplate: string;
  visibleColumns: SortKey[];
  staleThresholdDays: number;
  onSelect: (event: { shiftKey: boolean; ctrlKey: boolean }) => void;
};

export const ReviewPrRow = forwardRef<HTMLDivElement, ReviewPrRowProps>(
  (
    {
      pr,
      selected,
      focused,
      returned,
      updated = false,
      columnTemplate,
      visibleColumns,
      staleThresholdDays,
      onSelect,
    },
    ref,
  ) => {
    const createdTime = new Date(pr.creationDate).getTime();
    const isStale = Number.isFinite(createdTime)
      ? Math.floor((Date.now() - createdTime) / 86_400_000) >= staleThresholdDays
      : false;
    return (
      <div
        ref={ref}
        tabIndex={focused ? 0 : -1}
        role="row"
        aria-selected={selected}
        onClick={(e) => onSelect({ shiftKey: e.shiftKey, ctrlKey: e.ctrlKey || e.metaKey })}
        onKeyDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) {
            return;
          }
          // Shift+Enter is the list's: it opens the failed run.
          if (e.key === 'Enter' && !e.shiftKey) {
            e.stopPropagation();
            if (e.ctrlKey && pr.webUrl) openExternalUrl(pr.webUrl);
            else focusPrimaryPreview();
          }
        }}
        className={`grid cursor-pointer select-none items-center gap-2 overflow-hidden whitespace-nowrap border-b border-border px-2 text-sm outline-none
        focus:ring-2 focus:ring-inset focus:ring-ring
        ${selected && focused
          ? 'bg-primary/[0.06] shadow-[inset_6px_0_0_hsl(var(--primary))] dark:bg-primary/15'
          : gridRowStateClass({ selected: false, inMultiSelection: selected, isStale })}`}
        style={{ height: PR_GRID_ROW_HEIGHT, gridTemplateColumns: columnTemplate }}
      >
        {visibleColumns.map((key) => (
          <Fragment key={key}>{renderPrCell(key, pr, isStale, returned, updated)}</Fragment>
        ))}
      </div>
    );
  },
);
ReviewPrRow.displayName = 'ReviewPrRow';
