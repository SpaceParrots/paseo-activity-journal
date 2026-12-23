Activity journal keeps a local record of what happens on a Paseo host, so time spent with agents can be reconstructed later, for example by a time tracker or an invoice, and shows it as an activity calendar with statistics. It writes one line for each agent creation, close and archive, each turn start and end with its outcome, each human prompt, each permission request and resolution, each workspace creation and archive, and each focus period. Every line carries the time from the daemon's clock, the host name, and the agent's id, parent agent, workspace, working directory, provider and title where they apply.

## How it works

When a turn ends, the plugin reads that turn from the agent's timeline and records the human prompt that opened it: its length in characters and, unless switched off, its first 160 characters, together with the time the turn started. Turns started by another agent or by a background agent never produce a prompt line. A top-level agent that receives its prompt from another agent or a schedule cannot be told apart from one prompted by a person, so its prompt line is recorded as a human prompt; the line keeps the message ids when the provider reports them, so a later reader can cross-check.

Work done without an agent can be marked with the `/focus` slash command in a workspace: `/focus review PR 12` starts a focus period of kind spec, review, test or research with an optional note, and `/focus stop` ends it. Each workspace has at most one open focus: a new start first ends the open one, and a stop with nothing open is refused. The open focus is held in memory, so after a plugin reload or daemon restart the next start begins fresh and a stop is refused.

The Activity screen, opened from the sidebar or the Command Center, shows the last 30 days, 90 days or year: an activity calendar with one dot per day whose hue runs from blue for a quiet day to red for the busiest, coloured by your activity, prompts, agent turns, agent time or focus time; totals for prompts, agent turns and time, focus time, active days and streaks; and charts of the last 30 days, the hours and weekdays you work, the busiest projects, agents by provider and focus time by kind. The daemon computes these from the journal; the app receives only counts and durations.

## Setup

Nothing is required: it starts recording everything and keeps the journal forever. It runs on the daemon on Linux, macOS and Windows; the screens work in the desktop, web and mobile apps. It needs Paseo 0.15.2 or later. On hosts older than 0.16.0, Paseo does not report background helper agents, so their prompts are journaled like top-level prompts.

## Settings, data and limits

Settings are under Settings → Plugins → Activity journal and apply to the whole host:

- Detail: detailed records everything; compact leaves out agent and workspace lifecycles; minimal keeps only prompts without their text, permissions and focus periods; custom switches agents, agent turns, prompts, permissions, workspaces, focus periods and prompt text one by one.
- Folder: by default `activity-journal` in the Paseo home (`~/.paseo`, or `PASEO_HOME` when set), otherwise any absolute folder. Files already written stay where they are when it changes.
- Keep journal files for: forever by default, or 30 days to 2 years. Then the plugin deletes month files whose whole month is older than that, when it starts, when the setting changes, every 6 hours, and on "Clean up now". It deletes only files named like `2026-11.jsonl` in the journal folder.

There is one JSON Lines file per UTC month. Lines are only appended, never rewritten. The journal holds prompt beginnings (unless switched off), focus notes, agent and workspace titles, and working directories. Nothing is sent anywhere: the plugin makes no network calls, and the journal stays on the host until another program reads it. The statistics read at most 400 days, and the activity screen reads the journal again each time it opens. The line format is specified in `docs/journal-format.md` of the repository, with a JSON Schema in `schema/`, for programs that read the journal.
