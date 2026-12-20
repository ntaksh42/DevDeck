import { type FormEvent, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Loader2, ShieldCheck } from 'lucide-react';
import {
  commandErrorMessage,
  getAppSettings,
} from '@/lib/azdoCommands';
import { useSaveAppSettings } from './useSaveAppSettings';
import { SettingsRow } from './SettingsRow';

export function ValidationModeSettings() {
  const settingsQuery = useQuery({
    queryKey: ["appSettings"],
    queryFn: getAppSettings,
    staleTime: 5 * 60_000,
  });
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    setEnabled(settingsQuery.data?.readOnlyValidationModeEnabled ?? false);
  }, [settingsQuery.data?.readOnlyValidationModeEnabled]);

  const mutation = useSaveAppSettings();
  const isDirty = !!settingsQuery.data && enabled !== (settingsQuery.data.readOnlyValidationModeEnabled ?? false);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate({
      readOnlyValidationModeEnabled: enabled,
    });
  }

  return (
    <SettingsRow
      title="Validation mode"
      description={<>Use real sync, search, and previews while blocking Azure DevOps writes.</>}
    >
      <form className="grid gap-3" onSubmit={onSubmit}>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
            className="h-4 w-4 rounded border-input"
          />
          Read-only validation mode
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
          <p className="text-sm text-success">Validation mode saved.</p>
        ) : null}

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={!settingsQuery.data || !isDirty || mutation.isPending}
            className="inline-flex h-9 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {mutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            )}
            Save
          </button>
          {isDirty ? <span className="text-xs font-medium text-warning">Unsaved changes</span> : null}
        </div>
      </form>
    </SettingsRow>
  );
}
