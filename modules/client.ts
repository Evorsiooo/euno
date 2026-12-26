/// <reference types="vite/client" />
import type { ClientModule } from "./clientTypes";
import { inNeedOrder } from "./order";
import { checkModules } from "./registry";

declare const __EUNO_MODULES_ENABLED__: boolean | undefined;

const included = typeof __EUNO_MODULES_ENABLED__ === "boolean" ? __EUNO_MODULES_ENABLED__ : true;

// `_template` is the example to copy, so it never ships. The Node build reads this folder itself (`scripts/build-node.mjs`).
const found = import.meta.glob<ClientModule>(["./*/ui/index.ts", "!./_template/**"], { eager: true, import: "default" });

/** The browser part of every module, found the same way and in the same order as `server.ts`. */
export const CLIENT_MODULES: readonly ClientModule[] = checkModules(included ? inNeedOrder(found) : []);
