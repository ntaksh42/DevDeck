import { useEffect, useRef } from "react";
import { isInFloatingOverlayOf } from "./FloatingOverlay";

/**
 * Calls `onClose` on a pointerdown outside the returned ref and any
 * FloatingOverlay anchored inside it.
 */
export function useCloseOnOutsidePointer<T extends HTMLElement>(
  open: boolean,
  onClose: () => void,
) {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (
        !(target instanceof Node) ||
        ref.current?.contains(target) ||
        isInFloatingOverlayOf(ref.current, target)
      ) {
        return;
      }
      onClose();
    }

    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, [onClose, open]);

  return ref;
}
