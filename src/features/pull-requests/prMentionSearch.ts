import {
  recordMentionInteraction,
  searchPullRequestMentions,
  type MentionCandidate,
} from "@/lib/azdoCommands";
import type { SelectedMention } from "@/features/work-items/workItemMentions";

/**
 * Mention search for a comment editor. `recordPosted`, when present, is told
 * which mentions went out in a posted comment so the backend can rank those
 * people first next time (see `mention_history`).
 */
export type MentionSearch = {
  (query: string): Promise<MentionCandidate[]>;
  /** Matches known without asking the directory: this PR's people, then frequent mentions. */
  instant?: (query: string) => Promise<MentionCandidate[]>;
  recordPosted?: (mentions: SelectedMention[]) => void;
};

/** The first of each person, up to what the list shows. */
export function mergeMentionCandidates(...lists: MentionCandidate[][]): MentionCandidate[] {
  return uniqueMentionCandidates(lists.flat()).slice(0, 8);
}

function uniqueMentionCandidates(people: MentionCandidate[]): MentionCandidate[] {
  const seen = new Set<string>();
  return people.filter((person) => {
      const keys = [person.id, person.uniqueName].filter(Boolean).map((key) => key!.toLowerCase());
      if (keys.some((key) => seen.has(key))) return false;
      keys.forEach((key) => seen.add(key));
      return true;
    });
}

export function createPrMentionSearch(
  organizationId: string | undefined,
  participants: MentionCandidate[] = [],
): MentionSearch {
  let history: Promise<MentionCandidate[]> | null = null;
  const instant = async (query: string) => {
    history ??= searchPullRequestMentions({ organizationId, query: "" }).catch(() => {
      history = null;
      return [];
    });
    const term = query.trim().toLowerCase();
    const matches = [...participants, ...(await history)].filter(
      (person) =>
        person.displayName.toLowerCase().includes(term) || person.uniqueName?.toLowerCase().includes(term),
    );
    return mergeMentionCandidates(matches);
  };
  const search = (query: string) => searchPullRequestMentions({ organizationId, query });
  return Object.assign(search, {
    instant,
    recordPosted: (mentions: SelectedMention[]) => {
      for (const mention of mentions) {
        if (!mention.uniqueName) continue;
        recordMentionInteraction({
          organizationId,
          userId: mention.id,
          displayName: mention.displayName,
          uniqueName: mention.uniqueName,
        }).catch(() => {
          // Ranking history is best effort; a failed write must not surface.
        });
      }
    },
  });
}
