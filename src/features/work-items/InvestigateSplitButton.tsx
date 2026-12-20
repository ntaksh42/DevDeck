import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Bot, ChevronDown, Loader2 } from "lucide-react";
import type { AgentKind } from "@/lib/azdoCommands";

/** The agent for one investigation run; "" leaves it to the default agent in Settings. */
export type InvestigateAgentChoice = AgentKind | "";

const CHOICES: { value: InvestigateAgentChoice; label: string }[] = [
  { value: "", label: "Default agent (Settings)" },
  { value: "claude", label: "Claude" },
  { value: "codex", label: "Codex" },
];

/**
 * "Investigate" with the agent picked from the arrow next to it. The arrow is
 * its own tab stop: Enter / Down opens the menu on the current choice, Up / Down
 * move, Enter picks, Escape closes; focus returns to the arrow either way. A
 * non-default choice is shown on the button.
 */
export function InvestigateSplitButton({
  agent,
  onAgentChange,
  onRun,
  pending,
  title,
  label = "Investigate",
  collapseLabel = false,
  secondaryAction,
}: {
  agent: InvestigateAgentChoice;
  onAgentChange: (next: InvestigateAgentChoice) => void;
  onRun: () => void;
  pending: boolean;
  title: string;
  label?: string;
  /** Show only the icon below the xl breakpoint (used in the crowded app header). */
  collapseLabel?: boolean;
  /** Optional bulk action offered in the split menu (e.g. "Investigate all assigned…"). */
  secondaryAction?: { label: string; onRun: () => void; pending?: boolean };
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const chosen = CHOICES.find((choice) => choice.value === agent);

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    const onDown = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function close() {
    setOpen(false);
    toggleRef.current?.focus();
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    event.stopPropagation();
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"], [role="menuitem"]') ?? []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === "ArrowDown") items[(index + 1) % items.length]?.focus();
    else if (event.key === "ArrowUp") items[(index - 1 + items.length) % items.length]?.focus();
    else if (event.key === "Escape") close();
    else if (event.key !== "Enter" && event.key !== " ") return;
    if (event.key !== "Enter" && event.key !== " ") event.preventDefault();
    event.stopPropagation();
  }

  const rect = open ? toggleRef.current?.getBoundingClientRect() : null;
  const buttonClass =
    "inline-flex h-7 items-center gap-1 border border-border bg-card px-2.5 text-xs font-medium hover:bg-secondary disabled:opacity-60";
  return (
    <div ref={wrapRef} className="relative inline-flex">
      <button
        type="button"
        disabled={pending}
        onClick={onRun}
        title={title}
        aria-label={collapseLabel ? `${label}${agent ? ` (${chosen?.label})` : ""}` : undefined}
        className={`${buttonClass} rounded-l-md`}
      >
        {pending ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" /> : <Bot className="h-3 w-3" aria-hidden="true" />}
        <span className={collapseLabel ? "hidden xl:inline" : undefined}>
          {label}{agent ? <b className="font-semibold"> ({chosen?.label})</b> : null}
        </span>
      </button>
      <button
        ref={toggleRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Choose the agent for the investigation"
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(true);
          }
        }}
        className={`${buttonClass} -ml-px rounded-r-md px-1.5`}
      >
        <ChevronDown className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
      </button>
      {open && rect ? createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label="Agent"
          onKeyDown={onMenuKeyDown}
          className="fixed z-50 min-w-[190px] rounded-md border border-border bg-popover py-1 shadow-lg"
          style={{ top: Math.max(8, Math.min(rect.bottom + 4, window.innerHeight - 120)), left: Math.max(8, Math.min(rect.left, window.innerWidth - 198)) }}
        >
          {CHOICES.map((choice) => (
            <button
              key={choice.value}
              type="button"
              role="menuitemradio"
              aria-checked={choice.value === agent}
              tabIndex={choice.value === agent ? 0 : -1}
              onClick={() => {
                onAgentChange(choice.value);
                close();
              }}
              className={`flex w-full items-center px-3 py-1.5 text-left text-xs hover:bg-muted ${choice.value === agent ? "font-semibold text-foreground" : "text-muted-foreground"}`}
            >
              {choice.label}
            </button>
          ))}
          {secondaryAction ? (
            <>
              <div role="separator" className="my-1 border-t border-border" />
              <button
                type="button"
                role="menuitem"
                disabled={secondaryAction.pending}
                onClick={() => {
                  close();
                  secondaryAction.onRun();
                }}
                className="flex w-full items-center px-3 py-1.5 text-left text-xs font-medium text-foreground hover:bg-muted disabled:opacity-60"
              >
                {secondaryAction.label}
              </button>
            </>
          ) : null}
        </div>,
        document.body,
      ) : null}
    </div>
  );
}
