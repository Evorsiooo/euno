import { describe, expect, it } from "vitest";
import type { Database } from "../../platform/contracts";
import { SqlImageStore } from "../../platform/adapters/images";

describe("removing many pictures", () => {
  it("asks the database once, however many owners are named", async () => {
    const trips: Parameters<Database["batch"]>[0][] = [];
    const db = {
      maxBatchSize: 100,
      batch: (statements: Parameters<Database["batch"]>[0]) => {
        trips.push(statements);
        return Promise.resolve([]);
      },
    } as unknown as Database;
    await new SqlImageStore(db).detach("track_cover", Array.from({ length: 200 }, (_, index) => `t${index}`));
    expect(trips).toHaveLength(1);
    expect(trips[0]?.flatMap((statement) => statement.params?.slice(1) ?? [])).toHaveLength(200);
  });
});
