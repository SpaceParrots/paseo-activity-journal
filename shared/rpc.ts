import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { FOCUS_NOTE_MAX_CHARS } from "./focus.ts";
import { FOCUS_KINDS, journalLineSchema } from "./journal.ts";

/** A journal read covers at most this many days, so one call cannot load years of files. */
export const MAX_READ_DAYS = 400;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Why a read range is not allowed, or null when it is. */
export function readRangeError(since: Date, until: Date): string | null {
  if (since.getTime() > until.getTime()) return "since must not be after until";
  if (until.getTime() - since.getTime() > MAX_READ_DAYS * DAY_MS) {
    return `a journal read covers at most ${MAX_READ_DAYS} days`;
  }
  return null;
}

const target = {
  workspaceId: z.string().min(1).optional(),
  agentId: z.string().min(1).optional(),
};

/**
 * Starts or stops a focus period; the daemon stamps the time and appends focus.start or focus.stop.
 * `closed` names the focus this call ended: the one stopped, or the one a new start replaced.
 */
export const focusRpc = defineRpc({
  name: "activity.focus",
  input: z.discriminatedUnion("action", [
    z.object({
      action: z.literal("start"),
      kind: z.enum(FOCUS_KINDS),
      note: z.string().max(FOCUS_NOTE_MAX_CHARS).optional(),
      ...target,
    }),
    z.object({ action: z.literal("stop"), ...target }),
  ]),
  output: z.object({
    ok: z.literal(true),
    line: journalLineSchema,
    closed: z.object({ kind: z.enum(FOCUS_KINDS), minutes: z.number().int().nonnegative() }).optional(),
  }),
});

/** Journal lines with `since <= t < until`, read from the daemon host's journal files. */
export const journalReadRpc = defineRpc({
  name: "activity.journal.read",
  input: z
    .object({ since: z.iso.datetime(), until: z.iso.datetime() })
    .superRefine(({ since, until }, ctx) => {
      const error = readRangeError(new Date(since), new Date(until));
      if (error) ctx.addIssue({ code: "custom", message: error, path: ["until"] });
    }),
  output: z.object({ lines: z.array(journalLineSchema) }),
});
