import type { DayStats } from "../shared/stats.ts";

/** What the activity calendar colours by. */
export const HEAT_METRICS = ["human", "prompts", "turns", "agentMinutes", "focusMinutes"] as const;
export type HeatMetric = (typeof HEAT_METRICS)[number];

export const HEAT_METRIC_LABELS: Record<HeatMetric, string> = {
  human: "Your activity",
  prompts: "Prompts",
  turns: "Agent turns",
  agentMinutes: "Agent time",
  focusMinutes: "Focus time",
};

/** Hue of the least and of the most active day: blue through green and yellow to red. */
const COLD_HUE = 210;
const HOT_HUE = 8;

/**
 * The value that counts as fully hot: the 95th percentile of the active days, so one outlier
 * day does not wash out the rest. At least 1.
 */
export function heatCap(values: readonly number[]): number {
  const active = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (active.length === 0) return 1;
  const index = Math.min(active.length - 1, Math.floor(active.length * 0.95));
  return Math.max(1, active[index]);
}

/** 0 for an empty day, otherwise a density in (0, 1], on a square-root scale so quiet days still show. */
export function heatDensity(value: number, cap: number): number {
  if (value <= 0) return 0;
  return Math.min(1, Math.sqrt(value / cap));
}

/** The colour of a dot: `empty` for no activity, otherwise a hue from cold to hot. */
export function heatColor(density: number, empty: string): string {
  if (density <= 0) return empty;
  const hue = Math.round(COLD_HUE - (COLD_HUE - HOT_HUE) * density);
  return `hsl(${hue}, 72%, 52%)`;
}

/** Sample densities for the legend, from least to most. */
export const LEGEND_DENSITIES = [0, 0.2, 0.45, 0.7, 1] as const;

export const DOT_MIN = 12;
export const DOT_MAX = 28;

/** Dot size that fills `width` with `weeks` columns, between DOT_MIN and DOT_MAX; short ranges get larger dots. */
export function calendarDot(width: number, weeks: number, gap: number): number {
  if (!(width > 0) || weeks <= 0) return DOT_MIN;
  const fit = Math.floor((width - gap * (weeks - 1)) / weeks);
  return Math.max(DOT_MIN, Math.min(DOT_MAX, fit));
}

export type CalendarCell = { day: DayStats; index: number } | null;

/**
 * Lays the days out as weeks (columns) of seven days (rows, Monday first). Cells before the first
 * day and after the last are null.
 */
export function calendarWeeks(days: readonly DayStats[]): CalendarCell[][] {
  if (days.length === 0) return [];
  const first = new Date(`${days[0].date}T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: CalendarCell[] = [...new Array<CalendarCell>(lead).fill(null), ...days.map((day, index) => ({ day, index }))];
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: CalendarCell[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Month labels by week column: a label where a month starts, if the previous label is 3+ weeks back. */
export function monthLabels(weeks: readonly CalendarCell[][]): Array<string | null> {
  let lastMonth = -1;
  let lastLabelAt = -10;
  return weeks.map((week, column) => {
    const firstDay = week.find((cell) => cell !== null);
    if (!firstDay) return null;
    const month = Number(firstDay.day.date.slice(5, 7)) - 1;
    if (month === lastMonth) return null;
    lastMonth = month;
    if (column - lastLabelAt < 3) return null;
    lastLabelAt = column;
    return MONTHS[month];
  });
}

/** `95` → `1 h 35 min`, `40` → `40 min`, `0.4` → `0 min`. */
export function formatMinutes(minutes: number): string {
  const total = Math.round(minutes);
  if (total < 60) return `${total} min`;
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** Short value for a metric: minutes as hours or minutes, counts as they are. */
export function formatMetric(metric: HeatMetric, value: number): string {
  return metric === "agentMinutes" || metric === "focusMinutes" ? formatMinutes(value) : String(Math.round(value));
}

/** `1536` → `1.5 KB`. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}
