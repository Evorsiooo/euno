import { describe, expect, it, vi } from "vitest";
import { SettingsService } from "../../platform/adapters/settings";
import { SqlStorageTargetStore } from "../../platform/adapters/storage";
import { importLegacyStorage, legacyLeftovers, legacyR2Storage } from "../../worker/legacyStorage";
import { build } from "./support/uploadRig";

const OLD = { R2_PUBLIC_URL: "https://files.example.com", R2_ACCOUNT_ID: "account", R2_BUCKET_NAME: "media", R2_ACCESS_KEY_ID: "id", R2_SECRET_ACCESS_KEY: "private" };

describe("storage kept in host settings by an older install", () => {
  it("finishes on the next start when it was cut short after the row was written", async () => {
    const t = build();
    const settings = new SettingsService(t.db);
    const run = () => importLegacyStorage({ storage: legacyR2Storage(OLD), database: t.db, settings, secret: "s".repeat(32), log: () => undefined });
    const save = vi.spyOn(settings, "save").mockRejectedValueOnce(new Error("cut short"));
    await run();
    await run();
    expect(save).toHaveBeenCalledTimes(2);
    expect((await settings.get("storage")).primaryEnabled).toBe(false);
    expect(await new SqlStorageTargetStore(t.db).list()).toMatchObject([{ id: "r2-primary", enabled: true }]);
    await run();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("says when only some of the old values are there", () => {
    const log = vi.fn();
    const some = { R2_PUBLIC_URL: OLD.R2_PUBLIC_URL };
    legacyLeftovers(some, legacyR2Storage(some), log);
    expect(log).toHaveBeenCalledOnce();
    legacyLeftovers(OLD, legacyR2Storage(OLD), log);
    legacyLeftovers({}, null, log);
    expect(log).toHaveBeenCalledOnce();
  });
});
