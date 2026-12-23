// Writes schema/journal-line.v1.schema.json from the Zod schema the plugin validates every line with.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { journalSchemaDocument } from "../shared/schema.ts";

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schema", "journal-line.v1.schema.json");
fs.writeFileSync(out, `${JSON.stringify(journalSchemaDocument(), null, 2)}\n`);
console.log(`wrote ${out}`);
