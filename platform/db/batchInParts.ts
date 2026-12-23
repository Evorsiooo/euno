import type { Database, SqlStatement } from "../contracts/database";

/**
 * Runs statements in as many batches as the database's cap needs, in order. Each part is atomic, the whole is not:
 * only for work that is right if it stops between two parts.
 */
export async function batchInParts(db: Database, statements: readonly SqlStatement[]): Promise<readonly { readonly rowsWritten: number }[]> {
  const results: { readonly rowsWritten: number }[] = [];
  for (let start = 0; start < statements.length; start += db.maxBatchSize) {
    results.push(...(await db.batch(statements.slice(start, start + db.maxBatchSize))));
  }
  return results;
}
