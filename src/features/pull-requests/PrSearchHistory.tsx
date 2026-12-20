import { SearchHistoryPanel, type SearchHistoryRow } from '@/components/SearchHistoryPanel';
import { formatRelativeDate } from '@/lib/utils';
import { formatPrNumber } from '@/lib/prNumber';
import type { SearchHistoryEntry, useSearchHistory } from '@/lib/searchHistory';
import { loadRecentPullRequests, type RecentPullRequest } from '@/lib/recentItems';
import type { PrSearchFilters } from './prSearchHistoryHelpers';

const RECENTLY_VIEWED_MAX = 5;

const toRow = (e: SearchHistoryEntry<PrSearchFilters>, withTime: boolean): SearchHistoryRow => ({
  id: e.id,
  primary: e.query || "(all pull requests)",
  secondary: e.summary,
  time: withTime ? formatRelativeDate(e.at) : undefined,
});

/** Recent / saved PR searches and recently viewed PRs shown in the list pane before any search has run. */
export function PrSearchHistory({
  organizationId,
  history: { history, pin, remove },
  onRun,
  onOpenPullRequest,
}: {
  organizationId: string | undefined;
  history: ReturnType<typeof useSearchHistory<PrSearchFilters>>;
  onRun: (query: string, filters: PrSearchFilters) => void;
  onOpenPullRequest: (pr: RecentPullRequest) => void;
}) {
  const sameOrg = (e: SearchHistoryEntry<PrSearchFilters>) => (e.organizationId ?? "") === (organizationId ?? "");
  const recent = history.recent.filter(sameOrg);
  const saved = history.saved.filter(sameOrg);
  const viewed = loadRecentPullRequests()
    .filter((pr) => pr.organizationId === organizationId)
    .slice(0, RECENTLY_VIEWED_MAX);
  return (
    <SearchHistoryPanel
      emptyMessage="Run a search to load pull requests."
      sections={[
        { kind: "recent", title: "Recent searches", rows: recent.map((e) => toRow(e, true)) },
        { kind: "saved", title: "Saved", rows: saved.map((e) => toRow(e, false)) },
        {
          kind: "viewed",
          title: "Recently viewed",
          rows: viewed.map((pr) => ({
            id: pr.key,
            primary: `${formatPrNumber(pr.pullRequestId)} ${pr.title}`,
            secondary: pr.repositoryName,
            time: formatRelativeDate(pr.viewedAt),
          })),
        },
      ]}
      onRun={(kind, id) => {
        if (kind === "viewed") {
          const pr = viewed.find((candidate) => candidate.key === id);
          if (pr) onOpenPullRequest(pr);
          return;
        }
        const entry = (kind === "saved" ? saved : recent).find((e) => e.id === id);
        if (entry) onRun(entry.query, entry.filters);
      }}
      onPin={pin}
      onRemove={remove}
    />
  );
}
