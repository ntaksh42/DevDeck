import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { commandErrorMessage, listProjectQueries, type ProjectQueryOption } from '@/lib/azdoCommands';
import { ProjectQueryPicker } from './ProjectQueryPicker';
import { workItemQueryKeys } from './queryKeys';
import type { ViewEditorDraftReturn } from './useViewEditorDraft';

/**
 * Imports one of the project's queries. Mounted only while its tab is shown, so
 * the query folders are not fetched for a view made another way.
 */
export function ExistingQueryTab({
  draft,
  onImported,
}: {
  draft: ViewEditorDraftReturn;
  onImported: () => void;
}) {
  const { organizationId, draftProjectId, draftWiql, importQuery } = draft;
  const [choosing, setChoosing] = useState(false);
  const [importedId, setImportedId] = useState<string | null>(null);
  const [missingWiql, setMissingWiql] = useState<string | null>(null);
  const queriesFetch = useQuery({
    queryKey: workItemQueryKeys.projectQueries(organizationId, draftProjectId || null),
    queryFn: () => listProjectQueries({ organizationId, projectId: draftProjectId }),
    enabled: !!organizationId && !!draftProjectId,
    staleTime: 5 * 60_000,
  });
  const queries = queriesFetch.data ?? [];
  // Gone as soon as the draft no longer holds that query: edited WIQL, another project.
  const imported = queries.find((query) => query.id === importedId && query.wiql === draftWiql);

  function select(query: ProjectQueryOption) {
    if (!query.wiql) {
      setMissingWiql(query.name);
      return;
    }
    importQuery(query);
    setImportedId(query.id);
    setMissingWiql(null);
    setChoosing(false);
    onImported();
  }

  if (imported && !choosing) {
    return (
      <div className="flex items-center gap-2 rounded-md border border-border bg-muted px-3 py-1.5 text-sm">
        <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
        <span className="min-w-0 truncate font-medium">{imported.name}</span>
        <span className="min-w-0 truncate text-2xs text-muted-foreground">{imported.folderPath}</span>
        <button
          type="button"
          aria-label="Change query"
          onClick={() => {
            setChoosing(true);
            window.setTimeout(() => document.getElementById('view-project-query-filter')?.focus(), 0);
          }}
          className="ml-auto h-7 shrink-0 rounded border border-border bg-card px-2 text-xs font-medium hover:bg-secondary"
        >
          Change
        </button>
      </div>
    );
  }

  return (
    <ProjectQueryPicker
      queries={queries}
      hasProject={Boolean(draftProjectId)}
      loading={queriesFetch.isLoading}
      error={
        queriesFetch.isError
          ? commandErrorMessage(queriesFetch.error)
          : missingWiql
            ? `"${missingWiql}" has no WIQL to import.`
            : null
      }
      onSelect={select}
    />
  );
}
