import { type FormEvent, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, Loader2 } from 'lucide-react';
import {
  commandErrorMessage,
  getAppSettings,
} from '@/lib/azdoCommands';
import { useSaveAppSettings } from './useSaveAppSettings';
import { SettingsRow } from './SettingsRow';

export function WorkItemResultFolderSettings() {
  const settingsQuery = useQuery({
    queryKey: ["appSettings"],
    queryFn: getAppSettings,
    staleTime: 5 * 60_000,
  });
  const [folderPath, setFolderPath] = useState("");

  useEffect(() => {
    setFolderPath(settingsQuery.data?.workItemResultFolderPath ?? "");
  }, [settingsQuery.data?.workItemResultFolderPath]);

  const mutation = useSaveAppSettings(["workItemResultPreview"]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate({ workItemResultFolderPath: folderPath });
  }

  return (
    <SettingsRow
      title="Work item result previews"
      description={<>Optional folder for work item result HTML files. Leave blank to use the app data folder (<code>results/work-items</code>).</>}
    >
      <form className="grid max-w-xl gap-3" onSubmit={onSubmit}>
        <label className="grid gap-2">
          <span className="text-sm font-medium">Work item folder path</span>
          <input
            value={folderPath}
            onChange={(event) => setFolderPath(event.target.value)}
            placeholder="Default: app data results/work-items"
            className="h-9 rounded-md border border-input bg-field px-3 text-sm outline-none focus:ring-2 focus:ring-ring"
          />
        </label>

        {settingsQuery.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {commandErrorMessage(settingsQuery.error)}
          </p>
        ) : null}

        {mutation.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {commandErrorMessage(mutation.error)}
          </p>
        ) : null}

        {mutation.isSuccess ? (
          <p className="text-sm text-success">Work item result folder saved.</p>
        ) : null}

        <div>
          <button
            type="submit"
            disabled={!settingsQuery.data || mutation.isPending}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {mutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <FileText className="h-4 w-4" aria-hidden="true" />
            )}
            Save
          </button>
        </div>
      </form>
    </SettingsRow>
  );
}
