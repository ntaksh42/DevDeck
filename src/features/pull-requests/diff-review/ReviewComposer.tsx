import type { ComponentProps } from "react";
import type { PrChangedFile, ReviewPullRequestSummary } from "@/lib/azdoCommands";
import type { DiffLine } from "./diffModel";
import { PrDiffLineComposer, type ComposerTarget } from "./PrDiffLineComposer";
import { anchorOf } from "./reviewNotes";
import type { useReviewComments } from "./useReviewComments";
import type { usePrReviewActions } from "../usePrReviewActions";

type Comments = ReturnType<typeof useReviewComments>;
type ComposerProps = ComponentProps<typeof PrDiffLineComposer>;

/** The comment box of the review: posts now, or keeps the comment for the review. */
export function ReviewComposer({ pr, file, diff, lines, target, actions, comments, mentionSearch, imageTarget, onClose, onSubmitted }: {
  pr: ReviewPullRequestSummary;
  file: PrChangedFile;
  diff: Parameters<Comments["post"]>[2];
  lines: DiffLine[];
  target: ComposerTarget;
  actions: ReturnType<typeof usePrReviewActions>;
  comments: Comments;
  mentionSearch: ComposerProps["mentionSearch"];
  imageTarget: ComposerProps["imageTarget"];
  onClose: () => void;
  onSubmitted: (movedOn?: boolean) => void;
}) {
  return (
    <PrDiffLineComposer
      pr={pr}
      filePath={file.path}
      lines={lines}
      target={target}
      busy={actions.commentMutation.isPending}
      mentionSearch={mentionSearch}
      imageTarget={imageTarget}
      onPost={(written) => comments.post(written, file, diff)}
      onAddToReview={(written) =>
        comments.addToReview(written, file, diff, target.kind === "lines"
          ? anchorOf(lines, target.startIndex, target.endIndex, target.side ?? "right")
          : null)
      }
      onClose={onClose}
      onSubmitted={onSubmitted}
    />
  );
}
