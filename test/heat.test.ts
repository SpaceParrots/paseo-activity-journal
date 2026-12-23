import assert from "node:assert/strict";
import { test } from "node:test";
import { calendarDot, calendarWeeks, formatBytes, formatMinutes, heatCap, heatColor, heatDensity, monthLabels } from "../client/heat.ts";
import type { DayStats } from "../shared/stats.ts";

function day(date: string, human = 0): DayStats {
  return { date, human, prompts: 0, turns: 0, lines: 0, agentMinutes: 0, focusMinutes: 0 };
}

function dates(from: string, count: number): DayStats[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => day(new Date(start + i * 86_400_000).toISOString().slice(0, 10)));
}

test("heatCap ignores empty days and one outlier", () => {
  assert.equal(heatCap([]), 1);
  assert.equal(heatCap([0, 0]), 1);
  const values = [...Array.from({ length: 99 }, () => 4), 400];
  assert.equal(heatCap(values), 4);
});

test("heatDensity is 0 for nothing and grows to 1 at the cap", () => {
  assert.equal(heatDensity(0, 10), 0);
  assert.ok(heatDensity(1, 10) > 0.3);
  assert.equal(heatDensity(10, 10), 1);
  assert.equal(heatDensity(50, 10), 1);
});

test("heatColor uses the empty colour for nothing and runs from blue to red", () => {
  assert.equal(heatColor(0, "#222"), "#222");
  assert.equal(heatColor(0.0001, "#222"), "hsl(210, 72%, 52%)");
  assert.equal(heatColor(1, "#222"), "hsl(8, 72%, 52%)");
});

test("calendarWeeks starts weeks on Monday and pads both ends", () => {
  // 2026-11-11 is a Wednesday.
  const weeks = calendarWeeks(dates("2026-11-11", 7));
  assert.equal(weeks.length, 2);
  assert.deepEqual(
    weeks[0].map((c) => c?.day.date ?? null),
    [null, null, "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15"],
  );
  assert.deepEqual(
    weeks[1].map((c) => c?.day.date ?? null),
    ["2026-11-16", "2026-11-17", null, null, null, null, null],
  );
  assert.deepEqual(calendarWeeks([]), []);
});

test("monthLabels marks month starts and skips labels that would crowd", () => {
  const labels = monthLabels(calendarWeeks(dates("2026-01-01", 365)));
  assert.equal(labels[0], "Jan");
  assert.equal(labels.filter(Boolean).length, 12);
  const crowded = monthLabels(calendarWeeks(dates("2026-01-26", 14)));
  assert.deepEqual(crowded.filter(Boolean), ["Jan"]);
});

test("formatMinutes and formatBytes", () => {
  assert.equal(formatMinutes(0.4), "0 min");
  assert.equal(formatMinutes(40), "40 min");
  assert.equal(formatMinutes(120), "2 h");
  assert.equal(formatMinutes(95), "1 h 35 min");
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(3 * 1024 * 1024), "3.0 MB");
});

test("calendar dots grow for short ranges and stay within bounds", () => {
  // 365 days are 53 weeks: too many for a large dot.
  assert.equal(calendarDot(800, 53, 3), 12);
  // 30 days fit five weeks; the dot is capped.
  assert.equal(calendarDot(800, 5, 3), 28);
  // 90 days, 14 weeks, in 300 px: (300 - 39) / 14 = 18.6.
  assert.equal(calendarDot(300, 14, 3), 18);
  // Before the first layout the width is unknown.
  assert.equal(calendarDot(0, 5, 3), 12);
});
