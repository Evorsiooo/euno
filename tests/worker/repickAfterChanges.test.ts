import { describe, expect, it, vi } from "vitest";
import { repickingAfterChanges } from "../../worker/repickAfterChanges";
import type { PlaylistRuntime } from "../../worker/routes/playlists";
import type { ScheduleRuntime } from "../../worker/routes/schedule";

function wrapped(repick = vi.fn(async () => undefined)) {
  const playlists = {
    save: async (id: string | null) => (id === null ? { result: "done", id: "p" } : { result: "not_found" }),
    delete: async (id: string) => id === "p",
    addTracks: async () => ({ result: "done", added: 1 }),
    removeTracks: async () => "invalid",
    moveTrack: async () => "unchanged",
  } as unknown as PlaylistRuntime;
  const schedule = {
    save: async () => ({ result: "conflict", conflict: { showId: "s", title: "S", startUtcMs: 0 } }),
    remove: async () => "done",
  } as unknown as ScheduleRuntime;
  return { repick, ...repickingAfterChanges({ repick }, playlists, schedule) };
}

const draft = {} as Parameters<PlaylistRuntime["save"]>[1];

describe("re-picking after changes", () => {
  it("picks again after a change that was made, and not after a refused one", async () => {
    const t = wrapped();
    await t.playlists.save("missing", draft);
    await t.playlists.delete("missing");
    await t.playlists.removeTracks("p", []);
    await t.playlists.moveTrack("p", "t", "up");
    await t.schedule.save({} as Parameters<ScheduleRuntime["save"]>[0]);
    expect(t.repick).not.toHaveBeenCalled();
    await t.playlists.save(null, draft);
    await t.playlists.delete("p");
    await t.playlists.addTracks("p", ["t"]);
    await t.schedule.remove({ id: "s", scope: "all" });
    expect(t.repick).toHaveBeenCalledTimes(4);
  });

  it("still answers that the change was saved when picking again fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const t = wrapped(vi.fn(async () => Promise.reject(new Error("busy"))));
    expect(await t.playlists.delete("p")).toBe(true);
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
