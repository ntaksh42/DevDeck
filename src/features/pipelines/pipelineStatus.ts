export type RunTone =
  | "success"
  | "error"
  | "warning"
  | "active"
  | "neutral"
  | "canceled";

export type RunVisual = { label: string; tone: RunTone };

const IN_PROGRESS = new Set(["inprogress", "notstarted", "postponed", "cancelling"]);

export function isInProgressStatus(status: string | null | undefined): boolean {
  return !!status && IN_PROGRESS.has(status.toLowerCase());
}

export function pipelineRunVisual(
  status: string | null | undefined,
  result: string | null | undefined,
): RunVisual {
  const s = (status ?? "").toLowerCase();
  if (s === "cancelling") return { label: "Cancelling", tone: "canceled" };
  // Only timeline steps are "pending": they have not started yet.
  if (s === "pending") return { label: "Pending", tone: "neutral" };
  if (s && s !== "completed" && s !== "none") return { label: "Running", tone: "active" };
  switch ((result ?? "").toLowerCase()) {
    case "succeeded":
      return { label: "Succeeded", tone: "success" };
    case "failed":
      return { label: "Failed", tone: "error" };
    case "partiallysucceeded":
      return { label: "Partial", tone: "warning" };
    case "canceled":
      return { label: "Canceled", tone: "canceled" };
    // Results only timeline steps have.
    case "succeededwithissues":
      return { label: "Succeeded with issues", tone: "warning" };
    case "skipped":
      return { label: "Skipped", tone: "neutral" };
    case "abandoned":
      return { label: "Abandoned", tone: "canceled" };
    default:
      return { label: "Unknown", tone: "neutral" };
  }
}

const TONE_CLASSES: Record<RunTone, string> = {
  success: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  error: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  warning: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  active: "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300",
  canceled: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  neutral: "bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400",
};

export function runToneClasses(tone: RunTone): string {
  return TONE_CLASSES[tone];
}

export function shortBranch(ref: string | null | undefined): string {
  if (!ref) return "—";
  return ref.replace(/^refs\/heads\//, "");
}

export function formatDuration(
  start: string | null | undefined,
  finish: string | null | undefined,
): string {
  if (!start || !finish) return "—";
  const ms = new Date(finish).getTime() - new Date(start).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return `${minutes}m ${seconds}s`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}
