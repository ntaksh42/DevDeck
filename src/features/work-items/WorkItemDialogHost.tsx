import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import {
  commandErrorMessage,
  searchAll,
  type WorkItemPreview,
  type WorkItemSummary,
} from "@/lib/azdoCommands";
import { NAVIGATE_WORK_ITEM_EVENT, type NavigateWorkItemDetail } from "@/lib/crossLinks";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { useActiveOrganizationId } from "@/lib/useActiveConnection";
import { recordRecentWorkItem } from "@/lib/recentItems";
import { focusPrimaryGrid } from "@/lib/utils";
import { OPEN_LINKED_DIFF, OPEN_PR_DIFF_REVIEW_EVENT } from "@/features/pull-requests/diff-review/openPrDiffReview";
import { PreviewToolbarSlotProvider, usePreviewToolbarSlot } from "@/components/PreviewToolbarSlot";
import { MemoWorkItemPreviewPanel } from "./MemoWorkItemPreviewPanel";
import { PreviewInDialogContext } from "./previewInDialog";
import { ConfirmDialog, useConfirm } from "@/components/ConfirmDialog";
import { CreateWorkItemDialog, type CreateWorkItemDraft } from "./CreateWorkItemDialog";
import type { WorkItemDuplicateDraft } from "./workItemChanges";
import { loadWorkItemPreview } from "./loadWorkItemPreview";
import { loadCustomPreviewFields, storeCustomPreviewFields, type CustomPreviewField } from "./previewFieldsStorage";
import { workItemQueryKeys } from "./queryKeys";
import { markWorkItemRead, workItemUnreadKey } from "./workItemUnreadTracking";

type Target = NavigateWorkItemDetail & {
  returnFocus: HTMLElement | null;
  requestId: number;
  /** Opened from inside a diff review, so it has to sit above it. */
  overDiff: boolean;
};

/**
 * Mounted once at the app root; shows one work item over the current view when
 * something links to it (palette, `#id`, PR / Inbox / notification links).
 */
export function WorkItemDialogHost() {
  const [target, setTarget] = useState<Target | null>(null);

  useEffect(() => {
    let requestId = 0;
    function onOpen(event: Event) {
      const detail = (event as CustomEvent<NavigateWorkItemDetail>).detail;
      if (!detail) return;
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      requestId += 1;
      // A link inside the dialog replaces its item; Esc still returns to the first opener.
      const overDiff = !!document.querySelector('[role="dialog"][aria-label^="Review files of pull request"]');
      setTarget((current) => ({ ...detail, returnFocus: current ? current.returnFocus : active, requestId, overDiff }));
    }
    window.addEventListener(NAVIGATE_WORK_ITEM_EVENT, onOpen);
    return () => window.removeEventListener(NAVIGATE_WORK_ITEM_EVENT, onOpen);
  }, []);

  const close = useCallback(() => {
    setTarget(null);
    const opener = target?.returnFocus;
    window.setTimeout(() => {
      if (opener && opener !== document.body && document.contains(opener)) opener.focus();
      // A diff review that replaced the opener has focus already.
      else if (!document.activeElement?.closest('[role="dialog"]')) focusPrimaryGrid();
    }, 0);
  }, [target]);

  if (!target) return null;
  // Portalled on open, so it also sits above a diff review that is already up.
  return createPortal(<WorkItemDialog key={target.requestId} target={target} onClose={close} />, document.body);
}

function WorkItemDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  const queryClient = useQueryClient();
  const activeOrganizationId = useActiveOrganizationId();
  const organizationId = target.organizationId ?? activeOrganizationId;
  const dialogRef = useRef<HTMLDivElement>(null);
  // A diff review opened from here covers the dialog until focus comes back.
  const [covered, setCovered] = useState(false);
  useFocusTrap(dialogRef);
  useEffect(() => {
    // Over a diff there is nothing to stay open for: the requested one is below.
    const onDiff = () => (target.overDiff ? onClose() : setCovered(true));
    window.addEventListener(OPEN_LINKED_DIFF, onDiff);
    window.addEventListener(OPEN_PR_DIFF_REVIEW_EVENT, onDiff);
    return () => {
      window.removeEventListener(OPEN_LINKED_DIFF, onDiff);
      window.removeEventListener(OPEN_PR_DIFF_REVIEW_EVENT, onDiff);
    };
  }, [target.overDiff, onClose]);
  useEffect(() => dialogRef.current?.focus(), []);

  const summaryQuery = useQuery({
    queryKey: ["linkedWorkItem", organizationId, target.workItemId],
    queryFn: async (): Promise<WorkItemSummary> => {
      const result = await searchAll({ organizationId, query: String(target.workItemId), kind: "workItems" });
      const found = result.workItems.find((item) => item.id === target.workItemId);
      if (!found) throw new Error(result.warnings?.join("; ") || "Item not found or no longer accessible.");
      return found;
    },
    enabled: !target.item && !!organizationId,
    retry: false,
  });
  const item = target.item ?? summaryQuery.data ?? null;

  const [customFields, setCustomFields] = useState(loadCustomPreviewFields);
  const fieldRefs = customFields.map((field) => field.referenceName);
  const previewKey = workItemQueryKeys.preview(
    item?.organizationId,
    item?.projectId,
    item?.id,
    fieldRefs.join("|"),
  );
  const previewQuery = useQuery({
    queryKey: previewKey,
    queryFn: (context) =>
      loadWorkItemPreview(queryClient, context.queryKey, {
        organizationId: item!.organizationId,
        projectId: item!.projectId,
        workItemId: item!.id,
        customFields: fieldRefs,
      }),
    enabled: !!item,
  });

  useEffect(() => {
    if (!item) return;
    recordRecentWorkItem(item);
    markWorkItemRead(workItemUnreadKey(item.organizationId, item.id), item.changedDate);
  }, [item]);

  const handlePreviewUpdated = useCallback((preview: WorkItemPreview) => {
    markWorkItemRead(workItemUnreadKey(preview.organizationId, preview.id), preview.changedDate);
    void queryClient.invalidateQueries({ queryKey: ["myWorkItems"] });
  }, [queryClient]);
  const handleCustomFields = useCallback((fields: CustomPreviewField[]) => {
    storeCustomPreviewFields(fields);
    setCustomFields(fields);
  }, []);
  const [duplicateDraft, setDuplicateDraft] = useState<CreateWorkItemDraft | null>(null);
  const handleDuplicate = useCallback((draft: WorkItemDuplicateDraft) =>
    setDuplicateDraft({
      projectId: draft.projectId,
      workItemType: draft.workItemType ?? undefined,
      title: draft.title,
      priority: draft.priority ?? undefined,
      areaPath: draft.areaPath ?? undefined,
      iterationPath: draft.iterationPath ?? undefined,
      tags: draft.tags.join("; "),
      assignedTo: draft.assignedTo ?? undefined,
    }), []);
  const toolbar = usePreviewToolbarSlot();
  // Hands the shortcuts to the preview once it is there to take them.
  const loaded = !!previewQuery.data;
  useEffect(() => {
    if (!loaded) return;
    // The preview picks its layout from its measured width and rebuilds the
    // focusable element when it changes, so wait until that has been painted.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (document.activeElement !== dialogRef.current) return;
        dialogRef.current?.querySelector<HTMLElement>("[data-primary-preview='true']")?.focus();
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [loaded]);
  const error = summaryQuery.error ?? previewQuery.error;
  const { confirm, dialogProps } = useConfirm();
  // Closing unmounts the preview, taking unsent comments and staged edits with it.
  function requestClose() {
    const dialog = dialogRef.current;
    const unsaved =
      !!dialog?.querySelector("[data-staged-changes]") ||
      Array.from(dialog?.querySelectorAll("textarea") ?? []).some((field) => field.value.trim() !== "");
    if (!unsaved) return onClose();
    confirm({
      title: "Discard unsaved changes?",
      message: `Work item #${target.workItemId} has a comment or field change that was not saved.`,
      confirmLabel: "Discard",
      destructive: true,
      onConfirm: onClose,
    });
  }

  return (
    <div
      // Just under the diff review (z-40), unless it was opened from one.
      className={`fixed inset-0 flex items-center justify-center bg-black/40 p-4 ${target.overDiff && !covered ? "z-[41]" : "z-[39]"}`}
      onFocusCapture={() => setCovered(false)}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Work item #${target.workItemId}`}
        tabIndex={-1}
        onKeyDown={(event) => {
          // Keep keys away from the view behind; pickers and editors take Esc first.
          event.stopPropagation();
          // The app's handler never sees these, so the webview's own would run.
          if ((event.ctrlKey || event.metaKey) && ["f", "g", "p"].includes(event.key.toLowerCase())) {
            event.preventDefault();
          }
          if (event.key === "Escape" && !event.defaultPrevented) {
            event.preventDefault();
            requestClose();
          }
        }}
        className="flex h-[85vh] w-full max-w-4xl flex-col rounded-md border border-border bg-card shadow-lg outline-none"
      >
        <div className="flex items-center gap-2 border-b border-border px-3 py-1.5">
          <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground">
            Work item #{target.workItemId}
          </h2>
          {toolbar.slot}
          <button
            type="button"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            onClick={requestClose}
            aria-label="Close"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
        {!item && error ? (
          <p role="alert" className="p-4 text-sm text-destructive">{commandErrorMessage(error)}</p>
        ) : !item ? (
          <p role="status" className="p-4 text-sm text-muted-foreground">Loading…</p>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <PreviewInDialogContext.Provider value>
            <PreviewToolbarSlotProvider value={toolbar.element}>
              <MemoWorkItemPreviewPanel
                customPreviewFields={customFields}
                onCustomPreviewFieldsChange={handleCustomFields}
                preview={previewQuery.data ?? null}
                previewError={previewQuery.isError ? commandErrorMessage(previewQuery.error) : null}
                previewLoading={previewQuery.isFetching}
                selectedItem={item}
                onPreviewUpdated={handlePreviewUpdated}
                onDuplicate={handleDuplicate}
              />
            </PreviewToolbarSlotProvider>
            </PreviewInDialogContext.Provider>
          </div>
        )}
      </div>
      {dialogProps ? <ConfirmDialog {...dialogProps} /> : null}
      {duplicateDraft ? (
        <CreateWorkItemDialog
          organizationId={item?.organizationId}
          initialDraft={duplicateDraft}
          onClose={() => setDuplicateDraft(null)}
          onCreated={() => setDuplicateDraft(null)}
        />
      ) : null}
    </div>
  );
}
