import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import type { PrThreadStatus } from "@/lib/azdoCommands";

const STATUS_OPTIONS: readonly { value: PrThreadStatus; label: string; resolved: boolean }[] = [
  { value: "active", label: "Active", resolved: false },
  { value: "pending", label: "Pending", resolved: false },
  { value: "fixed", label: "Resolved", resolved: true },
  { value: "wontFix", label: "Won't fix", resolved: true },
  { value: "byDesign", label: "By design", resolved: true },
  { value: "closed", label: "Closed", resolved: true },
];

function statusLabel(status: string | null | undefined, resolved: boolean): string {
  const match = STATUS_OPTIONS.find((opt) => opt.value === status);
  if (match) return match.label;
  return resolved ? "Resolved" : "Active";
}

/**
 * Thread status dropdown (Azure DevOps style). Supports all Azure DevOps
 * thread statuses when `onSelectStatus` is provided, and falls back to
 * Active/Resolved toggling when only `onSetResolved` is passed.
 */
export function ThreadStatusDropdown({
  status,
  resolved,
  busy,
  onSetResolved,
  onSelectStatus,
}: {
  status?: string | null;
  resolved: boolean;
  busy: boolean;
  onSetResolved: () => void;
  onSelectStatus?: (status: PrThreadStatus) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const currentStatus: PrThreadStatus =
    (STATUS_OPTIONS.find((opt) => opt.value === status)?.value) ??
    (resolved ? "fixed" : "active");

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen((value) => !value)}
        className={`inline-flex shrink-0 items-center gap-0.5 rounded border px-1.5 py-px text-2xs font-medium disabled:opacity-50 ${
          resolved
            ? "border-border bg-muted text-muted-foreground"
            : "border-warning/30 bg-warning/10 text-warning"
        }`}
      >
        {statusLabel(status, resolved)}
        <ChevronDown className="h-2.5 w-2.5" aria-hidden="true" />
      </button>
      {open ? (
        <ThreadStatusPopup
          currentStatus={currentStatus}
          fullOptions={Boolean(onSelectStatus)}
          triggerRef={triggerRef}
          onClose={close}
          onSelect={(next) => {
            close();
            if (onSelectStatus) {
              if (next !== currentStatus) onSelectStatus(next);
            } else {
              const nextResolved = next !== "active" && next !== "pending";
              if (nextResolved !== resolved) onSetResolved();
            }
          }}
        />
      ) : null}
    </div>
  );
}

function ThreadStatusPopup({
  currentStatus,
  fullOptions,
  triggerRef,
  onClose,
  onSelect,
}: {
  currentStatus: PrThreadStatus;
  fullOptions: boolean;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onSelect: (status: PrThreadStatus) => void;
}) {
  const menuRef = useRef<HTMLDivElement>(null);

  // Focus the first option on open so the whole flow is keyboard-driven.
  useEffect(() => {
    menuRef.current?.querySelector<HTMLElement>('[data-status-item="true"]')?.focus();
  }, []);

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      onClose();
    }
    document.addEventListener("mousedown", onMouseDown);
    return () => document.removeEventListener("mousedown", onMouseDown);
  }, [onClose, triggerRef]);

  // Capture-phase guard so no keystroke reaches whatever grid sits behind the
  // popup, matching PrOverflowMenu/SnoozeMenu.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (menuRef.current?.contains(e.target as Node)) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        moveFocus(1);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        moveFocus(-1);
      }
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

  function moveFocus(delta: number) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[data-status-item="true"]') ?? [],
    );
    if (items.length === 0) return;
    const active = document.activeElement as HTMLElement | null;
    const current = active ? items.indexOf(active) : -1;
    const next = (current + delta + items.length) % items.length;
    items[next]?.focus();
  }

  function handleMenuKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      moveFocus(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      moveFocus(-1);
    } else if (e.key === "Enter" || e.key === " ") {
      // Let the focused option's own click fire; just keep it off the grid.
      e.stopPropagation();
    }
  }

  const options = fullOptions
    ? STATUS_OPTIONS
    : STATUS_OPTIONS.filter((opt) => opt.value === "active" || opt.value === "fixed");

  const rect = triggerRef.current?.getBoundingClientRect() ?? null;
  const popupHeight = options.length * 26 + 12;
  const top = rect ? Math.min(rect.bottom + 2, window.innerHeight - popupHeight) : 40;
  const left = rect ? Math.min(rect.left, window.innerWidth - 140) : 8;

  return (
    <div
      ref={menuRef}
      role="listbox"
      aria-label="Thread status"
      onKeyDown={handleMenuKeyDown}
      className="fixed z-50 w-32 rounded-md border border-border bg-popover p-1 shadow-lg"
      style={{ top, left }}
    >
      {options.map((opt) => {
        const selected = opt.value === currentStatus;
        return (
          <button
            key={opt.value}
            type="button"
            role="option"
            aria-selected={selected}
            data-status-item="true"
            onClick={() => onSelect(opt.value)}
            className={`flex w-full items-center justify-between gap-2 rounded px-2 py-1 text-left text-xs hover:bg-secondary focus:outline-none focus:ring-1 focus:ring-ring focus:bg-secondary ${
              selected ? "font-medium" : ""
            }`}
          >
            {opt.label}
            {selected ? <Check className="h-3 w-3" aria-hidden="true" /> : null}
          </button>
        );
      })}
    </div>
  );
}
