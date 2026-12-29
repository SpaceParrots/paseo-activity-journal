Activity journal writes down what you and your agents do on a Paseo host, in plain text files on that host, and shows it as an activity calendar with statistics. Use it to see when and on what you worked, or as the source for a time tracker or an invoice.

- Activity calendar: one dot per day for the last 30 days, 90 days or year, from blue for a quiet day to red for the busiest.
- Statistics: prompts, agent turns, agent time, focus time and streaks, with charts by hour, weekday, project, agent and kind of focus.
- `/focus`: marks work done without an agent. `/focus review PR 12` starts a period of kind spec, review, test or research, and `/focus stop` ends it.
- Settings for how much is recorded, where the files go and how long they are kept.

## Why files on each host

The daemon records the work where it happens, even when no app is open, without an account or a server. The files belong to you: search, back up or delete them with ordinary tools, and read them without the plugin. Lines are only appended, so the record remains after an agent or workspace is archived. Every line names its host, so the journals of several machines can be combined. The Activity screen itself shows one host at a time.

## What is recorded

There is one JSON Lines file per UTC month. By default it gets a line for each agent creation, close and archive, each turn start and end with its outcome, each prompt a person typed (its length and first 160 characters), each permission request and answer, each workspace creation and archive, and each focus period. Lines carry the time, the host name and, where they apply, the agent, workspace, working directory, provider and title. The format is documented in the repository, with a JSON Schema.

Turns started by another agent or by a background agent do not count as your prompts. A top-level agent that gets its prompt from another agent or a schedule cannot be told apart from one prompted by a person, so that prompt is recorded as yours.

## Setup

Nothing is required: recording starts with the plugin. It runs on Linux, macOS and Windows and needs Paseo 0.15.2 or later; the screens work in the desktop, web and mobile apps. On hosts older than 0.16.0, Paseo does not report background helper agents, so their prompts are recorded like yours.

## Settings

Under Settings → Plugins → Activity journal, for the whole host:

- Detail: detailed records everything; compact leaves out agent and workspace lifecycles; minimal keeps only prompts without their text, permissions and focus periods; custom switches each signal and the prompt text on or off.
- Folder: `activity-journal` in the Paseo home (`~/.paseo`, or `PASEO_HOME` when set), or any absolute folder. Files already written stay where they are.
- Keep journal files for: forever by default, or 30 days to 2 years. Older month files are then deleted at start, when the setting changes, every 6 hours and on "Clean up now". Only files named like `2026-11.jsonl` in the journal folder are ever deleted.

## Data and limits

The plugin makes no network calls and sends nothing to agent providers. The app receives only counts and durations, which the daemon computes. The journal is not encrypted: it holds prompt beginnings (unless switched off), focus notes, titles and working directories, and any program or agent that may read files on the host can read it. An agent that reads it passes what it reads to its provider.

An open focus period is held in memory, so a plugin reload or daemon restart forgets it. A single turn or focus period counts for at most 12 hours. The statistics read at most 400 days.
