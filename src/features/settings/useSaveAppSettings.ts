import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getAppSettings, updateAppSettings, type UpdateAppSettingsInput } from "@/lib/azdoCommands";
import { settingsInput } from "./settingsHelpers";

const queryKey = ["appSettings"];

export function useSaveAppSettings(invalidateOnSuccess?: readonly string[]) {
  const queryClient = useQueryClient();
  return useMutation({
    // The IPC replaces all settings. Merge each edit after earlier saves have
    // completed and published their results.
    scope: { id: "appSettings" },
    mutationFn: async (patch: UpdateAppSettingsInput) => {
      const current = await queryClient.ensureQueryData({ queryKey, queryFn: getAppSettings });
      return updateAppSettings(settingsInput(current, patch));
    },
    onSuccess: async (settings) => {
      await queryClient.cancelQueries({ queryKey, exact: true });
      queryClient.setQueryData(queryKey, settings);
      if (invalidateOnSuccess) void queryClient.invalidateQueries({ queryKey: invalidateOnSuccess });
    },
  });
}
