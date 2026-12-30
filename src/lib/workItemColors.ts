// Azure DevOps standard work item type colors, keyed by lowercase type name.
const WORK_ITEM_TYPE_COLORS: Record<string, string> = {
  bug: "#CC293D",
  task: "#F2CB1D",
  "user story": "#009CCC",
  "product backlog item": "#009CCC",
  requirement: "#009CCC",
  feature: "#773B93",
  epic: "#FF7B00",
  issue: "#B4009E",
  impediment: "#B4009E",
  "test case": "#004B50",
};

export function workItemTypeColor(workItemType: string): string {
  return WORK_ITEM_TYPE_COLORS[workItemType.trim().toLowerCase()] ?? "#64748B";
}
