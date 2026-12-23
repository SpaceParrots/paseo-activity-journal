import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { DETAIL_LEVELS } from "./settings.ts";
import { FOCUS_KINDS } from "./journal.ts";
import { MAX_READ_DAYS } from "./rpc.ts";

const count = z.number().int().nonnegative();
const minutes = z.number().nonnegative();

/** One local day of the range. */
export const dayStatsSchema = z.object({
  /** `YYYY-MM-DD` on the client's clock. */
  date: z.string(),
  /** Prompts, permission answers and focus starts: what a person did. */
  human: count,
  prompts: count,
  turns: count,
  /** Every journal line of the day. */
  lines: count,
  agentMinutes: minutes,
  focusMinutes: minutes,
});

export type DayStats = z.infer<typeof dayStatsSchema>;

const shareSchema = z.object({ name: z.string(), prompts: count, turns: count, agentMinutes: minutes });

export const statsSchema = z.object({
  since: z.iso.datetime(),
  until: z.iso.datetime(),
  days: z.array(dayStatsSchema),
  totals: z.object({
    human: count,
    prompts: count,
    turns: count,
    failedTurns: count,
    canceledTurns: count,
    agents: count,
    permissions: count,
    workspaces: count,
    agentMinutes: minutes,
    focusMinutes: minutes,
    activeDays: count,
    currentStreak: count,
    longestStreak: count,
  }),
  /** Human signals by local hour, 0 to 23. */
  hours: z.array(count).length(24),
  /** Human signals by local weekday, Monday first. */
  weekdays: z.array(count).length(7),
  /** Most active projects first, at most `TOP_PROJECTS`. */
  projects: z.array(shareSchema),
  providers: z.array(shareSchema),
  focus: z.array(z.object({ kind: z.enum(FOCUS_KINDS), minutes })),
  journal: z.object({
    directory: z.string(),
    level: z.enum(DETAIL_LEVELS),
    retentionDays: count,
    files: count,
    bytes: count,
    oldestMonth: z.string().nullable(),
  }),
});

export type Stats = z.infer<typeof statsSchema>;

export const TOP_PROJECTS = 8;

/** Statistics of the last `days` local days, bucketed with the client's UTC offset. */
export const statsRpc = defineRpc({
  name: "activity.journal.stats",
  input: z.object({
    days: z.number().int().min(1).max(MAX_READ_DAYS),
    /** Minutes east of UTC, as `-new Date().getTimezoneOffset()`. */
    utcOffsetMinutes: z.number().int().min(-14 * 60).max(14 * 60),
  }),
  output: statsSchema,
});

/** Deletes expired month files now, instead of waiting for the next scheduled clean-up. */
export const pruneRpc = defineRpc({
  name: "activity.journal.prune",
  input: z.object({}),
  output: z.object({ deleted: z.array(z.string()) }),
});
