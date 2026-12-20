import { useEffect, useRef, useState } from "react";
import { Keyboard, Search, X } from "lucide-react";
import { resolveKeybindings, type KeybindingId } from "@/lib/keybindings";
import type { HelpSection } from "@/lib/helpEvents";
import { useFocusTrap } from "@/lib/useFocusTrap";

export function HelpDialog({ onClose, section: targetSection }: { onClose: () => void; section?: HelpSection }) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  useFocusTrap(dialogRef);

  // Focus the close button on open so the dialog is keyboard-operable from the
  // start; Escape closes (App returns focus to the opener). (#443)
  useEffect(() => {
    closeButtonRef.current?.focus();
    // Opened from a view's `?` button: bring that view's key section into view.
    if (targetSection) {
      document
        .querySelector(`[data-help-section="${targetSection}"]`)
        ?.scrollIntoView?.({ block: "start" });
    }
  }, [targetSection]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (query.trim()) {
          event.preventDefault();
          event.stopPropagation();
          setQuery("");
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [onClose, query]);

  useEffect(() => {
    const root = bodyRef.current;
    if (!root) return;
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    for (const grp of root.querySelectorAll<HTMLElement>("[data-help-group]")) {
      let visibleInGroup = 0;
      for (const item of grp.querySelectorAll<HTMLElement>("[data-help-row]")) {
        const match = terms.length === 0 || terms.every((term) => (item.textContent ?? "").toLowerCase().includes(term));
        item.classList.toggle("hidden", !match);
        if (match) visibleInGroup += 1;
      }
      grp.classList.toggle("hidden", terms.length > 0 && visibleInGroup === 0);
    }
  }, [query]);

  const section = "text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2";
  // The section a view's `?` button asked for is drawn in the accent colour.
  const sectionProps = (id: HelpSection) => ({
    "data-help-section": id,
    className: id === targetSection ? "mb-2 text-xs font-semibold uppercase tracking-wider text-primary" : section,
  });
  // Spacing sits on the section wrapper: each heading is its own wrapper's
  // first child, so a `first:` margin on the heading never separated sections.
  const group = "break-inside-avoid mt-4 first:mt-0";
  const row = "flex items-start justify-between gap-4 py-0.5";
  const kbd = "shrink-0 whitespace-nowrap rounded bg-muted px-1.5 py-0.5 text-xs font-mono";

  // Effective combos for the rebindable app-level shortcuts. Grid-local rows
  // below stay static because those keys are not customizable yet.
  const keys = resolveKeybindings();
  const combo = (id: KeybindingId) => keys[id];
  const gotoKeys = [
    combo("gotoMyReviews"),
    combo("gotoPullRequestSearch"),
    combo("gotoMyWorkItems"),
    combo("gotoWorkItemSearch"),
    combo("gotoWorkItemViews"),
    combo("gotoNotifications"),
    combo("gotoInbox"),
    combo("gotoHome"),
    combo("gotoSettings"),
  ].join("/");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      aria-hidden="false"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        className="relative flex max-h-[85vh] w-full max-w-5xl flex-col rounded-lg border border-border bg-popover p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex shrink-0 items-center justify-between gap-3">
          <h2 id="help-title" className="flex shrink-0 items-center gap-2 text-base font-semibold">
            <Keyboard className="h-4 w-4" aria-hidden="true" />
            Keyboard Shortcuts
          </h2>
          <div className="flex h-7 w-64 max-w-full items-center gap-1.5 rounded-md border border-input bg-field px-2 focus-within:ring-2 focus-within:ring-ring">
            <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter shortcuts…"
              aria-label="Filter shortcuts"
              className="min-w-0 flex-1 bg-transparent text-xs outline-none"
            />
            {query ? (
              <button
                type="button"
                aria-label="Clear filter"
                onClick={() => setQuery("")}
                className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="h-3 w-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
          <button
            ref={closeButtonRef}
            aria-label="Close keyboard shortcuts"
            className="rounded p-1 text-muted-foreground hover:bg-muted focus:outline-none focus:ring-2 focus:ring-ring"
            onClick={onClose}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto pr-1 text-sm" tabIndex={0}>
        <div className="md:columns-2 md:gap-8">
        <div data-help-group className={group}>
          <p className={section}>Navigation</p>
          <div data-help-row className={row}><span>Settings</span><kbd className={kbd}>{combo("openSettings")}</kbd></div>
          <div data-help-row className={row}><span>Focus left navigation</span><kbd className={kbd}>{combo("focusNavigation")}</kbd></div>
          <div data-help-row className={row}><span>Collapse / expand left navigation</span><kbd className={kbd}>{combo("toggleSidebar")}</kbd></div>
          <div data-help-row className={row}><span>Open / close the Agent panel (ask about the selected item from any view)</span><kbd className={kbd}>{combo("toggleAgent")}</kbd></div>
          <div data-help-row className={row}><span>Agent panel: move / fold-unfold conversation / reply / new request / close</span><kbd className={kbd}>↑↓ / → ← / R / M / Esc</kbd></div>
          <div data-help-row className={row}><span>Agent panel: show in result / re-attach / resolve-reopen / delete / undo delete</span><kbd className={kbd}>Enter / L / X / Del / Ctrl+Z</kbd></div>
          <div data-help-row className={row}><span>Move in left navigation</span><kbd className={kbd}>↑ ↓ Home End</kbd></div>
          <div data-help-row className={row}><span>Reorder navigation entry</span><kbd className={kbd}>Alt+↑ / Alt+↓</kbd></div>
          <div data-help-row className={row}><span>Expand / collapse section</span><kbd className={kbd}>← →</kbd></div>
          <div data-help-row className={row}><span>Open focused navigation item</span><kbd className={kbd}>Enter</kbd></div>
          <div data-help-row className={row}><span>Typeahead in navigation</span><kbd className={kbd}>A–Z</kbd></div>
          <div data-help-row className={row}><span>Back / forward through views</span><kbd className={kbd}>Alt+← / Alt+→</kbd></div>
          <div data-help-row className={row}><span>Sync now</span><kbd className={kbd}>{combo("syncNow")}</kbd></div>
          <div data-help-row className={row}><span>Refresh current view</span><kbd className={kbd}>{combo("refreshCurrentView")}</kbd></div>
          <div data-help-row className={row}><span>Command palette</span><kbd className={kbd}>{combo("commandPalette")}</kbd></div>
          <div data-help-row className={row}><span>Focus grid</span><kbd className={kbd}>{combo("focusGrid")}</kbd></div>
          <div data-help-row className={row}><span>Focus preview</span><kbd className={kbd}>{combo("focusPreview")}</kbd></div>
          <div data-help-row className={row}><span>Next / previous visible pane (wraps around, includes Result)</span><kbd className={kbd}>Ctrl+Tab / Ctrl+Shift+Tab</kbd></div>
          <div data-help-row className={row}><span>Adjacent grid / editable pane (from rows / preview body)</span><kbd className={kbd}>← →</kbd></div>
          <div data-help-row className={row}><span>Grid → preview / back to grid</span><kbd className={kbd}>Enter / → · Esc / ←</kbd></div>
          <div data-help-row className={row}><span>Focus views panel</span><kbd className={kbd}>{combo("focusViewsPanel")}</kbd></div>

        </div>
        <div data-help-group className={group}>
          <p {...sectionProps("reviews")}>My Reviews / My Pull Requests</p>
          <div data-help-row className={row}><span>Focus search</span><kbd className={kbd}>/</kbd></div>
          <div data-help-row className={row}><span>Open / focus preview</span><kbd className={kbd}>Enter / →</kbd></div>
          <div data-help-row className={row}><span>Open in Azure DevOps</span><kbd className={kbd}>O / Ctrl+Enter</kbd></div>
          <div data-help-row className={row}><span>Vote: Approve / Suggestions / Wait / Reject / None</span><kbd className={kbd}>A / S / W / X / 0</kbd></div>
          <div data-help-row className={row}><span>Request agent review (selected rows)</span><kbd className={kbd}>I</kbd></div>
          <div data-help-row className={row}><span>Review files (diff, Viewed, line comments)</span><kbd className={kbd}>V</kbd></div>
          <div data-help-row className={row}><span>Collapse / expand section</span><kbd className={kbd}>Tab to header · Enter</kbd></div>
          <div data-help-row className={row}><span>Maximize preview</span><kbd className={kbd}>\</kbd></div>
          <div data-help-row className={row}><span>Show drafts</span><kbd className={kbd}>D</kbd></div>
          <div data-help-row className={row}><span>Group by status / repository</span><kbd className={kbd}>B</kbd></div>
          <div data-help-row className={row}><span>Copy URL</span><kbd className={kbd}>C</kbd></div>
          <div data-help-row className={row}><span>Copy as Grid: selected rows as a table (paste into email)</span><kbd className={kbd}>Ctrl+C</kbd></div>
          <div data-help-row className={row}><span>Copy as Link: one link per selected row</span><kbd className={kbd}>Ctrl+Shift+C</kbd></div>
          <div data-help-row className={row}><span>Copy as Markdown link</span><kbd className={kbd}>L</kbd></div>
          <div data-help-row className={row}><span>Snooze selected row</span><kbd className={kbd}>Z</kbd></div>
          <div data-help-row className={row}><span>Comment on the review result (Result tab, also PR Search)</span><kbd className={kbd}>R</kbd></div>
          <div data-help-row className={row}><span>Focus PR comment</span><kbd className={kbd}>{combo("focusComment")} / M</kbd></div>
          <div data-help-row className={row}><span>Next unresolved reply · Enter to write · Esc to list</span><kbd className={kbd}>Shift+M</kbd></div>
          <div data-help-row className={row}><span>Filter comments</span><kbd className={kbd}>F</kbd></div>
          <div data-help-row className={row}><span>Move row</span><kbd className={kbd}>J/K ↑ ↓ PgUp PgDn Home End</kbd></div>
          <div data-help-row className={row}><span>Jump to next / previous PR needing action (My Pull Requests)</span><kbd className={kbd}>N / Shift+N</kbd></div>
          <div data-help-row className={row}><span>Select multiple (check file-overlap conflict risk)</span><kbd className={kbd}>Shift+↑ ↓ · Shift+click · Ctrl+click</kbd></div>

        </div>
        <div data-help-group className={group}>
          <p {...sectionProps("file-review")}>PR file review</p>
          <div data-help-row className={row}><span>Definition · callers · move · close</span><kbd className={kbd}>F12 · Ctrl+Click / Shift+F12 · ↑ / ↓ · Esc</kbd></div>
          <div data-help-row className={row}><span>My comments: the code then and now</span><kbd className={kbd}>M</kbd></div>
          <div data-help-row className={row}><span>Add comment to review · submit review</span><kbd className={kbd}>Ctrl+Shift+Enter · Shift+S</kbd></div>
          <div data-help-row className={row}><span>Check line later · list</span><kbd className={kbd}>B · Shift+B</kbd></div>
          <div data-help-row className={row}><span>Ask the agent about the lines · line history</span><kbd className={kbd}>I · H</kbd></div>
          <div data-help-row className={row}><span>Moved code · repeated changes</span><kbd className={kbd}>D · X</kbd></div>
          <div data-help-row className={row}><span>Switch code / test · rendered Markdown</span><kbd className={kbd}>T · G</kbd></div>
          <div data-help-row className={row}><span>All files on one page · show new push</span><kbd className={kbd}>A · U</kbd></div>
          <div data-help-row className={row}><span>Previous / next commit</span><kbd className={kbd}>, / .</kbd></div>
          <div data-help-row className={row}><span>Next / previous file · next unviewed</span><kbd className={kbd}>J / K · ]</kbd></div>
          <div data-help-row className={row}><span>Go to file · filter files · find in file · search PR</span><kbd className={kbd}>Ctrl+P · / · Ctrl+F · Ctrl+Shift+F</kbd></div>
          <div data-help-row className={row}><span>Next / previous change · comment</span><kbd className={kbd}>N / P · Shift+N / Shift+P</kbd></div>
          <div data-help-row className={row}><span>Line cursor · select range · split: before / after</span><kbd className={kbd}>↑ / ↓ · Shift+↑ / ↓ · ← / →</kbd></div>
          <div data-help-row className={row}><span>Copy link to line(s) · to file</span><kbd className={kbd}>L · Shift+L</kbd></div>
          <div data-help-row className={row}><span>Comment on line(s) · comment on file</span><kbd className={kbd}>C · Shift+C</kbd></div>
          <div data-help-row className={row}><span>Reply to line thread · resolve / reactivate</span><kbd className={kbd}>R · Shift+R</kbd></div>
          <div data-help-row className={row}><span>Fold all comments to one line · unfold</span><kbd className={kbd}>Z</kbd></div>
          <div data-help-row className={row}><span>This list of keys</span><kbd className={kbd}>?</kbd></div>
          <div data-help-row className={row}><span>Viewed (file / folder) · viewed &amp; next · open in web</span><kbd className={kbd}>V · Shift+V · O</kbd></div>
          <div data-help-row className={row}><span>Expand +20 context lines · fold context</span><kbd className={kbd}>E · Shift+E</kbd></div>
          <div data-help-row className={row}><span>Split view · full file · whitespace</span><kbd className={kbd}>S · F · W</kbd></div>
          <div data-help-row className={row}><span>Toggle file list (resize: drag or ← / → on the bar)</span><kbd className={kbd}>Ctrl+B / {"\\"}</kbd></div>
        </div>
        <div data-help-group className={group}>
          <p {...sectionProps("pr-search")}>PR Search / WI Search</p>
          <div data-help-row className={row}><span>Focus search</span><kbd className={kbd}>/</kbd></div>
          <div data-help-row className={row}><span>Open / focus preview</span><kbd className={kbd}>Enter / →</kbd></div>
          <div data-help-row className={row}><span>Open in Azure DevOps</span><kbd className={kbd}>O / Ctrl+Enter</kbd></div>
          <div data-help-row className={row}><span>Maximize preview</span><kbd className={kbd}>\</kbd></div>
          <div data-help-row className={row}><span>Copy URL</span><kbd className={kbd}>C</kbd></div>
          <div data-help-row className={row}><span>Copy as Grid: selected rows as a table</span><kbd className={kbd}>Ctrl+C</kbd></div>
          <div data-help-row className={row}><span>Copy as Link: one link per selected row</span><kbd className={kbd}>Ctrl+Shift+C</kbd></div>
          <div data-help-row className={row}><span>Copy as Markdown link</span><kbd className={kbd}>L</kbd></div>
          <div data-help-row className={row}><span>Move row</span><kbd className={kbd}>J/K ↑ ↓ PgUp PgDn Home End</kbd></div>
          <div data-help-row className={row}><span>Select multiple</span><kbd className={kbd}>Shift+↑ ↓ · Shift+click · Ctrl+click</kbd></div>
          <div data-help-row className={row}><span>Mark done / restore (My Reviews, My Pull Requests, My Items)</span><kbd className={kbd}>E</kbd></div>

        </div>
        <div data-help-group className={group}>
          <p {...sectionProps("work-items")}>Work Items</p>
          <div data-help-row className={row}><span>Investigate selected rows or the focused work item</span><kbd className={kbd}>I</kbd></div>
          <div data-help-row className={row}><span>Focus search</span><kbd className={kbd}>/</kbd></div>
          <div data-help-row className={row}><span>Open detail preview</span><kbd className={kbd}>Enter / →</kbd></div>
          <div data-help-row className={row}><span>Open in Azure DevOps</span><kbd className={kbd}>Ctrl+Enter / O</kbd></div>
          <div data-help-row className={row}><span>Copy URL</span><kbd className={kbd}>C</kbd></div>
          <div data-help-row className={row}><span>Copy as Grid: selected rows as a table (paste into email)</span><kbd className={kbd}>Ctrl+C</kbd></div>
          <div data-help-row className={row}><span>Copy as Link: one link per selected row</span><kbd className={kbd}>Ctrl+Shift+C</kbd></div>
          <div data-help-row className={row}><span>Copy as Markdown link</span><kbd className={kbd}>L</kbd></div>
          <div data-help-row className={row}><span>Move row</span><kbd className={kbd}>J/K ↑ ↓ PgUp PgDn Home End</kbd></div>
          <div data-help-row className={row}><span>Select row</span><kbd className={kbd}>Space · Shift+click · Ctrl+click</kbd></div>
          <div data-help-row className={row}><span>Assign selected item</span><kbd className={kbd}>A</kbd></div>
          <div data-help-row className={row}><span>Change state</span><kbd className={kbd}>S</kbd></div>
          <div data-help-row className={row}><span>Change priority</span><kbd className={kbd}>P</kbd></div>
          <div data-help-row className={row}><span>Edit custom field (press again for next)</span><kbd className={kbd}>F</kbd></div>
          <div data-help-row className={row}><span>Duplicate into a new item (preview)</span><kbd className={kbd}>D</kbd></div>
          <div data-help-row className={row}><span>Apply pending property changes</span><kbd className={kbd}>Ctrl+S</kbd></div>
          <div data-help-row className={row}><span>Discard pending property changes</span><kbd className={kbd}>Esc</kbd></div>
          <div data-help-row className={row}><span>Undo last apply (10s window)</span><kbd className={kbd}>U</kbd></div>
          <div data-help-row className={row}><span>Focus comment</span><kbd className={kbd}>{combo("focusComment")} / M</kbd></div>
          <div data-help-row className={row}><span>Post comment (+ apply pending changes)</span><kbd className={kbd}>Ctrl+Enter</kbd></div>
          <div data-help-row className={row}><span>Return to grid (from input / preview)</span><kbd className={kbd}>Esc / ←</kbd></div>
          <div data-help-row className={row}><span>Reorder / move preview section (header focused; or drag)</span><kbd className={kbd}>Alt+↑ ↓ / Alt+← →</kbd></div>
          <div data-help-row className={row}><span>Snooze selected row (My Items / Views / Search)</span><kbd className={kbd}>Z</kbd></div>
          <div data-help-row className={row}><span>Comment on the investigation result (Result panel)</span><kbd className={kbd}>R</kbd></div>
          <div data-help-row className={row}><span>Result: move block / extend</span><kbd className={kbd}>↑ ↓ / Shift+↑ ↓</kbd></div>
          <div data-help-row className={row}><span>Result: comment / open note / next-prev note</span><kbd className={kbd}>C / Enter / ] [</kbd></div>
          <div data-help-row className={row}><span>Result: ask the agent about the selected text / open Agent panel / open in browser</span><kbd className={kbd}>C / A / O</kbd></div>
          <div data-help-row className={row}><span>Note box: send / add to drafts / send all drafts</span><kbd className={kbd}>Ctrl+Enter / Alt+Enter / Ctrl+Shift+Enter</kbd></div>

        </div>
        <div data-help-group className={group}>
          <p className={section}>Work Item Views</p>
          <div data-help-row className={row}><span>Switch view (prev / next)</span><kbd className={kbd}>[ / ] · Ctrl+PgUp / PgDn</kbd></div>
          <div data-help-row className={row}><span>Jump to view 1–9</span><kbd className={kbd}>Ctrl+1–9</kbd></div>
          <div data-help-row className={row}><span>Toggle view cards / chips</span><kbd className={kbd}>Ctrl+B</kbd></div>
          <div data-help-row className={row}><span>Select view (in list)</span><kbd className={kbd}>← → ↑ ↓ · Home / End</kbd></div>
          <div data-help-row className={row}><span>Reorder view (in list)</span><kbd className={kbd}>Shift+← → ↑ ↓</kbd></div>
          <div data-help-row className={row}><span>Add / edit view</span><kbd className={kbd}>N / E</kbd></div>
          <div data-help-row className={row}><span>Run views / delete</span><kbd className={kbd}>R / Del</kbd></div>
          <div data-help-row className={row}><span>Save (in dialog)</span><kbd className={kbd}>Ctrl+Enter</kbd></div>

        </div>
        <div data-help-group className={group}>
          <p className={section}>Code</p>
          <div data-help-row className={row}><span>Find file by name (fuzzy)</span><kbd className={kbd}>T</kbd></div>
          <div data-help-row className={row}><span>Move in tree / type-ahead</span><kbd className={kbd}>↑ ↓ · Home / End · type</kbd></div>

          <p {...sectionProps("pipelines")}>Pipelines</p>
          <div data-help-row className={row}><span>Move between watched pipelines</span><kbd className={kbd}>J/K ↑ ↓ Home End</kbd></div>
          <div data-help-row className={row}><span>Expand / collapse runs · unwatch</span><kbd className={kbd}>Enter · Delete</kbd></div>
          <div data-help-row className={row}><span>Queue run / watch / definition of the focused pipeline</span><kbd className={kbd}>Q · W · D</kbd></div>
          <div data-help-row className={row}><span>Reorder (switches the sort to Manual)</span><kbd className={kbd}>Alt+↑ ↓</kbd></div>
          <div data-help-row className={row}><span>Move run row</span><kbd className={kbd}>J/K ↑ ↓ Home End</kbd></div>
          <div data-help-row className={row}><span>Open run preview</span><kbd className={kbd}>Enter</kbd></div>
          <div data-help-row className={row}><span>Open run in browser</span><kbd className={kbd}>Ctrl+Enter</kbd></div>
          <div data-help-row className={row}><span>Run details: first failure / re-run / cancel</span><kbd className={kbd}>F · R · X</kbd></div>
          <div data-help-row className={row}><span>Retry the focused failed stage (Timeline)</span><kbd className={kbd}>T</kbd></div>

        </div>
        <div data-help-group className={group}>
          <p {...sectionProps("inbox")}>Inbox</p>
          <div data-help-row className={row}><span>Priority (direct PR / WI mentions) / Other (team mentions and replies) / All: Tab to the filter in the tab strip, arrows switch, Enter returns to items</span><kbd className={kbd}>← → / ↑ ↓</kbd></div>
          <div data-help-row className={row}><span>Move row</span><kbd className={kbd}>J/K ↑ ↓ Home End PgUp PgDn</kbd></div>
          <div data-help-row className={row}><span>Focus the preview</span><kbd className={kbd}>Enter / →</kbd></div>
          <div data-help-row className={row}><span>Open in DevDeck</span><kbd className={kbd}>Shift+Enter</kbd></div>
          <div data-help-row className={row}><span>Open in Azure DevOps</span><kbd className={kbd}>O / Ctrl+Enter</kbd></div>
          <div data-help-row className={row}><span>Done / Reopen (then the next row is selected)</span><kbd className={kbd}>E</kbd></div>
          <div data-help-row className={row}><span>Resolve the thread + Done</span><kbd className={kbd}>Shift+E</kbd></div>
          <div data-help-row className={row}><span>Snooze / Unsnooze (presets: 1-5 in the menu)</span><kbd className={kbd}>Z</kbd></div>
          <div data-help-row className={row}><span>Remind me if no one replies (menu: 1-5 presets, or cancel; it returns as a Waiting row)</span><kbd className={kbd}>W</kbd></div>
          <div data-help-row className={row}><span>Mark the row / extend the marked range (E and Z then apply to all marked; Esc clears)</span><kbd className={kbd}>X / Shift+↑↓</kbd></div>
          <div data-help-row className={row}><span>Undo the last Done / Snooze / Reopen (all items of a bulk change)</span><kbd className={kbd}>U</kbd></div>
          <div data-help-row className={row}><span>Scroll the preview from the list</span><kbd className={kbd}>Space / Shift+Space</kbd></div>
          <div data-help-row className={row}><span>Expand / collapse the description</span><kbd className={kbd}>D</kbd></div>
          <div data-help-row className={row}><span>Focus comment (reply)</span><kbd className={kbd}>{combo("focusComment")} / M</kbd></div>
          <div data-help-row className={row}><span>Reply with Claude's draft (edit, then send)</span><kbd className={kbd}>Shift+R</kbd></div>
          <div data-help-row className={row}><span>Post the reply / post and resolve the thread (in the reply box)</span><kbd className={kbd}>Ctrl+Enter · Ctrl+Shift+Enter</kbd></div>
          <div data-help-row className={row}><span>Ask the agent (opens the Agent panel)</span><kbd className={kbd}>Q</kbd></div>
          <div data-help-row className={row}><span>Open the nth related link</span><kbd className={kbd}>1-9</kbd></div>
          <div data-help-row className={row}><span>Filter</span><kbd className={kbd}>/ · Ctrl+F</kbd></div>

          <p {...sectionProps("agent-work")}>Agent Work</p>
          <div data-help-row className={row}><span>Candidates / Runs (or Tab to the segments in the tab strip and use the arrows; Enter returns to items)</span><kbd className={kbd}>1-2</kbd></div>
          <div data-help-row className={row}><span>Move row · show Result</span><kbd className={kbd}>↑ ↓ · Enter</kbd></div>
          <div data-help-row className={row}><span>Open in DevDeck / in Azure DevOps</span><kbd className={kbd}>O / Shift+O</kbd></div>
          <div data-help-row className={row}><span>Retry a failed item now</span><kbd className={kbd}>R</kbd></div>
          <div data-help-row className={row}><span>Exclude from / include in automatic runs (toggle)</span><kbd className={kbd}>X</kbd></div>
          <div data-help-row className={row}><span>Runs: show finished (Done) runs · back to open runs</span><kbd className={kbd}>D · Esc</kbd></div>
          <div data-help-row className={row}><span>Ask the agent (opens the Agent panel)</span><kbd className={kbd}>Q</kbd></div>
          <div data-help-row className={row}><span>Candidates: select / select range / select all shown / exclude / run selected</span><kbd className={kbd}>Space / Shift+↑↓ / A / X / Ctrl+Enter</kbd></div>
          <div data-help-row className={row}><span>Candidates: filter</span><kbd className={kbd}>/ · Ctrl+F</kbd></div>

          <p {...sectionProps("home")}>Home</p>
          <div data-help-row className={row}><span>Move suggestion</span><kbd className={kbd}>↑ ↓</kbd></div>
          <div data-help-row className={row}><span>Ask Orchestrator (puts the ask in the chat input; Enter sends) / dismiss</span><kbd className={kbd}>Q / E</kbd></div>
          <div data-help-row className={row}><span>Look now</span><kbd className={kbd}>L</kbd></div>
          <div data-help-row className={row}><span>Chat input / Workers / new chat</span><kbd className={kbd}>M / W / N</kbd></div>
          <div data-help-row className={row}><span>Open the target in Azure DevOps</span><kbd className={kbd}>O / Ctrl+Enter</kbd></div>
          <div data-help-row className={row}><span>Workers: open / stop (Enter confirms)</span><kbd className={kbd}>Enter / X</kbd></div>
          <div data-help-row className={row}><span>Back to the suggestions</span><kbd className={kbd}>Esc</kbd></div>

          <p className={section}>Notifications</p>
          <div data-help-row className={row}><span>Move row</span><kbd className={kbd}>J/K ↑ ↓ Home End PgUp PgDn</kbd></div>
          <div data-help-row className={row}><span>Open / jump to item (marks read)</span><kbd className={kbd}>Enter</kbd></div>
          <div data-help-row className={row}><span>Open in Azure DevOps (marks read)</span><kbd className={kbd}>Ctrl+Enter</kbd></div>
          <div data-help-row className={row}><span>Mark selected read</span><kbd className={kbd}>R</kbd></div>

        </div>
        <div data-help-group className={group}>
          <p className={section}>General</p>
          <div data-help-row className={row}><span>Go to view</span><kbd className={kbd}>{combo("gotoLeader")} then {gotoKeys}</kbd></div>
          <div data-help-row className={row}><span>Apply pending work item changes</span><kbd className={kbd}>{combo("applyStaged")}</kbd></div>
          <div data-help-row className={row}><span>Back from the Done / Snoozed list to the open list (Inbox, My Reviews, Work Items)</span><kbd className={kbd}>Esc</kbd></div>
          <div data-help-row className={row}><span>Show this help</span><kbd className={kbd}>F1 / {combo("help")}</kbd></div>
          <div data-help-row className={row}><span>Close dialog</span><kbd className={kbd}>Esc</kbd></div>
        </div>
        </div>
        </div>
        <p className="mt-3 shrink-0 border-t border-border pt-2 text-xs text-muted-foreground">
          {query.trim() ? "Press Esc to clear filter, Esc again to close." : "Scroll for more shortcuts · Press Esc to close."}
        </p>
      </div>
    </div>
  );
}
