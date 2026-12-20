import { useEffect } from "react";
import type { ReviewPullRequestSummary } from "@/lib/azdoCommands";
import { AgentPanelContent } from "@/components/agent/AgentPanelHost";
import { isAgentPanelShown, registerDockHost, useAgentPanelState } from "@/components/agent/agentPanelStore";
import { openAgentPanel } from "@/components/agent/agentSubject";
import type { DiffLine } from "./diffModel";

/** Opens the Agent panel on this pull request, quoting the given lines (I). */
export function askAgentAbout(pr: ReviewPullRequestSummary, path: string, lines: DiffLine[]): void {
  const last = lines[lines.length - 1];
  if (!last) return;
  const numberOf = (line: DiffLine) => line.targetLine ?? line.baseLine;
  const range = lines.length > 1 ? `${numberOf(lines[0])}-${numberOf(last)}` : `${numberOf(last)}`;
  const sign = { add: "+", del: "-", context: " " };
  openAgentPanel({
    subject: {
      kind: "pull-request",
      id: pr.pullRequestId,
      title: pr.title,
      organizationId: pr.organizationId,
      projectId: pr.projectId,
      repositoryId: pr.repositoryId,
      repositoryName: pr.repositoryName,
      webUrl: pr.webUrl,
    },
    quote: {
      quote: `${path}:${range}\n${lines.map((line) => sign[line.kind] + line.text).join("\n")}`,
      prefix: null,
      suffix: null,
      offset: null,
      resultFile: null,
      resultHash: null,
    },
  });
}

/**
 * The app's Agent panel beside the diff. The review covers the whole window,
 * so while it is open it takes over as the panel's home.
 */
export function ReviewAgentPanel() {
  const state = useAgentPanelState();
  useEffect(() => registerDockHost("pr-diff-review"), []);
  if (!isAgentPanelShown(state)) return null;
  return (
    <div
      className="ml-2 flex w-[360px] shrink-0 overflow-hidden rounded-lg border border-border shadow-pane"
      // Plain keys stay in the panel; the app's Ctrl shortcuts still get through.
      onKeyDown={(event) => {
        if (!event.ctrlKey && !event.metaKey && !event.altKey) event.stopPropagation();
      }}
    >
      <AgentPanelContent docked />
    </div>
  );
}
