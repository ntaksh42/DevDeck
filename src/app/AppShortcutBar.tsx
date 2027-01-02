import { useRef } from "react";
import { composerKeyHints, type KeyHint, KeyHintItems, useFocusedElement } from "@/components/KeyHintList";
import { Kbd } from "@/components/ShortcutHint";
import { requestHelp } from "@/lib/helpEvents";
import { toggleKeyHints, useKeyHintsEnabled } from "@/lib/keyHints";
import { isEditableTarget } from "@/lib/utils";
import { SCREENS, type Screen } from "./screenKeys";
import type { View } from "./types";
import { useKeybindings } from "./useKeybindings";

const PREVIEW = "[data-review-preview], [data-primary-preview='true'], [data-focus-pane='preview'], " +
  "[data-focus-pane='review'], [data-focus-pane='conversation']";
const BUTTON = "shrink-0 rounded px-1 hover:bg-accent hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";

/** What the keys do where the focus is: in a text box, the letters type. */
function hintsFor(screen: Screen | undefined, focused: Element | null): KeyHint[] {
  if (focused && isEditableTarget(focused) && !focused.matches("select, [type=checkbox], [type=radio]")) {
    const own = composerKeyHints(focused);
    if (own) return own;
    return focused.matches("input")
      ? [{ keys: ["↓"], label: "To the list" }, { keys: ["Esc"], label: "Back" }]
      : [{ keys: ["Ctrl+Enter"], label: "Post" }, { keys: ["Esc"], label: "Back" }];
  }
  if (!screen) return [];
  return focused?.closest(PREVIEW) ? screen.preview : screen.list;
}

/** One line of key hints along the bottom of the app, shown and hidden with `?`. */
export function AppShortcutBar({ activeView }: { activeView: View }) {
  const enabled = useKeyHintsEnabled();
  return enabled ? <Bar activeView={activeView} /> : null;
}

function Bar({ activeView }: { activeView: View }) {
  const screen = SCREENS[activeView];
  const focused = useFocusedElement();
  const keys = useKeybindings();
  // A dialog over the view has its own keys: the bar keeps telling what the view under it does.
  const inView = useRef(focused);
  if (!focused?.closest("[aria-modal='true']")) inView.current = focused;
  // The screen tables name the default key; show the one that works now.
  const hints = hintsFor(screen, inView.current).map((hint) =>
    hint.label === "Apply pending" ? { ...hint, keys: [keys.applyStaged] } : hint);
  return (
    <footer aria-label="Key hints" className="flex h-7 shrink-0 items-center gap-x-3.5 whitespace-nowrap border-t border-border bg-card px-3 text-xs text-muted-foreground">
      {/* One row high: hints that do not fit wrap out of sight instead of being cut. */}
      <div data-app-key-hints className="flex h-5 min-w-0 flex-1 flex-wrap items-center gap-x-3.5 overflow-hidden leading-5">
        <KeyHintItems hints={[...hints, { keys: [keys.commandPalette], label: "Search / Commands" }]} />
      </div>
      <button type="button" className={BUTTON} onClick={toggleKeyHints}>
        <Kbd>{keys.toggleKeyHints}</Kbd> Hide
      </button>
      <button type="button" className={BUTTON} onClick={() => requestHelp(screen?.helpSection)}>
        <Kbd>F1</Kbd> All keys
      </button>
    </footer>
  );
}
