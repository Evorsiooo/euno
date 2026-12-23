import { defineGroup, int, rate } from "../../../platform/settings/fields";

/** Every number the admin may change. The values here are only where a new install starts. */
export const reactionsSettings = defineGroup("module-reactions", "admin", {
  /** Likes and dislikes one visitor address may send. */
  vote: rate(20, 60),
  /** Most votes on one track or replay from one address in a day, so a household counts but a script cannot pile them up. */
  votesPerAddress: int(5, 1, 1_000),
  /** Count reads one signed-in admin may make. */
  counts: rate(120, 60),
});
