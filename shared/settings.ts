import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import type { JournalLine } from "./journal.ts";

/** How much the journal records. `custom` uses the individual switches in `signals`. */
export const DETAIL_LEVELS = ["detailed", "compact", "minimal", "custom"] as const;
export type DetailLevel = (typeof DETAIL_LEVELS)[number];

/** Groups of journal kinds that can be switched on and off together. */
export const SIGNAL_GROUPS = ["agents", "turns", "prompts", "permissions", "workspaces", "focus"] as const;
export type SignalGroup = (typeof SIGNAL_GROUPS)[number];

export type Signals = Record<SignalGroup, boolean>;

/** What the journal records: the groups and whether prompt lines keep their first characters. */
export type Recording = { signals: Signals; promptExcerpts: boolean };

/** Retention is at most ten years; 0 keeps the journal forever. */
export const MAX_RETENTION_DAYS = 3650;

const ALL_ON: Signals = { agents: true, turns: true, prompts: true, permissions: true, workspaces: true, focus: true };

/**
 * The fixed levels. Minimal keeps only what a person did (prompts, permission answers, focus
 * periods) and no prompt text; compact adds when agents worked; detailed records everything.
 */
export const PRESETS: Record<Exclude<DetailLevel, "custom">, Recording> = {
  detailed: { signals: ALL_ON, promptExcerpts: true },
  compact: {
    signals: { agents: false, turns: true, prompts: true, permissions: true, workspaces: false, focus: true },
    promptExcerpts: true,
  },
  minimal: {
    signals: { agents: false, turns: false, prompts: true, permissions: true, workspaces: false, focus: true },
    promptExcerpts: false,
  },
};

/** The group a journal kind belongs to. */
export function groupOf(kind: JournalLine["kind"]): SignalGroup {
  if (kind.startsWith("agent.")) return "agents";
  if (kind.startsWith("turn.")) return "turns";
  if (kind === "prompt") return "prompts";
  if (kind.startsWith("permission.")) return "permissions";
  if (kind.startsWith("workspace.")) return "workspaces";
  return "focus";
}

/** An absolute path on Linux, macOS or Windows, or one starting with `~`. Empty means the default. */
export function isAllowedDirectory(value: string): boolean {
  const text = value.trim();
  return text === "" || text.startsWith("/") || text.startsWith("~") || /^[A-Za-z]:[\\/]/.test(text) || text.startsWith("\\\\");
}

const signalsSchema = z.object({
  agents: z.boolean().default(true),
  turns: z.boolean().default(true),
  prompts: z.boolean().default(true),
  permissions: z.boolean().default(true),
  workspaces: z.boolean().default(true),
  focus: z.boolean().default(true),
});

export const settingsSchema = z.object({
  /** Folder of the journal files; empty for `<Paseo home>/activity-journal`. */
  directory: z
    .string()
    .max(1000)
    .default("")
    .refine(isAllowedDirectory, "Use an absolute path, a path starting with ~, or leave it empty for the default."),
  /** Month files whose whole month is older than this many days are deleted; 0 keeps everything. */
  retentionDays: z.number().int().min(0).max(MAX_RETENTION_DAYS).default(0),
  level: z.enum(DETAIL_LEVELS).default("detailed"),
  /** Used when `level` is `custom`. */
  signals: signalsSchema.default(ALL_ON),
  /** Used when `level` is `custom`. */
  promptExcerpts: z.boolean().default(true),
});

export type JournalSettings = z.output<typeof settingsSchema>;

export const DEFAULT_SETTINGS: JournalSettings = settingsSchema.parse({});

/** Shared by every client of the host, read by the daemon. */
export const journalSettings = defineSettings({
  id: "journal",
  scope: "host",
  version: 1,
  schema: settingsSchema,
});

/** What the settings ask the journal to record. */
export function recordingOf(settings: JournalSettings): Recording {
  if (settings.level === "custom") return { signals: settings.signals, promptExcerpts: settings.promptExcerpts };
  return PRESETS[settings.level];
}

/** Retention choices offered in the settings screen. */
export const RETENTION_CHOICES = [0, 30, 90, 180, 365, 730] as const;
