import type { FocusKind } from "../shared/focus.ts";
import { FOCUS_KINDS, type JournalLine } from "../shared/journal.ts";
import { TOP_PROJECTS, type DayStats, type Stats } from "../shared/stats.ts";

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** A turn or focus period longer than this is cut, so one forgotten stop cannot fill a week. */
const MAX_PERIOD_MS = 12 * 60 * MINUTE_MS;

export type StatsWindow = { since: Date; until: Date; utcOffsetMinutes: number };

/** The window of the last `days` local days up to `now`: from local midnight `days - 1` days ago. */
export function statsWindow(now: Date, days: number, utcOffsetMinutes: number): StatsWindow {
  const offset = utcOffsetMinutes * MINUTE_MS;
  const localMidnight = Math.floor((now.getTime() + offset) / DAY_MS) * DAY_MS;
  return { since: new Date(localMidnight - (days - 1) * DAY_MS - offset), until: now, utcOffsetMinutes };
}

type Share = { prompts: number; turns: number; agentMinutes: number };

/** Counts per workspace (or directory when a line has no workspace), before names are known. */
export type RawStats = Omit<Stats, "projects" | "providers" | "journal"> & {
  workspaces: Map<string, Share & { cwd?: string }>;
  providers: Map<string, Share>;
};

function emptyShare(): Share {
  return { prompts: 0, turns: 0, agentMinutes: 0 };
}

function isHuman(line: JournalLine): boolean {
  return line.kind === "prompt" || line.kind === "permission.resolve" || line.kind === "focus.start";
}

/** When a person acted: a prompt line is written at the turn end but typed at `promptAt`. */
function actedAt(line: JournalLine): number {
  return Date.parse(line.kind === "prompt" && line.promptAt ? line.promptAt : line.t);
}

/** Consecutive active days ending today, or ending yesterday when today has nothing yet. */
function currentStreak(days: DayStats[]): number {
  let i = days.length - 1;
  if (i >= 0 && days[i].human === 0) i -= 1;
  let streak = 0;
  for (; i >= 0 && days[i].human > 0; i -= 1) streak += 1;
  return streak;
}

function longestStreak(days: DayStats[]): number {
  let best = 0;
  let run = 0;
  for (const day of days) {
    run = day.human > 0 ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

function clampedMinutes(start: number, end: number): number {
  return Math.min(Math.max(0, end - start), MAX_PERIOD_MS) / MINUTE_MS;
}

/**
 * Aggregates journal lines of a window. Turns pair `turn.start` with `turn.end` of the same agent
 * and turn; focus periods pair `focus.start` with the next start or stop in the same workspace.
 * Turns and focus periods count on the local day they started, prompts on the day they were typed.
 */
export function computeStats(lines: readonly JournalLine[], window: StatsWindow): RawStats {
  const offset = window.utcOffsetMinutes * MINUTE_MS;
  const from = window.since.getTime();
  const to = window.until.getTime();
  const localDate = (ms: number) => new Date(ms + offset).toISOString().slice(0, 10);

  const days: DayStats[] = [];
  const dayIndex = new Map<string, number>();
  for (let ms = from; ms < to; ms += DAY_MS) {
    const date = localDate(ms);
    if (dayIndex.has(date)) continue;
    dayIndex.set(date, days.length);
    days.push({ date, human: 0, prompts: 0, turns: 0, lines: 0, agentMinutes: 0, focusMinutes: 0 });
  }
  const dayOf = (ms: number): DayStats | undefined => {
    if (Number.isNaN(ms) || ms < from || ms >= to) return undefined;
    const index = dayIndex.get(localDate(ms));
    return index === undefined ? undefined : days[index];
  };

  const totals: Stats["totals"] = {
    human: 0,
    prompts: 0,
    turns: 0,
    failedTurns: 0,
    canceledTurns: 0,
    agents: 0,
    permissions: 0,
    workspaces: 0,
    agentMinutes: 0,
    focusMinutes: 0,
    activeDays: 0,
    currentStreak: 0,
    longestStreak: 0,
  };
  const hours = new Array<number>(24).fill(0);
  const weekdays = new Array<number>(7).fill(0);
  const workspaces = new Map<string, Share & { cwd?: string }>();
  const providers = new Map<string, Share>();
  const focusMinutes = new Map<FocusKind, number>();
  const turnStarts = new Map<string, number>();
  const focusStarts = new Map<string, { at: number; kind: FocusKind }>();

  const sharesOf = (line: JournalLine): Share[] => {
    const out: Share[] = [];
    const key = line.workspaceId ?? line.cwd;
    if (key) {
      let share = workspaces.get(key);
      if (!share) {
        share = emptyShare();
        workspaces.set(key, share);
      }
      if (!share.cwd && line.cwd) share.cwd = line.cwd;
      out.push(share);
    }
    if (line.provider) {
      let share = providers.get(line.provider);
      if (!share) {
        share = emptyShare();
        providers.set(line.provider, share);
      }
      out.push(share);
    }
    return out;
  };

  for (const line of lines) {
    const t = Date.parse(line.t);
    const day = dayOf(t);
    if (day) day.lines += 1;

    if (isHuman(line)) {
      const acted = actedAt(line);
      const humanDay = dayOf(acted);
      if (humanDay) {
        humanDay.human += 1;
        totals.human += 1;
        const local = new Date(acted + offset);
        hours[local.getUTCHours()] += 1;
        weekdays[(local.getUTCDay() + 6) % 7] += 1;
      }
    }

    switch (line.kind) {
      case "prompt": {
        const promptDay = dayOf(actedAt(line));
        if (!promptDay) break;
        promptDay.prompts += 1;
        totals.prompts += 1;
        for (const share of sharesOf(line)) share.prompts += 1;
        break;
      }
      case "turn.start":
        if (line.agentId) turnStarts.set(`${line.agentId}:${line.turnId ?? ""}`, t);
        break;
      case "turn.end": {
        const key = `${line.agentId ?? ""}:${line.turnId ?? ""}`;
        const started = turnStarts.get(key);
        turnStarts.delete(key);
        const startDay = started === undefined ? day : dayOf(started);
        if (!startDay) break;
        if (line.outcome === "failed") totals.failedTurns += 1;
        if (line.outcome === "canceled") totals.canceledTurns += 1;
        const mins = started === undefined ? 0 : clampedMinutes(started, t);
        startDay.turns += 1;
        startDay.agentMinutes += mins;
        totals.turns += 1;
        totals.agentMinutes += mins;
        for (const share of sharesOf(line)) {
          share.turns += 1;
          share.agentMinutes += mins;
        }
        break;
      }
      case "agent.create":
        if (day) totals.agents += 1;
        break;
      case "permission.request":
        if (day) totals.permissions += 1;
        break;
      case "workspace.create":
        if (day) totals.workspaces += 1;
        break;
      case "focus.start":
      case "focus.stop": {
        const key = line.workspaceId ?? "";
        const open = focusStarts.get(key);
        if (open) {
          focusStarts.delete(key);
          const startDay = dayOf(open.at);
          if (startDay) {
            const mins = clampedMinutes(open.at, t);
            startDay.focusMinutes += mins;
            totals.focusMinutes += mins;
            focusMinutes.set(open.kind, (focusMinutes.get(open.kind) ?? 0) + mins);
          }
        }
        if (line.kind === "focus.start" && line.focus) focusStarts.set(key, { at: t, kind: line.focus.kind });
        break;
      }
      default:
        break;
    }
  }

  totals.activeDays = days.filter((d) => d.human > 0).length;
  totals.currentStreak = currentStreak(days);
  totals.longestStreak = longestStreak(days);

  return {
    since: window.since.toISOString(),
    until: window.until.toISOString(),
    days,
    totals,
    hours,
    weekdays,
    workspaces,
    providers,
    focus: FOCUS_KINDS.map((kind) => ({ kind, minutes: focusMinutes.get(kind) ?? 0 })),
  };
}

/** A readable name for a directory: the last part of the path. */
export function folderName(cwd: string | undefined): string {
  if (!cwd) return "No workspace";
  const parts = cwd.split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) ?? cwd;
}

/** Sums shares under their names, most active first, keeping at most `limit`. */
export function rankShares(entries: Iterable<[string, Share]>, limit: number): Stats["projects"] {
  const byName = new Map<string, Share>();
  for (const [name, share] of entries) {
    const sum = byName.get(name) ?? emptyShare();
    sum.prompts += share.prompts;
    sum.turns += share.turns;
    sum.agentMinutes += share.agentMinutes;
    byName.set(name, sum);
  }
  return [...byName]
    .map(([name, share]) => ({ name, ...share }))
    .filter((s) => s.prompts + s.turns > 0)
    .sort((a, b) => b.prompts + b.turns - (a.prompts + a.turns) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/**
 * Names the workspaces through `projectName` (the Paseo project, null when unknown, for example
 * archived) and falls back to the folder name. Only the busiest `lookups` workspaces are asked.
 */
export async function namedProjects(
  workspaces: RawStats["workspaces"],
  projectName: (workspaceId: string) => Promise<string | null>,
  lookups = 40,
): Promise<Stats["projects"]> {
  const ranked = [...workspaces].sort(([, a], [, b]) => b.prompts + b.turns - (a.prompts + a.turns));
  const named = await Promise.all(
    ranked.map(async ([key, share], index): Promise<[string, Share]> => {
      const isPath = key.includes("/") || key.includes("\\");
      const name = index < lookups && !isPath ? await projectName(key).catch(() => null) : null;
      return [name ?? folderName(share.cwd ?? (isPath ? key : undefined)), share];
    }),
  );
  return rankShares(named, TOP_PROJECTS);
}
