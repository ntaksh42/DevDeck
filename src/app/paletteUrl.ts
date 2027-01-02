import type { CommandPaletteSearchItem } from "@/components/CommandPalette";
import { openExternalUrl } from "@/lib/openExternal";
import type { PaletteUrlTarget } from "@/lib/paletteUrl";

/** Palette rows for a pasted URL: open it in DevDeck where a view can show it, else in the browser. */
export function paletteUrlItems(
  target: PaletteUrlTarget,
  openInApp: (kind: "workItems" | "pullRequests", query: string, organizationId: string) => void,
): CommandPaletteSearchItem[] {
  const openInBrowser = () => {
    void openExternalUrl(target.url);
  };
  if (!target.organizationId) {
    return [
      {
        id: "url:unregistered",
        group: "Link",
        label: `Organization "${target.organizationName}" is not registered — open in browser`,
        detail: "Add it under Settings › Connections to open its links in DevDeck.",
        run: openInBrowser,
        runAlt: openInBrowser,
      },
    ];
  }
  const organizationId = target.organizationId;
  if (target.kind === "pipelineRun") {
    return [
      {
        id: `url:run:${target.id}`,
        group: "Link",
        label: `Open pipeline run ${target.id} in browser`,
        run: openInBrowser,
        runAlt: openInBrowser,
      },
    ];
  }
  const isPr = target.kind === "pullRequest";
  return [
    {
      id: `url:${target.kind}:${organizationId}:${target.id}`,
      group: "Link",
      label: isPr ? `Open pull request !${target.id}` : `Open work item #${target.id}`,
      detail: target.organizationName,
      run: () => openInApp(isPr ? "pullRequests" : "workItems", String(target.id), organizationId),
      runAlt: openInBrowser,
    },
  ];
}
