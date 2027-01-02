import type { CommandPaletteAction } from "@/components/CommandPalette";
import { parseCombo, resolveKeybindings } from "@/lib/keybindings";
import { isEditableTarget } from "@/lib/utils";
import { type CommandTarget, DIALOG_SCREEN, DIFF_SCREEN, type Screen, SCREENS } from "./screenKeys";
import type { View } from "./types";

const find = (selector: string) => document.querySelector<HTMLElement>(selector);

/** The screen the keyboard is on; none behind a dialog without commands of its own. */
function currentScreen(activeView: View): Screen | undefined {
  const dialogs = document.querySelectorAll<HTMLElement>("[aria-modal='true']");
  const top = dialogs[dialogs.length - 1];
  if (!top) return SCREENS[activeView];
  if (top.matches("[data-diff-review]")) return DIFF_SCREEN;
  return top.querySelector("[data-primary-preview='true']") ? DIALOG_SCREEN : undefined;
}

/** The element a command's key goes to, or null when there is nothing for it to act on. */
function targetOf(on: CommandTarget, focused: Element | null): HTMLElement | null {
  const usable = focused instanceof HTMLElement && !isEditableTarget(focused) ? focused : null;
  switch (on) {
    case "row":
      // The cursor row first: checked rows are `aria-selected` too.
      return find("[data-primary-grid='true'] [aria-selected='true'][tabindex='0']")
        ?? find("[data-primary-grid='true'] [aria-selected='true']");
    case "board":
      return usable?.closest<HTMLElement>("[data-board-header]")
        ?? find("[data-board-header][tabindex='0']") ?? find("[data-board-header]");
    case "run":
      return find("[data-primary-preview='true'][data-run-loaded]");
    case "stage":
      return usable?.closest<HTMLElement>("[data-retryable-stage]") ?? find("[data-retryable-stage]");
    case "diff": {
      const diff = find("[data-diff-review]");
      return diff && usable && diff.contains(usable) ? usable : diff;
    }
    case "dialog": {
      const previews = document.querySelectorAll<HTMLElement>("[aria-modal='true'] [data-primary-preview='true']");
      return previews[previews.length - 1] ?? null;
    }
    case "searchClear":
      return find("button[aria-label='Clear search query']");
    case "window":
      return document.body;
  }
}

/** Runs a command by typing its key, so the palette and the keyboard do exactly the same. */
function typeKey(target: HTMLElement, keys: string) {
  if (!keys) {
    target.click();
    return;
  }
  const combo = parseCombo(keys);
  if (!combo) return;
  const key = combo.key.length === 1 && !combo.shift ? combo.key.toLowerCase() : combo.key;
  target.focus({ preventScroll: true });
  target.dispatchEvent(new KeyboardEvent("keydown", {
    key, bubbles: true, cancelable: true,
    ctrlKey: combo.ctrl, altKey: combo.alt, shiftKey: combo.shift, metaKey: combo.meta,
  }));
}

/** What can be done where the focus was when the palette opened. */
export function screenCommands(activeView: View, focused: Element | null, readOnly: boolean): {
  title?: string;
  actions: CommandPaletteAction[];
} {
  const screen = currentScreen(activeView);
  if (!screen) return { actions: [] };
  const actions = screen.commands.flatMap<CommandPaletteAction>((command) => {
    const on = command.on ?? "row";
    if ((command.edits && readOnly) || !targetOf(on, focused)) return [];
    if (command.needs && !find(command.needs)) return [];
    const keys = command.binding ? resolveKeybindings()[command.binding] : command.keys;
    return [{
      group: screen.title,
      id: `screen.${screen.title}.${command.label}`,
      label: command.label,
      shortcut: keys || undefined,
      run: () => {
        // Looked up again: a sync may have replaced the row while the palette was open.
        const target = targetOf(on, focused);
        if (target) typeKey(target, keys);
      },
    }];
  });
  return { title: screen.title, actions };
}
