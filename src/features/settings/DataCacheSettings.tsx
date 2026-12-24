import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  LAYOUT_STORAGE_PREFIX,
  clearLayoutStorage,
} from "@/lib/layoutReset";
import { SettingsRow } from './SettingsRow';

export function DataCacheSettings() {
  const queryClient = useQueryClient();
  const [revision, setRevision] = useState(0);
  const queryCount = queryClient.getQueryCache().getAll().length;
  const azdodeckStorageEntries = Object.keys(window.localStorage).filter((key) =>
    key.startsWith("azdodeck:"),
  );
  const layoutStorageEntries = azdodeckStorageEntries.filter((key) =>
    key.startsWith(LAYOUT_STORAGE_PREFIX),
  );
  const localStorageBytes = azdodeckStorageEntries.reduce((total, key) => {
    const value = window.localStorage.getItem(key) ?? "";
    return total + key.length + value.length;
  }, 0);

  function refreshStats() {
    setRevision((value) => value + 1);
  }

  function clearDataCache() {
    // `clear()` would also drop the queries of mounted views, which would then
    // stop following the cache; those refetch instead.
    queryClient.removeQueries({ type: "inactive" });
    void queryClient.invalidateQueries();
    refreshStats();
  }

  function resetLayoutCache() {
    clearLayoutStorage();
    refreshStats();
    // Widths live in component state across the app; reload so every sidebar,
    // preview, and grid re-initializes from its default width.
    window.location.reload();
  }

  return (
    <SettingsRow
      data-cache-revision={revision}
      title="Data cache"
      description={<>Clear cached server responses without removing organizations or saved WIQL views.</>}
    >
      <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-center">
        <div className="grid gap-1 text-sm">
          <p>
            <span className="text-muted-foreground">Query cache:</span>{" "}
            <span className="font-medium">{queryCount} entries</span>
          </p>
          <p>
            <span className="text-muted-foreground">Local UI storage:</span>{" "}
            <span className="font-medium">{formatBytes(localStorageBytes)}</span>
            <span className="text-muted-foreground"> across {azdodeckStorageEntries.length} keys</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={clearDataCache}
            className="inline-flex h-8 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium hover:bg-secondary"
          >
            Clear data cache
          </button>
          <button
            type="button"
            onClick={resetLayoutCache}
            disabled={layoutStorageEntries.length === 0}
            title="Restore sidebar, preview, and grid column widths to their defaults. Saved Work Item Views and credentials are kept."
            className="inline-flex h-8 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
          >
            Reset layout widths
          </button>
        </div>
      </div>
    </SettingsRow>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
