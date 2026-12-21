import type { AutoQueueTarget } from "@/lib/azdoCommands";

// There is no agent to start in the browser, so running only reports how many
// items would have been queued.

let assignedWorkItems = 2;

export function demoRunAssignedWorkItems(): number {
  const queued = assignedWorkItems;
  assignedWorkItems = 0;
  return queued;
}

export function demoRunAutoQueue(targets: AutoQueueTarget[]): number {
  return new Set(targets.map((target) => `${target.organizationId}:${target.target}:${target.id}`)).size;
}
