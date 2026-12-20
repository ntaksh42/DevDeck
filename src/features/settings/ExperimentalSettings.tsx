import { type FormEvent, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FlaskConical, Loader2 } from 'lucide-react';
import {
  commandErrorMessage,
  getAppSettings,
} from '@/lib/azdoCommands';
import { useSaveAppSettings } from './useSaveAppSettings';
import { SettingsRow } from './SettingsRow';

type ExperimentFields = {
  experimentalUsageStats: boolean;
  experimentalRetryToasts: boolean;
  experimentalDiagnosticsExport: boolean;
  experimentalCrossOrgSummary: boolean;
  experimentalAutoUpdateCheck: boolean;
};

const EXPERIMENTS: {
  field: keyof ExperimentFields;
  label: string;
  description: string;
}[] = [
  {
    field: 'experimentalUsageStats',
    label: 'Local usage stats',
    description:
      'Count your own review votes, resolved threads, and state changes locally. Never sent anywhere.',
  },
  {
    field: 'experimentalRetryToasts',
    label: 'Retry toasts on failure',
    description:
      'Show a dismissible toast with a Retry button when an action fails.',
  },
  {
    field: 'experimentalDiagnosticsExport',
    label: 'Diagnostics export',
    description:
      'Write a diagnostic report you can attach to a bug report. Never includes tokens or credentials.',
  },
  {
    field: 'experimentalCrossOrgSummary',
    label: 'Cross-organization summary',
    description:
      'Add a view totalling reviews and work items across every connection. Press G then O to open it.',
  },
  {
    field: 'experimentalAutoUpdateCheck',
    label: 'Automatic update check',
    description: 'Check for a new release on startup instead of only on demand.',
  },
];

const ALL_OFF: ExperimentFields = {
  experimentalUsageStats: false,
  experimentalRetryToasts: false,
  experimentalDiagnosticsExport: false,
  experimentalCrossOrgSummary: false,
  experimentalAutoUpdateCheck: false,
};

export function ExperimentalSettings() {
  const settingsQuery = useQuery({
    queryKey: ["appSettings"],
    queryFn: getAppSettings,
    staleTime: 5 * 60_000,
  });
  const [master, setMaster] = useState(false);
  const [experiments, setExperiments] = useState<ExperimentFields>(ALL_OFF);

  useEffect(() => {
    const settings = settingsQuery.data;
    setMaster(settings?.experimentalFeaturesEnabled ?? false);
    setExperiments({
      experimentalUsageStats: settings?.experimentalUsageStats ?? false,
      experimentalRetryToasts: settings?.experimentalRetryToasts ?? false,
      experimentalDiagnosticsExport:
        settings?.experimentalDiagnosticsExport ?? false,
      experimentalCrossOrgSummary:
        settings?.experimentalCrossOrgSummary ?? false,
      experimentalAutoUpdateCheck:
        settings?.experimentalAutoUpdateCheck ?? false,
    });
    // Only this section's own fields, so another section saving keeps unsaved edits here.
  }, [
    settingsQuery.data?.experimentalFeaturesEnabled,
    settingsQuery.data?.experimentalUsageStats,
    settingsQuery.data?.experimentalRetryToasts,
    settingsQuery.data?.experimentalDiagnosticsExport,
    settingsQuery.data?.experimentalCrossOrgSummary,
    settingsQuery.data?.experimentalAutoUpdateCheck,
  ]); // eslint-disable-line react-hooks/exhaustive-deps

  const mutation = useSaveAppSettings();
  const saved = settingsQuery.data;
  const isDirty =
    !!saved &&
    (master !== (saved.experimentalFeaturesEnabled ?? false) ||
      experiments.experimentalUsageStats !== (saved.experimentalUsageStats ?? false) ||
      experiments.experimentalRetryToasts !== (saved.experimentalRetryToasts ?? false) ||
      experiments.experimentalDiagnosticsExport !== (saved.experimentalDiagnosticsExport ?? false) ||
      experiments.experimentalCrossOrgSummary !== (saved.experimentalCrossOrgSummary ?? false) ||
      experiments.experimentalAutoUpdateCheck !== (saved.experimentalAutoUpdateCheck ?? false));

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    mutation.mutate({
      experimentalFeaturesEnabled: master,
      ...experiments,
    });
  }

  return (
    <SettingsRow
      title="Experimental"
      description={<>Try unfinished features. These may change or be removed without notice.</>}
    >
      <form className="grid gap-3" onSubmit={onSubmit}>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={master}
            onChange={(event) => setMaster(event.target.checked)}
            className="h-4 w-4 rounded border-input"
          />
          Enable experimental features
        </label>
        <p className="text-sm text-muted-foreground">
          Master switch. Individual experiments below only take effect while this is on.
        </p>

        <div className="border-t border-border pt-3">
          <p className="mb-2 text-sm font-medium">Experiments</p>
          <div className="grid gap-3">
            {EXPERIMENTS.map(({ field, label, description }) => (
              <div key={field} className="grid gap-1">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={experiments[field]}
                    disabled={!master}
                    onChange={(event) =>
                      setExperiments((current) => ({
                        ...current,
                        [field]: event.target.checked,
                      }))
                    }
                    className="h-4 w-4 rounded border-input"
                  />
                  {label}
                </label>
                <p className="pl-6 text-sm text-muted-foreground">{description}</p>
              </div>
            ))}
          </div>
        </div>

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
          <p className="text-sm text-success">
            Experimental settings saved.
          </p>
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
              <FlaskConical className="h-4 w-4" aria-hidden="true" />
            )}
            Save
          </button>
          {isDirty ? <span className="text-xs font-medium text-warning">Unsaved changes</span> : null}
        </div>
      </form>
    </SettingsRow>
  );
}
