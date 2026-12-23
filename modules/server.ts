import { mcpServerModule } from "./mcp/server";
import { reactionsServerModule } from "./reactions/server";
import { requestsServerModule } from "./requests/server";
import { checkModules } from "./registry";
import { callInsServerModule } from "./call-ins/server";
import { webhooksServerModule } from "./webhooks/server";
import { lyricsServerModule } from "./lyrics/server";
import { chatServerModule } from "./chat/server";
import { reportsServerModule } from "./reports/server";
import type { ServerModule } from "./serverTypes";
import { analyticsServerModule } from "./analytics/server";
import { complianceServerModule } from "./compliance/server";
import { importersServerModule } from "./importers/server";
import { adaptiveAutoDjServerModule } from "./adaptive-autodj/server";

declare const __EUNO_MODULES_ENABLED__: boolean | undefined;

/** False in `npm run build:no-modules`, which proves the app builds and runs with no module at all. */
const included = typeof __EUNO_MODULES_ENABLED__ === "boolean" ? __EUNO_MODULES_ENABLED__ : true;

/** The server part of every module in this version. Add a module here and in `client.ts`; a module it needs comes first. */
export const SERVER_MODULES: readonly ServerModule[] = checkModules(included ? [analyticsServerModule, complianceServerModule, reactionsServerModule, requestsServerModule, chatServerModule, reportsServerModule, lyricsServerModule, webhooksServerModule, importersServerModule, callInsServerModule, adaptiveAutoDjServerModule, mcpServerModule] : []);
