/// <reference types="vite/client" />
import type { ServerModule } from "./serverTypes";
import { inNeedOrder } from "./order";
import { checkModules } from "./registry";

declare const __EUNO_MODULES_ENABLED__: boolean | undefined;

/** False in `npm run build:no-modules`, which proves the app builds and runs with no module at all. */
const included = typeof __EUNO_MODULES_ENABLED__ === "boolean" ? __EUNO_MODULES_ENABLED__ : true;

// `_template` is the example to copy, so it never ships. The Node build reads this folder itself (`scripts/build-node.mjs`).
const found = import.meta.glob<ServerModule>(["./*/server/index.ts", "!./_template/**"], { eager: true, import: "default" });

/** The server part of every module in `modules/`, found at build: adding a folder adds the module. */
export const SERVER_MODULES: readonly ServerModule[] = checkModules(included ? inNeedOrder(found) : []);
