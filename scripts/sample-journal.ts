/**
 * Writes a year of made-up journal files, for screenshots of the Activity screen without private data.
 * Usage: node scripts/sample-journal.ts <empty journal folder> <folder the sample projects live in>
 */
import fs from "node:fs";
import path from "node:path";
import { journalLineSchema, type JournalLine } from "../shared/journal.ts";

const [target, projectsRoot] = process.argv.slice(2);
if (!target || !projectsRoot) throw new Error("Usage: node scripts/sample-journal.ts <journal folder> <projects folder>");
fs.mkdirSync(target, { recursive: true });
// Never mix made-up lines into a real journal.
if (fs.readdirSync(target).length > 0) throw new Error(`${target} is not empty`);

const DAYS = 365;
const MINUTE = 60_000;
const HOST = "dev-box";
const PROJECTS = [
  { name: "shop", weight: 5 },
  { name: "api-gateway", weight: 3 },
  { name: "mobile-app", weight: 2 },
  { name: "blog", weight: 1 },
];
const PROVIDERS = [
  { name: "claude", weight: 6 },
  { name: "codex", weight: 3 },
  { name: "opencode", weight: 1 },
];
const HOURS = [0, 0, 0, 0, 0, 0, 0, 2, 7, 11, 12, 9, 3, 6, 11, 12, 10, 7, 3, 2, 3, 2, 1, 0].map((weight, hour) => ({ hour, weight }));
const PROMPTS = ["The CI build fails, fix it.", "Add a test for the empty cart.", "Explain this query plan.", "Rename the endpoint and update the docs."];
const FOCUS = [
  { kind: "review", note: "PR 12", weight: 5 },
  { kind: "spec", note: "checkout flow", weight: 3 },
  { kind: "test", note: "release candidate", weight: 2 },
  { kind: "research", note: "search index", weight: 1 },
] as const;

// Seeded, so two runs on the same day write the same journal.
let seed = 20261223;
const rand = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
function pick<T extends { weight: number }>(options: readonly T[]): T {
  let left = rand() * options.reduce((sum, o) => sum + o.weight, 0);
  return options.find((o) => (left -= o.weight) < 0) ?? options[0];
}

const lines: JournalLine[] = [];
const now = Date.now();
function add(at: number, kind: JournalLine["kind"], fields: Partial<JournalLine>) {
  if (at < now) lines.push(journalLineSchema.parse({ v: 1, t: new Date(at).toISOString(), host: HOST, kind, ...fields }));
}

let id = 0;
for (let ago = DAYS - 1; ago >= 0; ago -= 1) {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - ago);
  const weekend = day.getDay() % 6 === 0;
  const holiday = ago > 150 && ago < 165;
  if (holiday || rand() > (weekend ? 0.25 : 0.95)) continue;

  const ramp = 0.35 + 0.65 * (1 - ago / DAYS);
  const prompts = Math.max(1, Math.round((4 + rand() * 24) * ramp * (weekend ? 0.4 : 1)));
  for (let i = 0; i < prompts; i += 1) {
    const project = pick(PROJECTS);
    const provider = pick(PROVIDERS).name;
    const agent = {
      agentId: `agent-${(id += 1)}`,
      parentAgentId: null,
      workspaceId: `sample-${project.name}`,
      cwd: path.join(projectsRoot, project.name),
      provider,
      background: false,
      title: "Sample task",
    };
    const start = day.getTime() + (pick(HOURS).hour * 60 + rand() * 60) * MINUTE;
    const end = start + (1 + rand() ** 2 * 28) * MINUTE;
    const turnId = `turn-${id}`;
    const excerpt = PROMPTS[id % PROMPTS.length];
    if (rand() < 0.35) add(start - 1000, "agent.create", agent);
    add(start, "turn.start", { ...agent, turnId });
    if (rand() < 0.2) {
      add(start + 20_000, "permission.request", { ...agent, permissionKind: "tool" });
      add(start + 40_000, "permission.resolve", { ...agent, permissionKind: "tool" });
    }
    add(end, "turn.end", { ...agent, turnId, outcome: rand() < 0.02 ? "failed" : "completed" });
    add(end, "prompt", { ...agent, turnId, promptAt: new Date(start).toISOString(), chars: excerpt.length, excerpt });

    // Some turns hand work to a second agent: agent time without a prompt.
    if (rand() < 0.4) {
      const child = { ...agent, agentId: `${agent.agentId}-child`, parentAgentId: agent.agentId };
      add(start + MINUTE, "turn.start", { ...child, turnId: `${turnId}-child` });
      add(end - 1000, "turn.end", { ...child, turnId: `${turnId}-child`, outcome: "completed" });
    }
  }
  if (!weekend && rand() < 0.5) {
    const { kind, note } = pick(FOCUS);
    const project = pick(PROJECTS).name;
    const where = { workspaceId: `sample-${project}`, cwd: path.join(projectsRoot, project), focus: { kind, note } };
    const start = day.getTime() + (13 * 60 + rand() * 120) * MINUTE;
    add(start, "focus.start", where);
    add(start + (20 + rand() * 70) * MINUTE, "focus.stop", where);
  }
}

lines.sort((a, b) => a.t.localeCompare(b.t));
const months = new Map<string, JournalLine[]>();
for (const line of lines) {
  const month = line.t.slice(0, 7);
  months.set(month, [...(months.get(month) ?? []), line]);
}
for (const [month, entries] of months) {
  fs.writeFileSync(path.join(target, `${month}.jsonl`), entries.map((line) => `${JSON.stringify(line)}\n`).join(""));
}
console.log(`wrote ${lines.length} lines in ${months.size} files to ${target}`);
