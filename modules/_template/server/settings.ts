import { defineGroup, int, rate } from "../../../platform/settings/fields";

/** Every number the admin may change. The values here are only where a new install starts. */
export const templateSettings = defineGroup("module-template", "admin", {
  maxLength: int(200, 1, 1_000),
  send: rate(5, 300),
});
