import { FOCUS_KINDS } from "./journal.ts";

export type FocusKind = (typeof FOCUS_KINDS)[number];

/** A focus note longer than this is rejected, so the journal keeps short labels only. */
export const FOCUS_NOTE_MAX_CHARS = 200;

export const FOCUS_ARGUMENT_HINT = `${FOCUS_KINDS.join("|")} [note] | stop`;

export type FocusArgs = { action: "start"; kind: FocusKind; note?: string } | { action: "stop" } | { error: string };

const USAGE = `Use /focus ${FOCUS_KINDS.join(", ")} or stop, for example "/focus review PR 12".`;

function isFocusKind(word: string): word is FocusKind {
  return (FOCUS_KINDS as readonly string[]).includes(word);
}

/** Parses the text after `/focus`: a kind with an optional note, or `stop`. */
export function parseFocusArgs(args: string): FocusArgs {
  const text = args.trim();
  if (text === "") return { error: `Name a focus. ${USAGE}` };
  const [first] = text.split(/\s+/, 1);
  const word = first.toLowerCase();
  const note = text.slice(first.length).trim();
  if (word === "stop") return note === "" ? { action: "stop" } : { error: `/focus stop takes no note. ${USAGE}` };
  if (!isFocusKind(word)) return { error: `Unknown focus "${first}". ${USAGE}` };
  if (note.length > FOCUS_NOTE_MAX_CHARS) return { error: `Keep the note under ${FOCUS_NOTE_MAX_CHARS} characters.` };
  return note === "" ? { action: "start", kind: word } : { action: "start", kind: word, note };
}
