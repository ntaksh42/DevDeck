import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import type { LinkedDiff } from "./openPrDiffReview";
import { openingRange, useOpeningFallback } from "./openingRange";
import { placeToReturn } from "./reviewPlace";
import { useReviewPrefs } from "./reviewPrefs";
import { useDiffCorpus } from "./useDiffCorpus";
import { useFileListFilter } from "./useFileSearch";
import { useOpenFileDiff, usePrDiffData, useSelectedFiles } from "./usePrDiffData";
import { useViewedMarks } from "./viewedStore";

const PrDiffReview = lazy(() => import("./PrDiffReview").then((module) => ({ default: module.PrDiffReview })));

export type PrDiffReviewProps = {
  pr: ReviewPullRequestSummary;
  initialPath?: string;
  initialThread?: LinkedDiff["thread"];
  linked?: boolean;
  nextPr?: ReviewPullRequestSummary | null;
  onOpenNext?: () => void;
  onSent?: (vote: number | null, moveOn: boolean) => void;
  onClose: () => void;
};

function usePrDiffReviewData({ pr, linked, initialPath, initialThread }: PrDiffReviewProps) {
  const [back] = useState(() => (linked || initialPath || initialThread ? null : placeToReturn(pr)));
  const [selectedPath, setSelectedPath] = useState<string | null>(initialPath ?? back?.path ?? null);
  const [range, setRange] = useState(() => back?.range ?? openingRange(pr, !!(initialPath || initialThread)));
  const [savedPrefs, saveToDisk] = useReviewPrefs();
  const [fileFilter, setFileFilter] = useFileListFilter(pr, savedPrefs.comments, (value) => saveToDisk("comments", value));

  const data = usePrDiffData(pr, range);
  const { changes, reviewQuery } = data;
  const threads = useMemo(() => reviewQuery.data?.threads ?? [], [reviewQuery.data]);
  const viewed = useViewedMarks(pr, changes?.files ?? [], changes?.targetCommitId ?? null, data.whole);
  const corpus = useDiffCorpus(pr, changes, savedPrefs.ignoreWhitespace);
  const selectedFiles = useSelectedFiles(changes, threads, selectedPath, fileFilter, viewed.checkViewed, data.comparedPaths, corpus.stats);
  const fileQuery = useOpenFileDiff(pr, changes, selectedFiles.selected, selectedFiles.next);
  useOpeningFallback(range, changes, data.sinceIsEmpty, setRange);

  return {
    back, selectedPath, setSelectedPath, range, setRange, savedPrefs, saveToDisk,
    fileFilter, setFileFilter, data, threads, viewed, corpus, selectedFiles, fileQuery,
  };
}

export type PrDiffReviewData = ReturnType<typeof usePrDiffReviewData>;

export function PrDiffReviewLoader({ fallback, ...props }: PrDiffReviewProps & { fallback?: ReactNode }) {
  // Start the same queries the review displays even while its component is loading.
  const model = usePrDiffReviewData(props);
  return (
    <Suspense fallback={fallback}>
      <PrDiffReview {...props} model={model} />
    </Suspense>
  );
}
