import { useEffect, useRef, useState } from "react";
import type { PipelineRunSummary } from "@/lib/azdoCommands";
import { type PipelineSubscription, subscriptionKey } from "./pipelineSubscriptionsStorage";
import { shortBranch } from "./pipelineStatus";
import { useQueueRunForm } from "./useQueueRunForm";

/**
 * The Queue run popover: which pipeline it is for, its draft, and the element
 * that gets the focus back. It opens for `target` (the focused pipeline), or
 * for the pipeline and branch of a run ("Set variables…").
 */
export function usePipelineQueue(organizationId: string, target: PipelineSubscription | null) {
  const [ofRun, setOfRun] = useState<PipelineSubscription | null>(null);
  const sub = ofRun ?? target;
  const form = useQueueRunForm({
    organizationId,
    projectId: sub?.projectId ?? "",
    definitionId: sub?.definitionId ?? null,
    canQueue: !!sub,
    definitionName: sub?.definitionName,
  });
  const { queueOpen, setQueueOpen, setQueueBranch, setQueueError, setQueueParams, setQueueParamValues } = form;
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  // Drafts belong to the pipeline they were opened for.
  const key = sub ? subscriptionKey(sub.organizationId, sub.projectId, sub.definitionId) : "";
  const draftKeyRef = useRef("");
  function resetDraft() {
    setQueueError(null);
    setQueueParams("");
    setQueueParamValues({});
    setQueueBranch(null);
  }
  useEffect(() => {
    if (draftKeyRef.current === key) return;
    draftKeyRef.current = key;
    setQueueOpen(false);
    resetDraft();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setQueueOpen(false);
    setOfRun(null);
  }, [organizationId, setQueueOpen]);

  function open() {
    if (!target) return;
    const active = document.activeElement;
    openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
    setOfRun(null);
    setQueueError(null);
    setQueueOpen(true);
  }

  function openLike(run: PipelineRunSummary, opener: HTMLElement | null) {
    if (run.definitionId == null) return;
    openerRef.current = opener;
    // The form opens in the same render as its pipeline changes, so the reset
    // above must not close it again.
    draftKeyRef.current = subscriptionKey(run.organizationId, run.projectId, run.definitionId);
    resetDraft();
    setOfRun({
      organizationId: run.organizationId,
      projectId: run.projectId,
      projectName: run.projectName,
      definitionId: run.definitionId,
      definitionName: run.definitionName ?? "Pipeline",
    });
    setQueueOpen(true, shortBranch(run.sourceBranch));
  }

  // When the popover closes (Esc, Cancel, or after queueing) focus would fall
  // to <body>; hand it back to what opened it (the pipeline row for Q, or the
  // Queue run button). A click elsewhere has already moved focus, so that case
  // is left alone.
  useEffect(() => {
    if (!queueOpen && wasOpenRef.current) {
      // A run's branch is not where the next Queue run starts.
      if (ofRun) resetDraft();
      setOfRun(null);
      const active = document.activeElement;
      if (!active || active === document.body) {
        const opener = openerRef.current;
        (opener?.isConnected ? opener : buttonRef.current)?.focus();
      }
    }
    wasOpenRef.current = queueOpen;
  }, [queueOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  return { form, isOpen: queueOpen && !!sub, name: sub?.definitionName, buttonRef, open, openLike, close: () => setQueueOpen(false) };
}
