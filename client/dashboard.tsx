import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { Loading } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import type { Stats } from "../shared/stats.ts";
import { statsRpc } from "../shared/stats.ts";
import { ActivityCalendar, Bars, Card, Chips, Columns, fontSize, StatTile } from "./charts.tsx";
import { formatBytes, formatMetric, formatMinutes, HEAT_METRIC_LABELS, HEAT_METRICS, type HeatMetric } from "./heat.ts";

const RANGES = [
  { value: 30, label: "30 days" },
  { value: 90, label: "90 days" },
  { value: 365, label: "1 year" },
] as const;

const LEVEL_LABELS: Record<Stats["journal"]["level"], string> = {
  detailed: "Detailed",
  compact: "Compact",
  minimal: "Minimal",
  custom: "Custom",
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const FOCUS_LABELS: Record<Stats["focus"][number]["kind"], string> = {
  spec: "Spec",
  review: "Review",
  test: "Test",
  research: "Research",
};

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** `2026-11-10` → `Tue, 10 Nov 2026` without depending on the device's Intl data. */
function longDate(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${WEEKDAYS[(d.getUTCDay() + 6) % 7]}, ${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function Dashboard({ theme, layout, host }: PluginScreenProps) {
  const [days, setDays] = useState<number>(365);
  const [metric, setMetric] = useState<HeatMetric>("human");
  const [selected, setSelected] = useState<number | null>(null);
  const readStats = useRpc(statsRpc);
  const stats = useQuery({
    queryKey: ["paseo-activity-journal", "stats", host.id, days],
    queryFn: () => readStats({ days, utcOffsetMinutes: -new Date().getTimezoneOffset() }),
    staleTime: 60_000,
  });

  const text = { color: theme.colors.foreground, fontSize: fontSize(theme, "base") };
  const muted = { color: theme.colors.foregroundMuted, fontSize: fontSize(theme, "sm") };
  const padding = layout.compact ? 16 : 24;

  const changeRange = (value: number) => {
    setDays(value);
    setSelected(null);
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.colors.surface0 }} contentContainerStyle={{ padding, gap: 16 }}>
      <View style={{ flexDirection: layout.compact ? "column" : "row", justifyContent: "space-between", gap: 12 }}>
        <View style={{ gap: 4, flexShrink: 1 }}>
          <Text accessibilityRole="header" style={{ ...text, fontSize: fontSize(theme, "xl"), fontWeight: "700" }}>
            Activity
          </Text>
          <Text style={muted}>What you and your agents did on {host.label}, from the activity journal.</Text>
        </View>
        <Chips theme={theme} label="Time range" options={RANGES} value={days} onChange={changeRange} />
      </View>

      {stats.isPending ? (
        <View style={{ height: 240 }}>
          <Loading />
        </View>
      ) : stats.isError ? (
        <Card theme={theme} title="The journal could not be read">
          <Text style={muted}>{stats.error instanceof Error ? stats.error.message : String(stats.error)}</Text>
          <Pressable accessibilityRole="button" onPress={() => void stats.refetch()}>
            <Text style={{ ...text, color: theme.colors.accent }}>Try again</Text>
          </Pressable>
        </Card>
      ) : (
        <Content
          stats={stats.data}
          theme={theme}
          compact={layout.compact}
          metric={metric}
          onMetric={setMetric}
          selected={selected}
          onSelect={setSelected}
        />
      )}
    </ScrollView>
  );
}

function Content({
  stats,
  theme,
  compact,
  metric,
  onMetric,
  selected,
  onSelect,
}: {
  stats: Stats;
  theme: PluginScreenProps["theme"];
  compact: boolean;
  metric: HeatMetric;
  onMetric: (metric: HeatMetric) => void;
  selected: number | null;
  onSelect: (index: number) => void;
}) {
  const { totals } = stats;
  const muted = { color: theme.colors.foregroundMuted, fontSize: fontSize(theme, "sm") };
  const text = { color: theme.colors.foreground, fontSize: fontSize(theme, "sm") };
  const day = selected === null ? null : stats.days[selected];
  const recent = useMemo(() => stats.days.slice(-30), [stats.days]);
  const metricOptions = HEAT_METRICS.map((value) => ({ value, label: HEAT_METRIC_LABELS[value] }));
  const twoColumns = compact ? undefined : { flexBasis: 320, flexGrow: 1 };

  return (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        <StatTile theme={theme} label="Prompts" value={String(totals.prompts)} hint={plural(totals.human, "signal from you", "signals from you")} />
        <StatTile
          theme={theme}
          label="Agent turns"
          value={String(totals.turns)}
          hint={totals.failedTurns > 0 ? `${totals.failedTurns} failed` : formatMinutes(totals.agentMinutes)}
        />
        <StatTile theme={theme} label="Agent time" value={formatMinutes(totals.agentMinutes)} hint={plural(totals.agents, "agent started", "agents started")} />
        <StatTile theme={theme} label="Focus time" value={formatMinutes(totals.focusMinutes)} />
        <StatTile theme={theme} label="Active days" value={String(totals.activeDays)} hint={`of ${stats.days.length}`} />
        <StatTile
          theme={theme}
          label="Streak"
          value={plural(totals.currentStreak, "day", "days")}
          hint={`longest ${plural(totals.longestStreak, "day", "days")}`}
        />
      </View>

      <Card theme={theme} title="Activity calendar">
        <Chips theme={theme} label="Colour by" options={metricOptions} value={metric} onChange={onMetric} />
        <ActivityCalendar theme={theme} days={stats.days} metric={metric} selected={selected} onSelect={onSelect} />
        {day ? (
          <View style={{ gap: 2 }}>
            <Text style={{ ...text, fontWeight: "600" }}>{longDate(day.date)}</Text>
            <Text style={muted}>
              {plural(day.prompts, "prompt", "prompts")} · {plural(day.turns, "agent turn", "agent turns")} ·{" "}
              {formatMinutes(day.agentMinutes)} agent time · {formatMinutes(day.focusMinutes)} focus
            </Text>
          </View>
        ) : (
          <Text style={muted}>Select a day for its details. Colours run from blue (quiet) to red (busiest days).</Text>
        )}
      </Card>

      <Card theme={theme} title="Last 30 days">
        <Columns
          theme={theme}
          values={recent.map((d) => d[metric])}
          labels={recent.map((d, i) => (i % 7 === 0 ? d.date.slice(5).replace("-", "/") : null))}
          color={theme.colors.accent}
          format={(value, i) => `${recent[i].date}: ${formatMetric(metric, value)}`}
          accessibilityLabel={`${HEAT_METRIC_LABELS[metric]} per day over the last 30 days`}
        />
        <Text style={muted}>{HEAT_METRIC_LABELS[metric]} per day</Text>
      </Card>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
        <View style={twoColumns ?? { width: "100%" }}>
          <Card theme={theme} title="Time of day">
            <Columns
              theme={theme}
              values={stats.hours}
              labels={stats.hours.map((_, h) => (h % 6 === 0 ? `${h}:00` : null))}
              color={theme.colors.statusSuccess}
              format={(value, h) => `${h}:00: ${value}`}
              height={72}
              accessibilityLabel="Your signals by hour of the day"
            />
            <Text style={muted}>Your prompts, answers and focus starts by hour</Text>
          </Card>
        </View>
        <View style={twoColumns ?? { width: "100%" }}>
          <Card theme={theme} title="Day of week">
            <Columns
              theme={theme}
              values={stats.weekdays}
              labels={WEEKDAYS}
              color={theme.colors.statusWarning}
              format={(value, i) => `${WEEKDAYS[i]}: ${value}`}
              height={72}
              accessibilityLabel="Your signals by day of the week"
            />
            <Text style={muted}>Your signals by weekday</Text>
          </Card>
        </View>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
        <View style={twoColumns ?? { width: "100%" }}>
          <Card theme={theme} title="Projects">
            <Bars
              theme={theme}
              color={theme.colors.accent}
              empty="No project activity in this range."
              rows={stats.projects.map((p) => ({
                label: p.name,
                value: p.prompts + p.turns,
                text: `${p.prompts} prompts · ${formatMinutes(p.agentMinutes)}`,
              }))}
            />
          </Card>
        </View>
        <View style={twoColumns ?? { width: "100%" }}>
          <Card theme={theme} title="Agents">
            <Bars
              theme={theme}
              color={theme.colors.statusSuccess}
              empty="No agent turns in this range."
              rows={stats.providers.map((p) => ({
                label: p.name,
                value: p.agentMinutes,
                text: `${p.turns} turns · ${formatMinutes(p.agentMinutes)}`,
              }))}
            />
          </Card>
        </View>
        <View style={twoColumns ?? { width: "100%" }}>
          <Card theme={theme} title="Focus">
            <Bars
              theme={theme}
              color={theme.colors.statusWarning}
              empty="No focus periods yet. Start one with /focus review in a workspace."
              rows={stats.focus.filter((f) => f.minutes > 0).map((f) => ({ label: FOCUS_LABELS[f.kind], value: f.minutes, text: formatMinutes(f.minutes) }))}
            />
          </Card>
        </View>
      </View>

      <Card theme={theme} title="Journal">
        <Text selectable style={text}>
          {stats.journal.directory}
        </Text>
        <Text style={muted}>
          {plural(stats.journal.files, "month file", "month files")} · {formatBytes(stats.journal.bytes)}
          {stats.journal.oldestMonth ? ` · since ${stats.journal.oldestMonth}` : ""} · {LEVEL_LABELS[stats.journal.level]} ·{" "}
          {stats.journal.retentionDays > 0 ? `kept for ${stats.journal.retentionDays} days` : "kept forever"}
        </Text>
        <Text style={muted}>Change these under Settings → Plugins → Activity journal.</Text>
      </Card>
    </>
  );
}
