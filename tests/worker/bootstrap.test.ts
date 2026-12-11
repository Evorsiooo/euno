import { describe, expect, it } from "vitest";
import { LocalDatabase } from "../../platform/adapters/local";
import { BUNDLED_MIGRATIONS } from "../../platform/db/bundledMigrations";
import { BootstrapError, prepareConfig } from "../../worker/bootstrap";
import { parseAppConfig } from "../../worker/config";

const STRONG = "euno-session-secret-0123456789abcdef";

describe("prepareConfig", () => {
  it("migrates and fills in both secrets when the owner set none", async () => {
    const db = new LocalDatabase();
    const config = await prepareConfig({ database: db, config: parseAppConfig({}), migrations: BUNDLED_MIGRATIONS, log: () => undefined });
    expect(config.session.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(config.ipHashSalt).toMatch(/^[0-9a-f]{64}$/);
    expect(config.session.secret).not.toBe(config.ipHashSalt);
    const again = await prepareConfig({ database: db, config: parseAppConfig({}), migrations: BUNDLED_MIGRATIONS, log: () => undefined });
    expect(again.session.secret).toBe(config.session.secret);
  });

  it("an owner's value wins and is not stored", async () => {
    const db = new LocalDatabase();
    const config = await prepareConfig({
      database: db,
      config: parseAppConfig({ SESSION_SECRET: STRONG, IP_HASH_SALT: "y".repeat(40), SETUP_CODE: "code" }),
      migrations: BUNDLED_MIGRATIONS,
      log: () => undefined,
    });
    expect(config.session.secret).toBe(STRONG);
    expect(config.ipHashSalt).toBe("y".repeat(40));
    expect(config.setupCode).toBe("code");
    expect((await db.query("SELECT key FROM app_settings WHERE key LIKE 'secret.%'")).rows).toEqual([]);
  });

  it("reports a plain BootstrapError when the database cannot be prepared", async () => {
    const db = new LocalDatabase();
    db.close();
    await expect(prepareConfig({ database: db, config: parseAppConfig({}), migrations: BUNDLED_MIGRATIONS, log: () => undefined })).rejects.toBeInstanceOf(BootstrapError);
    const bad = [{ tag: "0001_x", sql: "NOT SQL" }];
    await expect(prepareConfig({ database: new LocalDatabase(), config: parseAppConfig({}), migrations: bad, log: () => undefined })).rejects.toBeInstanceOf(BootstrapError);
  });
});
