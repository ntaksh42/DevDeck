import { isImeComposing } from "@/lib/utils";
import { type ReactNode, useState } from "react";
import { ChevronRight, Loader2, X } from "lucide-react";
import { readStoredJson, writeStoredJson } from "@/lib/storage";
import { ShortcutHint } from "@/components/ShortcutHint";
import { splitWorkItemTags } from "./workItemChanges";
import { stopPreviewNavigationKeyDown } from "./workItemPreviewHelpers";
import { SectionGrip, usePreviewSectionHeaderMoveProps } from "./PreviewSectionMover";

const WI_PREVIEW_COLLAPSED_SECTIONS_STORAGE_KEY =
  "azdodeck:view:wiPreviewCollapsedSections:v1";

let cachedCollapsed: Set<string> | null = null;
let collapsedClearQueued = false;

function scheduleCollapsedClear() {
  if (collapsedClearQueued) return;
  collapsedClearQueued = true;
  queueMicrotask(() => {
    collapsedClearQueued = false;
    cachedCollapsed = null;
  });
}

function loadCollapsedPreviewSections(): Set<string> {
  if (cachedCollapsed) return new Set(cachedCollapsed);
  const loaded = readStoredJson<Set<string>>(
    WI_PREVIEW_COLLAPSED_SECTIONS_STORAGE_KEY,
    (raw) =>
      Array.isArray(raw)
        ? new Set(raw.filter((value): value is string => typeof value === "string"))
        : undefined,
    new Set<string>(),
  );
  cachedCollapsed = loaded;
  scheduleCollapsedClear();
  return new Set(loaded);
}

function storeCollapsedPreviewSections(collapsed: Set<string>) {
  cachedCollapsed = new Set(collapsed);
  scheduleCollapsedClear();
  writeStoredJson(WI_PREVIEW_COLLAPSED_SECTIONS_STORAGE_KEY, [...collapsed]);
}

export function PreviewControl({
  children,
  label,
  shortcut,
}: {
  children: ReactNode;
  label: string;
  shortcut?: string;
}) {
  return (
    // Pickers return focus to their trigger on close. The trigger's own
    // rectangular outline overlapped this pill's border and label, so the
    // keyboard focus ring is drawn on the pill itself instead.
    <div className="group/pill inline-flex max-w-full min-w-0 items-center gap-1 rounded-full border border-border bg-card py-0.5 pl-2 pr-1.5 has-[>div>*>button:focus-visible]:border-ring has-[>div>*>button:focus-visible]:ring-1 has-[>div>*>button:focus-visible]:ring-ring">
      <span className="shrink-0 text-2xs font-medium leading-4 text-muted-foreground">
        {label}
      </span>
      <div className="flex min-w-0 items-center leading-4 [&>*>button:focus-visible]:outline-none">{children}</div>
      {/* The key hint only shows while the pill is hovered or focused, so the
          idle header isn't a row of little boxes. */}
      {shortcut ? (
        <span className="hidden group-focus-within/pill:inline-flex group-hover/pill:inline-flex">
          <ShortcutHint>{shortcut}</ShortcutHint>
        </span>
      ) : null}
    </div>
  );
}

export function PreviewField({
  label,
  value,
  wide = false,
}: {
  label: string;
  value: string;
  wide?: boolean;
}) {
  return (
    <div
      className={`inline-flex max-w-full items-baseline gap-1 rounded-full border border-border bg-card py-0.5 pl-2 pr-2.5 ${
        wide ? "w-full" : "min-w-0"
      }`}
    >
      <dt className="shrink-0 text-2xs font-medium leading-4 text-muted-foreground">
        {label}
      </dt>
      <dd
        className={`min-w-0 text-xs font-semibold leading-4 text-foreground ${
          wide ? "break-words" : "truncate"
        }`}
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}

export const previewHeaderClass =
  "group flex w-full items-center gap-1 border-b border-l-4 border-border border-l-primary bg-card px-1.5 py-0.5 text-left hover:bg-info/20 focus:outline-none focus:ring-1 focus:ring-ring";

export function PreviewSection({
  children,
  className = "",
  collapseId,
  title,
}: {
  children: ReactNode;
  className?: string;
  collapseId: string;
  title: string;
}) {
  const [collapsed, setCollapsed] = useState(() =>
    loadCollapsedPreviewSections().has(collapseId),
  );
  // Present when the section sits in a movable preview slot (drag / Alt+Arrow).
  const move = usePreviewSectionHeaderMoveProps();

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current;
      const stored = loadCollapsedPreviewSections();
      if (next) stored.add(collapseId);
      else stored.delete(collapseId);
      storeCollapsedPreviewSections(stored);
      return next;
    });
  }

  return (
    <section className={`mt-1.5 min-w-0 ${className}`}>
      <div data-section-header className="sticky top-0 z-10 mb-0.5 bg-card pt-0.5">
        <button
          type="button"
          aria-expanded={!collapsed}
          onClick={toggleCollapsed}
          {...move}
          className={previewHeaderClass}
        >
          <ChevronRight
            className={`h-3 w-3 shrink-0 text-info transition-transform ${collapsed ? "" : "rotate-90"}`}
            aria-hidden="true"
          />
          <h3 className="truncate text-sm font-semibold leading-5 text-foreground">
            {title}
          </h3>
          <SectionGrip show={move !== null} />
        </button>
      </div>
      {collapsed ? null : children}
    </section>
  );
}

export function PreviewTagsField({
  label,
  value,
  pending = false,
  onChange,
}: {
  label: string;
  value: string | null;
  pending?: boolean;
  onChange?: (tags: string[]) => void;
}) {
  const tags = splitWorkItemTags(value);
  const [draft, setDraft] = useState("");

  function addDraftTag() {
    const tag = draft.trim();
    if (!tag || !onChange) return;
    setDraft("");
    if (tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) return;
    onChange([...tags, tag]);
  }

  return (
    <div className="flex w-full min-w-0 items-baseline gap-1.5">
      <dt className="shrink-0 text-2xs font-extrabold uppercase tracking-wide leading-4 text-muted-foreground">
        {label}
      </dt>
      <dd className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        {tags.length === 0 && !onChange ? (
          <span className="text-2xs font-bold leading-4 text-foreground">—</span>
        ) : (
          tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex max-w-full items-center gap-0.5 truncate rounded-full border border-border bg-secondary px-2 py-px text-2xs font-semibold leading-4 text-secondary-foreground"
              title={tag}
            >
              {tag}
              {onChange ? (
                <button
                  type="button"
                  aria-label={`Remove tag ${tag}`}
                  disabled={pending}
                  onClick={() => onChange(tags.filter((existing) => existing !== tag))}
                  className="rounded text-muted-foreground hover:text-foreground disabled:opacity-50"
                >
                  <X className="h-2.5 w-2.5" aria-hidden="true" />
                </button>
              ) : null}
            </span>
          ))
        )}
        {onChange ? (
          <input
            value={draft}
            disabled={pending}
            placeholder="+ tag"
            aria-label="Add tag"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              stopPreviewNavigationKeyDown(event);
              if (event.key === "Enter" && !isImeComposing(event)) {
                event.preventDefault();
                addDraftTag();
              }
            }}
            onBlur={addDraftTag}
            className="w-16 min-w-0 rounded-sm border border-transparent bg-transparent px-1 text-2xs leading-4 outline-none placeholder:text-muted-foreground focus:border-input focus:bg-field disabled:opacity-50"
          />
        ) : null}
        {pending ? (
          <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" aria-hidden="true" />
        ) : null}
      </dd>
    </div>
  );
}
