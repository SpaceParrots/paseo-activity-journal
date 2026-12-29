import type { PluginTheme } from "@getpaseo/plugin";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { Pressable, type ScrollView as NativeScrollView, Text, View } from "react-native";
import type { DayStats } from "../shared/stats.ts";
import {
  type CalendarCell,
  calendarDot,
  calendarWeeks,
  DOT_MIN,
  formatMetric,
  heatCap,
  heatColor,
  heatDensity,
  type HeatMetric,
  LEGEND_DENSITIES,
  monthLabels,
} from "./heat.ts";

type FontSize = "sm" | "base" | "lg" | "xl" | "2xl";

const FALLBACK_SIZES: Record<FontSize, number> = { sm: 12, base: 14, lg: 16, xl: 20, "2xl": 24 };

/** The host's scaled font size; older apps have no `fontSize` in the theme. */
export function fontSize(theme: PluginTheme, size: FontSize): number {
  const sizes = (theme as { fontSize?: Partial<Record<FontSize, number>> }).fontSize;
  return sizes?.[size] ?? FALLBACK_SIZES[size];
}

export function Card({
  theme,
  title,
  trailing,
  children,
}: {
  theme: PluginTheme;
  title: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View
      style={{
        backgroundColor: theme.colors.surface1,
        borderColor: theme.colors.border,
        borderWidth: 1,
        borderRadius: 12,
        padding: 16,
        gap: 12,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <Text accessibilityRole="header" style={{ color: theme.colors.foreground, fontSize: fontSize(theme, "base"), fontWeight: "600" }}>
          {title}
        </Text>
        {trailing}
      </View>
      {children}
    </View>
  );
}

export function StatTile({ theme, label, value, hint }: { theme: PluginTheme; label: string; value: string; hint?: string }) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}${hint ? `, ${hint}` : ""}`}
      style={{
        flexGrow: 1,
        flexBasis: 140,
        backgroundColor: theme.colors.surface1,
        borderColor: theme.colors.border,
        borderWidth: 1,
        borderRadius: 12,
        padding: 14,
        gap: 4,
      }}
    >
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: fontSize(theme, "sm") }}>{label}</Text>
      <Text style={{ color: theme.colors.foreground, fontSize: fontSize(theme, "2xl"), fontWeight: "700" }}>{value}</Text>
      {hint ? <Text style={{ color: theme.colors.foregroundMuted, fontSize: fontSize(theme, "sm") }}>{hint}</Text> : null}
    </View>
  );
}

/** A row of choices, one selected. */
export function Chips<Value extends string | number>({
  theme,
  options,
  value,
  onChange,
  label,
}: {
  theme: PluginTheme;
  options: ReadonlyArray<{ value: Value; label: string }>;
  value: Value;
  onChange: (value: Value) => void;
  label: string;
}) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={String(option.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            onPress={() => onChange(option.value)}
            style={{
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: selected ? theme.colors.accent : theme.colors.border,
              backgroundColor: selected ? theme.colors.accent : theme.colors.surface0,
            }}
          >
            <Text style={{ color: selected ? theme.colors.accentForeground : theme.colors.foreground, fontSize: fontSize(theme, "sm") }}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const GAP = 3;
const WEEKDAY_LABELS = ["Mon", "", "Wed", "", "Fri", "", ""];

/** The activity calendar: one dot per day, its hue from cold to hot with the day's activity. */
export function ActivityCalendar({
  theme,
  days,
  metric,
  selected,
  onSelect,
}: {
  theme: PluginTheme;
  days: readonly DayStats[];
  metric: HeatMetric;
  selected: number | null;
  onSelect: (index: number) => void;
}) {
  const weeks = useMemo(() => calendarWeeks(days), [days]);
  const labels = useMemo(() => monthLabels(weeks), [weeks]);
  const cap = useMemo(() => heatCap(days.map((d) => d[metric])), [days, metric]);
  const muted = { color: theme.colors.foregroundMuted, fontSize: fontSize(theme, "sm") - 2 };
  const [width, setWidth] = useState(0);
  const DOT = calendarDot(width, weeks.length, GAP);
  const scroller = useRef<NativeScrollView>(null);
  const scrolled = useRef(false);
  // Start at the newest week once; later renders (a selected day) keep the user's position.
  const showNewest = () => {
    if (scrolled.current) return;
    scrolled.current = true;
    scroller.current?.scrollToEnd({ animated: false });
  };

  const dot = (cell: CalendarCell, row: number) => {
    if (cell === null) return <View key={row} style={{ width: DOT, height: DOT }} />;
    const value = cell.day[metric];
    const isSelected = cell.index === selected;
    return (
      <Pressable
        key={row}
        accessibilityRole="button"
        accessibilityLabel={`${cell.day.date}: ${formatMetric(metric, value)}`}
        onPress={() => onSelect(cell.index)}
        hitSlop={2}
        style={{
          width: DOT,
          height: DOT,
          borderRadius: DOT / 2,
          backgroundColor: heatColor(heatDensity(value, cap), theme.colors.surface2),
          borderWidth: isSelected ? 2 : 0,
          borderColor: theme.colors.foreground,
        }}
      />
    );
  };

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 6 }}>
        <View style={{ paddingTop: 16, gap: GAP }}>
          {WEEKDAY_LABELS.map((label, row) => (
            <Text key={row} style={{ ...muted, height: DOT, lineHeight: DOT }}>
              {label}
            </Text>
          ))}
        </View>
        <ScrollView
          ref={scroller}
          horizontal
          showsHorizontalScrollIndicator={false}
          onContentSizeChange={showNewest}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        >
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: "row", gap: GAP, height: 12 }}>
              {labels.map((label, column) => (
                <View key={column} style={{ width: DOT, overflow: "visible" }}>
                  {label ? <Text style={{ ...muted, width: 40 }}>{label}</Text> : null}
                </View>
              ))}
            </View>
            <View style={{ flexDirection: "row", gap: GAP }}>
              {weeks.map((week, column) => (
                <View key={column} style={{ gap: GAP }}>
                  {week.map(dot)}
                </View>
              ))}
            </View>
          </View>
        </ScrollView>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-end" }}>
        <Text style={muted}>Less</Text>
        {LEGEND_DENSITIES.map((density) => (
          <View
            key={density}
            style={{
              width: DOT_MIN,
              height: DOT_MIN,
              borderRadius: DOT_MIN / 2,
              backgroundColor: heatColor(density, theme.colors.surface2),
            }}
          />
        ))}
        <Text style={muted}>More</Text>
      </View>
    </View>
  );
}

/** Vertical columns with a label under some of them; pressing one shows its value. */
export function Columns({
  theme,
  values,
  labels,
  color,
  format,
  height = 96,
  accessibilityLabel,
}: {
  theme: PluginTheme;
  values: readonly number[];
  labels: ReadonlyArray<string | null>;
  color: string;
  format: (value: number, index: number) => string;
  height?: number;
  accessibilityLabel: string;
}) {
  const max = Math.max(1, ...values);
  const muted = { color: theme.colors.foregroundMuted, fontSize: fontSize(theme, "sm") - 2 };
  return (
    <View accessible accessibilityLabel={accessibilityLabel} style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", height, gap: 2 }}>
        {values.map((value, index) => (
          <View
            // Columns never reorder: the index is the identity.
            key={index}
            style={{ flex: 1, height: "100%", justifyContent: "flex-end" }}
            accessibilityLabel={format(value, index)}
          >
            <View
              style={{
                height: value > 0 ? Math.max(2, (value / max) * height) : 1,
                backgroundColor: value > 0 ? color : theme.colors.border,
                borderTopLeftRadius: 3,
                borderTopRightRadius: 3,
              }}
            />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row", gap: 2 }}>
        {labels.map((label, index) => (
          <View key={index} style={{ flex: 1, overflow: "visible" }}>
            {label ? (
              // Wider than its column on purpose. React Native Web caps one-line text at 100% of the parent without maxWidth.
              <Text numberOfLines={1} style={{ ...muted, width: 40, maxWidth: 40 }}>
                {label}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

/** Horizontal bars, longest first, with a value text beside each. */
export function Bars({
  theme,
  rows,
  color,
  empty,
}: {
  theme: PluginTheme;
  rows: ReadonlyArray<{ label: string; value: number; text: string }>;
  color: string;
  empty: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <Text style={{ color: theme.colors.foregroundMuted, fontSize: fontSize(theme, "sm") }}>{empty}</Text>;
  return (
    <View style={{ gap: 10 }}>
      {rows.map((row) => (
        <View key={row.label} accessible accessibilityLabel={`${row.label}: ${row.text}`} style={{ gap: 4 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, color: theme.colors.foreground, fontSize: fontSize(theme, "sm") }}>
              {row.label}
            </Text>
            <Text style={{ color: theme.colors.foregroundMuted, fontSize: fontSize(theme, "sm") }}>{row.text}</Text>
          </View>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.colors.surface2, overflow: "hidden" }}>
            <View style={{ width: `${(row.value / max) * 100}%`, height: 6, borderRadius: 3, backgroundColor: color }} />
          </View>
        </View>
      ))}
    </View>
  );
}
