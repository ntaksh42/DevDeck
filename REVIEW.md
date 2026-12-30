# Review instructions

`AGENTS.md` and the `AGENTS.md` of each changed folder hold the rules. This file only sets what a
review should spend attention on, how severe a finding is, and what to skip.

## What Important means here

Reserve Important for a defect this change introduces that a user would feel:

- Data the user wrote or selected is lost, or is sent to Azure DevOps or GitHub
  with a different meaning.
- A PAT or token reaches SQLite, a log, a config file, a test, or a fixture.
- Text written by other people (titles, comments, descriptions) reaches HTML, a
  URL, a command, or another app without being made safe for it.
- A feature cannot be reached or finished with the keyboard, or focus is lost
  after it closes or completes.
- The UI offers an action that the backend or the connected provider cannot do.
- An action fails without telling the user.
- Requests are sent per row or per keystroke, which risks API rate limits.

Everything else is a Nit at most, including style, naming, refactoring, missing
tests, and wording.

## Always check

- A changed IPC command has all four parts: Rust command and registration,
  service logic, Zod schema, and browser demo branch.
- A mutation updates or invalidates every query that shows the changed data.
- A database change adds a new migration step and leaves existing steps alone.
- A change to a view, command, setting, shortcut, or schema version also updates
  `docs/spec-overview.html`. Missing updates are a Nit.

- A new Playwright test needs a real browser. One that Vitest could cover, or
  that repeats a test per setting without a past failure, is a Nit.

## Do not report

- Anything CI enforces: formatting, clippy, type errors, failing tests, and the
  500-line limit.
- Problems that were there before the change, unless the change makes them worse.
- Risks with no concrete input or steps that trigger them.

## Keep it short

- Report at most three Nits per review.
- Report one cause once, and list the other places in the same finding.
