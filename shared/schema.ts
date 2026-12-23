import { z } from "zod";
import { journalLineSchema } from "./journal.ts";

export const SCHEMA_ID = "https://github.com/SpaceParrots/paseo-activity-journal/blob/main/schema/journal-line.v1.schema.json";

/** The JSON Schema of one journal line, version 1, as published in `schema/`. */
export function journalSchemaDocument(): Record<string, unknown> {
  const generated = z.toJSONSchema(journalLineSchema, { target: "draft-2020-12" }) as Record<string, unknown>;
  return {
    $schema: generated.$schema,
    $id: SCHEMA_ID,
    title: "Paseo activity journal line, version 1",
    description:
      "One line of a <journal folder>/YYYY-MM.jsonl file written by the paseo-activity-journal plugin. See docs/journal-format.md.",
    ...Object.fromEntries(Object.entries(generated).filter(([key]) => key !== "$schema")),
  };
}
