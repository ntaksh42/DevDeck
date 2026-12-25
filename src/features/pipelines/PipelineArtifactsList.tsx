import { ExternalLink } from "lucide-react";
import { PreviewBand } from "@/components/PreviewBand";
import type { PipelineArtifact } from "@/lib/azdoCommands";
import { openExternalUrl } from "@/lib/openExternal";

/** The artifacts a run published; nothing when it has none. */
export function PipelineArtifactsList({ artifacts }: { artifacts: PipelineArtifact[] }) {
  if (artifacts.length === 0) return null;
  return (
    <div className="border-b border-border pb-2">
      <PreviewBand>Artifacts ({artifacts.length})</PreviewBand>
      <ul className="flex flex-col gap-1 px-3">
        {artifacts.map((artifact) => (
          <li key={artifact.name} className="flex items-center gap-2">
            <span className="truncate text-xs text-foreground" title={artifact.name}>
              {artifact.name}
            </span>
            {artifact.downloadUrl ? (
              <button
                type="button"
                onClick={() => {
                  if (artifact.downloadUrl) openExternalUrl(artifact.downloadUrl);
                }}
                title={`Download ${artifact.name}`}
                aria-label={`Download artifact ${artifact.name}`}
                className="ml-auto inline-flex shrink-0 items-center gap-1 rounded border border-border bg-card px-1.5 py-px text-2xs text-primary hover:bg-secondary"
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" /> Download
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
