import type { RegisteredRoute } from "../http/defineRoute";
import { createAdminPingRoute, createHealthRoute } from "./health";

export function createApiRoutes<TBindings>(): readonly RegisteredRoute<TBindings>[] {
  return [createHealthRoute<TBindings>(), createAdminPingRoute<TBindings>()];
}
