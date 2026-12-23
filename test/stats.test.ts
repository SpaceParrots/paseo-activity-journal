import assert from "node:assert/strict";
import { test } from "node:test";
import type { JournalLine } from "../shared/journal.ts";
import { statsSchema } from "../shared/stats.ts";
import { computeStats, folderName, namedProjects, rankShares, statsWindow } from "../server/stats.ts";

const BERLIN_WINTER = 60;

function l(t: string, kind: JournalLine["kind"], extra: Partial<JournalLine> = {}): JournalLine {
  return { v: 1, t, host: "h", kind, ...extra };
}

test("statsWindow starts at local midnight days - 1 days ago and ends now", () => {
  const w = statsWindow(new Date("2026-11-10T12:00:00Z"), 7, BERLIN_WINTER);
  assert.equal(w.since.toISOString(), "2026-11-03T23:00:00.000Z");
  assert.equal(w.until.toISOString(), "2026-11-10T12:00:00.000Z");
});

test("computeStats buckets on the local day and counts prompts by promptAt", () => {
  const w = statsWindow(new Date("2026-11-10T12:00:00Z"), 3, BERLIN_WINTER);
  const lines = [
    // 23:30 UTC on the 8th is 00:30 on the 9th in Berlin.
    l("2026-11-08T23:30:00Z", "turn.start", { agentId: "a", turnId: "t1", workspaceId: "w1", provider: "claude" }),
    l("2026-11-08T23:45:00Z", "turn.end", { agentId: "a", turnId: "t1", workspaceId: "w1", provider: "claude", outcome: "completed" }),
    l("2026-11-08T23:45:00Z", "prompt", { agentId: "a", turnId: "t1", workspaceId: "w1", provider: "claude", promptAt: "2026-11-08T23:30:00Z", chars: 3 }),
    l("2026-11-10T08:00:00Z", "permission.resolve", { agentId: "a" }),
    l("2026-11-10T09:00:00Z", "focus.start", { workspaceId: "w1", focus: { kind: "review" } }),
    l("2026-11-10T09:30:00Z", "focus.stop", { workspaceId: "w1" }),
    // Before the window.
    l("2026-11-07T10:00:00Z", "prompt", { promptAt: "2026-11-07T10:00:00Z", chars: 1 }),
  ];
  const s = computeStats(lines, w);
  assert.deepEqual(
    s.days.map((d) => d.date),
    ["2026-11-08", "2026-11-09", "2026-11-10"],
  );
  const [d8, d9, d10] = s.days;
  assert.equal(d8.lines, 0);
  assert.deepEqual([d9.prompts, d9.turns, d9.agentMinutes, d9.human], [1, 1, 15, 1]);
  assert.deepEqual([d10.human, d10.focusMinutes], [2, 30]);
  assert.equal(s.totals.prompts, 1);
  assert.equal(s.totals.human, 3);
  assert.equal(s.totals.focusMinutes, 30);
  assert.equal(s.hours[0], 1);
  assert.deepEqual([s.hours[9], s.hours[10]], [1, 1]);
  assert.deepEqual(s.focus.find((f) => f.kind === "review"), { kind: "review", minutes: 30 });
  assert.deepEqual(s.workspaces.get("w1"), { prompts: 1, turns: 1, agentMinutes: 15 });
  assert.deepEqual(s.providers.get("claude"), { prompts: 1, turns: 1, agentMinutes: 15 });
  assert.deepEqual([s.totals.activeDays, s.totals.currentStreak, s.totals.longestStreak], [2, 2, 2]);
});

test("a forgotten stop is cut at 12 hours and a new start ends the open focus", () => {
  const w = statsWindow(new Date("2026-11-12T12:00:00Z"), 3, 0);
  const s = computeStats(
    [
      l("2026-11-10T08:00:00Z", "focus.start", { workspaceId: "w", focus: { kind: "spec" } }),
      l("2026-11-11T08:00:00Z", "focus.start", { workspaceId: "w", focus: { kind: "test" } }),
      l("2026-11-11T08:10:00Z", "focus.stop", { workspaceId: "w" }),
    ],
    w,
  );
  assert.deepEqual(
    s.focus.filter((f) => f.minutes > 0),
    [
      { kind: "spec", minutes: 720 },
      { kind: "test", minutes: 10 },
    ],
  );
});

test("the current streak tolerates a quiet today but not a quiet yesterday", () => {
  const w = statsWindow(new Date("2026-11-10T20:00:00Z"), 5, 0);
  const prompt = (day: string) => l(`${day}T10:00:00Z`, "prompt", { promptAt: `${day}T10:00:00Z`, chars: 1 });
  const s = computeStats([prompt("2026-11-06"), prompt("2026-11-08"), prompt("2026-11-09")], w);
  assert.deepEqual([s.totals.currentStreak, s.totals.longestStreak], [2, 2]);
  const quiet = computeStats([prompt("2026-11-06"), prompt("2026-11-07"), prompt("2026-11-08")], w);
  assert.deepEqual([quiet.totals.currentStreak, quiet.totals.longestStreak], [0, 3]);
});

test("turns count failures and cancellations, turn ends without a start count no minutes", () => {
  const w = statsWindow(new Date("2026-11-10T20:00:00Z"), 1, 0);
  const s = computeStats(
    [
      l("2026-11-10T10:00:00Z", "turn.end", { agentId: "a", turnId: "x", outcome: "failed" }),
      l("2026-11-10T11:00:00Z", "turn.start", { agentId: "a", turnId: "y" }),
      l("2026-11-10T11:05:00Z", "turn.end", { agentId: "a", turnId: "y", outcome: "canceled" }),
    ],
    w,
  );
  assert.deepEqual([s.totals.turns, s.totals.failedTurns, s.totals.canceledTurns, s.totals.agentMinutes], [2, 1, 1, 5]);
});

test("namedProjects names busy workspaces by project, merges them and falls back to the folder", async () => {
  const workspaces = new Map([
    ["w1", { prompts: 3, turns: 1, agentMinutes: 10, cwd: "/home/u/.paseo/worktrees/x/brave-otter" }],
    ["w2", { prompts: 1, turns: 1, agentMinutes: 5, cwd: "/home/u/projects/shop" }],
    ["w3", { prompts: 1, turns: 0, agentMinutes: 0, cwd: "/home/u/projects/blog" }],
    ["/tmp/scratch", { prompts: 0, turns: 2, agentMinutes: 1 }],
  ]);
  const asked: string[] = [];
  const projects = await namedProjects(workspaces, async (id) => {
    asked.push(id);
    if (id === "w3") throw new Error("gone");
    return id === "w1" || id === "w2" ? "shop" : null;
  });
  assert.deepEqual(asked.sort(), ["w1", "w2", "w3"]);
  assert.deepEqual(projects, [
    { name: "shop", prompts: 4, turns: 2, agentMinutes: 15 },
    { name: "scratch", prompts: 0, turns: 2, agentMinutes: 1 },
    { name: "blog", prompts: 1, turns: 0, agentMinutes: 0 },
  ]);
});

test("rankShares drops empty entries and keeps the limit", () => {
  const ranked = rankShares(
    [
      ["a", { prompts: 0, turns: 0, agentMinutes: 0 }],
      ["b", { prompts: 2, turns: 0, agentMinutes: 0 }],
      ["c", { prompts: 5, turns: 0, agentMinutes: 0 }],
    ],
    1,
  );
  assert.deepEqual(ranked, [{ name: "c", prompts: 5, turns: 0, agentMinutes: 0 }]);
  assert.equal(folderName("C:\\work\\shop\\"), "shop");
  assert.equal(folderName(undefined), "No workspace");
});

test("the stats output matches the RPC schema", () => {
  const w = statsWindow(new Date("2026-11-10T20:00:00Z"), 365, 0);
  const { workspaces: _w, providers, ...rest } = computeStats([], w);
  const out = {
    ...rest,
    projects: [],
    providers: rankShares(providers, 8),
    journal: { directory: "/x", level: "detailed", retentionDays: 0, files: 0, bytes: 0, oldestMonth: null },
  };
  assert.equal(statsSchema.safeParse(out).success, true);
  assert.equal(rest.days.length, 365);
});
