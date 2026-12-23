import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { FocusKind } from "../shared/focus.ts";
import type { JournalLine } from "../shared/journal.ts";
import { readRangeError, type focusRpc, type journalReadRpc } from "../shared/rpc.ts";

export type FocusDeps = {
  append: (line: JournalLine) => void;
  now: () => Date;
  host: string;
  /** Resolves once the settings are loaded. */
  ready?: Promise<unknown>;
  /** Whether lines of this kind are recorded; without it every kind is. */
  records?: (kind: JournalLine["kind"]) => boolean;
};

export const FOCUS_OFF = "Focus periods are switched off in the Activity journal settings.";

/** Open-focus key for calls without a workspace. */
const NO_WORKSPACE = "none";

const MINUTE_MS = 60 * 1000;

const NOTHING_OPEN = "No focus is running in this workspace.";

type OpenFocus = { kind: FocusKind; startedAt: Date };

type ClosedFocus = { kind: FocusKind; minutes: number };

/** Directory of the workspace, or undefined when Paseo cannot resolve it. */
async function workspaceCwd(context: PluginHandlerContext, workspaceId: string): Promise<string | undefined> {
  try {
    const workspace = await context.paseo.workspaces.ref(workspaceId).refresh();
    return workspace?.workspaceDirectory || undefined;
  } catch (error) {
    console.error(
      `[paseo-activity-journal] resolving workspace ${workspaceId} failed:`,
      error instanceof Error ? error.message : error,
    );
    return undefined;
  }
}

function closedFocus(open: OpenFocus, at: Date): ClosedFocus {
  const minutes = Math.round((at.getTime() - open.startedAt.getTime()) / MINUTE_MS);
  return { kind: open.kind, minutes: Math.max(0, minutes) };
}

/**
 * Handler for `activity.focus`: appends focus.start or focus.stop with the daemon's clock.
 * It keeps one open focus per workspace in memory: a second start first stops the open one, and
 * a stop with nothing open is rejected. Open focus periods do not survive a plugin reload.
 */
export function focusHandler(deps: FocusDeps) {
  const openByWorkspace = new Map<string, OpenFocus>();

  return async (
    input: RpcInput<typeof focusRpc>,
    context: PluginHandlerContext,
  ): Promise<RpcOutput<typeof focusRpc>> => {
    await deps.ready;
    if (deps.records && !deps.records("focus.start")) throw new Error(FOCUS_OFF);
    const cwd = input.workspaceId ? await workspaceCwd(context, input.workspaceId) : undefined;

    // From here on nothing awaits, so the open-focus map cannot change under this call.
    const key = input.workspaceId ?? NO_WORKSPACE;
    const open = openByWorkspace.get(key);
    if (input.action === "stop" && !open) throw new Error(NOTHING_OPEN);

    const now = deps.now();
    const base = {
      v: 1 as const,
      t: now.toISOString(),
      host: deps.host,
      ...(input.workspaceId ? { workspaceId: input.workspaceId } : {}),
      ...(input.agentId ? { agentId: input.agentId } : {}),
      ...(cwd ? { cwd } : {}),
    };

    let closed: ClosedFocus | undefined;
    let stop: JournalLine | undefined;
    if (open) {
      stop = { ...base, kind: "focus.stop" };
      deps.append(stop);
      openByWorkspace.delete(key);
      closed = closedFocus(open, now);
    }
    if (input.action === "stop") {
      if (!stop || !closed) throw new Error(NOTHING_OPEN);
      return { ok: true, line: stop, closed };
    }

    const start: JournalLine = {
      ...base,
      kind: "focus.start",
      focus: { kind: input.kind, ...(input.note ? { note: input.note } : {}) },
    };
    deps.append(start);
    openByWorkspace.set(key, { kind: input.kind, startedAt: now });
    return closed ? { ok: true, line: start, closed } : { ok: true, line: start };
  };
}

/** Handler for `activity.journal.read`; `read` returns the lines of the current journal folder. */
export function journalReadHandler(read: (since: Date, until: Date) => JournalLine[], ready?: Promise<unknown>) {
  return async (input: RpcInput<typeof journalReadRpc>): Promise<RpcOutput<typeof journalReadRpc>> => {
    await ready;
    const since = new Date(input.since);
    const until = new Date(input.until);
    const error = readRangeError(since, until);
    if (error) throw new Error(error);
    return { lines: read(since, until) };
  };
}
