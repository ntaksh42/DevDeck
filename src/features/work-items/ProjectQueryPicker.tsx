import { useMemo, useState, type ReactNode } from 'react';
import type { ProjectQueryOption } from '@/lib/azdoCommands';
import { useGridVirtualizer } from '@/lib/useGridVirtualizer';

const ROW_HEIGHT = 28;

function splitTerms(filter: string): string[] {
  return filter.toLowerCase().split(/[\s　]+/).filter(Boolean);
}

// Lower is better: name starts with the first term, then every term in the
// name, then matches that needed the folder path.
function matchRank(query: ProjectQueryOption, terms: string[]): number {
  const name = query.name.toLowerCase();
  if (name.startsWith(terms[0])) return 0;
  return terms.every((term) => name.includes(term)) ? 1 : 2;
}

export function filterProjectQueries(
  queries: ProjectQueryOption[],
  filter: string,
): ProjectQueryOption[] {
  const terms = splitTerms(filter);
  if (terms.length === 0) return queries;
  return queries
    .filter((query) => {
      const haystack = `${query.folderPath}/${query.name}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    })
    .map((query) => ({ query, rank: matchRank(query, terms) }))
    .sort((a, b) => a.rank - b.rank)
    .map(({ query }) => query);
}

/** Wraps each occurrence of the filter terms in `<mark>`. */
export function highlightTerms(text: string, terms: string[]): ReactNode {
  const lower = text.toLowerCase();
  // Case folding that changes length (rare) would shift offsets; skip it.
  if (terms.length === 0 || lower.length !== text.length) return text;
  const marked = new Array<boolean>(text.length).fill(false);
  for (const term of terms) {
    for (let at = lower.indexOf(term); at !== -1; at = lower.indexOf(term, at + 1)) {
      marked.fill(true, at, at + term.length);
    }
  }
  const parts: ReactNode[] = [];
  let start = 0;
  for (let i = 1; i <= text.length; i++) {
    if (i === text.length || marked[i] !== marked[start]) {
      const chunk = text.slice(start, i);
      parts.push(
        marked[start] ? (
          <mark key={start} className="rounded-sm bg-warning/30 text-inherit">
            {chunk}
          </mark>
        ) : (
          chunk
        ),
      );
      start = i;
    }
  }
  return parts;
}

type ProjectQueryPickerProps = {
  queries: ProjectQueryOption[];
  hasProject: boolean;
  loading: boolean;
  error: string | null;
  onSelect: (query: ProjectQueryOption) => void;
};

export function ProjectQueryPicker({
  queries,
  hasProject,
  loading,
  error,
  onSelect,
}: ProjectQueryPickerProps) {
  const [filter, setFilter] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const filtered = useMemo(() => filterProjectQueries(queries, filter), [queries, filter]);
  const terms = useMemo(() => splitTerms(filter), [filter]);
  // Enabled while loading: the tab moves focus here before the queries arrive.
  const disabled = !hasProject;

  // Projects can hold thousands of queries, so only the visible rows are drawn.
  const { scrollerRef, firstRow, lastRow, topPadding, bottomPadding, totalHeight, scrollRowIntoView } =
    useGridVirtualizer({ rowCount: filtered.length, rowHeight: ROW_HEIGHT, overscan: 6 });

  function moveTo(index: number) {
    setActiveIndex(index);
    scrollRowIntoView(index);
  }

  const placeholder = !hasProject
    ? 'Select a project first'
    : loading
      ? 'Loading queries…'
      : queries.length === 0
        ? 'No queries found'
        : `Filter ${queries.length} queries by folder or name…`;

  return (
    <div className="grid gap-1.5">
      <label
        className="text-xs font-medium text-muted-foreground"
        htmlFor="view-project-query-filter"
      >
        Import an Azure DevOps query
        <span className="ml-1 font-normal text-muted-foreground">
          (fetches the project's Shared/My Queries and fills Name + WIQL)
        </span>
      </label>
      <input
        id="view-project-query-filter"
        role="combobox"
        aria-expanded={!disabled && queries.length > 0}
        aria-controls="view-project-query-list"
        aria-autocomplete="list"
        aria-activedescendant={
          filtered[activeIndex] ? `view-project-query-${filtered[activeIndex].id}` : undefined
        }
        value={filter}
        disabled={disabled}
        placeholder={placeholder}
        onChange={(event) => {
          setFilter(event.target.value);
          moveTo(0);
        }}
        onKeyDown={(event) => {
          // Enter while an IME is composing confirms the candidate, not the row.
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            event.stopPropagation();
            if (filtered.length === 0) return;
            const step = event.key === 'ArrowDown' ? 1 : -1;
            moveTo((activeIndex + step + filtered.length) % filtered.length);
          } else if (event.key === 'Enter') {
            // Never let Enter submit the surrounding form from this field.
            event.preventDefault();
            if (event.ctrlKey || event.metaKey) return;
            event.stopPropagation();
            const query = filtered[activeIndex];
            if (query) onSelect(query);
          } else if (event.key === 'Escape' && filter) {
            // First Escape clears the filter; the next one closes the dialog.
            event.stopPropagation();
            setFilter('');
            moveTo(0);
          }
        }}
        className="h-9 rounded-md border border-input bg-field px-3 text-sm outline-none focus:ring-2 focus:ring-ring disabled:opacity-60"
      />
      {!disabled && queries.length > 0 ? (
        <div
          ref={scrollerRef}
          className="max-h-72 overflow-y-auto rounded-md border border-border bg-background text-sm"
        >
          {filtered.length === 0 ? (
            <p className="px-3 py-1.5 text-xs text-muted-foreground">No matching queries</p>
          ) : null}
          <ul
            id="view-project-query-list"
            role="listbox"
            aria-label="Azure DevOps queries"
            style={{ minHeight: totalHeight, paddingTop: topPadding, paddingBottom: bottomPadding }}
          >
            {filtered.slice(firstRow, lastRow).map((query, offset) => {
              const index = firstRow + offset;
              return (
                <li
                  key={query.id}
                  id={`view-project-query-${query.id}`}
                  role="option"
                  aria-selected={index === activeIndex}
                  title={`${query.folderPath}/${query.name}`}
                  aria-setsize={filtered.length}
                  aria-posinset={index + 1}
                  // Not mouseenter: scrolling with the arrow keys moves rows under a resting pointer.
                  onMouseMove={() => setActiveIndex(index)}
                  onClick={() => onSelect(query)}
                  style={{ height: ROW_HEIGHT }}
                  className={`flex cursor-pointer items-center gap-2 px-3 ${
                    index === activeIndex ? 'bg-secondary' : ''
                  }`}
                >
                  <span className="min-w-0 truncate">{highlightTerms(query.name, terms)}</span>
                  <span className="ml-auto max-w-[50%] shrink-0 truncate text-2xs text-muted-foreground">
                    {highlightTerms(query.folderPath, terms)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  );
}
