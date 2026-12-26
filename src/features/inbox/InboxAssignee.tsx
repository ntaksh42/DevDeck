import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { listOrganizations, type WorkItemPreview } from "@/lib/azdoCommands";
import { AssigneePicker } from "@/features/work-items/PreviewEditors";
import { useAssigneeOptions } from "@/features/work-items/useAssigneeOptions";
import { isCurrentAssignee } from "@/features/work-items/workItemChanges";
import { isImeComposing } from "@/lib/utils";
import { Kbd } from "./InboxPreviewPanels";
import type { InboxPaneRequest } from "./inboxPresentation";
import type { InboxDetail } from "./useInboxDetail";

/** The open list of people. Kept by the preview: a change of its width moves the control to another place. */
export type AssigneePickerState = { itemId: number; openedByKey: boolean; from: Element | null };

/** Who the work item is assigned to; choosing someone changes it at once. */
export function InboxAssignee({
  itemId,
  workItem,
  detail,
  stacked,
  picker,
  onPickerChange,
  request,
  onRequestHandled,
  onLeave,
}: {
  itemId: number;
  workItem: WorkItemPreview;
  detail: Pick<InboxDetail, "assign" | "assigning">;
  /** In the side column, whose right edge is the edge of the pane. */
  stacked: boolean;
  /** Null while closed. */
  picker: AssigneePickerState | null;
  onPickerChange: (picker: AssigneePickerState | null) => void;
  /** A was pressed, maybe before the work item was read. */
  request: InboxPaneRequest | null;
  onRequestHandled: () => void;
  onLeave: () => void;
}) {
  const open = picker !== null;
  const [query, setQuery] = useState("");
  const { assign, assigning } = detail;
  const lastPicker = useRef<AssigneePickerState | null>(null);

  const organizations = useQuery({ queryKey: ["organizations"], queryFn: listOrganizations, staleTime: 5 * 60_000 });
  const { options, defaultLoading, optionsLoading, defaultError, optionsError } = useAssigneeOptions({
    item: workItem,
    preview: workItem,
    selfOrg: organizations.data?.find((org) => org.id === workItem.organizationId),
    open,
    query,
  });

  useEffect(() => {
    if (request?.target !== "assignee") return;
    // The panel may just have been brought to the front, which moves focus too.
    const timer = window.setTimeout(() => {
      if (!assigning) onPickerChange({ itemId, openedByKey: true, from: request.from });
      onRequestHandled();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [request, assigning, itemId, onPickerChange, onRequestHandled]);

  // Runs after the picker's own effect, which moves focus to its button.
  useEffect(() => {
    const closed = picker ? null : lastPicker.current;
    lastPicker.current = picker;
    if (!closed?.openedByKey) return;
    const { from } = closed;
    if (from instanceof HTMLElement && from.isConnected && from !== document.body) from.focus({ preventScroll: true });
    else onLeave();
  }, [picker, onLeave]);

  function changeOpen(next: boolean) {
    if (next && assigning) return;
    onPickerChange(next ? { itemId, openedByKey: false, from: null } : null);
    setQuery("");
  }

  return (
    <div
      className="inline-flex max-w-full items-center gap-1"
      onKeyDown={(event) => {
        if (!open || event.ctrlKey || event.altKey || event.metaKey) return;
        // Typing a letter on a name must not run the item's shortcuts (E would finish it).
        event.stopPropagation();
        // The list closes with Escape by itself; the button beside it does not.
        if (event.key === "Escape" && !event.defaultPrevented && !isImeComposing(event)) {
          event.preventDefault();
          changeOpen(false);
        }
      }}
    >
      <AssigneePicker
        current={assigning ? "Updating…" : workItem.assignedTo}
        error={query.trim() ? optionsError : defaultError}
        loading={defaultLoading || optionsLoading}
        onOpenChange={changeOpen}
        onQueryChange={setQuery}
        onSelect={(candidate) => {
          changeOpen(false);
          if (!isCurrentAssignee(workItem, candidate)) void assign(candidate).catch(() => undefined); // the details show why
        }}
        open={open}
        options={options}
        // Disabling the button would drop the focus it holds.
        pending={false}
        popupAlign={stacked ? "right" : "container"}
        query={query}
        shortcut="A"
      />
      <Kbd>A</Kbd>
    </div>
  );
}
