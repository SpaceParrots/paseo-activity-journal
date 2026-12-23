import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  appendLine,
  configOf,
  defaultJournalDir,
  defaultPaseoHome,
  Journal,
  journalPath,
  monthFiles,
  pruneMonths,
  readRange,
  resolveDirectory,
} from "../server/journal.ts";
import { DEFAULT_SETTINGS, settingsSchema } from "../shared/settings.ts";
import { promptLine, registerHooks } from "../server/hooks.ts";
import type { JournalLine } from "../shared/journal.ts";

function tempHome(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "paseo-activity-journal-"));
}

function line(t: string, kind: JournalLine["kind"] = "turn.start"): JournalLine {
  return { v: 1, t, host: "test-host", kind, agentId: "a1" };
}

test("journalPath uses the UTC month of t", () => {
  const p = journalPath(new Date("2026-11-30T23:30:00Z"), "/h").replaceAll("\\", "/");
  assert.equal(p, "/h/2026-11.jsonl");
});

test("defaultPaseoHome follows PASEO_HOME and falls back to ~/.paseo", () => {
  assert.equal(defaultPaseoHome({ PASEO_HOME: "/srv/paseo" }), path.resolve("/srv/paseo"));
  assert.equal(defaultPaseoHome({ PASEO_HOME: "  " }), path.join(os.homedir(), ".paseo"));
  assert.equal(defaultPaseoHome({}), path.join(os.homedir(), ".paseo"));
});

test("appendLine twice then readRange returns both lines in order and skips garbage", () => {
  const home = tempHome();
  const first = line("2026-11-10T08:00:00.000Z", "turn.start");
  const second = line("2026-11-10T08:05:00.000Z", "turn.end");
  appendLine(first, home);
  fs.appendFileSync(journalPath(new Date(first.t), home), "not json at all\n{\"v\":1}\n");
  appendLine(second, home);

  const lines = readRange(new Date("2026-11-01T00:00:00Z"), new Date("2026-12-01T00:00:00Z"), home);
  assert.deepEqual(lines, [first, second]);
});

test("readRange reads every month file the range touches", () => {
  const home = tempHome();
  const before = line("2026-11-29T10:00:00.000Z");
  const november = line("2026-11-30T10:00:00.000Z");
  const december = line("2026-12-01T09:00:00.000Z");
  const after = line("2026-12-01T13:00:00.000Z");
  for (const l of [before, november, december, after]) appendLine(l, home);

  const lines = readRange(new Date("2026-11-30T00:00:00Z"), new Date("2026-12-01T12:00:00Z"), home);
  assert.deepEqual(lines, [november, december]);
});

test("readRange on a home without a journal returns nothing", () => {
  assert.deepEqual(readRange(new Date("2026-11-01T00:00:00Z"), new Date("2026-12-01T00:00:00Z"), tempHome()), []);
});

const topLevel = {
  id: "a1",
  workspaceId: "w1",
  parentAgentId: null,
  provider: "claude",
  cwd: "/home/user/projects/shop",
  title: "Fix the build",
  background: false,
};

test("promptLine returns null for child and background agents", () => {
  assert.equal(promptLine({ ...topLevel, parentAgentId: "p1" }, "2026-11-10T08:00:00.000Z", "hi"), null);
  assert.equal(promptLine({ ...topLevel, background: true }, "2026-11-10T08:00:00.000Z", "hi"), null);
});

test("promptLine records length, first 160 characters and the turn start", () => {
  const text = "x".repeat(200);
  assert.deepEqual(promptLine(topLevel, "2026-11-10T08:00:00.000Z", text), {
    kind: "prompt",
    chars: 200,
    excerpt: "x".repeat(160),
    promptAt: "2026-11-10T08:00:00.000Z",
  });
  const { background: _omitted, ...oldHostAgent } = topLevel;
  assert.equal(promptLine(oldHostAgent, "2026-11-10T08:00:00.000Z", "hi")?.chars, 2);
});

type Handler = (payload: unknown, context: unknown) => Promise<unknown>;

type HarnessOptions = {
  clock?: string[];
  append?: (l: JournalLine, lines: JournalLine[]) => void;
  records?: (kind: JournalLine["kind"]) => boolean;
  ready?: Promise<unknown>;
};

const DEFAULT_CLOCK = ["2026-11-10T08:00:00.000Z", "2026-11-10T08:07:00.000Z", "2026-11-10T08:09:00.000Z"];

function harness(entries: () => Promise<unknown[]>, options: HarnessOptions = {}) {
  const handlers = new Map<string, Handler>();
  const removed: string[] = [];
  const refetchCalls: unknown[] = [];
  const server = {
    addHook(name: string, handler: Handler) {
      handlers.set(name, handler);
      return () => removed.push(name);
    },
  };
  const lines: JournalLine[] = [];
  const clock = options.clock ?? DEFAULT_CLOCK;
  let tick = 0;
  const append = options.append ?? ((l: JournalLine, all: JournalLine[]) => void all.push(l));
  const cleanup = registerHooks(server as unknown as PluginServerContext, {
    append: (l) => append(l, lines),
    now: () => new Date(clock[Math.min(tick++, clock.length - 1)]),
    host: "test-host",
    records: options.records,
    ready: options.ready,
  });
  const context = {
    paseo: {
      agents: {
        ref: (id: string) => ({
          timeline: {
            refetch: async (options: unknown) => {
              refetchCalls.push({ id, options });
              return { entries: await entries() };
            },
          },
        }),
      },
    },
    signal: new AbortController().signal,
  };
  const fire = (name: string, payload: unknown) => {
    const handler = handlers.get(name);
    assert.ok(handler, `no handler for ${name}`);
    return handler(payload, context);
  };
  return { handlers, removed, refetchCalls, lines, cleanup, fire };
}

const turnEntries = async () => [
  { turnId: "t0", item: { type: "user_message", text: "older prompt" } },
  { turnId: "t1", item: { type: "user_message", text: "Please fix the build", messageId: "m1", clientMessageId: "c1" } },
  { turnId: "t1", item: { type: "assistant_message", text: "Done." } },
];

test("registerHooks journals a top-level turn with its human prompt", async () => {
  const h = harness(turnEntries);
  await h.fire("agent.turn.before", { agent: topLevel, turnId: "t1" });
  await h.fire("agent.turn.after", { agent: topLevel, turnId: "t1", outcome: { kind: "completed" }, timeline: [] });

  assert.deepEqual(
    h.lines.map((l) => l.kind),
    ["turn.start", "turn.end", "prompt"],
  );
  const [start, end, prompt] = h.lines;
  assert.equal(start.t, "2026-11-10T08:00:00.000Z");
  assert.equal(start.host, "test-host");
  assert.equal(start.agentId, "a1");
  assert.equal(start.cwd, topLevel.cwd);
  assert.equal(end.outcome, "completed");
  assert.equal(prompt.promptAt, start.t);
  assert.equal(prompt.chars, "Please fix the build".length);
  assert.equal(prompt.excerpt, "Please fix the build");
  assert.equal(prompt.turnId, "t1");
  assert.equal(prompt.messageId, "m1");
  assert.equal(prompt.clientMessageId, "c1");
  assert.deepEqual(h.refetchCalls, [
    { id: "a1", options: { direction: "tail", limit: 3, wholeTurns: true } },
  ]);
});

test("registerHooks never journals a prompt for a child agent", async () => {
  const h = harness(turnEntries);
  const child = { ...topLevel, id: "c1", parentAgentId: "a1" };
  await h.fire("agent.turn.before", { agent: child, turnId: "t1" });
  await h.fire("agent.turn.after", { agent: child, turnId: "t1", outcome: { kind: "completed" }, timeline: [] });

  assert.deepEqual(
    h.lines.map((l) => l.kind),
    ["turn.start", "turn.end"],
  );
  assert.equal(h.lines[1].parentAgentId, "a1");
  assert.deepEqual(h.refetchCalls, []);
});

test("registerHooks writes no prompt when the turn id is null", async () => {
  const h = harness(turnEntries);
  await h.fire("agent.turn.before", { agent: topLevel, turnId: null });
  await h.fire("agent.turn.after", { agent: topLevel, turnId: null, outcome: { kind: "canceled", reason: "user" }, timeline: [] });
  assert.deepEqual(
    h.lines.map((l) => l.kind),
    ["turn.start", "turn.end"],
  );
});

test("a failing timeline read is logged, not thrown, and turn.end is kept", async () => {
  const h = harness(async () => {
    throw new Error("daemon gone");
  });
  const originalError = console.error;
  const logged: unknown[] = [];
  console.error = (...args: unknown[]) => logged.push(args);
  try {
    await h.fire("agent.turn.before", { agent: topLevel, turnId: "t1" });
    await h.fire("agent.turn.after", { agent: topLevel, turnId: "t1", outcome: { kind: "failed", error: { message: "x" } }, timeline: [] });
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(
    h.lines.map((l) => l.kind),
    ["turn.start", "turn.end"],
  );
  assert.equal(h.lines[1].outcome, "failed");
  assert.equal(logged.length, 1);
});

test("registerHooks journals lifecycle and permission hooks and cleanup removes every hook", async () => {
  const h = harness(turnEntries);
  const workspace = { id: "w1", projectId: "p1", cwd: "/home/user/projects/shop", name: "shop", archivedAt: null };
  await h.fire("workspace.create.after", { workspace });
  await h.fire("agent.create.after", { agent: topLevel });
  await h.fire("agent.permission.before", { agent: topLevel, request: { id: "r1", kind: "tool", name: "Bash" } });
  await h.fire("agent.permission.after", { agent: topLevel, requestId: "r1", resolution: { behavior: "allow" } });
  await h.fire("agent.close.after", { agent: topLevel });
  await h.fire("agent.archive.after", { agent: topLevel, archivedAt: "2026-11-10T09:00:00.000Z" });
  await h.fire("workspace.archive.after", { workspace: { ...workspace, archivedAt: "2026-11-10T09:00:00.000Z" } });

  assert.deepEqual(
    h.lines.map((l) => l.kind),
    [
      "workspace.create",
      "agent.create",
      "permission.request",
      "permission.resolve",
      "agent.close",
      "agent.archive",
      "workspace.archive",
    ],
  );
  assert.equal(h.lines[0].workspaceId, "w1");
  assert.equal(h.lines[0].cwd, workspace.cwd);
  assert.equal(h.lines[2].permissionKind, "tool");

  h.cleanup();
  assert.equal(h.removed.length, h.handlers.size);
  assert.equal(h.handlers.size, 9);
});

test("appendLine starts a new line after a torn last line", () => {
  const home = tempHome();
  const first = line("2026-11-10T08:00:00.000Z");
  const file = journalPath(new Date(first.t), home);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{"v":1,"t":"2026-11-10T07:59:00.000Z","ho');
  appendLine(first, home);
  appendLine(line("2026-11-10T08:01:00.000Z"), home);

  const lines = readRange(new Date("2026-11-01T00:00:00Z"), new Date("2026-12-01T00:00:00Z"), home);
  assert.deepEqual(
    lines.map((l) => l.t),
    ["2026-11-10T08:00:00.000Z", "2026-11-10T08:01:00.000Z"],
  );
});

const twoTurnEntries = async () => [
  { turnId: "t1", item: { type: "user_message", text: "first prompt" } },
  { turnId: "t1", item: { type: "assistant_message", text: "ok" } },
  { turnId: "t2", item: { type: "user_message", text: "second, longer prompt" } },
];

const promptsOf = (lines: JournalLine[]) =>
  lines.filter((l) => l.kind === "prompt").map((l) => ({ agentId: l.agentId, turnId: l.turnId, promptAt: l.promptAt, excerpt: l.excerpt }));

test("overlapping turns of one agent each keep their own start time", async () => {
  const h = harness(twoTurnEntries, {
    clock: ["2026-11-10T08:00:00.000Z", "2026-11-10T08:01:00.000Z", "2026-11-10T08:02:00.000Z", "2026-11-10T08:03:00.000Z"],
  });
  await h.fire("agent.turn.before", { agent: topLevel, turnId: "t1" });
  await h.fire("agent.turn.before", { agent: topLevel, turnId: "t2" });
  await h.fire("agent.turn.after", { agent: topLevel, turnId: "t1", outcome: { kind: "completed" }, timeline: [] });
  await h.fire("agent.turn.after", { agent: topLevel, turnId: "t2", outcome: { kind: "completed" }, timeline: [] });

  assert.deepEqual(promptsOf(h.lines), [
    { agentId: "a1", turnId: "t1", promptAt: "2026-11-10T08:00:00.000Z", excerpt: "first prompt" },
    { agentId: "a1", turnId: "t2", promptAt: "2026-11-10T08:01:00.000Z", excerpt: "second, longer prompt" },
  ]);
});

test("interleaved turns of two agents are paired by agent and turn", async () => {
  const h = harness(twoTurnEntries, {
    clock: ["2026-11-10T08:00:00.000Z", "2026-11-10T08:01:00.000Z", "2026-11-10T08:02:00.000Z", "2026-11-10T08:03:00.000Z"],
  });
  const other = { ...topLevel, id: "a2" };
  await h.fire("agent.turn.before", { agent: topLevel, turnId: "t1" });
  await h.fire("agent.turn.before", { agent: other, turnId: "t1" });
  await h.fire("agent.turn.after", { agent: other, turnId: "t1", outcome: { kind: "completed" }, timeline: [] });
  await h.fire("agent.turn.after", { agent: topLevel, turnId: "t1", outcome: { kind: "completed" }, timeline: [] });

  assert.deepEqual(promptsOf(h.lines), [
    { agentId: "a2", turnId: "t1", promptAt: "2026-11-10T08:01:00.000Z", excerpt: "first prompt" },
    { agentId: "a1", turnId: "t1", promptAt: "2026-11-10T08:00:00.000Z", excerpt: "first prompt" },
  ]);
});

test("registerHooks never journals a prompt for a background agent", async () => {
  const h = harness(turnEntries);
  const background = { ...topLevel, background: true };
  await h.fire("agent.turn.before", { agent: background, turnId: "t1" });
  await h.fire("agent.turn.after", { agent: background, turnId: "t1", outcome: { kind: "completed" }, timeline: [] });

  assert.deepEqual(
    h.lines.map((l) => l.kind),
    ["turn.start", "turn.end"],
  );
  assert.equal(h.lines[1].background, true);
  assert.deepEqual(h.refetchCalls, []);
});

test("a missing turn in the timeline is logged at debug level once", async () => {
  const h = harness(turnEntries);
  const originalDebug = console.debug;
  const logged: unknown[] = [];
  console.debug = (...args: unknown[]) => logged.push(args);
  try {
    await h.fire("agent.turn.before", { agent: topLevel, turnId: "t9" });
    await h.fire("agent.turn.after", { agent: topLevel, turnId: "t9", outcome: { kind: "completed" }, timeline: [] });
  } finally {
    console.debug = originalDebug;
  }
  assert.deepEqual(
    h.lines.map((l) => l.kind),
    ["turn.start", "turn.end"],
  );
  assert.equal(logged.length, 1);
});

test("a failing append is caught, logged once per message, and later hooks still journal", async () => {
  let failing = true;
  const h = harness(turnEntries, {
    append: (l, all) => {
      if (failing) throw new Error("disk full");
      all.push(l);
    },
  });
  const originalError = console.error;
  const logged: unknown[] = [];
  console.error = (...args: unknown[]) => logged.push(args);
  try {
    await h.fire("agent.create.after", { agent: topLevel });
    await h.fire("agent.close.after", { agent: topLevel });
    failing = false;
    await h.fire("agent.create.after", { agent: topLevel });
  } finally {
    console.error = originalError;
  }
  assert.deepEqual(
    h.lines.map((l) => l.kind),
    ["agent.create"],
  );
  assert.equal(logged.length, 1);
});

test("closing or archiving an agent forgets its open turns", async () => {
  for (const hookName of ["agent.close.after", "agent.archive.after"]) {
    const h = harness(turnEntries);
    await h.fire("agent.turn.before", { agent: topLevel, turnId: "t1" });
    await h.fire(hookName, { agent: topLevel, archivedAt: "2026-11-10T08:05:00.000Z" });
    await h.fire("agent.turn.after", { agent: topLevel, turnId: "t1", outcome: { kind: "canceled", reason: "closed" }, timeline: [] });
    assert.equal(h.lines.filter((l) => l.kind === "prompt").length, 0, hookName);
  }
});

test("turn starts older than 24 hours are dropped when a new turn starts", async () => {
  const h = harness(turnEntries, {
    clock: ["2026-11-10T08:00:00.000Z", "2026-11-11T09:00:00.000Z", "2026-11-11T09:01:00.000Z"],
  });
  const other = { ...topLevel, id: "a2" };
  await h.fire("agent.turn.before", { agent: topLevel, turnId: "t1" });
  await h.fire("agent.turn.before", { agent: other, turnId: "t5" });
  await h.fire("agent.turn.after", { agent: topLevel, turnId: "t1", outcome: { kind: "completed" }, timeline: [] });
  assert.equal(h.lines.filter((l) => l.kind === "prompt").length, 0);
});

test("registerHooks reads no timeline when prompts are switched off", async () => {
  const h = harness(turnEntries, { records: (kind) => kind !== "prompt" });
  await h.fire("agent.turn.before", { agent: topLevel, turnId: "t1" });
  await h.fire("agent.turn.after", { agent: topLevel, turnId: "t1", outcome: { kind: "completed" }, timeline: [] });
  assert.deepEqual(h.refetchCalls, []);
  assert.deepEqual(
    h.lines.map((l) => l.kind),
    ["turn.start", "turn.end"],
  );
});

test("registerHooks waits for the settings before the first line", async () => {
  let loaded!: () => void;
  const ready = new Promise<void>((resolve) => (loaded = resolve));
  const h = harness(turnEntries, { ready });
  const pending = h.fire("agent.create.after", { agent: topLevel });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(h.lines.length, 0);
  loaded();
  await pending;
  assert.equal(h.lines.length, 1);
});

test("resolveDirectory: empty is the default, ~ is the home, other paths are absolute", () => {
  const env = { PASEO_HOME: "/srv/paseo" };
  assert.equal(resolveDirectory("", env, "/home/me"), path.join(path.resolve("/srv/paseo"), "activity-journal"));
  assert.equal(defaultJournalDir(env), path.join(path.resolve("/srv/paseo"), "activity-journal"));
  assert.equal(resolveDirectory("~", env, "/home/me"), "/home/me");
  assert.equal(resolveDirectory("~/logs/journal", env, "/home/me"), path.join("/home/me", "logs/journal"));
  assert.equal(resolveDirectory(" /var/journal ", env, "/home/me"), path.resolve("/var/journal"));
});

test("Journal follows the settings: folder, switched-off kinds and prompt text", () => {
  const dir = tempHome();
  const journal = new Journal(configOf(settingsSchema.parse({ directory: dir, level: "minimal" })));
  const prompt: JournalLine = { ...line("2026-11-10T08:00:00.000Z", "prompt"), chars: 5, excerpt: "hello", promptAt: "2026-11-10T07:59:00.000Z" };
  assert.equal(journal.append(line("2026-11-10T08:00:00.000Z", "turn.start")), false);
  assert.equal(journal.append(prompt), true);
  const [written] = readRange(new Date("2026-11-01T00:00:00Z"), new Date("2026-12-01T00:00:00Z"), dir);
  assert.equal(written.kind, "prompt");
  assert.equal(written.chars, 5);
  assert.equal("excerpt" in written, false);

  const other = tempHome();
  journal.configure(configOf({ ...DEFAULT_SETTINGS, directory: other }));
  assert.equal(journal.append(line("2026-11-10T08:00:00.000Z", "turn.start")), true);
  assert.equal(journal.read(new Date("2026-11-01T00:00:00Z"), new Date("2026-12-01T00:00:00Z")).length, 1);
  assert.equal(readRange(new Date("2026-11-01T00:00:00Z"), new Date("2026-12-01T00:00:00Z"), dir).length, 1);
});

test("pruneMonths deletes only month files whose whole month has expired", () => {
  const dir = tempHome();
  for (const t of ["2026-08-15T00:00:00Z", "2026-09-15T00:00:00Z", "2026-10-15T00:00:00Z"]) appendLine(line(t), dir);
  fs.writeFileSync(path.join(dir, "notes.txt"), "keep me");
  fs.writeFileSync(path.join(dir, "2026-01.jsonl.bak"), "keep me");

  // 30 days before 2026-10-31 is 2026-10-01: September ended exactly then, August before.
  const deleted = pruneMonths(dir, 30, new Date("2026-10-31T00:00:00Z"));
  assert.deepEqual(deleted, ["2026-08.jsonl", "2026-09.jsonl"]);
  assert.deepEqual(
    monthFiles(dir).map((f) => f.name),
    ["2026-10.jsonl"],
  );
  assert.ok(fs.existsSync(path.join(dir, "notes.txt")));
  assert.ok(fs.existsSync(path.join(dir, "2026-01.jsonl.bak")));
});

test("pruneMonths with retention 0 or a missing folder deletes nothing", () => {
  const dir = tempHome();
  appendLine(line("2020-01-15T00:00:00Z"), dir);
  assert.deepEqual(pruneMonths(dir, 0, new Date("2026-10-31T00:00:00Z")), []);
  assert.deepEqual(pruneMonths(path.join(dir, "missing"), 30, new Date("2026-10-31T00:00:00Z")), []);
  assert.equal(monthFiles(dir).length, 1);
});
