import { Fragment } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle } from 'lucide-react';
import { listPullRequestChanges, prLocator, type ReviewPullRequestSummary } from '@/lib/azdoCommands';
import { ActiveFilters } from '@/components/ActiveFilters';
import { itemCount, ListStatusBar } from '@/components/ListStatusBar';
import { whenSettled } from '@/lib/settledFetch';

type OverlapResult = { overlaps: { path: string; prKeys: string[] }[]; fileCount: number };

type ReviewStatusBarProps = {
  authored?: boolean;
  totalCount?: number;
  visiblePrs: ReviewPullRequestSummary[];
  noVoteCount: number;
  returnedKeys: Set<string>;
  isMultiSelect: boolean;
  changesLoading: boolean;
  selectedPrs: ReviewPullRequestSummary[];
  overlap: OverlapResult;
  overlapPopupOpen: boolean;
  overlapButtonRef: React.RefObject<HTMLButtonElement | null>;
  showDone: boolean;
  archivedKeys: Set<string>;
  showSnoozed: boolean;
  snoozedCount: number;
  activeFilterCount: number;
  sortedPrsCount: number;
  onToggleOverlapPopup: () => void;
  onToggleShowDone: () => void;
  onToggleShowSnoozed: () => void;
  onClearAllFilters: () => void;
  fitWidths: { auto: boolean; onFit: () => void };
  onOpenColumnMenu: (rect: DOMRect) => void;
  onSnoozeSelected: (rect: DOMRect) => void;
};

/** Loads by itself, so its answer does not redraw the grid. */
function SelectedFileCount({ pr }: { pr: ReviewPullRequestSummary }) {
  const { data } = useQuery({
    queryKey: ['pullRequestChanges', pr.organizationId, pr.repositoryId, pr.pullRequestId],
    queryFn: async (context) => {
      await whenSettled({ list: 'pr', id: pr.pullRequestId }, context);
      return listPullRequestChanges(prLocator(pr));
    },
    staleTime: 5 * 60_000,
  });
  return data ? ` · ${data.files.length} changed file${data.files.length === 1 ? '' : 's'}` : null;
}

export function ReviewStatusBar({
  authored, totalCount,
  visiblePrs,
  noVoteCount,
  returnedKeys,
  isMultiSelect,
  changesLoading,
  selectedPrs,
  overlap,
  overlapPopupOpen,
  overlapButtonRef,
  showDone,
  archivedKeys,
  showSnoozed,
  snoozedCount,
  activeFilterCount,
  sortedPrsCount,
  onToggleOverlapPopup,
  onToggleShowDone,
  onToggleShowSnoozed,
  onClearAllFilters,
  fitWidths,
  onOpenColumnMenu,
  onSnoozeSelected,
}: ReviewStatusBarProps) {
  const summary = showSnoozed
    ? // The snoozed panel replaces the inbox grid, so inbox-derived counts and
      // selection state would describe rows that are not on screen.
      [itemCount(snoozedCount, 'snoozed')]
    : [
        authored && totalCount !== undefined && sortedPrsCount !== totalCount
          ? <span key="count">{sortedPrsCount} of {totalCount} items</span>
          : itemCount(visiblePrs.length),
        !authored && <span key="not-voted">
          <span className="font-medium text-foreground">{noVoteCount}</span> not voted
        </span>,
        returnedKeys.size > 0 ? (
          <span key="returned">
            <span className="font-medium text-purple-700 dark:text-purple-300">{returnedKeys.size}</span> returned
          </span>
        ) : null,
      ];
  const parts = summary.filter(Boolean);
  if (!showSnoozed && selectedPrs.length === 1) {
    parts.push(<Fragment key="files">{parts.pop()}<SelectedFileCount pr={selectedPrs[0]} /></Fragment>);
  }
  return (
    <ListStatusBar
      summary={parts}
      filters={
        <ActiveFilters count={activeFilterCount} shownCount={sortedPrsCount} onClear={onClearAllFilters} />
      }
      done={{ count: archivedKeys.size, active: showDone, onToggle: onToggleShowDone }}
      snoozed={{ count: snoozedCount, active: showSnoozed, onToggle: onToggleShowSnoozed }}
      fitWidths={fitWidths}
      onColumns={onOpenColumnMenu}
      helpSection="reviews"
    >
      {!showSnoozed && isMultiSelect ? (
        <>
          {changesLoading ? (
            <span>Checking {selectedPrs.length} PRs for overlapping files…</span>
          ) : overlap.fileCount > 0 ? (
            <button
              ref={overlapButtonRef}
              type="button"
              onClick={onToggleOverlapPopup}
              aria-expanded={overlapPopupOpen}
              className="inline-flex items-center gap-1 rounded border border-warning/30 bg-warning/10 px-2 py-0.5 font-medium text-warning hover:bg-warning/20 focus:outline-none focus:ring-2 focus:ring-ring"
              title="These selected PRs change the same files — merging them may conflict"
            >
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Conflict risk: {overlap.fileCount} file{overlap.fileCount === 1 ? '' : 's'} overlap
            </button>
          ) : (
            <span className="text-foreground">{selectedPrs.length} PRs selected, no overlapping files</span>
          )}
          <button
            type="button"
            onClick={(event) => onSnoozeSelected(event.currentTarget.getBoundingClientRect())}
            className="rounded border border-border bg-card px-2 py-0.5 text-xs hover:bg-secondary"
          >
            Snooze selected
          </button>
        </>
      ) : null}
    </ListStatusBar>
  );
}
