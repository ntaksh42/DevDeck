import {
  useEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { useFocusTrap } from "@/lib/useFocusTrap";
import { isImeComposing } from "@/lib/utils";

/**
 * Shared modal shell for `role="dialog"` overlays. Keeps Tab cycling inside via
 * `useFocusTrap`, optionally portals onto `document.body` (escaping dock drag
 * strips or overflow-hidden panes), and optionally handles backdrop click and
 * capture-phase Escape (skipping IME composition).
 */
export function ModalDialog({
  children,
  dialogRef: externalRef,
  ariaLabel,
  ariaLabelledBy,
  className = "",
  style,
  backdropClassName = "fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4",
  portal = false,
  tabIndex,
  closeOnBackdrop = true,
  preventBackdropMouseDown = false,
  captureEscape = false,
  restoreFocus = false,
  onClose,
  onKeyDown,
  onBackdropKeyDown,
  onClick,
}: {
  children: ReactNode;
  dialogRef?: RefObject<HTMLDivElement | null>;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
  style?: CSSProperties;
  backdropClassName?: string;
  portal?: boolean;
  tabIndex?: number;
  closeOnBackdrop?: boolean;
  preventBackdropMouseDown?: boolean;
  captureEscape?: boolean;
  restoreFocus?: boolean;
  onClose?: () => void;
  onKeyDown?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onBackdropKeyDown?: (event: ReactKeyboardEvent<HTMLDivElement>) => void;
  onClick?: (event: ReactMouseEvent<HTMLDivElement>) => void;
}) {
  const internalRef = useRef<HTMLDivElement>(null);
  const dialogRef = externalRef ?? internalRef;
  useFocusTrap(dialogRef, { restoreFocus });

  useEffect(() => {
    if (!captureEscape || !onClose) return;
    function handleDocumentKeyDown(event: KeyboardEvent) {
      if (isImeComposing(event) || event.key !== "Escape") return;
      // Let a foreground dialog (such as the command palette) handle Escape first.
      if (
        event.target instanceof Element &&
        event.target.closest('[role="dialog"], [role="alertdialog"]') &&
        !dialogRef.current?.contains(event.target)
      ) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onClose?.();
    }
    document.addEventListener("keydown", handleDocumentKeyDown, true);
    return () => document.removeEventListener("keydown", handleDocumentKeyDown, true);
  }, [captureEscape, dialogRef, onClose]);

  const content = (
    <div
      className={backdropClassName}
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (preventBackdropMouseDown) event.preventDefault();
        else if (closeOnBackdrop) onClose?.();
      }}
      onKeyDown={onBackdropKeyDown}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        tabIndex={tabIndex}
        className={className}
        style={style}
        onKeyDown={onKeyDown}
        onClick={onClick}
      >
        {children}
      </div>
    </div>
  );

  return portal ? createPortal(content, document.body) : content;
}
