import type { RefObject } from 'react';
import { DockFilterBar, type DockFilterChip } from '@/components/DockFilterBar';
import { ListStateChip } from '@/components/ListStatusBar';
import { FilterAutocomplete } from '@/components/FilterAutocomplete';
import { DraftsCheckbox } from './DraftsCheckbox';
import type { ReviewGroupBy } from './myReviewsTypes';

type ReviewFilterBarProps = {
  authored?: boolean;
  textFilter: string;
  onTextFilterChange: (value: string) => void;
  filterInputRef: RefObject<HTMLInputElement | null>;
  showDrafts: boolean;
  onShowDraftsChange: (checked: boolean) => void;
  /** Drafts in the unfiltered list, shown next to the Show Drafts toggle. */
  draftCount?: number;
  groupBy: ReviewGroupBy;
  onGroupByChange: (groupBy: ReviewGroupBy) => void;
  filterSuggestionPool: string[];
  /** Set while the list shows its Done / Snoozed state; the chip returns to the open list. */
  stateView?: { label: string; onClear: () => void };
  open: boolean;
  onOpen: () => void;
  /** `returnFocus` is false when focus already moved elsewhere (blur). */
  onClose: (returnFocus: boolean) => void;
};

/** The Reviews filter, folded into the grid's dock tab strip. */
export function ReviewFilterBar({
  authored,
  textFilter,
  onTextFilterChange,
  filterInputRef,
  showDrafts,
  onShowDraftsChange,
  draftCount = 0,
  groupBy,
  onGroupByChange,
  filterSuggestionPool,
  stateView,
  open,
  onOpen,
  onClose,
}: ReviewFilterBarProps) {
  const chips: DockFilterChip[] = [];
  if (textFilter) chips.push({ label: `“${textFilter}”`, onEdit: onOpen, onClear: () => onTextFilterChange('') });

  return (
    <div className="flex h-full min-w-0 items-center gap-2">
      {stateView ? <ListStateChip {...stateView} /> : null}
      <DockFilterBar
        label={authored ? "Filter pull requests" : "Filter reviews"}
        open={open}
        onOpen={onOpen}
        onClose={onClose}
        inputRef={filterInputRef}
        hasValue={!!textFilter}
        chips={chips}
      >
        <div className="w-56">
          <FilterAutocomplete
            compact
            value={textFilter}
            onChange={onTextFilterChange}
            onClear={() => onTextFilterChange('')}
            ariaLabel={authored ? "Filter pull requests" : undefined}
            placeholder={authored ? "Filter by repo, title, target…" : "Filter by repo, title, author…"}
            suggestionPool={filterSuggestionPool}
            inputRef={filterInputRef}
          />
        </div>
      </DockFilterBar>
      <DraftsCheckbox
        checked={showDrafts}
        onChange={onShowDraftsChange}
        draftCount={draftCount}
        title="Show draft pull requests (D)"
      />
      <label title="Group rows by (B)" className="flex shrink-0 items-center gap-1 pr-1 text-2xs text-muted-foreground">
        Group
        <select
          aria-label={authored ? "Group pull requests by" : "Group reviews by"}
          value={groupBy}
          onChange={(e) => onGroupByChange(e.target.value as ReviewGroupBy)}
          className="h-5 rounded border border-input bg-field px-1 text-2xs text-foreground"
        >
          <option value="status">Status</option>
          <option value="repository">Repository</option>
        </select>
      </label>
    </div>
  );
}
