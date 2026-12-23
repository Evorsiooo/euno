import { defineGroup, idList } from "./fields";

/**
 * Which optional modules are switched on (Admin, Settings, Modules). All start off. Public, so
 * the browser knows which parts to show. An id that is not in this version is ignored.
 */
export const MODULES_GROUP = defineGroup("modules", "public", { enabled: idList([], 64) });
