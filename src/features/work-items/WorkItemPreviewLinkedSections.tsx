import { ExternalLink } from "lucide-react";
import { openLinkedDiff } from "@/features/pull-requests/diff-review/openPrDiffReview";
import { Fragment } from "react";
import type { LinkedPullRequestStatus, WorkItemPreview, WorkItemPullRequestLink } from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";
import { PREVIEW_TEXT_INSET } from "@/components/PreviewBand";
import { PreviewSection } from "./PreviewSection";
import { WorkItemStatePill } from "./WorkItemBadges";
import { ownVoteBadge, prDetailParts, prStatusLabel } from "./linkedPullRequestStatus";
import { useLinkedPullRequestStatuses } from "./useLinkedPullRequestStatuses";

// Pull Requests and Attachments sections of the work item preview, split out
// of WorkItemPreviewDetails.tsx to keep that file under the 500-line limit.

export function WorkItemPullRequestsSection({ preview }: { preview: WorkItemPreview }) {
  const results = useLinkedPullRequestStatuses(
    preview.organizationId,
    preview.pullRequests.map((pr) => pr.pullRequestId),
    "preview",
  );
  return (
    <PreviewSection
      collapseId="pullRequests"
      title={`Pull Requests (${preview.pullRequests.length})`}
    >
      <div className="divide-y divide-border">
        {preview.pullRequests.map((pr, index) => (
          <PullRequestRow
            key={pr.pullRequestId}
            organizationId={preview.organizationId}
            pr={pr}
            live={results[index]?.data ?? null}
            loading={results[index]?.isPending ?? false}
          />
        ))}
      </div>
    </PreviewSection>
  );
}

/** The synced link shows at once; the live status fills in the rest. */
function PullRequestRow({
  organizationId,
  pr,
  live,
  loading,
}: {
  organizationId: string;
  pr: WorkItemPullRequestLink;
  live: LinkedPullRequestStatus | null;
  loading: boolean;
}) {
  const title = live?.title ?? pr.title;
  const status = live ? prStatusLabel(live) : pr.status;
  const details = live ? prDetailParts(live) : [];
  const vote = ownVoteBadge(live ? live.myVoteLabel : pr.myVoteLabel, !live || live.status === "active");
  return (
    <div className="flex items-center">
      <button
        type="button"
        onClick={() => openLinkedDiff({ organizationId, repositoryId: pr.repositoryId, pullRequestId: pr.pullRequestId })}
        className={`block w-full min-w-0 py-1 pr-1.5 text-left text-xs hover:bg-secondary disabled:cursor-default disabled:opacity-60 ${PREVIEW_TEXT_INSET}`}
        title="Open pull request diff"
      >
        <span className="flex items-center gap-1.5">
          <span className="shrink-0 font-mono text-2xs font-extrabold text-primary">!{pr.pullRequestId}</span>
          <span className="min-w-0 flex-1 truncate">
            {title ?? (loading ? "Loading…" : "(could not load)")}
          </span>
          {status ? <WorkItemStatePill state={status} /> : null}
        </span>
        {details.length > 0 || vote ? (
          <span className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
            <span className="min-w-0 flex-1 truncate" title={details.map((part) => part.text).join(" · ")}>
              {details.map((part, index) => (
                <Fragment key={part.text}>
                  {index > 0 ? " · " : null}
                  <span className={part.urgent ? "font-semibold text-destructive" : undefined}>{part.text}</span>
                </Fragment>
              ))}
            </span>
            {vote ? <span className={`shrink-0 font-semibold ${vote.className}`}>{vote.label}</span> : null}
          </span>
        ) : null}
      </button>
      {pr.webUrl && (
        <button type="button" title="Open pull request in browser" aria-label="Open pull request in browser"
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-link"
          onClick={() => void openExternalUrl(pr.webUrl!)}>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </button>
      )}
    </div>
  );
}

export function WorkItemAttachmentsSection({ preview }: { preview: WorkItemPreview }) {
  return (
    <PreviewSection
      collapseId="attachments"
      title={`Attachments (${preview.attachments.length})`}
    >
      <div className="divide-y divide-border">
        {preview.attachments.map((attachment) => (
          <button
            key={attachment.url}
            type="button"
            onClick={() => openExternalUrl(attachment.url)}
            title={`Download ${attachment.name}`}
            aria-label={`Download attachment ${attachment.name}`}
            className={`flex w-full min-w-0 items-center gap-1.5 py-1 pr-1.5 text-left text-xs hover:bg-secondary ${PREVIEW_TEXT_INSET}`}
          >
            <span className="min-w-0 flex-1 truncate">{attachment.name}</span>
            <span className="shrink-0 text-2xs text-primary">Download</span>
          </button>
        ))}
      </div>
    </PreviewSection>
  );
}
