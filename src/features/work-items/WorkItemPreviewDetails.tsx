import { usePreviewColumns } from "@/components/usePreviewColumns";
import { Fragment, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type {
  MentionCandidate,
  Organization,
  WorkItemPreview,
} from "@/lib/azdoCommands";
import { richFieldHtml } from "@/lib/workItemHtml";
import { PreviewInDialogContext } from "./previewInDialog";
import { focusPrimaryGrid, formatRelativeDate, isEditableTarget } from "@/lib/utils";
import { readStoredJson, writeStoredJson } from "@/lib/storage";
import { useScrollToStart } from "@/lib/useScrollToStart";
import type { CustomPreviewField, PreviewFieldKey } from "./previewFieldsStorage";
import { WorkItemPreviewTitleRow } from "./WorkItemPreviewTitleRow";
import { WorkItemAttachmentsSection, WorkItemPullRequestsSection } from "./WorkItemPreviewLinkedSections";
import { usePreviewSectionMover } from "./PreviewSectionMover";
import { type PreviewSectionId, sectionColumn } from "./previewSectionLayout";
import { PreviewControl, PreviewField, PreviewSection, PreviewTagsField } from "./PreviewSection";
import { RichHtmlFrame } from "@/components/RichHtmlFrame";
import { PreviewToolbarPortal } from "@/components/PreviewToolbarSlot";
import { WorkItemCommentsSection } from "./WorkItemCommentsSection";
import { WorkItemHistorySection } from "./WorkItemHistorySection";
import { WorkItemLinksSection } from "./WorkItemLinksSection";
import {
  isWidePreviewField,
  previewFieldValue,
  selectedPreviewFieldDefinitions,
  stopPreviewNavigationKeyDown,
} from "./workItemPreviewHelpers";

export { workItemStateDotClass } from "./WorkItemBadges";
export { workItemTypeColor } from "@/lib/workItemColors";

/** Panel width (CSS px, before zoom) at which comments go beside the details by default. */
const SIDE_BY_SIDE_MIN_WIDTH = 720;
const COMMENTS_LAYOUT_KEY = "azdodeck:wiPreview:commentsLayout";
const FIELDS_EXPANDED_KEY = "azdodeck:wiPreview:fieldsExpanded";
type CommentsLayout = "auto" | "side" | "below";

export function WorkItemPreviewDetails({
  customPreviewFields,
  preview,
  areaControl,
  assigneeControl,
  iterationControl,
  deleteCommentError,
  editCommentError,
  deletingCommentId,
  editingCommentId,
  editPending,
  deletePending,
  mentionDisplayNames,
  recentMentionOptions,
  mentionPriorityNames,
  selfOrg,
  onMentionApplied,
  onDeleteComment,
  onEditComment,
  onToggleCommentReaction,
  reactionPendingCommentId,
  priorityControl,
  reasonControl,
  renderCustomFieldControl,
  resolveImageSource,
  selectedFieldKeys,
  stateControl,
  pendingComparison,
  statusChip,
  fieldEditorOpen = false,
  tagsPending,
  onTagsChange,
  onTitleChange,
  titlePending,
  zoom,
  renderToolbar,
  composer,
}: {
  customPreviewFields: CustomPreviewField[];
  preview: WorkItemPreview;
  areaControl?: ReactNode;
  assigneeControl: ReactNode;
  iterationControl?: ReactNode;
  deleteCommentError: string | null;
  editCommentError: string | null;
  deletingCommentId: number | null;
  editingCommentId: number | null;
  editPending: boolean;
  deletePending: boolean;
  mentionDisplayNames: ReadonlyMap<string, string>;
  recentMentionOptions: MentionCandidate[];
  mentionPriorityNames: string[];
  selfOrg: Organization | undefined;
  onMentionApplied: (candidate: MentionCandidate) => void;
  onDeleteComment: (commentId: number) => void;
  onEditComment: (commentId: number, markdown: string) => void;
  onToggleCommentReaction?: (commentId: number, reactionType: string, engaged: boolean) => void;
  reactionPendingCommentId?: number | null;
  priorityControl: ReactNode;
  reasonControl: ReactNode;
  renderCustomFieldControl: (field: CustomPreviewField) => ReactNode;
  resolveImageSource: (url: string) => Promise<string | null>;
  selectedFieldKeys: PreviewFieldKey[];
  stateControl: ReactNode;
  pendingComparison?: ReactNode;
  statusChip?: ReactNode;
  /** An editor behind "+N" was opened by its shortcut, so the fields must unfold. */
  fieldEditorOpen?: boolean;
  tagsPending: boolean;
  onTagsChange: (tags: string[]) => void;
  onTitleChange: (title: string) => Promise<boolean>;
  titlePending: boolean;
  zoom: number;
  /** Tab-strip controls; gets the comments layout state that lives here. */
  renderToolbar: (layout: { sideBySide: boolean; onToggle: () => void }) => ReactNode;
  /** The new-comment box; follows the comments into the side column. */
  composer?: ReactNode;
}) {
  const inDialog = useContext(PreviewInDialogContext);
  const rootRef = useRef<HTMLDivElement>(null);
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const columns = usePreviewColumns("workItems");
  const outerRef = useRef<HTMLDivElement>(null);
  useScrollToStart(outerRef, `${preview.organizationId}:${preview.projectId}:${preview.id}`);
  // Comments (and the composer) either sit in a column beside the details or
  // follow them below. Until the user picks one with the header toggle, wide
  // panels go beside and narrow ones below.
  const [wideEnough, setWideEnough] = useState(false);
  const [commentsLayout, setCommentsLayout] = useState<CommentsLayout>(() =>
    readStoredJson<CommentsLayout>(
      COMMENTS_LAYOUT_KEY,
      (raw) => (raw === "side" || raw === "below" ? raw : undefined),
      "auto",
    ),
  );
  const sideBySide = commentsLayout === "side" || (commentsLayout === "auto" && wideEnough);

  const [fieldsExpanded, setFieldsExpanded] = useState<boolean>(() =>
    readStoredJson<boolean>(FIELDS_EXPANDED_KEY, (raw) => (raw === true ? true : undefined), false),
  );

  const fieldsShown = fieldsExpanded || fieldEditorOpen;
  // Stay unfolded afterwards: the editor hands focus back to its trigger.
  if (fieldEditorOpen && !fieldsExpanded) setFieldsExpanded(true);

  function toggleFieldsExpanded() {
    const next = !fieldsExpanded;
    setFieldsExpanded(next);
    writeStoredJson(FIELDS_EXPANDED_KEY, next);
  }

  function toggleCommentsLayout() {
    const next = sideBySide ? "below" : "side";
    setCommentsLayout(next);
    writeStoredJson(COMMENTS_LAYOUT_KEY, next);
  }

  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      setWideEnough(entry.contentRect.width >= SIDE_BY_SIDE_MIN_WIDTH);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The lightbox opens from a click inside a sandboxed comment/description
  // iframe, so focus lives in that frame; close on Escape and hand focus back to
  // the preview body rather than stranding it. Capture phase so this wins over
  // the panel's own Escape handler, which would otherwise discard staged edits
  // or jump to the grid before the lightbox ever closes.
  useEffect(() => {
    if (!lightboxSrc) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setLightboxSrc(null);
        rootRef.current?.focus();
      }
    }
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [lightboxSrc]);

  const comments = (
    <WorkItemCommentsSection
      preview={preview}
      deleteCommentError={deleteCommentError}
      editCommentError={editCommentError}
      deletingCommentId={deletingCommentId}
      editingCommentId={editingCommentId}
      editPending={editPending}
      deletePending={deletePending}
      mentionDisplayNames={mentionDisplayNames}
      recentMentionOptions={recentMentionOptions}
      mentionPriorityNames={mentionPriorityNames}
      selfOrg={selfOrg}
      onMentionApplied={onMentionApplied}
      onDeleteComment={onDeleteComment}
      onEditComment={onEditComment}
      onToggleCommentReaction={onToggleCommentReaction}
      reactionPendingCommentId={reactionPendingCommentId}
      resolveImageSource={resolveImageSource}
      onImageOpen={setLightboxSrc}
    />
  );
  const richSections = {
    description: { title: "Description", html: richFieldHtml(preview.descriptionHtml) },
    reproSteps: { title: "Repro steps", html: richFieldHtml(preview.reproStepsHtml) },
    systemInfo: { title: "System info", html: richFieldHtml(preview.systemInfoHtml) },
    acceptanceCriteria: { title: "Acceptance Criteria", html: richFieldHtml(preview.acceptanceCriteriaHtml) },
  };
  const selectedFieldDefinitions = selectedPreviewFieldDefinitions(selectedFieldKeys);
  const hasComments = preview.comments.length > 0 || preview.commentsUnavailable;
  const visibleSections = new Set<PreviewSectionId>(["links", "history"]);
  for (const id of Object.keys(richSections) as (keyof typeof richSections)[]) {
    if (richSections[id].html) visibleSections.add(id);
  }
  if (hasComments) visibleSections.add("comments");
  if (preview.pullRequests.length > 0) visibleSections.add("pullRequests");
  if (preview.attachments.length > 0) visibleSections.add("attachments");
  const sections = usePreviewSectionMover({
    scopeRef: outerRef,
    sideBySide,
    visible: visibleSections,
  });
  // Keep State / Assigned / Priority plus populated Tags in view; remaining
  // fields sit behind "+N" so the header stays compact without hiding tags.
  const isPrimaryField = (fieldKey: string, editable: string | undefined) =>
    editable === "state" ||
    editable === "assignee" ||
    editable === "priority" ||
    (fieldKey === "tags" && !!previewFieldValue(preview, "tags"));
  const secondaryFieldCount =
    selectedFieldDefinitions.filter((field) => !isPrimaryField(field.key, field.editable)).length +
    customPreviewFields.length;
  // Hidden with CSS rather than unmounted so the pickers keep their state.
  function wrapSecondaryField(node: ReactNode, key: string, editable: string | undefined) {
    if (isPrimaryField(key, editable)) return node;
    return (
      <span key={key} className={fieldsShown ? "contents" : "hidden"}>
        {node}
      </span>
    );
  }
  const mainColumn = sideBySide ? "main" : null;
  const commentsInSide = sideBySide && sectionColumn(sections.layout, "comments") === "side";

  function renderSection(id: PreviewSectionId): ReactNode {
    switch (id) {
      case "description":
      case "reproSteps":
      case "systemInfo":
      case "acceptanceCriteria": {
        const { title, html } = richSections[id];
        return (
          <PreviewSection
            collapseId={id}
            title={title}
          >
            {/* Unframed: the section header already marks where the field starts. */}
            {/* With the frame's own padding this lands under the heading text. */}
            <div className="pl-[1.05rem]">
              <RichHtmlFrame
                baseUrl={preview.webUrl}
                framed={false}
                html={html ?? ""}
                onImageOpen={setLightboxSrc}
                resolveImageSource={resolveImageSource}
                title={title}
              />
            </div>
          </PreviewSection>
        );
      }
      case "comments":
        return comments;
      case "links":
        return <WorkItemLinksSection preview={preview} />;
      case "pullRequests":
        return <WorkItemPullRequestsSection preview={preview} />;
      case "attachments":
        return <WorkItemAttachmentsSection preview={preview} />;
      case "history":
        return <WorkItemHistorySection preview={preview} />;
    }
  }

  const header = (
    <div className="bg-card py-1.5 text-[13px]">
      <WorkItemPreviewTitleRow
        preview={preview}
        showState={!selectedFieldKeys.includes("state")}
        onTitleChange={onTitleChange}
        titlePending={titlePending}
      />
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {selectedFieldDefinitions.map((field) =>
            wrapSecondaryField(field.editable === "state" ? (
              <PreviewControl key={field.key} label={field.label} shortcut={field.shortcut}>
                {stateControl}
              </PreviewControl>
            ) : field.editable === "assignee" ? (
              <PreviewControl key={field.key} label={field.label} shortcut={field.shortcut}>
                {assigneeControl}
              </PreviewControl>
            ) : field.editable === "priority" ? (
              <PreviewControl key={field.key} label={field.label} shortcut={field.shortcut}>
                {priorityControl}
              </PreviewControl>
            ) : field.editable === "reason" ? (
              // An unset Reason ("—") is common (only certain states use it)
              // and not worth a whole chip's worth of dead space.
              previewFieldValue(preview, field.key) ? (
                <PreviewControl key={field.key} label={field.label} shortcut={field.shortcut}>
                  {reasonControl}
                </PreviewControl>
              ) : null
            ) : field.key === "areaPath" && areaControl ? (
              <PreviewControl key={field.key} label={field.label}>
                {areaControl}
              </PreviewControl>
            ) : field.key === "iterationPath" && iterationControl ? (
              <PreviewControl key={field.key} label={field.label}>
                {iterationControl}
              </PreviewControl>
            ) : field.key === "tags" ? (
              <PreviewTagsField
                key={field.key}
                label={field.label}
                value={previewFieldValue(preview, field.key)}
                pending={tagsPending}
                onChange={onTagsChange}
              />
            ) : (
              <PreviewField
                key={field.key}
                label={field.label}
                value={previewFieldValue(preview, field.key) ?? "—"}
                wide={isWidePreviewField(field.key)}
              />
            ), field.key, field.editable),
          )}
          {customPreviewFields.map((field) =>
            wrapSecondaryField(
              <Fragment key={field.referenceName}>
                {renderCustomFieldControl(field)}
              </Fragment>,
              field.referenceName,
              undefined,
            ),
          )}
          {secondaryFieldCount > 0 ? (
            <button
              type="button"
              aria-expanded={fieldsExpanded}
              onClick={toggleFieldsExpanded}
              className="rounded px-1.5 py-0.5 text-xs font-medium text-primary hover:bg-secondary focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              {fieldsExpanded ? "Less ▴" : `+${secondaryFieldCount} ▾`}
            </button>
          ) : null}
        </div>
        <div className="ml-auto flex min-w-0 items-center gap-1.5">
          {preview.changedDate ? (
            <span
              className="hidden min-w-0 truncate text-2xs font-medium text-muted-foreground sm:inline"
              title={preview.changedDate}
            >
              updated {formatRelativeDate(preview.changedDate)}
            </span>
          ) : null}
          {statusChip}
        </div>
        {/* In the dock tab strip when the host provides a slot (Work Items
            grid); inline at the end of this row otherwise (board, PR pane). */}
        <PreviewToolbarPortal>
          {renderToolbar({ sideBySide, onToggle: toggleCommentsLayout })}
        </PreviewToolbarPortal>
      </div>
    </div>
  );

  const details = (
    <div
      ref={rootRef}
      aria-keyshortcuts="Control+P"
      aria-label="Work item preview"
      className={`min-h-0 flex-1 overflow-auto px-2.5 pb-2 bg-card text-[13px] outline-none focus:bg-[color-mix(in_srgb,hsl(var(--primary))_2%,hsl(var(--card)))] ${
        sections.dragging ? "[&_iframe]:pointer-events-none" : ""
      }`}
      data-primary-preview="true"
      data-pane-editable="true"
      data-focus-pane={sideBySide ? "work-item-details" : undefined}
      {...sections.columnDropProps(mainColumn)}
      style={sideBySide ? undefined : { zoom }}
      onKeyDown={(event) => {
        // ← steps back to the grid (mirrors the grid's → into the preview).
        if (
          event.key === "ArrowLeft" &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !isEditableTarget(event.target)
        ) {
          event.preventDefault();
          event.stopPropagation();
          if (!inDialog) focusPrimaryGrid();
          return;
        }
        stopPreviewNavigationKeyDown(event);
      }}
      tabIndex={-1}
    >
      {sideBySide ? null : <div className="border-b border-border">{header}</div>}

      {pendingComparison}
      {sections.renderColumn(mainColumn, renderSection)}
      {sections.appendIndicator(mainColumn)}
      {lightboxSrc ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Image preview"
          className="fixed inset-0 z-50"
        >
          <button
            type="button"
            autoFocus
            className="flex h-full w-full cursor-zoom-out items-center justify-center bg-black/75 p-6"
            onClick={() => {
              setLightboxSrc(null);
              rootRef.current?.focus();
            }}
            aria-label="Close image preview"
          >
            <img
              src={lightboxSrc}
              alt=""
              className="max-h-full max-w-full rounded-md bg-white object-contain shadow-2xl"
            />
          </button>
        </div>
      ) : null}
    </div>
  );

  return (
    <div ref={outerRef} className="flex min-h-0 flex-1 flex-col">
      {sideBySide ? (
        <div className="flex min-h-0 flex-1 flex-col" style={{ zoom }}>
          <div className="border-b border-border px-2.5">{header}</div>
          <div ref={columns.ref} style={columns.style} className={`min-h-0 flex-1 grid-rows-1 ${columns.className}`}>
            <div className="flex min-h-0 flex-col">
              <div data-focus-frame className="flex min-h-0 flex-1 flex-col">
                {details}
              </div>
              {commentsInSide ? null : composer}
            </div>
            {columns.divider}
            <div className="flex min-h-0 flex-col bg-card text-[13px]">
              <div data-focus-frame className="flex min-h-0 flex-1 flex-col">
                <div
                  data-focus-pane="work-item-side"
                  data-pane-editable={commentsInSide && composer ? "true" : undefined}
                  data-pane-focus-target="true"
                  tabIndex={-1}
                  className={`min-h-0 flex-1 overflow-auto px-3 pb-2 outline-none focus:ring-2 focus:ring-inset focus:ring-ring ${
                    sections.dragging ? "[&_iframe]:pointer-events-none" : ""
                  }`}
                  {...sections.columnDropProps("side")}
                >
                  {sections.renderColumn("side", renderSection)}
                  {sections.appendIndicator("side")}
                  {commentsInSide && !hasComments ? (
                    <p className="px-1 py-2 text-muted-foreground">No comments yet.</p>
                  ) : sections.visibleIn("side").length === 0 ? (
                    <p className="rounded border border-dashed border-border px-2 py-3 text-center text-2xs text-muted-foreground">
                      Drag a section header here (or focus it and press Alt+→).
                    </p>
                  ) : null}
                </div>
              </div>
              {commentsInSide ? composer : null}
            </div>
          </div>
        </div>
      ) : (
        <>
          {details}
          {composer}
        </>
      )}
    </div>
  );
}
