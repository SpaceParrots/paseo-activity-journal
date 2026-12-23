# Journal format, version 1

This is the contract between the plugin, which writes the journal, and every program that reads it: time trackers, invoice tools, scripts. The machine-readable form is [`schema/journal-line.v1.schema.json`](../schema/journal-line.v1.schema.json) (JSON Schema 2020-12). It is generated from the Zod schema that validates each line before it is written (`shared/journal.ts`), and a test fails when the two differ.

## Files

| | |
| --- | --- |
| Folder | The **Folder** setting; by default `activity-journal` in the Paseo home: `$PASEO_HOME/activity-journal`, or `~/.paseo/activity-journal` when `PASEO_HOME` is not set. |
| File name | `YYYY-MM.jsonl`, one file per **UTC** month, named after the month of the line's `t`. Example: `2026-11.jsonl`. |
| Encoding | UTF-8, [JSON Lines](https://jsonlines.org/): one JSON object per line, each line ending in `\n` (also on Windows). |
| Order | Lines are appended in the order the daemon saw the events, so `t` ascends within a file, apart from clock changes on the machine. |
| Other files | The folder may contain other files. Readers and the plugin itself consider only names matching `^\d{4}-\d{2}\.jsonl$`. |

### Writer guarantees

- Lines are only **appended**. An existing line is never changed or removed.
- Each line is validated against the schema before it is written. A line that fails is not written.
- If the last line of a file was torn (a crash cut it off before its `\n`), the next write first adds a `\n`. The torn line stays unreadable but cannot swallow the next one.
- **Whole files are deleted** only when the user set a retention age (**Keep journal files for**): a month file is removed once its whole month is older than that many days. Readers that keep a position per file must expect a file to disappear, never to shrink.
- **Which kinds are written depends on the settings** (detail level and switches, see the README). A missing kind does not mean nothing happened. Every detail level writes `prompt`, `permission.*` and `focus.*`; only the individual switches can turn them off.

### Reader guidance

- Skip empty lines, lines that are not JSON, and lines whose `v` you do not know. Do not stop at the first bad line.
- Ignore fields you do not know: new optional fields may appear within version 1.
- Select by time with `t` (UTC), except for prompts: use `promptAt`, the time the person sent the prompt (see below).
- To recognise a line you have already read, use `host`, `t`, `kind`, `agentId`, `turnId` and `workspaceId` together.

## Versioning

`v` is the format version. Within version 1, only **optional fields** and **new kinds** may be added. Renaming or removing a field, changing its type or meaning, or changing the file layout gets a new `v` and is announced in the changelog. One file can hold lines of several versions.

## Common fields

Every line has these four:

| Field | Type | Meaning |
| --- | --- | --- |
| `v` | `1` | Format version. |
| `t` | string | ISO 8601 time in UTC with milliseconds, such as `2026-11-10T08:04:12.000Z`, from the daemon's clock when the event happened. |
| `host` | string | Host name of the daemon machine (`os.hostname()`), as the system reports it. |
| `kind` | string | What happened; one of the kinds below. |

## Agent fields

Lines about an agent (`agent.*`, `turn.*`, `prompt`, `permission.*`) carry what Paseo reports about it:

| Field | Type | Meaning |
| --- | --- | --- |
| `agentId` | string | Paseo agent id. |
| `parentAgentId` | string or `null` | The agent that started this one; `null` for an agent a person started. |
| `workspaceId` | string or `null` | Paseo workspace id. |
| `cwd` | string | Working directory of the agent, an absolute path on the daemon machine. |
| `provider` | string | Provider id, such as `claude` or `codex`. |
| `title` | string or `null` | Title of the agent. |
| `background` | boolean | `true` for helper agents Paseo runs in the background. Only Paseo 0.16 and later report it; absent on older hosts. |

## Kinds

| `kind` | Written when | Fields besides the common ones |
| --- | --- | --- |
| `agent.create` | An agent was created. | agent fields |
| `agent.close` | An agent was closed. | agent fields |
| `agent.archive` | An agent was archived. | agent fields |
| `turn.start` | An agent turn started. | agent fields, `turnId` |
| `turn.end` | An agent turn ended. | agent fields, `turnId`, `outcome` |
| `prompt` | A turn that a person started has ended (see below). | agent fields, `turnId`, `promptAt`, `chars`, `excerpt`?, `messageId`?, `clientMessageId`? |
| `permission.request` | An agent asked for permission. | agent fields, `permissionKind` |
| `permission.resolve` | That request was answered. | agent fields |
| `workspace.create` | A workspace was created. | `workspaceId`, `cwd`, `title` (the workspace name) |
| `workspace.archive` | A workspace was archived. | `workspaceId`, `cwd`, `title` |
| `focus.start` | `/focus <kind> [note]`. | `workspaceId`?, `agentId`?, `cwd`?, `focus` |
| `focus.stop` | `/focus stop`, or a new `/focus` in the same workspace ended the open one. | `workspaceId`?, `agentId`?, `cwd`? |

`?` marks fields that may be missing.

### Field details

| Field | Type | Meaning |
| --- | --- | --- |
| `turnId` | string or `null` | Paseo turn id. Together with `agentId` it pairs `turn.start`, `turn.end` and `prompt` of one turn. `null` when the host reports none. |
| `outcome` | `"completed"`, `"failed"` or `"canceled"` | How the turn ended. |
| `promptAt` | string | ISO time of the `turn.start` the prompt opened: when the person sent it. `t` of a prompt line is the end of the turn. |
| `chars` | integer ≥ 0 | Length of the prompt in UTF-16 code units. |
| `excerpt` | string | The first 160 UTF-16 code units of the prompt. Absent when **Prompt text** is off. |
| `messageId`, `clientMessageId` | string | Ids of the user message, when the provider reports them. |
| `permissionKind` | string | `tool`, `plan`, `question`, `mode` or `other`; new values may appear. |
| `focus` | object | `{ "kind": "spec" \| "review" \| "test" \| "research", "note"?: string }`. The note has at most 200 characters. |

### Prompts: who typed what

A `prompt` line is written only for turns that a person started, as far as Paseo can tell:

- Turns of agents with a `parentAgentId`, and of background agents, never get one.
- A top-level agent prompted by a script or schedule looks like one prompted by a person, so its prompt line is written too. `messageId` and `clientMessageId` let a reader cross-check against the transcript.
- A turn needs a `turnId` and an observed `turn.start` to get a prompt line. If the plugin was (re)loaded during the turn, there is none.

### Focus periods

A focus period runs from a `focus.start` to the next `focus.start` or `focus.stop` with the same `workspaceId`. The open period lives in the daemon's memory: after a plugin reload or daemon restart, a `focus.start` may never get its stop. Readers should cap a period at a sensible length; the plugin's own statistics cap it at 12 hours.

### Agent time

The duration of a turn is `t` of `turn.end` minus `t` of the `turn.start` with the same `agentId` and `turnId`. A `turn.end` without a start (the plugin was loaded mid-turn) has no known duration.

## Examples

One of each kind, from a made-up session:

```jsonl
{"v":1,"t":"2026-11-10T07:59:58.120Z","host":"laptop","kind":"workspace.create","workspaceId":"w1","cwd":"/home/user/projects/shop","title":"shop"}
{"v":1,"t":"2026-11-10T08:00:00.000Z","host":"laptop","kind":"agent.create","agentId":"a1","parentAgentId":null,"workspaceId":"w1","cwd":"/home/user/projects/shop","provider":"claude","title":"Fix the build","background":false}
{"v":1,"t":"2026-11-10T08:00:00.050Z","host":"laptop","kind":"turn.start","agentId":"a1","parentAgentId":null,"workspaceId":"w1","cwd":"/home/user/projects/shop","provider":"claude","title":"Fix the build","background":false,"turnId":"t1"}
{"v":1,"t":"2026-11-10T08:01:30.000Z","host":"laptop","kind":"permission.request","agentId":"a1","parentAgentId":null,"workspaceId":"w1","cwd":"/home/user/projects/shop","provider":"claude","title":"Fix the build","background":false,"permissionKind":"tool"}
{"v":1,"t":"2026-11-10T08:01:41.000Z","host":"laptop","kind":"permission.resolve","agentId":"a1","parentAgentId":null,"workspaceId":"w1","cwd":"/home/user/projects/shop","provider":"claude","title":"Fix the build","background":false}
{"v":1,"t":"2026-11-10T08:04:12.000Z","host":"laptop","kind":"turn.end","agentId":"a1","parentAgentId":null,"workspaceId":"w1","cwd":"/home/user/projects/shop","provider":"claude","title":"Fix the build","background":false,"turnId":"t1","outcome":"completed"}
{"v":1,"t":"2026-11-10T08:04:12.000Z","host":"laptop","kind":"prompt","agentId":"a1","parentAgentId":null,"workspaceId":"w1","cwd":"/home/user/projects/shop","provider":"claude","title":"Fix the build","background":false,"turnId":"t1","messageId":"m1","promptAt":"2026-11-10T08:00:00.050Z","chars":27,"excerpt":"The CI build fails, fix it."}
{"v":1,"t":"2026-11-10T09:00:00.000Z","host":"laptop","kind":"focus.start","workspaceId":"w1","cwd":"/home/user/projects/shop","focus":{"kind":"review","note":"PR 12"}}
{"v":1,"t":"2026-11-10T09:40:00.000Z","host":"laptop","kind":"focus.stop","workspaceId":"w1","cwd":"/home/user/projects/shop"}
{"v":1,"t":"2026-11-10T10:00:00.000Z","host":"laptop","kind":"agent.close","agentId":"a1","parentAgentId":null,"workspaceId":"w1","cwd":"/home/user/projects/shop","provider":"claude","title":"Fix the build","background":false}
{"v":1,"t":"2026-11-10T10:00:05.000Z","host":"laptop","kind":"agent.archive","agentId":"a1","parentAgentId":null,"workspaceId":"w1","cwd":"/home/user/projects/shop","provider":"claude","title":"Fix the build","background":false}
{"v":1,"t":"2026-11-10T10:00:06.000Z","host":"laptop","kind":"workspace.archive","workspaceId":"w1","cwd":"/home/user/projects/shop","title":"shop"}
```

With **Detail: Minimal**, the same session leaves only the two `permission.*` lines, the `prompt` line without `excerpt`, and the two `focus.*` lines.

These examples are checked against the schema by the tests (`test/schema.test.ts`).

## Reading it

With `jq`, the prompts of the current month with the time they were sent:

```sh
jq -c 'select(.v == 1 and .kind == "prompt") | {at: .promptAt, cwd, chars}' \
  ~/.paseo/activity-journal/$(date -u +%Y-%m).jsonl
```

Agent minutes per UTC day, from all month files:

```sh
cat ~/.paseo/activity-journal/*.jsonl | jq -rRs '
  split("\n") | map(fromjson? // empty)
  | map(select(.v == 1 and (.kind == "turn.start" or .kind == "turn.end")))
  | group_by("\(.agentId):\(.turnId)")
  | map({s: (map(select(.kind == "turn.start"))[0].t), e: (map(select(.kind == "turn.end"))[0].t)})
  | map(select(.s and .e) | {day: .s[0:10], min: (((.e[0:19] + "Z" | fromdate) - (.s[0:19] + "Z" | fromdate)) / 60)})
  | group_by(.day) | map("\(.[0].day) \(map(.min) | add | floor)") | .[]'
```

Any JSON Schema 2020-12 validator can check lines against `schema/journal-line.v1.schema.json`; validate each line on its own.
