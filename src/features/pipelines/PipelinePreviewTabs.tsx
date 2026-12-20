import { useRef } from "react";
import { nextSegmentIndex } from "@/components/segmentedFilter";

/** Back to the focused pipeline on the board (its header is the list's tab stop). */
export function focusPipelineList() {
  document.querySelector<HTMLElement>("[data-board-header][tabindex='0']")?.focus();
}

export type PipelinePreviewTab = "run" | "definition";

const TABS: { id: PipelinePreviewTab; label: string; title: string }[] = [
  { id: "run", label: "Run", title: "The selected run, or the focused pipeline's latest run" },
  { id: "definition", label: "Definition", title: "Triggers and variables of the focused pipeline (D)" },
];

/**
 * Run / Definition switch in the preview pane's tab band, styled as underline
 * tabs to match Conversation / Preview / Details on other views. Arrows move
 * between the two, Enter / Escape go back to the pipeline list.
 */
export function PipelinePreviewTabs({
  active,
  disabled,
  onChange,
}: {
  active: PipelinePreviewTab;
  disabled: boolean;
  onChange: (tab: PipelinePreviewTab) => void;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  return (
    <div role="tablist" aria-label="Preview" className="flex h-full items-stretch gap-1">
      {TABS.map((tab, index) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            ref={(element) => {
              buttons.current[index] = element;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-keyshortcuts={tab.id === "definition" ? "D" : undefined}
            title={tab.title}
            disabled={disabled}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.id)}
            onKeyDown={(event) => {
              if (event.altKey || event.ctrlKey || event.metaKey) return;
              if (event.key === "Enter" || event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                focusPipelineList();
                return;
              }
              const next = nextSegmentIndex(event.key, index, TABS.length);
              if (next === null) return;
              event.preventDefault();
              event.stopPropagation();
              onChange(TABS[next].id);
              buttons.current[next]?.focus();
            }}
            className={`inline-flex h-full items-center border-b-2 px-2 text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${
              selected
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
