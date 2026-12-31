import { type ReactNode } from "react";

export function ShortcutHint({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-4 items-center rounded border border-border bg-muted px-1 font-mono text-2xs font-medium leading-none text-muted-foreground">
      {children}
    </kbd>
  );
}

/** Compact inline keycap used inside shortcut bars, toolbars, and dialogs. */
export function Kbd({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      aria-hidden="true"
      className={`rounded-sm border border-border bg-muted px-1 font-mono text-2xs font-normal text-foreground ${className}`}
    >
      {children}
    </kbd>
  );
}
