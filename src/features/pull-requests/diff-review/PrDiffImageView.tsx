import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  commandErrorMessage,
  getPullRequestFileImages,
  prLocator,
  type PrChangedFile,
  type PullRequestChanges,
  type ReviewPullRequestSummary,
} from "@/lib/azdoCommands";
import { ErrorState, LoadingState } from "@/components/StateDisplay";
import { ImageDifference } from "./ImageDifference";
import { UnavailableNotice } from "./PrDiffChrome";

const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico", "avif"]);

export function isImageFilePath(path: string): boolean {
  const dot = path.lastIndexOf(".");
  return dot >= 0 && IMAGE_EXTENSIONS.has(path.slice(dot + 1).toLowerCase());
}

/**
 * Side-by-side and overlay comparison for image files in a pull request diff.
 */
export function PrDiffImageView({
  pr,
  file,
  changes,
  fileUrl,
  dataUrls,
  passive,
}: {
  pr: ReviewPullRequestSummary;
  file: PrChangedFile;
  changes: PullRequestChanges;
  fileUrl: string | null;
  passive?: boolean;
  /** Pre-computed safe URLs (e.g. sanitized textual SVGs); skips the image fetch IPC. */
  dataUrls?: { baseDataUrl: string | null; targetDataUrl: string | null };
}) {
  const [mode, setMode] = useState<"sideBySide" | "onion" | "difference">("sideBySide");
  const [opacity, setOpacity] = useState(50);

  const imagesQuery = useQuery({
    queryKey: [
      "prFileImages",
      pr.organizationId,
      pr.repositoryId,
      pr.pullRequestId,
      file.path,
      changes.baseCommitId,
      changes.targetCommitId,
    ],
    queryFn: () =>
      getPullRequestFileImages({
        ...prLocator(pr),
        filePath: file.path,
        originalPath: file.originalPath,
        changeType: file.changeType,
        baseCommitId: changes.baseCommitId,
        targetCommitId: changes.targetCommitId,
      }),
    enabled: !dataUrls,
    staleTime: Infinity,
    retry: false,
  });

  if (!dataUrls && imagesQuery.isError) return <ErrorState message={commandErrorMessage(imagesQuery.error)} />;
  if (!dataUrls && !imagesQuery.data) return <LoadingState />;

  const { baseDataUrl, targetDataUrl, baseUnavailableReason, targetUnavailableReason } = dataUrls
    ? { ...dataUrls, baseUnavailableReason: null, targetUnavailableReason: null }
    : imagesQuery.data!;
  if (!baseDataUrl && !targetDataUrl) {
    return (
      <UnavailableNotice
        reason={targetUnavailableReason ?? baseUnavailableReason ?? "binary"}
        url={fileUrl}
        passive={passive}
      />
    );
  }

  const both = Boolean(baseDataUrl && targetDataUrl);

  return (
    <div className="space-y-3 p-4">
      {both ? (
        <div className="flex items-center gap-3 text-xs">
          <div role="group" aria-label="Image diff mode" className="inline-flex overflow-hidden rounded-md border border-input">
            {(
              [
                ["sideBySide", "Side by side"],
                ["onion", "Overlay"],
                ["difference", "Differences"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className={`h-7 px-2.5 ${
                  mode === value
                    ? "bg-primary/15 font-medium text-link"
                    : "bg-field text-muted-foreground hover:bg-accent"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {mode === "onion" ? (
            <label className="flex items-center gap-2 text-muted-foreground">
              After opacity
              <input
                type="range"
                min={0}
                max={100}
                value={opacity}
                onChange={(event) => setOpacity(Number(event.target.value))}
                className="w-32"
              />
              <span className="tabular-nums">{opacity}%</span>
            </label>
          ) : null}
        </div>
      ) : null}

      {mode === "difference" && both ? (
        <ImageDifference beforeUrl={baseDataUrl!} afterUrl={targetDataUrl!} path={file.path} />
      ) : mode === "onion" && both ? (
        <div className="relative inline-block max-w-full overflow-hidden rounded-md border border-border bg-muted/30 p-2">
          <img src={baseDataUrl!} alt={`Before: ${file.path}`} className="block max-h-[70vh] max-w-full" />
          <img
            src={targetDataUrl!}
            alt={`After: ${file.path}`}
            className="pointer-events-none absolute inset-2 max-h-[70vh] max-w-[calc(100%-1rem)]"
            style={{ opacity: opacity / 100 }}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {baseDataUrl ? (
            <figure className="rounded-md border border-destructive/30 bg-destructive/5 p-3">
              <figcaption className="mb-2 text-xs font-medium text-destructive">Before</figcaption>
              <img src={baseDataUrl} alt={`Before: ${file.path}`} className="max-h-[70vh] max-w-full rounded border border-border bg-background" />
            </figure>
          ) : null}
          {targetDataUrl ? (
            <figure className="rounded-md border border-success/30 bg-success/5 p-3">
              <figcaption className="mb-2 text-xs font-medium text-success">After</figcaption>
              <img src={targetDataUrl} alt={`After: ${file.path}`} className="max-h-[70vh] max-w-full rounded border border-border bg-background" />
            </figure>
          ) : null}
        </div>
      )}
    </div>
  );
}
