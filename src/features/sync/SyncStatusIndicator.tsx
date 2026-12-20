import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, RefreshCw } from "lucide-react";
import { listSyncStates, type SyncState } from "@/lib/azdoCommands";
import { useMinuteTick } from "@/lib/useMinuteTick";
import { formatRelativeDate } from "@/lib/utils";

export type SyncStatusSummary = {
  lastSyncedAt: string | null;
  status: "none" | "ok" | "failed" | "reauth";
  errorMessage: string | null;
};

// Heuristic for telling "needs re-authentication" apart from a generic failure
// so the header can prompt the right recovery (re-auth vs. retry).
const AUTH_ERROR_PATTERN = /401|unauthor|authenticat|sign[\s-]?in|reauth|access token/i;

export function summarizeSyncStates(states: SyncState[]): SyncStatusSummary {
  let lastSyncedAt: string | null = null;
  for (const state of states) {
    if (state.lastSyncedAt && (!lastSyncedAt || state.lastSyncedAt > lastSyncedAt)) {
      lastSyncedAt = state.lastSyncedAt;
    }
  }
  const errored = states.filter((state) => state.errorCount > 0 && state.lastError);
  if (errored.length === 0) {
    return { lastSyncedAt, status: lastSyncedAt ? "ok" : "none", errorMessage: null };
  }
  const reauth = errored.find(
    (state) => state.lastError && AUTH_ERROR_PATTERN.test(state.lastError),
  );
  if (reauth) {
    return { lastSyncedAt, status: "reauth", errorMessage: reauth.lastError };
  }
  return { lastSyncedAt, status: "failed", errorMessage: errored[0].lastError };
}

// Compact header indicator: last successful background sync, plus a warning when
// the most recent sync failed (distinguishing re-auth from a generic error).
// Clicking re-runs a full sync; the chevron opens per-scope freshness and errors.
export function SyncStatusIndicator({
  onSync,
  syncing,
  syncShortcut = "Control+E",
}: {
  onSync: () => void;
  syncing: boolean;
  syncShortcut?: string;
}) {
  useMinuteTick();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const statesQuery = useQuery({
    queryKey: ["syncStates"],
    queryFn: listSyncStates,
    staleTime: 30_000,
    refetchInterval: 60_000,
  });
  const states = statesQuery.data ?? [];
  const summary = useMemo<SyncStatusSummary>(
    () =>
      statesQuery.isError
        ? {
            lastSyncedAt: null,
            status: "failed",
            errorMessage: "Could not read sync status from the local cache.",
          }
        : summarizeSyncStates(states),
    [states, statesQuery.isError],
  );

  useEffect(() => {
    if (!detailsOpen) return;
    const dialog = dialogRef.current;
    const firstButton = dialog?.querySelector<HTMLElement>("button:not(:disabled)");
    (firstButton ?? dialog)?.focus();
    function onPointerDown(event: MouseEvent) {
      if (!containerRef.current?.contains(event.target as Node)) {
        setDetailsOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setDetailsOpen(false);
        toggleRef.current?.focus();
        return;
      }
      if (
        dialogRef.current?.contains(event.target as Node) &&
        (event.key === "ArrowUp" ||
          event.key === "ArrowDown" ||
          event.key === "ArrowLeft" ||
          event.key === "ArrowRight" ||
          event.key === "Enter")
      ) {
        event.stopPropagation();
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [detailsOpen]);

  const isProblem = summary.status === "failed" || summary.status === "reauth";
  const label = syncing
    ? "Syncing…"
    : summary.status === "reauth"
      ? "Reauth required"
      : summary.status === "failed"
        ? "Sync failed"
        : summary.status === "ok" && summary.lastSyncedAt
          ? `Synced ${formatRelativeDate(summary.lastSyncedAt)}`
          : "Not synced yet";

  const title =
    isProblem && summary.errorMessage
      ? `${summary.errorMessage} — click to sync now`
      : "Last background sync — click to sync now";

  return (
    <div ref={containerRef} className="relative flex items-center">
      <button
        type="button"
        onClick={onSync}
        disabled={syncing}
        title={title}
        aria-label={label}
        aria-keyshortcuts={syncShortcut}
        className={`flex items-center gap-1 rounded-md px-1.5 py-1 text-xs hover:bg-secondary focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60 ${
          isProblem ? "text-warning" : "text-muted-foreground"
        }`}
      >
        {isProblem ? (
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <RefreshCw
            className={`h-3.5 w-3.5 shrink-0 ${syncing ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
        )}
        <span className="whitespace-nowrap">{label}</span>
      </button>
      {states.length > 0 ? (
        <button
          ref={toggleRef}
          type="button"
          onClick={() => setDetailsOpen((open) => !open)}
          aria-expanded={detailsOpen}
          aria-label="Sync details by scope"
          title="View sync freshness and errors per scope"
          className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <ChevronDown className="h-3 w-3" aria-hidden="true" />
        </button>
      ) : null}
      {detailsOpen ? (
        <div
          ref={dialogRef}
          tabIndex={-1}
          role="dialog"
          aria-label="Sync status details"
          className="absolute right-0 top-full z-50 mt-1 w-80 rounded-md border border-border bg-popover p-2.5 text-xs text-popover-foreground shadow-lg outline-none"
        >
          <div className="mb-1.5 flex items-center justify-between border-b border-border pb-1">
            <span className="font-semibold">Sync freshness</span>
            <button
              type="button"
              onClick={() => {
                setDetailsOpen(false);
                toggleRef.current?.focus();
                onSync();
              }}
              disabled={syncing}
              className="rounded border border-border bg-card px-2 py-0.5 text-2xs font-medium hover:bg-secondary disabled:opacity-50"
            >
              Sync all
            </button>
          </div>
          <ul className="max-h-60 space-y-1.5 overflow-y-auto">
            {states.map((state) => {
              const failed = state.errorCount > 0 && state.lastError;
              return (
                <li
                  key={`${state.orgId}:${state.scope}`}
                  className="rounded border border-border bg-card/60 px-2 py-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">
                      {state.orgId} · {state.scope}
                    </span>
                    <span className={`shrink-0 text-2xs ${failed ? "text-destructive" : "text-muted-foreground"}`}>
                      {state.lastSyncedAt ? formatRelativeDate(state.lastSyncedAt) : "Never"}
                    </span>
                  </div>
                  {failed ? (
                    <p className="mt-0.5 break-words text-2xs text-destructive">{state.lastError}</p>
                  ) : state.lastWarning ? (
                    <p className="mt-0.5 break-words text-2xs text-warning">{state.lastWarning}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
