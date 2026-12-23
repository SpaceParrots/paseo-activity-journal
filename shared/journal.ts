import { z } from "zod";

/** Every kind of line the journal holds. */
export const JOURNAL_KINDS = [
  "agent.create",
  "agent.close",
  "agent.archive",
  "turn.start",
  "turn.end",
  "prompt",
  "permission.request",
  "permission.resolve",
  "workspace.create",
  "workspace.archive",
  "focus.start",
  "focus.stop",
] as const;

export const FOCUS_KINDS = ["spec", "review", "test", "research"] as const;

export const TURN_OUTCOMES = ["completed", "failed", "canceled"] as const;

/** A prompt line keeps the first this many characters of the user message. */
export const EXCERPT_CHARS = 160;

/** One line of the activity journal. Readers outside Paseo depend on it: change it only with a new `v`. */
export type JournalLine = {
  v: 1;
  /** ISO time from the plugin's own clock at the moment of the hook. */
  t: string;
  /** os.hostname() of the daemon machine. */
  host: string;
  kind: (typeof JOURNAL_KINDS)[number];
  agentId?: string;
  parentAgentId?: string | null;
  workspaceId?: string | null;
  cwd?: string;
  provider?: string;
  background?: boolean;
  title?: string | null;
  turnId?: string | null;
  outcome?: (typeof TURN_OUTCOMES)[number];
  /** Kind "prompt": time of the turn start that the user message opened. */
  promptAt?: string;
  /** Kind "prompt": length of the user message. */
  chars?: number;
  /** Kind "prompt": first EXCERPT_CHARS characters of the user message. */
  excerpt?: string;
  /** Kind "prompt": ids of the user message, when the provider reports them. */
  messageId?: string;
  clientMessageId?: string;
  /** tool | plan | question | mode | other */
  permissionKind?: string;
  focus?: { kind: (typeof FOCUS_KINDS)[number]; note?: string };
};

export const journalLineSchema = z.object({
  v: z.literal(1),
  t: z.iso.datetime(),
  host: z.string(),
  kind: z.enum(JOURNAL_KINDS),
  agentId: z.string().optional(),
  parentAgentId: z.string().nullable().optional(),
  workspaceId: z.string().nullable().optional(),
  cwd: z.string().optional(),
  provider: z.string().optional(),
  background: z.boolean().optional(),
  title: z.string().nullable().optional(),
  turnId: z.string().nullable().optional(),
  outcome: z.enum(TURN_OUTCOMES).optional(),
  promptAt: z.iso.datetime().optional(),
  chars: z.number().int().nonnegative().optional(),
  excerpt: z.string().optional(),
  messageId: z.string().optional(),
  clientMessageId: z.string().optional(),
  permissionKind: z.string().optional(),
  focus: z.object({ kind: z.enum(FOCUS_KINDS), note: z.string().optional() }).optional(),
}) satisfies z.ZodType<JournalLine>;
