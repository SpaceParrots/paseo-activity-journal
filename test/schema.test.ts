import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { journalLineSchema } from "../shared/journal.ts";
import { journalSchemaDocument } from "../shared/schema.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

test("schema/journal-line.v1.schema.json is up to date (npm run gen:schema)", () => {
  const published = JSON.parse(fs.readFileSync(path.join(root, "schema", "journal-line.v1.schema.json"), "utf8"));
  assert.deepEqual(published, journalSchemaDocument());
});

test("every example line in docs/journal-format.md is a valid journal line, and every kind has one", () => {
  const doc = fs.readFileSync(path.join(root, "docs", "journal-format.md"), "utf8").replace(/\r\n/g, "\n");
  const block = /```jsonl\n([\s\S]*?)```/.exec(doc);
  assert.ok(block, "no jsonl example block");
  const lines = block[1].trim().split("\n").map((l) => journalLineSchema.parse(JSON.parse(l)));
  const kinds = new Set(lines.map((l) => l.kind));
  assert.equal(kinds.size, journalLineSchema.shape.kind.options.length);
});
