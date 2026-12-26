import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { readStoredJson, writeStoredJson } from "@/lib/storage";

/** The Hide / Show control in a docked pane's tab strip. */
export function PaneFoldToggle({
  folded,
  onToggle,
  label,
  title,
  children,
}: {
  folded: boolean;
  onToggle: () => void;
  /** What it folds, e.g. "Result pane". */
  label: string;
  title: string;
  /** Shown before the chevron, e.g. a count. */
  children?: ReactNode;
}) {
  const Chevron = folded ? ChevronUp : ChevronDown;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={!folded}
      aria-label={`${folded ? "Show" : "Hide"} ${label}`}
      title={title}
      className="flex h-4 shrink-0 items-center gap-1 rounded px-1 text-2xs text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
    >
      {children}
      <Chevron className="h-3 w-3" aria-hidden="true" />
      {folded ? "Show" : "Hide"}
    </button>
  );
}

/** The panes the user folded with Hide, remembered per workspace layout. */
export function useHiddenPanes(layoutStorageKey: string) {
  const storageKey = `${layoutStorageKey}:hiddenPanes`;
  const [hiddenIds, setHiddenIds] = useState(() =>
    readStoredJson<string[]>(
      storageKey,
      (raw) => (Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : undefined),
      [],
    ),
  );
  function setHidden(id: string, hidden: boolean) {
    if (hiddenIds.includes(id) === hidden) return;
    const next = hidden ? [...hiddenIds, id] : hiddenIds.filter((other) => other !== id);
    setHiddenIds(next);
    writeStoredJson(storageKey, next);
  }
  return { hiddenIds, setHidden };
}
