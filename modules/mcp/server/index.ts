import type { RegisteredRoute } from "../../../worker/http/defineRoute";
import type { ModuleContext, ServerModule } from "../../serverTypes";
import { mcpManifest } from "../manifest";
import type { Fetcher } from "./client";
import { consentRoutes } from "./consent";
import { pictureRoutes } from "./pictures";
import { OUTSIDE_METADATA, oauthRoutes } from "./oauth";
import { protocolRoutes } from "./protocol";
import { mcpSettings } from "./settings";
import { mcpMigrations } from "./store";

/** `fetcher` reads an app's description from its own address; only a test passes one. */
export function createMcpServer(fetcher?: Fetcher): ServerModule {
  return {
    manifest: mcpManifest,
    migrations: mcpMigrations,
    settings: mcpSettings,
    outside: ["/mcp", ...OUTSIDE_METADATA],
    routes: <TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] => [
      ...protocolRoutes<TBindings>(context),
      ...oauthRoutes<TBindings>(context),
      ...consentRoutes<TBindings>(context, fetcher ?? context.fetchPublic),
      ...pictureRoutes<TBindings>(context),
    ],
  };
}

export const mcpServerModule = createMcpServer();

export default mcpServerModule;
