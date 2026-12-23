import os from "node:os";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { focusHandler, journalReadHandler } from "./server/focus.ts";
import { registerHooks } from "./server/hooks.ts";
import { configOf, Journal } from "./server/journal.ts";
import { computeStats, namedProjects, rankShares, statsWindow } from "./server/stats.ts";
import { focusRpc, journalReadRpc } from "./shared/rpc.ts";
import { journalSettings, type JournalSettings } from "./shared/settings.ts";
import { pruneRpc, statsRpc } from "./shared/stats.ts";

/** How often expired month files are looked for while the daemon runs. */
const PRUNE_EVERY_MS = 6 * 60 * 60 * 1000;

/** How long hooks wait for the settings before they fall back to the defaults. */
const SETTINGS_WAIT_MS = 5000;

const LOG = "[paseo-activity-journal]";

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default function contribute(server: PluginServerContext) {
  const journal = new Journal();
  const settings = server.registerSettings(journalSettings);

  const prune = (): string[] => {
    const deleted = journal.prune(new Date());
    if (deleted.length > 0) console.log(`${LOG} deleted expired journal files: ${deleted.join(", ")}`);
    return deleted;
  };
  const pruneQuietly = () => {
    try {
      prune();
    } catch (error) {
      console.error(`${LOG} cleaning up the journal failed: ${message(error)}`);
    }
  };

  const apply = (state: { status: "ready"; values: JournalSettings } | { status: "invalid"; error: string }) => {
    if (state.status === "invalid") {
      // Keep the settings in use: a broken document must not switch the journal elsewhere.
      console.error(`${LOG} the settings are invalid, keeping the previous ones: ${state.error}`);
      return;
    }
    journal.configure(configOf(state.values));
    pruneQuietly();
  };

  // Hooks and RPCs wait for this, so nothing is written with the defaults before the settings load.
  // A read that never answers must not stop the journal: after SETTINGS_WAIT_MS the defaults apply
  // until the settings arrive.
  let waitTimer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    waitTimer = setTimeout(() => {
      console.error(`${LOG} the settings did not load within ${SETTINGS_WAIT_MS} ms, using the defaults for now`);
      resolve();
    }, SETTINGS_WAIT_MS);
    waitTimer.unref?.();
  });
  const loaded = settings.read().then(apply, (error: unknown) => {
    console.error(`${LOG} reading the settings failed, using the defaults: ${message(error)}`);
  });
  const ready = Promise.race([loaded, timeout]).finally(() => clearTimeout(waitTimer));
  const stopSettings = settings.subscribe(apply);
  const timer = setInterval(pruneQuietly, PRUNE_EVERY_MS);
  timer.unref?.();

  const deps = {
    append: (line: Parameters<Journal["append"]>[0]) => {
      journal.append(line);
    },
    now: () => new Date(),
    host: os.hostname(),
    ready,
    records: (kind: Parameters<Journal["records"]>[0]) => journal.records(kind),
  };

  server.handle(focusRpc, focusHandler(deps));
  server.handle(
    journalReadRpc,
    journalReadHandler((since, until) => journal.read(since, until), ready),
  );

  /** Project names by workspace id; archived workspaces stay unknown (null). */
  const projectNames = new Map<string, string | null>();
  server.handle(statsRpc, async ({ days, utcOffsetMinutes }, context) => {
    await ready;
    const window = statsWindow(new Date(), days, utcOffsetMinutes);
    const raw = computeStats(journal.read(window.since, window.until), window);
    const projects = await namedProjects(raw.workspaces, async (workspaceId) => {
      if (projectNames.has(workspaceId)) return projectNames.get(workspaceId) ?? null;
      const workspace = await context.paseo.workspaces
        .ref(workspaceId)
        .refresh()
        .catch(() => null);
      const name = workspace?.projectDisplayName || null;
      projectNames.set(workspaceId, name);
      return name;
    });
    const files = journal.files();
    const { workspaces: _workspaces, providers, ...rest } = raw;
    return {
      ...rest,
      projects,
      providers: rankShares(providers, 8),
      journal: {
        directory: journal.config.dir,
        level: journal.config.level,
        retentionDays: journal.config.retentionDays,
        files: files.length,
        bytes: files.reduce((sum, f) => sum + f.bytes, 0),
        oldestMonth: files[0]?.month ?? null,
      },
    };
  });
  server.handle(pruneRpc, async () => {
    await ready;
    return { deleted: prune() };
  });

  const stopHooks = registerHooks(server, deps);
  return () => {
    clearInterval(timer);
    clearTimeout(waitTimer);
    stopSettings();
    stopHooks();
  };
}
