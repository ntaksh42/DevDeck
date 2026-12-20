import { isAuthoredRow } from './toReviewSummary';
import { GRID_KEYS, type SortKey as CreatedKey } from './myPullRequestsTypes';
import { renderCell } from './MyPullRequestsRow';
import { type ReactNode } from 'react';
import {
  Check,
  CheckCircle2,
  CircleDashed,
  Clock,
  Loader,
  Minus,
  X,
  XCircle,
} from 'lucide-react';
import type { ReviewPullRequestSummary } from '@/lib/azdoCommands';
import { AgentNotesBadge } from '@/components/agent-notes/AgentNotesBadge';
import { AgentResultMark } from '@/components/agent-notes/AgentResultMark';
import { formatDate, formatRelativeDate } from '@/lib/utils';
import { openExternalUrl } from '@/lib/openExternal';
import { formatPrNumber } from '@/lib/prNumber';
import { STALE_TEXT_CLASS } from '@/lib/gridRowState';
import { VOTE_BADGE_CLASSES, voteTone } from './voteVisual';
import { reviewAgeDays } from './myReviewsHelpers';
import type { SortKey, VoteValue } from './myReviewsTypes';

const VOTE_ICONS = { approved: Check, suggestions: Check, waiting: Clock, rejected: X, none: Minus };
const VOTE_SHORT_LABELS = { approved: 'Approved', suggestions: 'Suggestions', waiting: 'Waiting', rejected: 'Rejected', none: 'No vote' };

/** Sized to its text (not the column) so the freed width goes to the title. */
export function VoteBadge({ vote, label }: { vote: VoteValue; label: string }) {
  const tone = voteTone(vote);
  const Icon = VOTE_ICONS[tone];
  return (
    <span
      title={label}
      className={`inline-flex w-fit min-w-0 items-center gap-1 justify-self-start rounded-full border px-2 py-px text-xs font-medium ${VOTE_BADGE_CLASSES[tone]}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span className="truncate">{VOTE_SHORT_LABELS[tone]}</span>
    </span>
  );
}

export function RequiredBadge({ required }: { required: boolean }) {
  return required ? (
    <span className="inline-flex items-center rounded border border-info/30 bg-info/10 px-1.5 py-0.5 text-xs font-medium text-info">
      Required
    </span>
  ) : (
    <span className="inline-flex items-center rounded border border-border bg-muted px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
      Optional
    </span>
  );
}

export function CiBadge({ pr }: { pr: ReviewPullRequestSummary }) {
  const status = pr.ciStatus ?? 'none';
  const contextLabel = pr.ciContext ? pr.ciContext : '—';
  const statusLabel =
    status === 'succeeded'
      ? 'Succeeded'
      : status === 'failed'
        ? 'Failed'
        : status === 'in_progress'
          ? 'In progress'
          : 'Not run';
  const tooltip = `Pipeline: ${contextLabel} | Status: ${statusLabel} | ${pr.ciCheckCount} check${pr.ciCheckCount === 1 ? '' : 's'}`;

  let icon: ReactNode;
  if (status === 'succeeded') {
    icon = (
      <CheckCircle2
        className="h-3.5 w-3.5 text-success"
        aria-hidden="true"
      />
    );
  } else if (status === 'failed') {
    icon = (
      <XCircle
        className="h-3.5 w-3.5 text-destructive"
        aria-hidden="true"
      />
    );
  } else if (status === 'in_progress') {
    icon = (
      <Loader
        className="h-3.5 w-3.5 animate-spin text-warning"
        aria-hidden="true"
      />
    );
  } else {
    icon = (
      <CircleDashed
        className="h-3.5 w-3.5 text-muted-foreground"
        aria-hidden="true"
      />
    );
  }

  return (
    <span
      className="flex items-center justify-center"
      title={tooltip}
      aria-label={`CI ${statusLabel}`}
      role="img"
    >
      {icon}
    </span>
  );
}

export function renderPrCell(
  key: SortKey,
  pr: ReviewPullRequestSummary,
  isStale: boolean,
  returned: boolean,
  updated = false,
): ReactNode {
  if (isAuthoredRow(pr) && GRID_KEYS.some(column => column === key)) {
    return renderCell(key as CreatedKey, pr);
  }
  switch (key) {
    case 'pullRequestId':
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (pr.webUrl) openExternalUrl(pr.webUrl);
          }}
          className="truncate text-left font-mono text-xs text-link hover:underline"
          title={`PR ${formatPrNumber(pr.pullRequestId)} (Ctrl+Enter)`}
          tabIndex={-1}
        >
          {formatPrNumber(pr.pullRequestId)}
        </button>
      );
    case 'repositoryName':
      return (
        <span className="truncate text-sm text-foreground" title={pr.repositoryName}>
          {pr.repositoryName}
        </span>
      );
    case 'title':
      return (
        <div className="flex min-w-0 items-center gap-1.5">
          <AgentResultMark target="pull-request" itemId={pr.pullRequestId} />
          <span className="truncate font-medium text-foreground" title={pr.title}>
            {pr.title}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1">
            {returned ? (
              <span
                className="inline-flex items-center rounded border border-purple-300 bg-purple-100 px-1.5 py-0.5 text-2xs font-medium text-purple-800 dark:border-purple-800 dark:bg-purple-950 dark:text-purple-300"
                title="The author pushed new changes after your review — returned to you"
              >
                Returned
              </span>
            ) : null}
            {updated && !returned ? (
              <span
                className="inline-flex items-center rounded border border-info/30 bg-info/10 px-1.5 py-0.5 text-2xs font-medium text-info"
                title="Changed since you last viewed this pull request"
              >
                Updated
              </span>
            ) : null}
            {pr.isDraft && (
              <span className="inline-flex items-center rounded border border-input bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
                Draft
              </span>
            )}
            {pr.mergeStatus === 'conflicts' ? (
              <span
                className="inline-flex items-center rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-2xs font-medium text-destructive"
                title="This pull request has merge conflicts"
              >
                Conflicts
              </span>
            ) : null}
            <AgentNotesBadge target="pull-request" itemId={pr.pullRequestId} />
          </span>
        </div>
      );
    case 'createdBy':
      return (
        <span
          className="truncate text-sm text-muted-foreground"
          title={pr.createdBy ?? 'Unknown'}
        >
          {pr.createdBy ?? 'Unknown'}
        </span>
      );
    case 'creationDate':
      return (
        <span
          className={`text-xs ${isStale ? STALE_TEXT_CLASS : 'text-muted-foreground'}`}
          title={formatDate(pr.creationDate)}
        >
          {formatRelativeDate(pr.creationDate)}
        </span>
      );
    case 'reviewAge': {
      const days = reviewAgeDays(pr.creationDate);
      return (
        <span
          className={`text-xs tabular-nums ${isStale ? STALE_TEXT_CLASS : 'text-muted-foreground'}`}
          title={
            days === null
              ? 'Review age unavailable'
              : `Open for ${days} day${days === 1 ? '' : 's'} (since ${formatDate(pr.creationDate)})`
          }
        >
          {days === null ? '—' : `${days}d`}
        </span>
      );
    }
    case 'targetRefName':
      return (
        <span
          className="truncate text-xs text-muted-foreground"
          title={pr.targetRefName}
        >
          {pr.targetRefName}
        </span>
      );
    case 'myIsRequired':
      return <RequiredBadge required={pr.myIsRequired} />;
    case 'myVote':
      return <VoteBadge vote={pr.myVote} label={pr.myVoteLabel} />;
    case 'ciStatus':
      return <CiBadge pr={pr} />;
  }
}
