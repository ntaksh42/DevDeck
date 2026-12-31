# Frontend

The UI uses React, TanStack Query, Tailwind, and hand-rolled shared components
under `src/components/`. Prefer the existing feature structure under
`src/features` for new work.

Imports go one way: `app` -> `features` -> `components` -> `lib`. Move what a
lower folder needs down, or pass it in from above. `pnpm lint` checks this,
except in tests.

Do not create sideways imports between features for reusable UI or helpers.
When a second feature needs a component, dialog shell, picker, filter, avatar,
keycap, rich-text frame, or hook, promote it to `src/components/` (UI and hooks
that touch UI helpers) or `src/lib/` (pure logic and framework-free hooks)
instead of duplicating it. Check `src/components/` before building a new modal,
dropdown, filter, or badge:

- Dialogs: `ModalDialog` (`role="dialog"`), `ConfirmDialog` (`role="alertdialog"`).
- Pickers and filters: `FilterableSelect`, `ColumnFilterDropdown`,
  `MentionPickerDropdown`, `FloatingOverlay`, `useCloseOnOutsidePointer`.
- Display primitives: `UserAvatar`, `HighlightedText`, `ShortcutHint` / `Kbd`,
  `RichHtmlFrame`, `LabelChip`, `PreviewToolbar`, `PreviewBand`.

## Data And Commands

Keep command calls behind `src/lib/azdoCommands.ts`; components should not call
Tauri IPC directly.

Server state should go through TanStack Query. When a backend mutation changes
data already shown on screen, update or invalidate the relevant query keys
rather than relying on incidental rerenders.

My Reviews and My Pull Requests work from locally synchronized active PR data.
Do not add UI
options that imply unsupported backend coverage, such as "all statuses" on a
cache-backed screen, unless the service and cache layer are updated at the same
time.

## Keyboard And Focus

When adding or changing shortcuts, make them discoverable in the UI, avoid
stealing focus during normal row navigation, and preserve the expected tab order
for grids, preview panes, filters, and comment editors.

Every interactive element must have a complete keyboard path. Concretely, for
any new popover, menu, or dialog:

- Open it focused on a sensible first control, and let the user move between all
  controls and activate them with the keyboard alone (arrow keys to move,
  Enter/Space to confirm, Escape to cancel).
- Contain navigation keys within the popup so the underlying grid does not also
  react (e.g. stop arrow/Enter propagation).
- On close — whether confirmed, cancelled, or dismissed — return focus to the
  element that owned it (typically the originating grid) so keyboard navigation
  resumes without being stranded on the preview pane or `<body>`.

Verify new keyboard flows end to end, not just that the click path works.

## Layout And Visuals

Long lists should be virtualized with the existing local windowing pattern used
by the grids instead of rendering all rows.

Take colors and text sizes from the tokens in `src/index.css` and
`tailwind.config.ts` instead of hard-coding them. Confirm destructive actions
with `ConfirmDialog`, not `window.confirm`. The detailed visual rules are in the
constraints section (制約・方針) of `docs/spec-overview.html`.

Scroll areas (`overflow-auto`, `overflow-y-auto`, `overflow-x-auto`) get an
opaque background from `--surface` in `src/index.css`; without one they stutter
on large screens at 100% display scaling. Inside a tinted panel such as
`bg-muted/30`, set `--surface` on the panel, as `BoardColumn` does. Add new views
to `tests/e2e/scroll-layers.spec.ts`.

## Scrolling

Code scrolls only when the reader asked for it: a key, a click, or a jump. Data
that arrives later must not move what they are reading.

- A pane that shows one item after another starts at the top with
  `useScrollToStart` from `src/lib/useScrollToStart.ts`, since React keeps the element
  and its scroll position.
- To keep a focused box in view while content loads, use `keepInView` from
  `src/lib/scrollPlace.ts`. It ends when the reader scrolls; do not call `scrollIntoView` from
  a `ResizeObserver` of your own.
- A list whose rows a sync can add or remove keeps the rows in view with
  `useHoldRows` from `src/lib/useHoldRows.ts`. The hook also shows them again when
  the reader comes back from another view, so its `list` must be unique in the app.
- A bar that stays on screen over a preview sets `--covered-above` or
  `--covered-below` (`src/index.css`), so that Tab does not move the focus under it.
- Select an option under the pointer on `mousemove`, not `mouseenter`: scrolling
  moves elements under a pointer that rests.
- In the pull request diff, make up for changed heights only through `holdPane`
  in `paneSlack.ts`.
- Add such behavior to `tests/e2e/preview-scroll.spec.ts`, or to the
  `pr-diff-scroll-*` specs for the diff.

## Rich Text

When rendering Azure DevOps rich text, sanitize and normalize the HTML before
displaying it, and never leak raw service HTML into the visible text.

## Lint

`pnpm lint` fails on new violations only. Older ones are recorded in
`eslint-suppressions.json`; after fixing one, run
`pnpm lint --prune-suppressions`. Do not add entries for new code. When a split
or rename moves recorded violations, move their entries with the code.
