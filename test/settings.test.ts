import assert from "node:assert/strict";
import { test } from "node:test";
import { JOURNAL_KINDS } from "../shared/journal.ts";
import {
  DEFAULT_SETTINGS,
  groupOf,
  isAllowedDirectory,
  PRESETS,
  recordingOf,
  settingsSchema,
  SIGNAL_GROUPS,
} from "../shared/settings.ts";

test("the defaults record everything, keep it forever and use the default folder", () => {
  assert.deepEqual(DEFAULT_SETTINGS.directory, "");
  assert.equal(DEFAULT_SETTINGS.retentionDays, 0);
  assert.equal(DEFAULT_SETTINGS.level, "detailed");
  assert.deepEqual(recordingOf(DEFAULT_SETTINGS), PRESETS.detailed);
});

test("every journal kind belongs to a signal group", () => {
  const groups = new Set(JOURNAL_KINDS.map(groupOf));
  assert.deepEqual([...groups].sort(), [...SIGNAL_GROUPS].sort());
  assert.equal(groupOf("prompt"), "prompts");
  assert.equal(groupOf("focus.stop"), "focus");
  assert.equal(groupOf("permission.resolve"), "permissions");
});

test("minimal keeps only what a person did and no prompt text", () => {
  const { signals, promptExcerpts } = PRESETS.minimal;
  assert.deepEqual(
    SIGNAL_GROUPS.filter((g) => signals[g]),
    ["prompts", "permissions", "focus"],
  );
  assert.equal(promptExcerpts, false);
});

test("compact adds agent turns to minimal and keeps prompt text", () => {
  const { signals, promptExcerpts } = PRESETS.compact;
  assert.deepEqual(
    SIGNAL_GROUPS.filter((g) => signals[g]),
    ["turns", "prompts", "permissions", "focus"],
  );
  assert.equal(promptExcerpts, true);
});

test("custom uses the individual switches, the levels ignore them", () => {
  const signals = { agents: false, turns: false, prompts: true, permissions: false, workspaces: false, focus: false };
  const custom = settingsSchema.parse({ level: "custom", signals, promptExcerpts: false });
  assert.deepEqual(recordingOf(custom), { signals, promptExcerpts: false });
  assert.deepEqual(recordingOf({ ...custom, level: "compact" }), PRESETS.compact);
});

test("the folder must be absolute, start with ~, or be empty", () => {
  for (const ok of ["", "  ", "/var/log/paseo", "~/journal", "~", "C:\\Users\\me\\journal", "D:/journal", "\\\\nas\\share"]) {
    assert.equal(isAllowedDirectory(ok), true, ok);
  }
  for (const bad of ["journal", "./journal", "../x", "C:journal"]) assert.equal(isAllowedDirectory(bad), false, bad);
  assert.equal(settingsSchema.safeParse({ directory: "relative/dir" }).success, false);
});

test("retention is a whole number of days from 0 to ten years", () => {
  assert.equal(settingsSchema.safeParse({ retentionDays: 90 }).success, true);
  assert.equal(settingsSchema.safeParse({ retentionDays: -1 }).success, false);
  assert.equal(settingsSchema.safeParse({ retentionDays: 1.5 }).success, false);
  assert.equal(settingsSchema.safeParse({ retentionDays: 3651 }).success, false);
});
