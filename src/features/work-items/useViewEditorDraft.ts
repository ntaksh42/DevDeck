import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  countWorkItemQuery,
  getSavedQuery,
  listWorkItemFields,
  commandErrorMessage,
  type WorkItemProjectOption,
} from '@/lib/azdoCommands';
import { clamp } from '@/lib/utils';
import { workItemQueryKeys } from './queryKeys';
import {
  MAX_VIEW_REFRESH_INTERVAL_SEC,
  MIN_VIEW_REFRESH_INTERVAL_SEC,
  type WorkItemQueryView,
} from './workItemViewsStorage';
import {
  type WiqlCompletion,
  defaultWorkItemWiql,
  newWorkItemViewId,
  parseAzdoQueryUrl,
  validateWiql,
  wiqlCompletionMatches,
  wiqlTokenRange,
} from './workItemViewsHelpers';
import { buildWiqlCompletionPool, viewUrlStatus } from './viewEditorDraftHelpers';

type UseViewEditorDraftParams = {
  selectedOrganizationId: string;
  views: WorkItemQueryView[];
  setViews: React.Dispatch<React.SetStateAction<WorkItemQueryView[]>>;
  setSelectedViewId: React.Dispatch<React.SetStateAction<string | null>>;
  projectOptions: WorkItemProjectOption[];
  projectsLoading: boolean;
  initialSelectedView: WorkItemQueryView | null;
};

export type ViewEditorDraftReturn = ReturnType<typeof useViewEditorDraft>;

const URL_LOADING_ERROR = "The query URL is still loading.";

export type ViewTestResult =
  | { status: "running" }
  | { status: "ok"; count: number }
  | { status: "error"; message: string };

export function useViewEditorDraft({
  selectedOrganizationId,
  views,
  setViews,
  setSelectedViewId,
  projectOptions,
  projectsLoading,
  initialSelectedView,
}: UseViewEditorDraftParams) {
  const [editingViewId, setEditingViewId] = useState<string | null>(initialSelectedView?.id ?? null);
  const [draftName, setDraftName] = useState(initialSelectedView?.name ?? "");
  const [draftProjectId, setDraftProjectId] = useState(initialSelectedView?.projectId ?? "");
  const [draftWiql, setDraftWiql] = useState(initialSelectedView?.wiql ?? defaultWorkItemWiql());
  // Empty means no limit, so an unbounded view starts with a blank input.
  const [draftLimit, setDraftLimit] = useState(
    initialSelectedView?.limit !== undefined ? String(initialSelectedView.limit) : "",
  );
  const [draftRefreshInterval, setDraftRefreshInterval] = useState(
    initialSelectedView?.refreshIntervalSec ? String(initialSelectedView.refreshIntervalSec) : "",
  );
  const [draftAlertThreshold, setDraftAlertThreshold] = useState(
    initialSelectedView?.alertThreshold !== undefined ? String(initialSelectedView.alertThreshold) : "",
  );
  const [draftExtraColumns, setDraftExtraColumns] = useState<string[]>(
    initialSelectedView?.extraColumns ?? [],
  );
  const draftNameRef = useRef(draftName);
  /** Name filled in by the last import, so importing another query replaces it. */
  const importedNameRef = useRef<string | null>(null);
  /** The WIQL was edited or picked after the URL was pasted, so the URL must not replace it. */
  const urlSupersededRef = useRef(false);
  const draftProjectIdRef = useRef(draftProjectId);
  const draftWiqlRef = useRef(draftWiql);
  const draftLimitRef = useRef(draftLimit);
  const draftRefreshIntervalRef = useRef(draftRefreshInterval);
  const draftAlertThresholdRef = useRef(draftAlertThreshold);
  const draftExtraColumnsRef = useRef(draftExtraColumns);
  const draftWiqlTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [wiqlCursor, setWiqlCursor] = useState(draftWiql.length);
  const [wiqlCompletionsOpen, setWiqlCompletionsOpen] = useState(false);
  const [activeCompletionIndex, setActiveCompletionIndex] = useState(0);
  const [wiqlExpanded, setWiqlExpanded] = useState(false);
  const [draftUrl, setDraftUrl] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [testResult, setTestResult] = useState<ViewTestResult | null>(null);
  // Only the newest test run may write its result, so a slow earlier run cannot
  // overwrite the answer for the query the user is looking at now.
  const testRunIdRef = useRef(0);
  /** Drops the shown count and any run still on its way: it was for another query. */
  function discardTestResult() {
    testRunIdRef.current += 1;
    setTestResult(null);
  }

  const wiqlValidation = useMemo(() => validateWiql(draftWiql), [draftWiql]);

  const fieldsQuery = useQuery({
    queryKey: workItemQueryKeys.fields(selectedOrganizationId, draftProjectId || null),
    queryFn: () =>
      listWorkItemFields({
        organizationId: selectedOrganizationId,
        projectId: draftProjectId,
      }),
    enabled: dialogOpen && !!selectedOrganizationId && !!draftProjectId,
    staleTime: 5 * 60_000,
  });

  const wiqlCompletionPool = useMemo(() => buildWiqlCompletionPool(fieldsQuery.data), [fieldsQuery.data]);

  const wiqlCompletions = useMemo(
    () => wiqlCompletionMatches(draftWiql, wiqlCursor, wiqlCompletionPool),
    [draftWiql, wiqlCursor, wiqlCompletionPool],
  );

  // A shorter candidate list must not leave the highlight past its end.
  useEffect(() => {
    setActiveCompletionIndex((index) =>
      index >= wiqlCompletions.length ? 0 : index,
    );
  }, [wiqlCompletions.length]);

  const urlParsed = useMemo(() => parseAzdoQueryUrl(draftUrl), [draftUrl]);
  const urlQueryId = urlParsed.queryId ?? null;
  const urlProjectName = urlParsed.projectName ?? null;

  const resolvedProjectId = useMemo(
    () =>
      urlProjectName
        ? (projectOptions.find(
            (p) =>
              p.projectName.toLowerCase() === urlProjectName.toLowerCase() ||
              p.projectId.toLowerCase() === urlProjectName.toLowerCase(),
          )?.projectId ?? null)
        : null,
    [urlProjectName, projectOptions],
  );

  const savedQueryFetch = useQuery({
    queryKey: workItemQueryKeys.savedQuery(selectedOrganizationId, resolvedProjectId, urlQueryId),
    queryFn: () =>
      getSavedQuery({
        organizationId: selectedOrganizationId,
        projectId: resolvedProjectId!,
        queryId: urlQueryId!,
      }),
    enabled: dialogOpen && !!selectedOrganizationId && !!resolvedProjectId && !!urlQueryId,
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    if (!draftProjectId && projectOptions[0]) {
      setDraftProjectId(projectOptions[0].projectId);
      draftProjectIdRef.current = projectOptions[0].projectId;
    }
  }, [draftProjectId, projectOptions]);

  useEffect(() => {
    if (!dialogOpen || !resolvedProjectId || !urlQueryId) return;
    setDraftProjectId(resolvedProjectId);
    draftProjectIdRef.current = resolvedProjectId;
  }, [resolvedProjectId, urlQueryId, dialogOpen]);

  useEffect(() => {
    const data = savedQueryFetch.data;
    if (!data || data.id.toLowerCase() !== urlQueryId?.toLowerCase() || urlSupersededRef.current) return;
    importQuery(data);
    // Only the user's own edit or pick outranks the URL; a fresher copy of it may still land.
    urlSupersededRef.current = false;
    // importQuery only touches refs and setters; the draft must change once per loaded query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedQueryFetch.data, urlQueryId]);

  useEffect(() => {
    if (savedQueryFetch.isFetching) return;
    setFormError((error) => (error === URL_LOADING_ERROR ? null : error));
  }, [savedQueryFetch.isFetching]);

  function loadDraft(view: WorkItemQueryView) {
    setEditingViewId(view.id);
    setDraftName(view.name);
    importedNameRef.current = null;
    draftNameRef.current = view.name;
    setDraftProjectId(view.projectId);
    draftProjectIdRef.current = view.projectId;
    setDraftWiql(view.wiql);
    draftWiqlRef.current = view.wiql;
    setWiqlCursor(view.wiql.length);
    const limit = view.limit !== undefined ? String(view.limit) : "";
    setDraftLimit(limit);
    draftLimitRef.current = limit;
    const refreshInterval = view.refreshIntervalSec ? String(view.refreshIntervalSec) : "";
    setDraftRefreshInterval(refreshInterval);
    draftRefreshIntervalRef.current = refreshInterval;
    const alertThreshold = view.alertThreshold !== undefined ? String(view.alertThreshold) : "";
    setDraftAlertThreshold(alertThreshold);
    draftAlertThresholdRef.current = alertThreshold;
    const extraColumns = view.extraColumns ?? [];
    setDraftExtraColumns(extraColumns);
    draftExtraColumnsRef.current = extraColumns;
    setDraftUrl("");
    setFormError(null);
    discardTestResult();
    setActiveCompletionIndex(0);
  }

  function resetDraft() {
    const defaultProjectId = projectOptions[0]?.projectId ?? "";
    const defaultWiql = defaultWorkItemWiql();
    setEditingViewId(null);
    setDraftName("");
    importedNameRef.current = null;
    draftNameRef.current = "";
    setDraftProjectId(defaultProjectId);
    draftProjectIdRef.current = defaultProjectId;
    setDraftWiql(defaultWiql);
    draftWiqlRef.current = defaultWiql;
    setWiqlCursor(defaultWiql.length);
    setDraftLimit("200");
    draftLimitRef.current = "200";
    setDraftRefreshInterval("");
    draftRefreshIntervalRef.current = "";
    setDraftAlertThreshold("");
    draftAlertThresholdRef.current = "";
    setDraftExtraColumns([]);
    draftExtraColumnsRef.current = [];
    setDraftUrl("");
    setFormError(null);
    discardTestResult();
    setActiveCompletionIndex(0);
  }

  function openAddDialog() {
    resetDraft();
    setDialogOpen(true);
  }

  function openEditDialog(view: WorkItemQueryView | null) {
    if (!view) return;
    loadDraft(view);
    setDialogOpen(true);
  }

  function handleUrlChange(url: string) {
    urlSupersededRef.current = false;
    setFormError(null);
    setDraftUrl(url);
  }

  const urlStatus = viewUrlStatus({
    draftUrl,
    urlParsed,
    resolvedProjectId,
    projectsLoading,
    savedQuery: savedQueryFetch,
  });

  function saveView(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = draftNameRef.current.trim();
    const projectId = draftProjectIdRef.current;
    const wiql = draftWiqlRef.current.trim();
    // Until the pasted URL has loaded, the draft still holds another query.
    if (urlQueryId && urlStatus?.severity !== "success" && !urlSupersededRef.current) {
      setFormError(
        urlStatus?.severity === "error"
          ? "The query URL could not be loaded. Fix it or clear it."
          : URL_LOADING_ERROR,
      );
      return;
    }
    // A blank limit runs the query unbounded.
    const limitInput = draftLimitRef.current.trim();
    if (!name) { setFormError("View name is required."); return; }
    if (!projectId) { setFormError("Project is required."); return; }
    if (!wiql) { setFormError("WIQL query is required."); return; }
    const validation = validateWiql(wiql);
    if (validation.errors.length > 0) { setFormError(validation.errors[0]); return; }
    if (limitInput && !Number.isFinite(Number(limitInput))) {
      setFormError("Limit must be a number.");
      return;
    }
    const limit = limitInput ? Math.max(1, Math.round(Number(limitInput))) : undefined;
    const refreshIntervalInput = draftRefreshIntervalRef.current.trim();
    if (refreshIntervalInput && !Number.isFinite(Number(refreshIntervalInput))) {
      setFormError("Auto refresh must be a number of seconds.");
      return;
    }
    const refreshIntervalSec = refreshIntervalInput
      ? clamp(
          Math.round(Number(refreshIntervalInput)),
          MIN_VIEW_REFRESH_INTERVAL_SEC,
          MAX_VIEW_REFRESH_INTERVAL_SEC,
        )
      : undefined;
    const alertThresholdInput = draftAlertThresholdRef.current.trim();
    if (alertThresholdInput && !Number.isFinite(Number(alertThresholdInput))) {
      setFormError("Alert threshold must be a number.");
      return;
    }
    const alertThreshold = alertThresholdInput
      ? Math.max(0, Math.round(Number(alertThresholdInput)))
      : undefined;

    const nextView: WorkItemQueryView = {
      id: editingViewId ?? newWorkItemViewId(),
      name,
      pinned: views.find((v) => v.id === editingViewId)?.pinned ?? false,
      projectId,
      previewVisible: views.find((v) => v.id === editingViewId)?.previewVisible ?? true,
      sortDirection: views.find((v) => v.id === editingViewId)?.sortDirection ?? "desc",
      sortKey: views.find((v) => v.id === editingViewId)?.sortKey ?? "changedDate",
      wiql,
      limit,
      refreshIntervalSec,
      alertThreshold,
      extraColumns: draftExtraColumnsRef.current,
    };
    setViews((current) =>
      editingViewId && current.some((v) => v.id === editingViewId)
        ? current.map((v) => (v.id === editingViewId ? nextView : v))
        : [...current, nextView],
    );
    setSelectedViewId(nextView.id);
    setEditingViewId(nextView.id);
    setDraftUrl("");
    setFormError(null);
    setDialogOpen(false);
  }

  function updateDraftWiql(value: string, cursor?: number) {
    setDraftWiql(value);
    draftWiqlRef.current = value;
    urlSupersededRef.current = true;
    if (typeof cursor === "number") setWiqlCursor(cursor);
    discardTestResult();
  }

  /**
   * Runs the draft query for its count only, so the user can confirm a WIQL edit
   * before saving the view. Validation errors are reported without a round trip.
   */
  async function runTestQuery() {
    const wiql = draftWiqlRef.current.trim();
    const projectId = draftProjectIdRef.current;
    if (!wiql) {
      setTestResult({ status: "error", message: "WIQL query is required." });
      return;
    }
    const validation = validateWiql(wiql);
    if (validation.errors.length > 0) {
      setTestResult({ status: "error", message: validation.errors[0] });
      return;
    }
    if (!projectId) {
      setTestResult({ status: "error", message: "Project is required." });
      return;
    }

    const runId = testRunIdRef.current + 1;
    testRunIdRef.current = runId;
    setTestResult({ status: "running" });
    try {
      const limitInput = draftLimitRef.current.trim();
      const limit = limitInput ? Math.max(1, Math.round(Number(limitInput))) : undefined;
      const count = await countWorkItemQuery({
        organizationId: selectedOrganizationId,
        projectId,
        wiql,
        limit: Number.isFinite(limit) ? limit : undefined,
      });
      if (testRunIdRef.current !== runId) return;
      setTestResult({ status: "ok", count });
    } catch (error) {
      if (testRunIdRef.current !== runId) return;
      setTestResult({ status: "error", message: commandErrorMessage(error) });
    }
  }

  /** Copies a query of Azure DevOps into the draft. A name the user typed is kept. */
  function importQuery(query: { name: string; wiql?: string | null }) {
    if (!query.wiql) return;
    updateDraftWiql(query.wiql, query.wiql.length);
    setFormError(null);
    const name = draftNameRef.current;
    if (!name.trim() || name === importedNameRef.current) {
      handleNameChange(query.name);
      importedNameRef.current = query.name;
    }
  }

  function insertWiqlText(value: string) {
    const textarea = draftWiqlTextareaRef.current;
    const cursor = textarea?.selectionStart ?? wiqlCursor;
    const next = `${draftWiql.slice(0, cursor)}${
      draftWiql.slice(0, cursor).endsWith(" ") || value.startsWith(" ") || cursor === 0 ? "" : " "
    }${value}${draftWiql.slice(cursor)}`;
    const nextCursor =
      cursor +
      value.length +
      (draftWiql.slice(0, cursor).endsWith(" ") || value.startsWith(" ") || cursor === 0 ? 0 : 1);
    updateDraftWiql(next, nextCursor);
    window.setTimeout(() => {
      textarea?.focus();
      textarea?.setSelectionRange(nextCursor, nextCursor);
    }, 0);
  }

  function applyWiqlCompletion(completion: WiqlCompletion) {
    const range = wiqlTokenRange(draftWiql, wiqlCursor);
    const prefix = draftWiql.slice(0, range.start);
    const suffix = draftWiql.slice(range.end);
    const separator =
      prefix && !/\s$/.test(prefix) && !completion.value.startsWith(" ") ? " " : "";
    const trailing =
      suffix && !/^\s/.test(suffix) && !completion.value.endsWith(" ") ? " " : "";
    const next = `${prefix}${separator}${completion.value}${trailing}${suffix}`;
    const nextCursor = prefix.length + separator.length + completion.value.length + trailing.length;
    updateDraftWiql(next, nextCursor);
    setWiqlCompletionsOpen(false);
    setActiveCompletionIndex(0);
    window.setTimeout(() => {
      draftWiqlTextareaRef.current?.focus();
      draftWiqlTextareaRef.current?.setSelectionRange(nextCursor, nextCursor);
    }, 0);
  }

  const handleNameChange = (v: string) => { setDraftName(v); draftNameRef.current = v; };
  const handleProjectChange = (v: string) => { setDraftProjectId(v); draftProjectIdRef.current = v; discardTestResult(); };
  const handleLimitChange = (v: string) => { setDraftLimit(v); draftLimitRef.current = v; discardTestResult(); };
  const handleRefreshIntervalChange = (v: string) => { setDraftRefreshInterval(v); draftRefreshIntervalRef.current = v; };
  const handleAlertThresholdChange = (v: string) => { setDraftAlertThreshold(v); draftAlertThresholdRef.current = v; };
  const handleExtraColumnsChange = (cols: string[]) => { setDraftExtraColumns(cols); draftExtraColumnsRef.current = cols; };

  return {
    organizationId: selectedOrganizationId,
    // Dialog open state
    dialogOpen,
    setDialogOpen,
    openAddDialog,
    openEditDialog,
    // Editing identity
    editingViewId,
    // Draft field values
    draftUrl,
    draftName,
    draftProjectId,
    draftWiql,
    draftLimit,
    draftRefreshInterval,
    draftAlertThreshold,
    draftExtraColumns,
    wiqlCursor,
    wiqlCompletionsOpen,
    activeCompletionIndex,
    wiqlExpanded,
    testResult,
    formError,
    // Computed display values
    urlStatus,
    loadedUrlQueryId: urlStatus?.severity === "success" ? urlQueryId : null,
    wiqlValidation,
    wiqlCompletions,
    // Field data for extra columns
    fields: fieldsQuery.data ?? [],
    fieldsLoading: fieldsQuery.isLoading,
    importQuery,
    // Refs
    draftWiqlTextareaRef,
    // Change handlers
    onUrlChange: handleUrlChange,
    onNameChange: handleNameChange,
    onProjectChange: handleProjectChange,
    onLimitChange: handleLimitChange,
    onRefreshIntervalChange: handleRefreshIntervalChange,
    onAlertThresholdChange: handleAlertThresholdChange,
    onExtraColumnsChange: handleExtraColumnsChange,
    setWiqlCursor,
    setWiqlCompletionsOpen,
    setActiveCompletionIndex,
    setWiqlExpanded,
    updateDraftWiql,
    insertWiqlText,
    applyWiqlCompletion,
    runTestQuery,
    // Form submit
    saveView,
    // Draft loaders (called from parent)
    loadDraft,
    resetDraft,
  };
}
