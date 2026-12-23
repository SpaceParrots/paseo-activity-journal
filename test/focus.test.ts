import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import { FOCUS_NOTE_MAX_CHARS, parseFocusArgs } from "../shared/focus.ts";
import { focusRpc, journalReadRpc, MAX_READ_DAYS } from "../shared/rpc.ts";
import { FOCUS_OFF, focusHandler, journalReadHandler } from "../server/focus.ts";
import { appendLine, readRange } from "../server/journal.ts";
import { journalLineSchema, type JournalLine } from "../shared/journal.ts";

const KINDS = ["spec", "review", "test", "research"];

test("parseFocusArgs starts a focus with a kind and a note", () => {
  assert.deepEqual(parseFocusArgs("review PR 12"), { action: "start", kind: "review", note: "PR 12" });
});

test("parseFocusArgs starts a focus without a note and ignores case and extra spaces", () => {
  assert.deepEqual(parseFocusArgs("  Spec  "), { action: "start", kind: "spec" });
  assert.deepEqual(parseFocusArgs("test   flaky   login"), { action: "start", kind: "test", note: "flaky   login" });
});

test("parseFocusArgs stops a focus", () => {
  assert.deepEqual(parseFocusArgs("stop"), { action: "stop" });
  assert.deepEqual(parseFocusArgs(" STOP "), { action: "stop" });
});

test("parseFocusArgs names the four kinds for an empty or unknown focus", () => {
  for (const args of ["", "lunch"]) {
    const result = parseFocusArgs(args);
    assert.ok("error" in result, `expected an error for "${args}"`);
    for (const kind of KINDS) assert.match(result.error, new RegExp(kind));
  }
});

test("parseFocusArgs rejects text after stop with the usage error", () => {
  const result = parseFocusArgs("stop now please");
  assert.ok("error" in result);
  for (const kind of KINDS) assert.match(result.error, new RegExp(kind));
});

test("parseFocusArgs rejects a note longer than the limit", () => {
  const result = parseFocusArgs(`research ${"x".repeat(FOCUS_NOTE_MAX_CHARS + 1)}`);
  assert.ok("error" in result);
});

test("the focus RPC input rejects a start without kind and a note over the limit", () => {
  assert.equal(focusRpc.input.safeParse({ action: "start" }).success, false);
  assert.equal(
    focusRpc.input.safeParse({ action: "start", kind: "spec", note: "x".repeat(FOCUS_NOTE_MAX_CHARS + 1) }).success,
    false,
  );
  assert.equal(focusRpc.input.safeParse({ action: "start", kind: "lunch" }).success, false);
  assert.equal(focusRpc.input.safeParse({ action: "start", kind: "spec", note: "x".repeat(FOCUS_NOTE_MAX_CHARS) }).success, true);
  assert.equal(focusRpc.input.safeParse({ action: "stop", workspaceId: "w1" }).success, true);
});

test("the journal read RPC input rejects a non-ISO since, an inverted range and a range over the cap", () => {
  const ok = { since: "2026-11-01T00:00:00.000Z", until: "2026-12-01T00:00:00.000Z" };
  assert.equal(journalReadRpc.input.safeParse(ok).success, true);
  assert.equal(journalReadRpc.input.safeParse({ ...ok, since: "1 Nov 2026" }).success, false);
  assert.equal(journalReadRpc.input.safeParse({ since: ok.until, until: ok.since }).success, false);
  const since = new Date("2025-01-01T00:00:00.000Z");
  const atCap = new Date(since.getTime() + MAX_READ_DAYS * 24 * 60 * 60 * 1000);
  const overCap = new Date(atCap.getTime() + 1);
  assert.equal(journalReadRpc.input.safeParse({ since: since.toISOString(), until: atCap.toISOString() }).success, true);
  assert.equal(journalReadRpc.input.safeParse({ since: since.toISOString(), until: overCap.toISOString() }).success, false);
});

type FakeWorkspaces = { ref: (id: string) => { refresh: () => Promise<unknown> } };

function context(workspaces: FakeWorkspaces): PluginHandlerContext {
  return { paseo: { workspaces } } as unknown as PluginHandlerContext;
}

const knownWorkspace = context({
  ref: (id) => ({
    refresh: async () => (id === "w1" ? { id: "w1", workspaceDirectory: "/home/user/projects/shop" } : null),
  }),
});

/** Handler deps whose append validates every line against the journal schema, like appendLine does. */
function deps(clock: string[]) {
  const lines: JournalLine[] = [];
  let tick = 0;
  return {
    lines,
    deps: {
      append: (l: JournalLine) => void lines.push(journalLineSchema.parse(l)),
      now: () => new Date(clock[Math.min(tick++, clock.length - 1)]),
      host: "test-host",
    },
  };
}

const SHOP_DIR = "/home/user/projects/shop";

test("focus start writes focus.start with kind, note and the workspace cwd", async () => {
  const d = deps(["2026-11-17T09:00:00.000Z"]);
  const result = await focusHandler(d.deps)(
    { action: "start", kind: "review", note: "PR 12", workspaceId: "w1", agentId: "a1" },
    knownWorkspace,
  );

  const expected: JournalLine = {
    v: 1,
    t: "2026-11-17T09:00:00.000Z",
    host: "test-host",
    kind: "focus.start",
    workspaceId: "w1",
    agentId: "a1",
    cwd: SHOP_DIR,
    focus: { kind: "review", note: "PR 12" },
  };
  assert.deepEqual(d.lines, [expected]);
  assert.deepEqual(result, { ok: true, line: expected });
  assert.equal(focusRpc.output.safeParse(result).success, true);
});

test("focus stop writes focus.stop and returns the closed focus with its minutes", async () => {
  const d = deps(["2026-11-17T09:00:00.000Z", "2026-11-17T10:30:00.000Z"]);
  const handle = focusHandler(d.deps);
  await handle({ action: "start", kind: "spec", workspaceId: "w1" }, knownWorkspace);
  const result = await handle({ action: "stop", workspaceId: "w1" }, knownWorkspace);

  const stop: JournalLine = {
    v: 1,
    t: "2026-11-17T10:30:00.000Z",
    host: "test-host",
    kind: "focus.stop",
    workspaceId: "w1",
    cwd: SHOP_DIR,
  };
  assert.deepEqual(d.lines[1], stop);
  assert.deepEqual(result, { ok: true, line: stop, closed: { kind: "spec", minutes: 90 } });
  assert.equal(focusRpc.output.safeParse(result).success, true);
});

test("a second start in the same workspace first stops the open focus", async () => {
  const d = deps(["2026-11-17T09:00:00.000Z", "2026-11-17T09:45:00.000Z"]);
  const handle = focusHandler(d.deps);
  await handle({ action: "start", kind: "spec", workspaceId: "w1" }, knownWorkspace);
  const result = await handle({ action: "start", kind: "review", note: "PR 12", workspaceId: "w1" }, knownWorkspace);

  assert.deepEqual(
    d.lines.map((l) => [l.kind, l.t, l.focus?.kind]),
    [
      ["focus.start", "2026-11-17T09:00:00.000Z", "spec"],
      ["focus.stop", "2026-11-17T09:45:00.000Z", undefined],
      ["focus.start", "2026-11-17T09:45:00.000Z", "review"],
    ],
  );
  assert.equal(result.line.kind, "focus.start");
  assert.deepEqual(result.closed, { kind: "spec", minutes: 45 });

  // The new focus is the open one now.
  const stopped = await handle({ action: "stop", workspaceId: "w1" }, knownWorkspace);
  assert.equal(stopped.closed?.kind, "review");
});

test("focus periods in different workspaces are independent", async () => {
  const d = deps(["2026-11-17T09:00:00.000Z"]);
  const handle = focusHandler(d.deps);
  await handle({ action: "start", kind: "spec", workspaceId: "w1" }, knownWorkspace);
  const other = await handle({ action: "start", kind: "test", workspaceId: "w2" }, knownWorkspace);
  assert.equal(other.closed, undefined);
  assert.deepEqual(
    d.lines.map((l) => l.kind),
    ["focus.start", "focus.start"],
  );
});

test("a stop with nothing open rejects and writes nothing", async () => {
  const d = deps(["2026-11-17T09:00:00.000Z"]);
  const handle = focusHandler(d.deps);
  await assert.rejects(handle({ action: "stop", workspaceId: "w1" }, knownWorkspace), {
    message: "No focus is running in this workspace.",
  });
  await handle({ action: "start", kind: "spec", workspaceId: "w1" }, knownWorkspace);
  await assert.rejects(handle({ action: "stop", workspaceId: "w2" }, knownWorkspace), /No focus is running/);
  await assert.rejects(handle({ action: "stop" }, knownWorkspace), /No focus is running/);
  assert.deepEqual(
    d.lines.map((l) => l.kind),
    ["focus.start"],
  );
});

test("focus without a workspace keys its open focus under none", async () => {
  const d = deps(["2026-11-17T09:00:00.000Z", "2026-11-17T09:10:00.000Z"]);
  const handle = focusHandler(d.deps);
  await handle({ action: "start", kind: "research" }, knownWorkspace);
  const result = await handle({ action: "stop" }, knownWorkspace);
  assert.deepEqual(result.closed, { kind: "research", minutes: 10 });
  for (const l of d.lines) assert.equal("workspaceId" in l, false);
});

test("focus omits cwd when the workspace cannot be resolved", async () => {
  const d = deps(["2026-11-17T09:00:00.000Z"]);
  const failing = context({
    ref: () => ({
      refresh: async () => {
        throw new Error("daemon gone");
      },
    }),
  });
  const originalError = console.error;
  console.error = () => {};
  try {
    await focusHandler(d.deps)({ action: "start", kind: "spec", workspaceId: "w1" }, failing);
  } finally {
    console.error = originalError;
  }
  await focusHandler(d.deps)({ action: "start", kind: "spec", workspaceId: "unknown" }, knownWorkspace);

  assert.equal(d.lines.length, 2);
  for (const l of d.lines) assert.equal("cwd" in l, false);
});

test("a failing journal write rejects the focus call and leaves no focus open", async () => {
  let fail = true;
  const lines: JournalLine[] = [];
  const handle = focusHandler({
    append: (l) => {
      if (fail) throw new Error("disk full");
      lines.push(l);
    },
    now: () => new Date("2026-11-17T09:00:00.000Z"),
    host: "test-host",
  });
  await assert.rejects(handle({ action: "start", kind: "spec", workspaceId: "w1" }, knownWorkspace), /disk full/);
  fail = false;
  await assert.rejects(handle({ action: "stop", workspaceId: "w1" }, knownWorkspace), /No focus is running/);
  assert.deepEqual(lines, []);
});

test("journal read returns the lines in the range from the journal files", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "paseo-activity-journal-"));
  const line = (t: string, kind: JournalLine["kind"]): JournalLine => ({ v: 1, t, host: "h", kind, agentId: "a1" });
  const before = line("2026-10-31T23:59:00.000Z", "turn.start");
  const inside = line("2026-11-17T09:00:00.000Z", "focus.start");
  const after = line("2026-12-01T00:00:00.000Z", "focus.stop");
  for (const l of [before, inside, after]) appendLine(l, home);

  const read = journalReadHandler((since, until) => readRange(since, until, home));
  const result = await read({ since: "2026-11-01T00:00:00.000Z", until: "2026-12-01T00:00:00.000Z" });
  assert.deepEqual(result, { lines: [inside] });
  assert.equal(journalReadRpc.output.safeParse(result).success, true);
});

test("journal read rejects an inverted range and a range over the cap", async () => {
  const read = journalReadHandler(() => []);
  await assert.rejects(read({ since: "2026-12-01T00:00:00.000Z", until: "2026-11-01T00:00:00.000Z" }), /since/);
  await assert.rejects(
    read({ since: "2024-01-01T00:00:00.000Z", until: "2026-01-01T00:00:00.000Z" }),
    new RegExp(`${MAX_READ_DAYS} days`),
  );
});

test("focus is refused while focus periods are switched off, and nothing is written", async () => {
  const d = deps(["2026-11-17T09:00:00.000Z"]);
  const handle = focusHandler({ ...d.deps, records: (kind) => !kind.startsWith("focus.") });
  await assert.rejects(handle({ action: "start", kind: "spec", workspaceId: "w1" }, knownWorkspace), new RegExp(FOCUS_OFF));
  assert.deepEqual(d.lines, []);
});

test("focus waits for the settings before it records", async () => {
  const d = deps(["2026-11-17T09:00:00.000Z"]);
  let loaded!: () => void;
  const ready = new Promise<void>((resolve) => (loaded = resolve));
  let focusOn = false;
  const handle = focusHandler({ ...d.deps, ready, records: () => focusOn });
  const pending = handle({ action: "start", kind: "spec", workspaceId: "w1" }, knownWorkspace);
  focusOn = true;
  loaded();
  await pending;
  assert.equal(d.lines.length, 1);
});
