# Activity journal for Paseo

A [Paseo](https://paseo.sh) plugin that writes down what you and your agents do, in plain files on the host where it happens, and shows it as an activity calendar with statistics.

Built and maintained by [SpaceParrots](https://spaceparrots.de).
![Activity screen in Paseo: totals for prompts, agent turns, agent time, focus time, active days and streak, above a one-year activity calendar with one coloured dot per day](assets/screenshot-activity.png)

<sub>All screenshots show the plugin in Paseo with made-up sample data.</sub>

## Features

- **Activity calendar:** a year at a glance, one dot per day from blue (quiet) to red (busiest). Select a day for its numbers.
- **Statistics:** prompts, agent turns, agent time, focus time and streaks, plus charts by hour, weekday, project and agent.
- **You or your agents:** prompts typed by a person are recorded as such; turns started by another agent are not counted as yours.
- **`/focus`:** record work you do without an agent, such as a review or a spec, from the composer.
- **Your choice of detail:** record everything, only your own actions, or pick signal by signal. Prompt text can be switched off.
- **Open format:** one JSON object per line, [documented](docs/journal-format.md), with a [JSON Schema](schema/journal-line.v1.schema.json).

## Why a journal in the file system of each host?

- **It is recorded where the work happens.** The daemon on each host writes its own journal, even when no app is open. There is no account and no server in between.
- **You own the data.** The files are ordinary text. Search, back up, copy or delete them with the tools you already have. They stay readable without the plugin, and even without Paseo.
- **It outlasts the agents.** Lines are only appended, so the record is still there after an agent or workspace is archived. Files are kept forever unless you set a retention age.
- **Other tools can build on it.** A time tracker, an invoice script or an agent can read the files directly, with no API or export.
- **Several hosts add up.** Every line names its host, so you can put the files of your laptop and your server together and still tell them apart.

For example, your prompts per day and host, with [`jq`](https://jqlang.org):

```sh
cat ~/.paseo/activity-journal/*.jsonl | jq -r 'select(.kind == "prompt") | "\(.promptAt[:10]) \(.host)"' | sort | uniq -c
```

## Install

From the Paseo plugin registry (once listed):

```sh
paseo plugin add spaceparrots/paseo-activity-journal
```

Or from npm or straight from GitHub:

```sh
paseo plugin add npm:@spaceparrots/paseo-activity-journal
paseo plugin add git:SpaceParrots/paseo-activity-journal
paseo plugin add git:SpaceParrots/paseo-activity-journal --ref v1.0.0   # a fixed release
```

Plugins must be enabled on the daemon (Settings → Plugins → Enable plugins). Check that it runs with `paseo plugin ls`; it should report `running`. It needs Paseo 0.15.2 or later and runs on Linux, macOS and Windows.

## Use

The plugin starts journaling as soon as it runs, with everything recorded and nothing deleted. Open **Activity** in the sidebar (or "Open activity journal" in the Command Center) for the statistics, and **Settings → Plugins → Activity journal** to change what is recorded.

### Activity screen

![Lower half of the Activity screen: the last 30 days, time of day, day of week, projects, agents and focus time as bar charts, and the folder of the journal](assets/screenshot-charts.png)

The screen shows the journal of one host, the one it was opened on.

- **Activity calendar:** the last year (or 30 or 90 days), one dot per day, Monday first. The hue runs from blue for a quiet day through green and yellow to red for your busiest days (the 95th percentile, so one outlier day does not wash out the rest). Colour it by your activity (prompts, permission answers and focus starts), prompts, agent turns, agent time or focus time. Select a dot for that day's numbers.
- **Totals:** prompts, agent turns and agent time, focus time, active days, current and longest streak.
- **Charts:** the last 30 days, your signals by hour and by weekday, the busiest projects (named after the Paseo project, or the folder for archived workspaces), agents by provider, and focus time by kind.

Days are your device's days. Agent time is the time between the start and end of each turn, cut at 12 hours.

### Focus periods

To record work you do without an agent, type in the composer of a workspace:

![The /focus command in the composer of a Paseo workspace, with its arguments spec, review, test, research and stop](assets/screenshot-focus.png)

```text
/focus review PR 12      start a focus period: spec, review, test or research, with an optional note
/focus stop              end it
```

Each workspace has at most one open focus. Starting a new one ends the open one first. Open focus periods are kept in memory, so a plugin reload or daemon restart forgets them.

## Where the journal is

```text
<Paseo home>/activity-journal/YYYY-MM.jsonl
```

The Paseo home is `PASEO_HOME` when set, otherwise `~/.paseo`. Months are UTC months. The plugin appends lines and never rewrites them; with a retention age set, it deletes whole month files (see below).

## Settings

Settings → Plugins → Activity journal. They belong to the host and apply to every app connected to it.

![Settings of the plugin: detail level, one switch per kind of signal, prompt text, folder and retention](assets/screenshot-settings.png)

| Setting | Default | What it does |
| ------- | ------- | ------------ |
| Detail | Detailed | **Detailed** records everything. **Compact** records your prompts, permission requests and answers, focus periods and agent turns, but no agent or workspace lifecycle. **Minimal** records only your prompts (length, no text), permissions and focus periods. **Custom** uses the switches below. |
| Agents, Agent turns, Prompts, Permissions, Workspaces, Focus periods | on | One switch per group of kinds. Changing a switch sets Detail to Custom. With Focus periods off, `/focus` is refused. |
| Prompt text | on | Keep the first 160 characters of each prompt. Off keeps only its length. |
| Folder | empty | Where the month files go. Empty means `<Paseo home>/activity-journal`. Use an absolute path or one starting with `~`. Files already written stay in the old folder. |
| Keep journal files for | forever | 30, 90, 180, 365 or 730 days. A month file is deleted once its whole month is older than that, so up to one more month is kept. The check runs when the plugin starts, when the setting changes and every 6 hours; **Clean up now** runs it at once. Only files named `YYYY-MM.jsonl` are ever deleted. |

Programs that read the journal, such as time trackers, usually look in the default folder and need at least prompts, permission answers and focus periods. Every level keeps those.

## Format

Each line is one JSON object with `v` (format version, `1`), `t` (UTC time), `host` and `kind`, plus fields that depend on the kind:

| `kind` | When |
| --- | --- |
| `agent.create`, `agent.close`, `agent.archive` | An agent was created, closed or archived |
| `turn.start`, `turn.end` | An agent turn started or ended (with its `outcome`) |
| `prompt` | A turn that a person started has ended: `promptAt`, `chars`, `excerpt` |
| `permission.request`, `permission.resolve` | An agent asked for permission, and it was answered |
| `workspace.create`, `workspace.archive` | A workspace was created or archived |
| `focus.start`, `focus.stop` | `/focus` periods |

```jsonl
{"v":1,"t":"2026-11-10T08:04:12.000Z","host":"laptop","kind":"prompt","agentId":"a1","parentAgentId":null,"workspaceId":"w1","cwd":"/home/user/projects/shop","provider":"claude","title":"Fix the build","background":false,"turnId":"t1","promptAt":"2026-11-10T08:00:00.050Z","chars":27,"excerpt":"The CI build fails, fix it."}
```

The full specification, with every field, the writer guarantees, versioning rules, reader guidance and `jq` examples, is in [docs/journal-format.md](docs/journal-format.md). [schema/journal-line.v1.schema.json](schema/journal-line.v1.schema.json) is the JSON Schema of one line.

From the plugin's own client, the RPC `activity.journal.read` with `{ since, until }` (ISO times, at most 400 days apart) returns the lines in that range, and `activity.journal.stats` with `{ days, utcOffsetMinutes }` the statistics the Activity screen shows.

## Privacy

The journal contains the first 160 characters of each prompt you type (unless Prompt text is off), focus notes, agent and workspace titles, and working directories. The plugin sends nothing anywhere. The files are not encrypted: every program and agent that may read your files can read them too, and an agent that does passes what it reads to its provider. The Activity screen shows only counts and durations, computed on the daemon. Whatever reads the journal later decides what leaves the machine.

## Development

Needs Node.js 22.18 or later (the tests run TypeScript directly).

```sh
npm ci
npm run typecheck
npm test
paseo plugin add "$PWD"          # install the working copy
paseo plugin reload paseo-activity-journal
paseo plugin logs paseo-activity-journal
```

The code is split as Paseo requires:

- `index.server.ts` and `server/` run in the daemon: hooks that write the journal (`hooks.ts`), the files, settings and retention (`journal.ts`), `/focus` (`focus.ts`) and the statistics (`stats.ts`).
- `index.client.tsx` and `client/` run in the app: the `/focus` command, the Activity screen (`dashboard.tsx`, `charts.tsx`, `heat.ts`) and the settings screen (`settings.tsx`). Client code uses React Native primitives only, so it works on desktop, web and mobile.
- `shared/` holds the journal format, the settings and the RPC contracts.

`npm run gen:schema` rewrites `schema/journal-line.v1.schema.json` after a change to the line schema (a test fails until you do). `scripts/sample-journal.ts` writes a year of made-up journal files for the screenshots in `assets/`; [PUBLISHING.md](PUBLISHING.md) describes how to take them.

Versions and the changelog come from Release Please, so commit messages must be [Conventional Commits](https://www.conventionalcommits.org) (`fix:`, `feat:`, `feat!:`). Merging its release pull request tags the version, publishes the GitHub release and the npm package. [PUBLISHING.md](PUBLISHING.md) has the details and the registry listing.

## License

[MIT](LICENSE)
