import { Fragment, useEffect, useState } from "react";
import { Kbd } from "@/components/ShortcutHint";

export type KeyHint = { keys: string[]; label: string };

/** Hints for a one-line bar: each is one unit, so a hint that does not fit wraps away whole. */
export function KeyHintItems({ hints }: { hints: readonly KeyHint[] }) {
  return hints.map((hint) => (
    <span key={hint.label} className="h-5">
      {hint.keys.map((key) => (
        <Fragment key={key}>
          <Kbd>{key}</Kbd>{" "}
        </Fragment>
      ))}
      {hint.label}
    </span>
  ));
}

/** `document.activeElement`, following focus as it moves. */
export function useFocusedElement(): Element | null {
  const [focused, setFocused] = useState<Element | null>(() => document.activeElement);
  useEffect(() => {
    const refresh = () => setFocused(document.activeElement);
    refresh();
    // On focusout the focus has not arrived anywhere yet, and it may arrive nowhere.
    let timer = 0;
    const onLeave = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(refresh, 0);
    };
    document.addEventListener("focusin", refresh);
    document.addEventListener("focusout", onLeave);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("focusin", refresh);
      document.removeEventListener("focusout", onLeave);
    };
  }, []);
  return focused;
}

/** The keys a comment box declares for itself (`data-composer-keys`). */
export function composerKeyHints(box: Element): KeyHint[] | null {
  const own = box.closest<HTMLElement>("[data-composer-keys]")?.dataset.composerKeys;
  return own ? (JSON.parse(own) as KeyHint[]) : null;
}
