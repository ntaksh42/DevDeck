import {
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChevronDown } from "lucide-react";
import { isImeComposing } from "@/lib/utils";

/** `hint` follows the label in the list; typing matches the label alone. */
export type SelectOption = { value: string; label: string; hint?: string };
const NO_OPTIONS: SelectOption[] = [];

// A select that also accepts free typing to narrow the option list. Used for
// the Project and Pipeline pickers, which can grow long.
//
// `allowCustomValue` additionally lets the typed text itself be committed when
// it doesn't match any option (e.g. a branch name not yet fetched into the
// list). It is opt-in so existing pick-from-list-only callers are unaffected.
export function FilterableSelect({
  value,
  options: suggestions,
  onChange,
  disabled,
  placeholder,
  ariaLabel,
  allowCustomValue,
  onSubmitValue,
}: {
  value: string;
  /** Omit suggestions to keep the same input as a plain text field. */
  options?: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel: string;
  allowCustomValue?: boolean;
  /** Submit the active value directly on Ctrl/Command+Enter with the list open. */
  onSubmitValue?: (value: string) => void;
}) {
  const offersSuggestions = suggestions !== undefined;
  const options = suggestions ?? NO_OPTIONS;
  const [expanded, setOpen] = useState(false);
  const open = offersSuggestions && expanded;
  // The typed filter text. Empty while the list is open but untouched, so the
  // full option list shows; the selected label is surfaced via the input
  // placeholder rather than by seeding `query` (which would filter the list).
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hoveredRef = useRef(false);
  const listboxId = useId();
  const optionId = (index: number) => `${listboxId}-option-${index}`;

  // Custom (not-in-list) values have no option label, so fall back to the raw
  // value itself when free typing is allowed.
  const selectedLabel =
    options.find((option) => option.value === value)?.label ??
    (allowCustomValue ? value : "");

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((option) => option.label.toLowerCase().includes(needle));
  }, [options, query]);

  // The option to highlight before anything is typed: the current one. A typed
  // value that is not listed highlights nothing, so Ctrl+Enter still sends it.
  function currentIndex(list: SelectOption[]) {
    const index = list.findIndex((option) => option.value === value);
    if (index >= 0) return index;
    return allowCustomValue && value ? -1 : 0;
  }

  // Reset the active option whenever the filtered set changes, so a new query
  // never leaves the highlight on an unrelated option. An option that matches
  // the typed text exactly wins over the first partial match: typing "release"
  // must not pick "release/1.0" just because it is listed first. A match in the
  // same case wins over one that differs only in case (branch names can).
  useEffect(() => {
    const typed = query.trim();
    if (!typed) {
      setActiveIndex(currentIndex(filtered));
      return;
    }
    const needle = typed.toLowerCase();
    let exact = filtered.findIndex((option) => option.value === typed || option.label === typed);
    if (exact < 0) {
      exact = filtered.findIndex(
        (option) => option.label.toLowerCase() === needle || option.value.toLowerCase() === needle,
      );
    }
    setActiveIndex(Math.max(exact, 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered]);

  // Keep the active option in view as the arrow keys move past the visible
  // ones, and show the selected one on opening. Hovering must not scroll.
  useEffect(() => {
    if (hoveredRef.current) {
      hoveredRef.current = false;
      return;
    }
    if (!open) return;
    document.getElementById(`${listboxId}-option-${activeIndex}`)?.scrollIntoView?.({ block: "nearest" });
  }, [open, activeIndex, listboxId]);

  // Close when a click lands outside the widget. Routed through a ref so the
  // listener (subscribed only when `open` changes) always calls the latest
  // `closeList`, which closes over the current `query`.
  const closeListRef = useRef<(commitTyped: boolean) => void>(() => {});
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        closeListRef.current(true);
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function openList() {
    if (disabled || open || !offersSuggestions) return;
    setQuery("");
    // Highlight the currently selected option so it is the default Enter target.
    setActiveIndex(currentIndex(options));
    setOpen(true);
  }

  function commit(option: SelectOption) {
    onChange(option.value);
    setOpen(false);
    setQuery("");
  }

  // Closes the list. When `commitTyped` is set and free typing is allowed,
  // a typed value that wasn't picked from the list is committed as-is (e.g.
  // clicking away or tabbing off after typing a custom branch name).
  function closeList(commitTyped: boolean) {
    const typed = query.trim();
    if (commitTyped && allowCustomValue && typed) {
      onChange(typed);
    }
    setOpen(false);
    setQuery("");
  }
  closeListRef.current = closeList;

  function handleKeyDown(event: ReactKeyboardEvent) {
    if (!offersSuggestions || isImeComposing(event)) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) openList();
      else setActiveIndex((index) => Math.min(index + 1, filtered.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (open) setActiveIndex((index) => Math.max(index - 1, 0));
    } else if (event.key === "Enter") {
      const option = open ? filtered[activeIndex] : undefined;
      if (open && onSubmitValue && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        event.stopPropagation();
        if (option) commit(option);
        else closeList(true);
        onSubmitValue(option?.value ?? ((allowCustomValue && query.trim()) || value));
      } else if (option) {
        event.preventDefault();
        commit(option);
      } else if (open && allowCustomValue && (query.trim() || activeIndex < 0)) {
        event.preventDefault();
        closeList(true);
      }
    } else if (event.key === "Escape") {
      if (open) {
        // Stop the keydown from bubbling to dialogs/global handlers, but keep
        // focus on the input so the user can reopen or keep typing.
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        setQuery("");
      }
    }
  }

  // Close when focus leaves the widget entirely (e.g. Tab away).
  function handleBlur(event: ReactFocusEvent<HTMLDivElement>) {
    const next = event.relatedTarget as Node | null;
    if (next && containerRef.current?.contains(next)) return;
    closeList(true);
  }

  return (
    <div ref={containerRef} className="relative min-w-0 flex-1" onBlur={handleBlur}>
      <div className="frame-surface relative">
        <input
          type="text"
          role={offersSuggestions ? "combobox" : undefined}
          aria-expanded={offersSuggestions ? open : undefined}
          aria-controls={offersSuggestions ? listboxId : undefined}
          aria-autocomplete={offersSuggestions ? "list" : undefined}
          aria-activedescendant={
            open && filtered[activeIndex] ? optionId(activeIndex) : undefined
          }
          aria-label={ariaLabel}
          disabled={disabled}
          value={open ? query : selectedLabel}
          placeholder={open && selectedLabel ? selectedLabel : placeholder}
          onMouseDown={() => {
            // Toggle on click so a second click closes the list.
            if (open) closeList(true);
            else openList();
          }}
          onChange={(event) => {
            if (!offersSuggestions) {
              onChange(event.target.value);
              return;
            }
            setQuery(event.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full rounded-md border border-input bg-field text-sm outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-60 ${offersSuggestions ? "h-7 pl-3 pr-8" : "h-8 px-2"}`}
        />
        {offersSuggestions && (
          <ChevronDown
            className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
        )}
      </div>
      {open ? (
        <ul
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-md border border-border bg-popover py-1 shadow-md"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-1.5 text-sm text-muted-foreground">No matches</li>
          ) : (
            filtered.map((option, index) => (
              <li
                key={option.value}
                id={optionId(index)}
                role="option"
                aria-selected={option.value === value}
                onMouseMove={() => {
                  if (index === activeIndex) return;
                  hoveredRef.current = true;
                  setActiveIndex(index);
                }}
                onPointerDown={(event) => {
                  // Prevent the input from losing focus before we commit.
                  event.preventDefault();
                  commit(option);
                }}
                className={`cursor-pointer px-3 py-1.5 text-sm ${
                  index === activeIndex ? "bg-accent text-accent-foreground" : ""
                } ${option.value === value ? "font-medium" : ""}`}
              >
                {option.label}
                {option.hint ? <span className="ml-2 text-xs text-muted-foreground">{option.hint}</span> : null}
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
