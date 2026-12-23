import type { ClientModule } from "./clientTypes";
import { reactionsClientModule } from "./reactions/ui";
import { requestsClientModule } from "./requests/ui";
import { checkModules } from "./registry";
import { mcpClientModule } from "./mcp/ui";
import { webhooksClientModule } from "./webhooks/ui";
import { lyricsClientModule } from "./lyrics/ui";
import { analyticsClientModule } from "./analytics/ui";
import { complianceClientModule } from "./compliance/ui";
import { callInsClientModule } from "./call-ins/ui";
import { chatClientModule } from "./chat/ui";
import { reportsClientModule } from "./reports/ui";
import { importersClientModule } from "./importers/ui";
import { adaptiveAutoDjClientModule } from "./adaptive-autodj/ui";

declare const __EUNO_MODULES_ENABLED__: boolean | undefined;

const included = typeof __EUNO_MODULES_ENABLED__ === "boolean" ? __EUNO_MODULES_ENABLED__ : true;

/** The browser part of every module in this version, in the same order as `server.ts`. */
export const CLIENT_MODULES: readonly ClientModule[] = checkModules(included ? [analyticsClientModule, complianceClientModule, reactionsClientModule, requestsClientModule, chatClientModule, reportsClientModule, lyricsClientModule, webhooksClientModule, importersClientModule, callInsClientModule, adaptiveAutoDjClientModule, mcpClientModule] : []);
