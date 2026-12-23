import { type PluginSurfaceProps, useRpc, useSettings } from "@getpaseo/plugin/client";
import {
  Loading,
  SettingsAction,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";
import {
  type DetailLevel,
  isAllowedDirectory,
  type JournalSettings,
  journalSettings,
  RETENTION_CHOICES,
  recordingOf,
  type SignalGroup,
  SIGNAL_GROUPS,
} from "../shared/settings.ts";
import { pruneRpc } from "../shared/stats.ts";
import { fontSize } from "./charts.tsx";

const LEVELS: ReadonlyArray<{ value: DetailLevel; label: string }> = [
  { value: "detailed", label: "Detailed: everything" },
  { value: "compact", label: "Compact: your signals and agent turns" },
  { value: "minimal", label: "Minimal: only your signals, no prompt text" },
  { value: "custom", label: "Custom" },
];

const SIGNALS: Record<SignalGroup, { label: string; hint: string }> = {
  agents: { label: "Agents", hint: "Agents created, closed and archived" },
  turns: { label: "Agent turns", hint: "When each turn started and ended, and how" },
  prompts: { label: "Prompts", hint: "Prompts you typed: when and how long" },
  permissions: { label: "Permissions", hint: "Permission requests and your answers" },
  workspaces: { label: "Workspaces", hint: "Workspaces created and archived" },
  focus: { label: "Focus periods", hint: "/focus starts and stops" },
};

function retentionLabel(days: number): string {
  if (days === 0) return "Keep forever";
  if (days % 365 === 0) return days === 365 ? "1 year" : `${days / 365} years`;
  return `${days} days`;
}

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(journalSettings);
  const muted = { color: theme.colors.foregroundMuted, fontSize: fontSize(theme, "sm") };

  if (settings.status === "loading") return <Loading />;
  if (settings.status === "error" || settings.status === "invalid") {
    return (
      <ScrollView contentContainerStyle={{ gap: 16 }}>
        <SettingsSection title="Activity journal">
          <SettingsRow label="The settings could not be read" hint={settings.error} />
          <SettingsAction label="Start over" hint="Restores the defaults." actionLabel="Reset" onPress={() => void settings.reset()} />
        </SettingsSection>
      </ScrollView>
    );
  }
  return (
    <Form
      values={settings.values}
      saving={settings.saving}
      saveError={settings.saveError}
      save={(values) => settings.save(values, settings.revision)}
      muted={muted}
    />
  );
}

function Form({
  values,
  saving,
  saveError,
  save,
  muted,
}: {
  values: JournalSettings;
  saving: boolean;
  saveError: string | null;
  save: (values: JournalSettings) => Promise<boolean>;
  muted: { color: string; fontSize: number };
}) {
  const toast = useToast();
  const prune = useRpc(pruneRpc);
  const [directory, setDirectory] = useState(values.directory);
  const recording = recordingOf(values);
  const directoryError = isAllowedDirectory(directory) ? null : "Use an absolute path, a path starting with ~, or leave it empty.";
  const directoryChanged = directory.trim() !== values.directory.trim();

  const update = (patch: Partial<JournalSettings>) => void save({ ...values, ...patch });

  // Changing one switch turns the level into "custom", starting from what the level recorded.
  const setSignal = (group: SignalGroup, on: boolean) =>
    update({ level: "custom", signals: { ...recording.signals, [group]: on }, promptExcerpts: recording.promptExcerpts });

  const retentionOptions = [...new Set<number>([...RETENTION_CHOICES, values.retentionDays])]
    .sort((a, b) => (a === 0 ? -1 : b === 0 ? 1 : a - b))
    .map((days) => ({ value: String(days), label: retentionLabel(days) }));

  const cleanUp = async () => {
    try {
      const { deleted } = await prune({});
      toast.show(deleted.length === 0 ? "Nothing has expired." : `Deleted ${deleted.join(", ")}.`, { variant: "success" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <ScrollView contentContainerStyle={{ gap: 24 }}>
      <SettingsSection title="What to record">
        <SettingsSelect
          label="Detail"
          hint="Time trackers need at least your prompts, permission answers and focus periods: every level keeps them."
          value={values.level}
          options={LEVELS}
          onValueChange={(level) => update({ level })}
          disabled={saving}
        />
        {SIGNAL_GROUPS.map((group) => (
          <SettingsSwitch
            key={group}
            label={SIGNALS[group].label}
            hint={SIGNALS[group].hint}
            value={recording.signals[group]}
            onValueChange={(on) => setSignal(group, on)}
            disabled={saving}
          />
        ))}
        <SettingsSwitch
          label="Prompt text"
          hint="Keep the first 160 characters of each prompt. Off records only the length."
          value={recording.promptExcerpts}
          onValueChange={(on) => update({ level: "custom", signals: recording.signals, promptExcerpts: on })}
          disabled={saving || !recording.signals.prompts}
        />
      </SettingsSection>

      <SettingsSection title="Storage">
        <SettingsInput
          label="Folder"
          hint="Empty: activity-journal in the Paseo home (PASEO_HOME, or ~/.paseo). Other programs that read the journal look there."
          placeholder="Default folder"
          initialValue={values.directory}
          onChangeText={setDirectory}
          error={directoryError}
          disabled={saving}
        />
        <SettingsAction
          label="Use this folder"
          hint="New lines go to the new folder. Files already written stay where they are."
          actionLabel="Apply"
          onPress={() => update({ directory: directory.trim() })}
          disabled={saving || !directoryChanged || directoryError !== null}
        />
        <SettingsSelect
          label="Keep journal files for"
          hint="A month file is deleted once its whole month is older than this. Checked at start and every 6 hours."
          value={String(values.retentionDays)}
          options={retentionOptions}
          onValueChange={(days) => update({ retentionDays: Number(days) })}
          disabled={saving}
        />
        <SettingsAction
          label="Clean up now"
          hint="Deletes the expired month files right away."
          actionLabel="Clean up"
          onPress={() => void cleanUp()}
          disabled={saving || values.retentionDays === 0}
        />
      </SettingsSection>

      {saveError ? (
        <View>
          <Text style={muted}>Not saved: {saveError}</Text>
        </View>
      ) : null}
    </ScrollView>
  );
}
