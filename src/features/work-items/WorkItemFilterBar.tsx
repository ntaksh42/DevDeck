import { useRef } from "react";
import { DockFilterBar, DockFilterInput, useDockFilter } from "@/components/DockFilterBar";
import { parseSearchQuery } from "@/lib/searchQuery";
import { focusPrimaryGrid } from "@/lib/utils";

function filterChipContent(value: string) {
  if (!parseSearchQuery(value).filters.length) return undefined;
  return value.split(/(\s+)/).map((token, index) => {
    const [filter] = parseSearchQuery(token).filters;
    if (!filter) return token;
    const prefixLength = token.startsWith("@") || token.startsWith("#") ? 1 : token.indexOf(":") + 1;
    return (
      <span key={index}>
        <span className="px-1 font-semibold capitalize">{filter.key}</span>
        <span className="rounded bg-card px-1 text-foreground">{token.slice(prefixLength)}</span>
      </span>
    );
  });
}

const SMART_FILTER_TITLE =
  "Smart filter: #1234 id, p:1–4 priority, @user assignee, s:active state, t:bug type. Unknown prefixes are searched as text.";

/** The work item grids' smart filter, folded into the grid's dock tab strip. */
export function WorkItemFilterBar({
  value,
  onChange,
  ariaLabel = "Filter",
  label = "Filter work items",
}: {
  value: string;
  onChange: (value: string) => void;
  ariaLabel?: string;
  label?: string;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const filter = useDockFilter(inputRef, focusPrimaryGrid);
  const trimmed = value.trim();

  return (
    <DockFilterBar
      label={label}
      open={filter.open}
      onOpen={filter.onOpen}
      onClose={filter.onClose}
      inputRef={inputRef}
      hasValue={!!trimmed}
      chips={trimmed ? [{ label: `“${trimmed}”`, content: filterChipContent(trimmed), onEdit: filter.onOpen, onClear: () => onChange("") }] : []}
    >
      <DockFilterInput
        inputRef={inputRef}
        value={value}
        onChange={onChange}
        placeholder="Filter… #1234, p:1, @user, s:active, t:bug"
        ariaLabel={ariaLabel}
        title={SMART_FILTER_TITLE}
      />
    </DockFilterBar>
  );
}
