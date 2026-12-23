import type {
  PluginHookAgent,
  PluginHookContext,
  PluginHookEvents,
  PluginHookWorkspace,
  PluginServerContext,
} from "@getpaseo/plugin/server";
import { EXCERPT_CHARS, type JournalLine } from "../shared/journal.ts";

/** `background` is reported by Paseo 0.16 and later; older hosts leave it out. */
type HookAgent = PluginHookAgent & { background?: boolean };

export type HookDeps = {
  append: (line: JournalLine) => void;
  now: () => Date;
  host: string;
  /** Resolves once the settings are loaded; hooks wait for it, so no line uses stale settings. */
  ready?: Promise<unknown>;
  /** Whether lines of this kind are recorded; without it every kind is. */
  records?: (kind: JournalLine["kind"]) => boolean;
};

export type PromptFields = Required<Pick<JournalLine, "chars" | "excerpt" | "promptAt">> & { kind: "prompt" };

type UserMessage = { text: string; messageId?: string; clientMessageId?: string };

/**
 * Last turns of an agent, as whole turns. Three turns, so the user message of an ended turn is
 * still found when follow-up turns started before its end notification arrived.
 */
const LAST_TURNS = { direction: "tail", limit: 3, wholeTurns: true } as const;

/** Turn starts that never got an end notification are dropped after this long. */
const TURN_START_TTL_MS = 24 * 60 * 60 * 1000;

/** A turn started by another agent or by a background agent is not a human prompt. */
function startedByAgent(agent: HookAgent): boolean {
  return Boolean(agent.parentAgentId) || agent.background === true;
}

/** Prompt fields for a human turn, or null when another agent or a background agent started it. */
export function promptLine(agent: HookAgent, turnStartedAt: string, userText: string): PromptFields | null {
  if (startedByAgent(agent)) return null;
  return {
    kind: "prompt",
    chars: userText.length,
    excerpt: userText.slice(0, EXCERPT_CHARS),
    promptAt: turnStartedAt,
  };
}

function agentFields(agent: HookAgent): Partial<JournalLine> {
  return {
    agentId: agent.id,
    parentAgentId: agent.parentAgentId,
    workspaceId: agent.workspaceId,
    cwd: agent.cwd,
    provider: agent.provider,
    title: agent.title,
    ...(typeof agent.background === "boolean" ? { background: agent.background } : {}),
  };
}

function workspaceFields(workspace: PluginHookWorkspace): Partial<JournalLine> {
  return { workspaceId: workspace.id, cwd: workspace.cwd, title: workspace.name };
}

function messageIds(message: UserMessage): Partial<JournalLine> {
  return {
    ...(message.messageId ? { messageId: message.messageId } : {}),
    ...(message.clientMessageId ? { clientMessageId: message.clientMessageId } : {}),
  };
}

function turnKey(agentId: string, turnId: string | null): string {
  return turnId === null ? agentId : `${agentId}:${turnId}`;
}

async function userMessageOf(agentId: string, turnId: string, context: PluginHookContext): Promise<UserMessage | null> {
  const page = await context.paseo.agents.ref(agentId).timeline.refetch(LAST_TURNS);
  for (const entry of page.entries) {
    if (entry.turnId === turnId && entry.item.type === "user_message") return entry.item;
  }
  return null;
}

/** Registers one journal hook per lifecycle event. Returns a cleanup that removes all of them. */
export function registerHooks(server: PluginServerContext, deps: HookDeps): () => void {
  /** Turn start time by `agentId:turnId` (or `agentId` when the host gives no turn id). */
  const turnStarts = new Map<string, string>();
  const removers: Array<() => void> = [];
  const reportedAppendErrors = new Set<string>();

  const write = (kind: JournalLine["kind"], fields: Partial<JournalLine>, t: string = deps.now().toISOString()) => {
    try {
      deps.append({ ...fields, v: 1, t, host: deps.host, kind });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (reportedAppendErrors.has(message)) return;
      reportedAppendErrors.add(message);
      console.error(`[paseo-activity-journal] writing the journal failed: ${message}`);
    }
  };

  const forgetAgent = (agentId: string) => {
    for (const key of turnStarts.keys()) {
      if (key === agentId || key.startsWith(`${agentId}:`)) turnStarts.delete(key);
    }
  };

  const dropStaleStarts = (now: number) => {
    for (const [key, startedAt] of turnStarts) {
      if (now - Date.parse(startedAt) > TURN_START_TTL_MS) turnStarts.delete(key);
    }
  };

  const hook = <Name extends keyof PluginHookEvents>(
    name: Name,
    body: (payload: PluginHookEvents[Name], context: PluginHookContext) => Promise<void>,
  ) => {
    const handler = async (payload: PluginHookEvents[Name], context: PluginHookContext): Promise<void> => {
      try {
        await deps.ready;
        await body(payload, context);
      } catch (error) {
        console.error(`[paseo-activity-journal] ${name} failed:`, error instanceof Error ? error.message : error);
      }
    };
    // addHook's handler type is a mapped conditional that TS cannot resolve for a generic Name.
    removers.push(server.addHook(name, handler as never));
  };

  hook("agent.create.after", async ({ agent }) => write("agent.create", agentFields(agent)));
  hook("agent.close.after", async ({ agent }) => {
    forgetAgent(agent.id);
    write("agent.close", agentFields(agent));
  });
  hook("agent.archive.after", async ({ agent }) => {
    forgetAgent(agent.id);
    write("agent.archive", agentFields(agent));
  });

  hook("agent.turn.before", async ({ agent, turnId }) => {
    const now = deps.now();
    dropStaleStarts(now.getTime());
    const t = now.toISOString();
    turnStarts.set(turnKey(agent.id, turnId), t);
    write("turn.start", { ...agentFields(agent), turnId }, t);
  });
  hook("agent.turn.after", async ({ agent, turnId, outcome }, context) => {
    const key = turnKey(agent.id, turnId);
    const startedAt = turnStarts.get(key);
    turnStarts.delete(key);
    const end = deps.now().toISOString();
    write("turn.end", { ...agentFields(agent), turnId, outcome: outcome.kind }, end);
    // Without a turn id the user message cannot be matched; without a turn start (plugin loaded
    // mid-turn, or the start was dropped) the prompt time is unknown. Neither gets a prompt line.
    if (startedByAgent(agent) || turnId === null || startedAt === undefined) return;
    // Prompts switched off: do not read the timeline at all.
    if (deps.records && !deps.records("prompt")) return;
    const message = await userMessageOf(agent.id, turnId, context);
    if (message === null) {
      console.debug(`[paseo-activity-journal] no user message found for turn ${turnId} of agent ${agent.id}`);
      return;
    }
    const prompt = promptLine(agent, startedAt, message.text);
    if (prompt) write("prompt", { ...agentFields(agent), turnId, ...messageIds(message), ...prompt }, end);
  });

  hook("agent.permission.before", async ({ agent, request }) =>
    write("permission.request", { ...agentFields(agent), permissionKind: request.kind }),
  );
  hook("agent.permission.after", async ({ agent }) => write("permission.resolve", agentFields(agent)));

  hook("workspace.create.after", async ({ workspace }) => write("workspace.create", workspaceFields(workspace)));
  hook("workspace.archive.after", async ({ workspace }) => write("workspace.archive", workspaceFields(workspace)));

  return () => {
    for (const remove of removers.splice(0)) remove();
  };
}
