import { CREATED_GROUPS, compareCreatedGroups, createdGroupOf } from './myPullRequestsGrouping';
import { isAuthoredRow } from './toReviewSummary';
import type { ReviewPullRequestSummary } from '@/lib/azdoCommands';
import { reviewSectionOf, reviewTriageKey, sectionPreview } from './myReviewsHelpers';
import {
  REVIEW_SECTION_LABELS,
  REVIEW_SECTION_ORDER,
  type ReviewGroupBy,
  type ReviewRow,
  type ReviewSection,
} from './myReviewsTypes';

/** Status mode keys rows by review section; repository mode by repositoryId. */
export function reviewGroupKeyOf(pr: ReviewPullRequestSummary, groupBy: ReviewGroupBy): string {
  if (groupBy === 'repository') return pr.repositoryId;
  return isAuthoredRow(pr) ? createdGroupOf(pr) : reviewSectionOf(pr);
}

/** Uses saved ranks first, then the default order for newly encountered groups. */
export function compareReviewGroups(
  a: ReviewPullRequestSummary,
  b: ReviewPullRequestSummary,
  groupBy: ReviewGroupBy,
  ranks?: ReadonlyMap<string, number>,
): number {
  if (ranks?.size) {
    const aRank = ranks.get(reviewGroupKeyOf(a, groupBy)) ?? ranks.size;
    const bRank = ranks.get(reviewGroupKeyOf(b, groupBy)) ?? ranks.size;
    if (aRank !== bRank) return aRank - bRank;
  }
  if (groupBy === 'repository') {
    return (
      a.repositoryName.localeCompare(b.repositoryName, undefined, { sensitivity: 'base' }) ||
      a.repositoryId.localeCompare(b.repositoryId)
    );
  }
  if (isAuthoredRow(a) && isAuthoredRow(b)) return compareCreatedGroups(a, b);
  return (
    REVIEW_SECTION_ORDER.indexOf(reviewSectionOf(a)) -
    REVIEW_SECTION_ORDER.indexOf(reviewSectionOf(b))
  );
}

/** Names a row of the grid across refreshes. */
export function reviewRowKey(row: ReviewRow): string {
  return row.kind === 'header' ? `group:${row.key}` : reviewTriageKey(row.pr);
}

/**
 * Turns group-sorted PRs into header + PR rows. Collapsed groups keep their
 * header only; `prFlatIndexes[prIndex]` maps a PR to its row (unset if hidden).
 */
export function buildReviewRows(
  sortedPrs: readonly ReviewPullRequestSummary[],
  groupBy: ReviewGroupBy,
  collapsed: ReadonlySet<string>,
): { reviewRows: ReviewRow[]; prFlatIndexes: number[] } {
  const groupPrs = new Map<string, ReviewPullRequestSummary[]>();
  for (const pr of sortedPrs) {
    const key = reviewGroupKeyOf(pr, groupBy);
    const list = groupPrs.get(key);
    if (list) list.push(pr);
    else groupPrs.set(key, [pr]);
  }
  const reviewRows: ReviewRow[] = [];
  const prFlatIndexes: number[] = [];
  let currentKey: string | null = null;
  sortedPrs.forEach((pr, prIndex) => {
    const key = reviewGroupKeyOf(pr, groupBy);
    if (key !== currentKey) {
      currentKey = key;
      const prs = groupPrs.get(key) ?? [];
      reviewRows.push({
        kind: 'header',
        key,
        label:
          groupBy === 'repository'
            ? pr.repositoryName
            : CREATED_GROUPS.find(group => group.id === key)?.label ?? REVIEW_SECTION_LABELS[key as ReviewSection],
        count: prs.length,
        preview: collapsed.has(key) ? sectionPreview(prs) : '',
      });
    }
    if (!collapsed.has(key)) {
      prFlatIndexes[prIndex] = reviewRows.length;
      reviewRows.push({ kind: 'pr', pr, prIndex });
    }
  });
  return { reviewRows, prFlatIndexes };
}
