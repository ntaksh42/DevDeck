import { GRID_KEYS, VISIBLE_COLUMNS_STORAGE_KEY } from './myPullRequestsTypes';
import { CREATED_GROUPS } from './myPullRequestsGrouping';
import { isAuthoredRow } from './toReviewSummary';
import { DEFAULT_REVIEW_STALE_THRESHOLD_DAYS, type ReviewPullRequestSummary } from '@/lib/azdoCommands';
import { normalizeVisibleColumns } from '@/lib/useColumnVisibility';
import type { SortDirection } from '@/lib/utils';
import {
  DEFAULT_COLLAPSED_SECTIONS,
  FILTERABLE_COLUMNS,
  PR_GRID_KEYS,
  PR_GRID_REQUIRED_COLUMNS,
  PR_GRID_VIEW_STORAGE_KEY,
  REVIEW_SECTION_ORDER,
  type GridSection,
  type FilterableColumn,
  type MyReviewsGridViewState,
  type ReviewSection,
  type SortKey,
} from './myReviewsTypes';

const AUTHORED_VIEW_KEY = 'azdodeck:view:myPullRequestsGrid:v1';

export function reviewSectionOf(pr: ReviewPullRequestSummary): ReviewSection {
  if (pr.isDraft) return 'draft';
  if (pr.myVote === 10 || pr.myVote === 5) return 'approved';
  if (pr.myVote === -5) return 'waitingAuthor';
  if (pr.myVote === -10) return 'rejected';
  return 'needsReview';
}

// Org-qualified like workItemSummaryKey: two organizations can hold the same
// repositoryId (e.g. an on-prem/cloud pair), and an unscoped key would let one
// org's selection and overlap state bleed onto the other's rows.
export function reviewTriageKey(
  pr: Pick<ReviewPullRequestSummary, "organizationId" | "repositoryId" | "pullRequestId">,
): string {
  return `${pr.organizationId}:${pr.repositoryId}:${pr.pullRequestId}`;
}

export function reviewTriageSnapshot(pr: ReviewPullRequestSummary): string {
  if (isAuthoredRow(pr)) return JSON.stringify([pr.title, pr.isDraft, pr.approvals, pr.reviewerCount, pr.readyToMerge, pr.ciStatus, pr.mergeStatus]);
  return `${pr.myVote}|${pr.isDraft}|${pr.title}|${pr.creationDate}`;
}

export function reviewAgeDays(
  creationDate: string,
  now: number = Date.now(),
): number | null {
  const created = new Date(creationDate).getTime();
  if (!Number.isFinite(created)) return null;
  return Math.max(0, Math.floor((now - created) / 86_400_000));
}

export function defaultSortDirection(key: SortKey): SortDirection {
  return key === 'creationDate' || key === 'reviewAge' ? 'desc' : 'asc';
}

function compareStrings(
  a: string | null | undefined,
  b: string | null | undefined,
): number {
  return (a ?? '').localeCompare(b ?? '', undefined, { sensitivity: 'base' });
}

function ciSortRank(status: string | null): number {
  switch (status) {
    case 'failed':
      return 0;
    case 'in_progress':
      return 1;
    case 'succeeded':
      return 2;
    default:
      return 3;
  }
}

export function compareReviewPrs(
  a: ReviewPullRequestSummary,
  b: ReviewPullRequestSummary,
  key: SortKey,
): number {
  switch (key) {
    case 'pullRequestId':
      return a.pullRequestId - b.pullRequestId;
    case 'ciStatus':
      return ciSortRank(a.ciStatus) - ciSortRank(b.ciStatus);
    case 'repositoryName':
      return compareStrings(a.repositoryName, b.repositoryName);
    case 'title':
      return compareStrings(a.title, b.title);
    case 'createdBy':
      return compareStrings(a.createdBy, b.createdBy);
    case 'creationDate': {
      const left = new Date(a.creationDate).getTime();
      const right = new Date(b.creationDate).getTime();
      if (Number.isFinite(left) && Number.isFinite(right)) return left - right;
      if (Number.isFinite(left)) return -1;
      if (Number.isFinite(right)) return 1;
      return compareStrings(a.creationDate, b.creationDate);
    }
    case 'reviewAge': {
      const left = new Date(a.creationDate).getTime();
      const right = new Date(b.creationDate).getTime();
      if (Number.isFinite(left) && Number.isFinite(right)) return right - left;
      if (Number.isFinite(left)) return -1;
      if (Number.isFinite(right)) return 1;
      return compareStrings(b.creationDate, a.creationDate);
    }
    case 'targetRefName':
      return compareStrings(a.targetRefName, b.targetRefName);
    case 'myIsRequired':
      return Number(a.myIsRequired) - Number(b.myIsRequired);
    case 'approvals':
      return isAuthoredRow(a) && isAuthoredRow(b) ? a.approvals - b.approvals : 0;
    case 'myVote':
      return a.myVote - b.myVote;
  }
}

function readGroupOrder(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((key): key is string => typeof key === 'string'))]
    : [];
}

export function defaultMyReviewsGridViewState(): MyReviewsGridViewState {
  return {
    groupOrder: { status: [], repository: [] },
    collapsedSections: new Set(DEFAULT_COLLAPSED_SECTIONS),
    collapsedRepos: new Set(),
    columnFilters: {},
    groupBy: 'status',
    organizationId: '',
    showDrafts: false,
    sort: { key: 'creationDate', direction: 'desc' },
    visibleColumns: [...PR_GRID_KEYS],
  };
}

export function loadMyReviewsGridViewState(authored = false): MyReviewsGridViewState {
  const fallback = defaultMyReviewsGridViewState();
  const keys = authored ? GRID_KEYS : PR_GRID_KEYS;
  if (authored) {
    fallback.showDrafts = true;
    fallback.collapsedSections.clear();
    fallback.visibleColumns = [...GRID_KEYS];
  }
  try {
    if (authored) fallback.visibleColumns = normalizeVisibleColumns(GRID_KEYS, PR_GRID_REQUIRED_COLUMNS,
      JSON.parse(window.localStorage.getItem(VISIBLE_COLUMNS_STORAGE_KEY) ?? 'null'));
    const parsed = JSON.parse(
      window.localStorage.getItem(authored ? AUTHORED_VIEW_KEY : PR_GRID_VIEW_STORAGE_KEY) ?? 'null',
    );
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fallback;
    const sort =
      parsed.sort &&
      keys.includes(parsed.sort.key) &&
      (parsed.sort.direction === 'asc' || parsed.sort.direction === 'desc')
        ? {
            key: parsed.sort.key as SortKey,
            direction: parsed.sort.direction as SortDirection,
          }
        : fallback.sort;
    const collapsedSections = Array.isArray(parsed.collapsedSections)
      ? new Set(
          (parsed.collapsedSections as unknown[]).filter(
            (value): value is GridSection =>
              authored ? CREATED_GROUPS.some(group => group.id === value) : REVIEW_SECTION_ORDER.includes(value as ReviewSection),
          ),
        )
      : fallback.collapsedSections;
    const columnFilters: Partial<Record<FilterableColumn, Set<string>>> = {};
    const parsedFilters = parsed.columnFilters;
    if (
      parsedFilters &&
      typeof parsedFilters === 'object' &&
      !Array.isArray(parsedFilters)
    ) {
      for (const column of Object.keys(FILTERABLE_COLUMNS) as FilterableColumn[]) {
        if (!keys.includes(column)) continue;
        const values = parsedFilters[column];
        if (Array.isArray(values)) {
          const cleaned = values.filter(
            (value): value is string => typeof value === 'string',
          );
          columnFilters[column] = new Set(cleaned);
        }
      }
    }
    return {
      groupOrder: {
        status: readGroupOrder(parsed.groupOrder?.status),
        repository: readGroupOrder(parsed.groupOrder?.repository),
      },
      collapsedSections,
      collapsedRepos: Array.isArray(parsed.collapsedRepos)
        ? new Set(
            (parsed.collapsedRepos as unknown[]).filter(
              (value): value is string => typeof value === 'string',
            ),
          )
        : fallback.collapsedRepos,
      columnFilters,
      groupBy: parsed.groupBy === 'repository' ? 'repository' : 'status',
      organizationId:
        typeof parsed.organizationId === 'string' ? parsed.organizationId : '',
      showDrafts:
        typeof parsed.showDrafts === 'boolean' ? parsed.showDrafts : fallback.showDrafts,
      sort,
      visibleColumns: normalizeVisibleColumns(
        keys,
        PR_GRID_REQUIRED_COLUMNS,
        parsed.visibleColumns,
      ),
    };
  } catch {
    return fallback;
  }
}

export function storeMyReviewsGridViewState(state: MyReviewsGridViewState, authored = false) {
  const columnFilters: Partial<Record<FilterableColumn, string[]>> = {};
  for (const column of Object.keys(FILTERABLE_COLUMNS) as FilterableColumn[]) {
    const values = state.columnFilters[column];
    if (values) columnFilters[column] = [...values];
  }
  window.localStorage.setItem(
    authored ? AUTHORED_VIEW_KEY : PR_GRID_VIEW_STORAGE_KEY,
    JSON.stringify({
      ...state,
      columnFilters,
      collapsedSections: [...state.collapsedSections],
      collapsedRepos: [...state.collapsedRepos],
    }),
  );
}

export { DEFAULT_REVIEW_STALE_THRESHOLD_DAYS };

const SECTION_PREVIEW_LIMIT = 3;

/** "#87 Fix retry · #90 Bump axios" — shown after a collapsed group's label. */
export function sectionPreview(prs: readonly ReviewPullRequestSummary[]): string {
  return prs
    .slice(0, SECTION_PREVIEW_LIMIT)
    .map((pr) => `#${pr.pullRequestId} ${pr.title}`)
    .join(' · ');
}

/**
 * Dock panels render through portals, so keys typed in the preview, the linked
 * work items or the Agent panel bubble up to the grid too. They are not the
 * grid's: ↓ in a reply box, Esc in a select or `a` on a button there must not
 * move the row, clear the filters or vote.
 */
export function isFromSidePanel(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    !!target.closest("[data-review-preview], [data-linked-work-items], [data-agent-panel]")
  );
}
