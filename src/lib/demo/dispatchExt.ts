// Pipeline, repo, notification, and agent-note dispatch cases extracted from
// demoInvoke to keep the main file within the 500-line limit.
// Returns `undefined` for unrecognised commands so the caller can fall through.
import type {
  AgentNoteItem,
  AgentWorkTarget,
  AutoQueueTarget,
  CreateAgentNoteInput,
  GetLinkedPullRequestStatusInput,
  ListInboxItemsInput,
  ListNotificationsInput,
  SetInboxItemStateInput,
  SetReplyReminderInput,
  RecordNotificationInput,
  ReplyAgentNoteInput,
  AgentNoteTarget,
  UpdateAgentNoteInput,
} from "@/lib/azdoCommands";
import { demoApplySuggestion, demoFileCommits } from "./prDiffShowcase";
import { dispatchHomeBot } from "@/lib/demo/homeBot";
import { demoLinkedPullRequestStatus } from "@/lib/demo/linkedPullRequests";
import { demoAddPrLabel, demoRemovePrLabel } from "@/lib/demo/prData";
import { demoPrPolicies } from "@/lib/demo/prPolicies";
import {
  demoPrChangesForRange,
  demoPrFileImages,
  demoPrFilesFor,
  demoPrIterationsFor,
  demoTogglePrCommentLike,
  setDemoPrReviewer,
} from "@/lib/demo/prReview";
import { demoWorkItemSummaries } from "@/lib/demo/workItemPreview";
import {
  demoPipelineApprovals,
  demoUpdatePipelineApproval,
  demoPipelineDefinitionDetail,
  demoPipelineDefinitions,
  demoPipelineProjects,
  demoPipelineLogTail,
  demoPipelineRunDetail,
  demoPipelineTestResults,
  demoFlakyTests,
  demoPipelineRuns,
  demoPipelineRunsFiltered,
  demoUpdatePipelineDefinition,
} from "@/lib/demo/pipelines";
import { demoProjectTeams, demoServiceConnections, demoServiceHooks } from "@/lib/demo/projectInfo";
import { demoGetWikiPage, demoSearchWiki } from "@/lib/demo/wiki";
import { demoCreateWorkItemBranch, demoRepoBranches, demoRepositories } from "@/lib/demo/repos";
import {
  demoListNotifications,
  demoMarkAllNotificationsRead,
  demoMarkNotificationsRead,
  demoRecordNotification,
  demoUnreadNotificationsCount,
} from "@/lib/demo/notifications";
import {
  demoClearReplyReminder,
  demoInboxCounts,
  demoListInboxItems,
  demoListReplyReminders,
  demoSetInboxItemState,
  demoSetReplyReminder,
} from "@/lib/demo/actionInbox";
import { demoAutoQueuePreview, demoListAutoQueue, demoRunAssignedWorkItems, demoRunAutoQueue } from "@/lib/demo/autoQueue";
import {
  demoListAgentWork,
  demoReadAgentWorkLog,
  demoRetryAgentWork,
  demoSetAgentWorkExcluded,
} from "@/lib/demo/agentWork";
import {
  demoCreateAgentNote,
  demoDeleteAgentNote,
  demoListAgentAsks,
  demoListAgentNotes,
  demoReplyAgentNote,
  demoRestoreAgentNote,
  demoSetAgentNoteStatus,
  demoSubmitAgentNoteDrafts,
  demoSummarizeAgentNotes,
  demoPostAgentComment,
  demoUpdateAgentNote,
} from "@/lib/demo/agentNotes";

export function dispatchExt(command: string, args: unknown): unknown {
  const home = dispatchHomeBot(command, args);
  if (home !== undefined) return home;
  switch (command) {
    case "get_linked_pull_request_status":
      return demoLinkedPullRequestStatus(
        (args as { input?: GetLinkedPullRequestStatusInput } | undefined)?.input,
      );
    case "list_pull_request_policies":
      return demoPrPolicies((args as { input?: { pullRequestId?: number } } | undefined)?.input?.pullRequestId);
    case "list_pull_request_changes_since":
      return {
        baseCommitId: "demo-previous",
        targetCommitId: "demo-target",
        files: demoPrFilesFor(
          (args as { input?: { pullRequestId?: number } } | undefined)?.input?.pullRequestId ?? 0,
        ).slice(0, 1),
      };
    case "list_file_commits":
      return demoFileCommits();
    case "apply_pull_request_suggestion":
      return demoApplySuggestion((args as { input: Parameters<typeof demoApplySuggestion>[0] }).input);
    case "list_pull_request_iterations":
      return demoPrIterationsFor();
    case "list_pull_request_changes_for_range":
      return demoPrChangesForRange(
        (args as { input?: Parameters<typeof demoPrChangesForRange>[0] } | undefined)?.input,
      );
    case "get_pull_request_file_images":
      return demoPrFileImages(
        (args as { input?: Parameters<typeof demoPrFileImages>[0] } | undefined)?.input,
      );
    case "toggle_pull_request_comment_like":
      return demoTogglePrCommentLike(
        (args as { input: Parameters<typeof demoTogglePrCommentLike>[0] }).input,
      );
    case "get_work_item_summaries":
      return demoWorkItemSummaries((args as { input?: { ids?: number[] } } | undefined)?.input?.ids ?? []);
    case "create_work_item_branch":
      return demoCreateWorkItemBranch(
        (args as { input: { repositoryId: string; branchName: string; linkOnly?: boolean } }).input,
      );
    // ── Pipelines ──────────────────────────────────────────────────────────
    case "list_pipeline_projects":
      return demoPipelineProjects();
    case "list_pipeline_definitions":
      return demoPipelineDefinitions();
    case "list_pipeline_runs": {
      const input = (
        args as
          | {
              input?: {
                definitionId?: number;
                branch?: string;
                result?: string;
                requestedForMe?: boolean;
              };
            }
          | undefined
      )?.input;
      return demoPipelineRunsFiltered(input);
    }
    case "get_pipeline_run": {
      const input = (args as { input?: { buildId?: number } } | undefined)?.input;
      return demoPipelineRunDetail(input?.buildId ?? 1001);
    }
    case "list_pipeline_artifacts": {
      const input = (args as { input?: { buildId?: number } } | undefined)?.input;
      const buildId = input?.buildId ?? 1001;
      return [
        { name: "drop", downloadUrl: `https://dev.azure.com/contoso/_apis/build/builds/${buildId}/artifacts?artifactName=drop` },
        { name: "test-results", downloadUrl: `https://dev.azure.com/contoso/_apis/build/builds/${buildId}/artifacts?artifactName=test-results` },
      ];
    }
    case "list_pipeline_test_results": {
      const input = (args as { input?: { buildId?: number } } | undefined)?.input;
      return demoPipelineTestResults(input?.buildId ?? 1001);
    }
    case "list_flaky_tests": {
      return demoFlakyTests();
    }
    case "get_pipeline_definition": {
      const input = (args as { input?: { definitionId?: number } } | undefined)?.input;
      return demoPipelineDefinitionDetail(input?.definitionId ?? 1);
    }
    case "update_pipeline_definition": {
      const input = (
        args as {
          input?: {
            definitionId?: number;
            variables?: { name: string; value?: string | null; allowOverride: boolean }[];
            ciTrigger?: { enabled: boolean; branchFilters: string[]; pathFilters: string[] } | null;
          };
        } | undefined
      )?.input;
      return demoUpdatePipelineDefinition(input ?? {});
    }
    case "get_pipeline_run_log_tail": {
      const input = (args as { input?: { logId?: number } } | undefined)?.input;
      return demoPipelineLogTail(input?.logId ?? 7);
    }
    case "rerun_pipeline_run": {
      const input = (args as { input?: { buildId?: number } } | undefined)?.input;
      return {
        ...demoPipelineRuns()[0],
        buildId: input?.buildId ?? 1004,
        status: "notStarted",
        result: null,
      };
    }
    case "queue_pipeline_run": {
      const input = (args as { input?: { sourceBranch?: string } } | undefined)?.input;
      return {
        ...demoPipelineRuns()[0],
        buildId: 1005,
        status: "notStarted",
        result: null,
        sourceBranch: input?.sourceBranch ?? "refs/heads/main",
      };
    }
    case "cancel_pipeline_run": {
      const input = (args as { input?: { buildId?: number } } | undefined)?.input;
      const run =
        demoPipelineRuns().find((r) => r.buildId === input?.buildId) ??
        demoPipelineRuns()[2];
      return { ...run, status: "cancelling" };
    }
    case "add_pull_request_label": {
      const input = (args as { input?: { pullRequestId: number; name: string } } | undefined)?.input;
      if (!input) throw new Error("missing input");
      return demoAddPrLabel(input.pullRequestId, input.name);
    }
    case "remove_pull_request_label": {
      const input = (args as { input?: { pullRequestId: number; labelId: string } } | undefined)?.input;
      if (!input) throw new Error("missing input");
      demoRemovePrLabel(input.pullRequestId, input.labelId);
      return null;
    }
    case "add_pull_request_reviewer":
    case "set_pull_request_reviewer_required":
    case "remove_pull_request_reviewer": {
      const input = (args as {
        input?: { pullRequestId: number; reviewerId?: string; isRequired?: boolean };
      } | undefined)?.input;
      if (!input) throw new Error("missing input");
      setDemoPrReviewer(
        input.pullRequestId,
        input.reviewerId ?? "demo-user",
        command === "remove_pull_request_reviewer" ? null : (input.isRequired ?? false),
      );
      return null;
    }
    case "retry_pipeline_stage":
      return null;
    case "list_pipeline_approvals": {
      const input = (args as { input?: Parameters<typeof demoPipelineApprovals>[0] })?.input;
      return demoPipelineApprovals(input ?? { projectId: "demo-project" });
    }
    case "update_pipeline_approval": {
      const input = (args as { input?: Parameters<typeof demoUpdatePipelineApproval>[0] })?.input;
      if (!input) throw new Error("missing input");
      return demoUpdatePipelineApproval(input);
    }
    case "list_project_teams":
      return demoProjectTeams();
    case "list_service_connections":
      return demoServiceConnections();
    case "list_service_hooks":
      return demoServiceHooks();
    case "search_wiki": {
      const input = (args as { input?: { query?: string } } | undefined)?.input;
      return demoSearchWiki(input?.query?.trim() ?? "");
    }
    case "get_wiki_page": {
      const input = (args as { input?: { pagePath?: string } } | undefined)?.input;
      return demoGetWikiPage(input?.pagePath ?? "/");
    }
    // ── Repositories ──────────────────────────────────────────────────────
    case "list_repositories":
      return demoRepositories();
    case "list_repo_branches":
      return demoRepoBranches();
    // ── Notification history ──────────────────────────────────────────────
    case "list_notifications": {
      const input = (args as { input?: ListNotificationsInput } | undefined)?.input;
      return demoListNotifications(input);
    }
    case "get_unread_notifications_count":
      return demoUnreadNotificationsCount();
    case "mark_notifications_read": {
      const input = (args as { input?: { ids?: number[] } } | undefined)?.input;
      demoMarkNotificationsRead(input?.ids ?? []);
      return null;
    }
    case "mark_all_notifications_read":
      demoMarkAllNotificationsRead();
      return null;
    case "record_notification": {
      const input = (args as { input?: RecordNotificationInput } | undefined)?.input;
      if (input) demoRecordNotification(input);
      return null;
    }
    // ── Action inbox ──────────────────────────────────────────────────────
    case "list_action_inbox_items": {
      const input = (args as { input?: ListInboxItemsInput } | undefined)?.input;
      return demoListInboxItems(input);
    }
    case "get_action_inbox_counts": {
      const organizationId = (args as { organizationId?: string | null } | undefined)
        ?.organizationId;
      return demoInboxCounts(organizationId ?? undefined);
    }
    case "set_action_inbox_item_state": {
      const input = (args as { input?: SetInboxItemStateInput } | undefined)?.input;
      if (!input) throw new Error("missing input");
      return demoSetInboxItemState(input);
    }
    case "generate_action_inbox_insight":
      return null;
    case "set_reply_reminder": {
      const input = (args as { input?: SetReplyReminderInput } | undefined)?.input;
      if (!input) throw new Error("missing input");
      return demoSetReplyReminder(input);
    }
    case "list_reply_reminders":
      return demoListReplyReminders();
    case "clear_reply_reminder": {
      const id = (args as { id?: number } | undefined)?.id;
      if (id !== undefined) demoClearReplyReminder(id);
      return null;
    }
    // ── Agent notes ───────────────────────────────────────────────────────
    case "list_agent_notes": {
      const input = (args as { input?: AgentNoteItem } | undefined)?.input;
      return input ? demoListAgentNotes(input) : [];
    }
    case "create_agent_note": {
      const input = (args as { input?: CreateAgentNoteInput } | undefined)?.input;
      if (!input) throw new Error("missing input");
      return demoCreateAgentNote(input);
    }
    case "delete_agent_note": {
      const input = (args as { input?: AgentNoteItem & { noteId: string } } | undefined)?.input;
      if (input) demoDeleteAgentNote(input, input.noteId);
      return null;
    }
    case "reply_agent_note": {
      const input = (args as { input?: ReplyAgentNoteInput } | undefined)?.input;
      if (!input) throw new Error("missing input");
      return demoReplyAgentNote(input);
    }
    case "post_agent_comment": {
      const input = (args as { input?: AgentNoteItem & { noteId: string; replyIndex: number } } | undefined)?.input;
      if (!input) throw new Error("missing input");
      demoPostAgentComment(input);
      return null;
    }
    case "update_agent_note": {
      const input = (args as { input?: UpdateAgentNoteInput } | undefined)?.input;
      if (!input) throw new Error("missing input");
      return demoUpdateAgentNote(input);
    }
    case "set_agent_note_status": {
      const input = (args as { input?: AgentNoteItem & { noteId: string; status: "open" | "done" } } | undefined)?.input;
      if (!input) throw new Error("missing input");
      return demoSetAgentNoteStatus(input);
    }
    case "restore_agent_note": {
      const input = (args as { input?: AgentNoteItem & { noteId: string } } | undefined)?.input;
      if (input) demoRestoreAgentNote(input);
      return null;
    }
    case "submit_agent_note_drafts": {
      const input = (args as { input?: AgentNoteItem } | undefined)?.input;
      return input ? demoSubmitAgentNoteDrafts(input) : 0;
    }
    case "summarize_agent_notes": {
      const input = (args as { input?: { target: AgentNoteTarget } } | undefined)?.input;
      return input ? demoSummarizeAgentNotes(input.target) : [];
    }
    case "list_agent_asks":
      return demoListAgentAsks();
    case "list_auto_queue":
      return demoListAutoQueue();
    case "get_auto_queue_preview":
      return demoAutoQueuePreview((args as { input: AutoQueueTarget }).input);
    case "run_assigned_work_item_investigations":
      return demoRunAssignedWorkItems();
    case "run_work_item_investigations":
      return ((args as { input?: unknown[] } | undefined)?.input ?? []).length;
    case "run_auto_queue":
      return demoRunAutoQueue((args as { input: AutoQueueTarget[] }).input);
    case "start_pipeline_investigation":
      return false;
    case "list_agent_work":
      return demoListAgentWork();
    case "read_agent_work_log":
      return demoReadAgentWorkLog((args as { input: AgentWorkTarget }).input);
    case "retry_agent_work":
      demoRetryAgentWork((args as { input: AgentWorkTarget }).input);
      return null;
    case "set_agent_work_excluded":
      demoSetAgentWorkExcluded((args as { input: Parameters<typeof demoSetAgentWorkExcluded>[0] }).input);
      return null;
    case "run_agent":
      throw new Error("Running an agent is only available in the desktop app");
    default:
      return undefined;
  }
}
