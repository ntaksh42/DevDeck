export type HomeDraft = {
  key: number;
  text: string;
  target: string | null;
  targetLabel: string | null;
  suggestionId: string | null;
};

const EMPTY_DRAFT: HomeDraft = { key: 0, text: "", target: null, targetLabel: null, suggestionId: null };

// One draft per Home view. Only the composer subscribes, so an edit does
// not rebuild dock panels. Remounting the panel still restores unsent text.
export function createHomeDraft() {
  let current = EMPTY_DRAFT;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set(next: HomeDraft) {
      current = next;
      listeners.forEach((notify) => notify());
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    clearIfUnchanged(sent: HomeDraft) {
      if (current !== sent) return;
      current = { ...EMPTY_DRAFT, key: current.key + 1 };
      listeners.forEach((notify) => notify());
    },
  };
}
