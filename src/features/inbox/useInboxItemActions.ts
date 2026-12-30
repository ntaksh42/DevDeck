import type { VoteValue } from "@/features/pull-requests/PrVoteButtons";
import { pushNotice } from "@/lib/toast";
import { assignmentOf, entryItems, inboxSectionOf, rowIdOf } from "./inboxGroups";
import type { InboxEntry, InboxTab } from "./inboxPresentation";
import type { useInboxDetail } from "./useInboxDetail";
import { useInboxStart } from "./useInboxStart";
import { useInboxVote } from "./useInboxVote";

/**
 * What answers the selected item on Azure DevOps and then marks it Done. When
 * the row also stands for a review or an assignment, only the part that was
 * handled is finished: the row stays for the rest.
 */
export function useInboxItemActions({ selected, tab, readOnly, detail, finish }: {
  selected: InboxEntry | null;
  tab: InboxTab;
  readOnly: boolean;
  detail: ReturnType<typeof useInboxDetail>;
  /** Marks one item of a row Done. */
  finish: (entry: InboxEntry, part: InboxEntry, resolved?: boolean) => void;
}) {
  const finishComment = (entry: InboxEntry, resolved = false) => finish(entry, entryItems(entry)[0], resolved);
  const finishAssignment = (entry: InboxEntry) => {
    const assignment = assignmentOf(entry);
    if (assignment) finish(entry, assignment);
  };
  const voting = useInboxVote(finishAssignment);
  const section = selected && tab === "open" ? inboxSectionOf(selected) : null;
  const assigned = section === "assign" ? selected : null;
  const starting = useInboxStart(assigned, detail.workItem, finishAssignment);
  const myVote = detail.review?.reviewers.find((reviewer) => reviewer.isMe)?.vote ?? 0;

  // The vote must be about the pull request on screen, so it waits for that.
  const blocked = readOnly
    ? "Read-only validation mode is enabled"
    : detail.review ? undefined : "Wait for the pull request to load.";

  function vote(value: VoteValue) {
    if (!selected) return;
    if (blocked) pushNotice(blocked);
    else if (value === 0 && myVote === 0) pushNotice("There is no vote to reset.");
    else voting.vote(selected, value);
  }

  return {
    async reply(content: string) {
      if (!selected) return;
      const entry = selected;
      await detail.reply(content);
      finishComment(entry);
    },
    /** Ctrl+Shift+Enter in the reply box: one step for "answered, and the thread is settled". */
    async replyAndResolve(content: string) {
      if (!selected) return;
      const entry = selected;
      await detail.reply(content);
      try {
        await detail.setResolved(true);
      } catch {
        // The reply is posted, so the draft must clear; the item stays open and
        // the details show why the thread could not be resolved.
        return;
      }
      finishComment(entry, true);
    },
    async toggleThreadStatus() {
      if (!selected || !detail.thread) return;
      const entry = selected;
      const resolving = !detail.thread.isResolved;
      if (!(await detail.setResolved(resolving).then(() => true, () => false))) return; // the details show why
      // Resolving handles the item; reactivating a thread leaves it where it is.
      if (resolving) finishComment(entry, true);
    },
    async comment(markdown: string) {
      if (!selected) return;
      const entry = selected;
      await detail.commentOnWorkItem(markdown);
      finishComment(entry);
    },
    /** Set while the row asks for the user's review. */
    voting: section === "review" && selected
      ? { myVote, blocked, saving: voting.votingId === rowIdOf(selected), vote }
      : undefined,
    /** Set while the row is an assignment whose work can be started. */
    start: assigned && !readOnly && starting.state
      ? { state: starting.state, busy: starting.starting, run: starting.start }
      : undefined,
  };
}

export type InboxItemActions = ReturnType<typeof useInboxItemActions>;
