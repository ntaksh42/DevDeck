import { declarations, type Declaration, type Edge } from "./csharpGraph";
import type { DiffCorpus } from "./prepareDiff";

export type TypeStatus = "added" | "removed" | "changed" | "same";

export const typeLook: Record<TypeStatus, string> = {
  added: "border-success bg-success/15", removed: "border-destructive bg-destructive/15",
  changed: "border-warning bg-warning/15", same: "border-input bg-card dark:border-border",
};

/** Whether the pull request adds, removes or edits the lines of a type. */
export function typeStatus(type: Declaration, changed: DiffCorpus, edges: Edge[]): TypeStatus {
  // A package, DLL or unknown name has no lines of its own: it is as new as the references to it.
  if (/^(nuget|assembly|native|unresolved):/.test(type.name)) {
    const uses = edges.filter(e => e.to === type.name);
    return uses.length && uses.every(e => e.status === uses[0].status) ? uses[0].status : "same";
  }
  const parts = declarations(type).map(part => changed.get(part.path)?.slice(part.index, part.end + 1) ?? []);
  const rows = parts.flat();
  // A type with a part outside the diff is neither new nor gone.
  if (rows.length && parts.some(part => !part.length)) return rows.every(row => row.kind === "context") ? "same" : "changed";
  if (!rows.length || rows.every(row => row.kind === "context")) return "same";
  if (rows.every(row => row.kind === "add")) return "added";
  return rows.every(row => row.kind === "del") ? "removed" : "changed";
}
