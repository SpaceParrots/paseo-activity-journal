import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { journalLineSchema, type JournalLine } from "../shared/journal.ts";
import { DEFAULT_SETTINGS, groupOf, recordingOf, type JournalSettings, type Recording } from "../shared/settings.ts";

/** Folder name of the journal inside the Paseo home. */
const JOURNAL_DIR = "activity-journal";

/** A month file: `YYYY-MM.jsonl`. Nothing else in the folder is ever read or deleted. */
const MONTH_FILE = /^(\d{4})-(\d{2})\.jsonl$/;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The Paseo home of this daemon: `PASEO_HOME` when set, otherwise `~/.paseo`. */
export function defaultPaseoHome(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.PASEO_HOME?.trim();
  return configured ? path.resolve(configured) : path.join(os.homedir(), ".paseo");
}

/** The default journal folder: `<Paseo home>/activity-journal`. */
export function defaultJournalDir(env: NodeJS.ProcessEnv = process.env): string {
  return path.join(defaultPaseoHome(env), JOURNAL_DIR);
}

/** The folder the `directory` setting names: empty for the default, `~` for the user's home. */
export function resolveDirectory(setting: string, env: NodeJS.ProcessEnv = process.env, home: string = os.homedir()): string {
  const text = setting.trim();
  if (text === "") return defaultJournalDir(env);
  if (text === "~") return home;
  if (text.startsWith("~/") || text.startsWith("~\\")) return path.join(home, text.slice(2));
  return path.resolve(text);
}

function monthKey(t: Date): string {
  return t.toISOString().slice(0, 7);
}

/** Journal file for the UTC month of `t`: `<dir>/<YYYY-MM>.jsonl`. */
export function journalPath(t: Date, dir: string = defaultJournalDir()): string {
  return path.join(dir, `${monthKey(t)}.jsonl`);
}

/** True when `file` exists, is not empty and its last byte is not a newline (a line torn by a crash). */
function endsTorn(file: string): boolean {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    return false;
  }
  try {
    const { size } = fs.fstatSync(fd);
    if (size === 0) return false;
    const last = Buffer.alloc(1);
    fs.readSync(fd, last, 0, 1, size - 1);
    return last[0] !== 0x0a;
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Validates `line` and appends it to the month file of its `t`, creating the folder.
 * A torn last line is closed first, so it cannot swallow the new line.
 */
export function appendLine(line: JournalLine, dir: string = defaultJournalDir()): void {
  const valid = journalLineSchema.parse(line);
  const file = journalPath(new Date(valid.t), dir);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const prefix = endsTorn(file) ? "\n" : "";
  fs.appendFileSync(file, `${prefix}${JSON.stringify(valid)}\n`);
}

function parseLine(text: string): JournalLine | null {
  if (text.trim() === "") return null;
  try {
    const parsed = journalLineSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Month starts (UTC) from the month of `since` through the month of `until`. */
function monthsTouched(since: Date, until: Date): Date[] {
  const months: Date[] = [];
  const last = Date.UTC(until.getUTCFullYear(), until.getUTCMonth(), 1);
  let cursor = new Date(Date.UTC(since.getUTCFullYear(), since.getUTCMonth(), 1));
  while (cursor.getTime() <= last) {
    months.push(cursor);
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
  }
  return months;
}

/**
 * Lines with `since <= t < until`, in file order across the month files the range touches.
 * Lines that are not JSON or do not match the journal schema are skipped.
 */
export function readRange(since: Date, until: Date, dir: string = defaultJournalDir()): JournalLine[] {
  const from = since.getTime();
  const to = until.getTime();
  const lines: JournalLine[] = [];
  for (const month of monthsTouched(since, until)) {
    const file = journalPath(month, dir);
    if (!fs.existsSync(file)) continue;
    for (const text of fs.readFileSync(file, "utf8").split("\n")) {
      const line = parseLine(text);
      if (!line) continue;
      const t = Date.parse(line.t);
      if (t >= from && t < to) lines.push(line);
    }
  }
  return lines;
}

export type MonthFile = { name: string; month: string; bytes: number };

/** The month files in `dir`, oldest first. A missing folder has none. */
export function monthFiles(dir: string): MonthFile[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const files: MonthFile[] = [];
  for (const name of names.filter((n) => MONTH_FILE.test(n)).sort()) {
    try {
      const stat = fs.statSync(path.join(dir, name));
      if (stat.isFile()) files.push({ name, month: name.slice(0, 7), bytes: stat.size });
    } catch {
      // Removed between listing and stat: nothing to report.
    }
  }
  return files;
}

/** The first moment after the UTC month of a `YYYY-MM.jsonl` file name. */
function monthEnd(name: string): number {
  const match = MONTH_FILE.exec(name);
  if (!match) return Number.POSITIVE_INFINITY;
  return Date.UTC(Number(match[1]), Number(match[2]), 1);
}

/**
 * Deletes the month files whose whole month lies more than `retentionDays` before `now`, and
 * returns their names. Lines inside a kept file are never rewritten, so a month is kept until its
 * last day has expired. `retentionDays` 0 deletes nothing.
 */
export function pruneMonths(dir: string, retentionDays: number, now: Date): string[] {
  if (retentionDays <= 0) return [];
  const cutoff = now.getTime() - retentionDays * DAY_MS;
  const deleted: string[] = [];
  for (const file of monthFiles(dir)) {
    if (monthEnd(file.name) > cutoff) continue;
    fs.rmSync(path.join(dir, file.name), { force: true });
    deleted.push(file.name);
  }
  return deleted;
}

export type JournalConfig = { dir: string; recording: Recording; retentionDays: number; level: JournalSettings["level"] };

/** The journal configuration the settings describe. */
export function configOf(settings: JournalSettings, env: NodeJS.ProcessEnv = process.env): JournalConfig {
  return {
    dir: resolveDirectory(settings.directory, env),
    recording: recordingOf(settings),
    retentionDays: settings.retentionDays,
    level: settings.level,
  };
}

/** The journal of this daemon, following the current settings. */
export class Journal {
  #config: JournalConfig;

  constructor(config: JournalConfig = configOf(DEFAULT_SETTINGS)) {
    this.#config = config;
  }

  get config(): JournalConfig {
    return this.#config;
  }

  configure(config: JournalConfig): void {
    this.#config = config;
  }

  /** Whether the settings ask for lines of this kind. */
  records(kind: JournalLine["kind"]): boolean {
    return this.#config.recording.signals[groupOf(kind)];
  }

  /** Appends `line` unless its kind is switched off; drops the prompt text when excerpts are off. */
  append(line: JournalLine): boolean {
    if (!this.records(line.kind)) return false;
    const { excerpt, ...rest } = line;
    const kept = this.#config.recording.promptExcerpts && excerpt !== undefined ? { ...rest, excerpt } : rest;
    appendLine(kept, this.#config.dir);
    return true;
  }

  read(since: Date, until: Date): JournalLine[] {
    return readRange(since, until, this.#config.dir);
  }

  prune(now: Date): string[] {
    return pruneMonths(this.#config.dir, this.#config.retentionDays, now);
  }

  files(): MonthFile[] {
    return monthFiles(this.#config.dir);
  }
}
