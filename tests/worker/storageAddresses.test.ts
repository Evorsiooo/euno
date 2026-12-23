import { describe, expect, it } from "vitest";
import { MultiBucketObjectStorage, type StorageTargetBinding } from "../../platform/adapters/cloudflare/MultiBucketObjectStorage";
import { privateHost } from "../../worker/storageAdmin";

const host = (address: string): string => new URL(address).hostname;

describe("added storage addresses", () => {
  it.each(["https://localhost", "https://files.localhost", "https://nas", "https://nas.local", "https://minio.internal", "https://127.0.0.1", "https://0x7f.1", "https://10.1.2.3", "https://172.20.0.1", "https://192.168.1.4", "https://169.254.169.254", "https://100.64.0.1", "https://[::1]", "https://[fd00::1]", "https://[fe80::1]", "https://[::ffff:10.0.0.1]"])("refuses %s", (address) => {
    expect(privateHost(host(address))).toBe(true);
  });

  it.each(["https://files.example.com", "https://account.r2.cloudflarestorage.com", "https://8.8.8.8", "https://172.32.0.1", "https://[2606:4700::1111]"])("accepts %s", (address) => {
    expect(privateHost(host(address))).toBe(false);
  });
});

describe("the list of added storages", () => {
  const binding: StorageTargetBinding = {
    config: { targetId: "added-1", provider: "s3", publicBaseUrl: "https://files.example.com", softCapBytes: 10, priority: 1, enabled: true },
    s3: { endpointUrl: "https://s3.example.com", region: "auto", bucketName: "b", accessKeyId: "k", secretAccessKey: "s" },
  };

  function build() {
    let reads = 0;
    let now = 0;
    const storage = new MultiBucketObjectStorage({
      targets: [],
      addedTargets: () => Promise.resolve([binding]).finally(() => (reads += 1)),
      addedCacheMsFn: () => Promise.resolve(1_000),
      getTargetUsedBytes: () => Promise.resolve(0),
      nowFn: () => now,
    });
    return { storage, reads: () => reads, wait: (ms: number) => (now += ms) };
  }

  it("is read once for many look-ups, again when it is old, and at once when asked", async () => {
    const t = build();
    await t.storage.refresh();
    await t.storage.refresh();
    expect(t.reads()).toBe(1);
    expect(t.storage.getPublicUrl("added-1", "a.mp3")).toBe("https://files.example.com/a.mp3");
    t.wait(1_000);
    await t.storage.refresh();
    expect(t.reads()).toBe(2);
    await t.storage.refresh(true);
    expect(t.reads()).toBe(3);
  });

  it("is read again for a storage it does not hold, and whenever a new file has to go somewhere", async () => {
    const t = build();
    await t.storage.refresh(["added-1"]);
    await t.storage.refresh(["added-1"]);
    expect(t.reads()).toBe(1);
    await t.storage.refresh(["added-2"]);
    expect(t.reads()).toBe(2);
    await t.storage.selectWritableTarget(1);
    expect(t.reads()).toBe(3);
  });
});
