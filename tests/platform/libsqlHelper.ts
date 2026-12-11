import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClient } from "@libsql/client";
import { LibsqlDatabase } from "../../platform/adapters/libsql";

/** A real libSQL engine on a temporary file (the same client Turso uses, a different transport). */
export function openLibsql(maxBatchSize?: number, sql?: string) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "euno-libsql-"));
  const client = createClient({ url: `file:${path.join(dir, "test.db")}` });
  const db = new LibsqlDatabase(client, maxBatchSize === undefined ? {} : { maxBatchSize });
  return {
    db,
    client,
    ready: sql === undefined ? Promise.resolve() : client.executeMultiple(sql),
    cleanup: () => {
      client.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** The repo's migration files, as one script. */
export function migrationSql(files: readonly string[]): string {
  return files
    .map((file) => fs.readFileSync(`drizzle/migrations/${file}`, "utf8").replaceAll("--> statement-breakpoint", ""))
    .join("\n");
}
