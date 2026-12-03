import type { RegisteredRoute } from "../http/defineRoute";
import { createClockRoute } from "./clock";
import { createAdminPingRoute, createHealthRoute } from "./health";
import { createStudioLeaseRoutes, type StudioLeaseRouteServices } from "./studioLease";
import { createAdminUsageRoutes, type UsageRouteServices } from "./usage";

export type { StudioLeaseRouteServices } from "./studioLease";
export type { UsageAdminServices, UsagePresetInfo, UsageRouteServices } from "./usage";

/**
 * Optional service resolvers injected by the Worker entrypoint (`worker/index.ts`)
 * so route definitions stay decoupled from cloud vendor adapters.
 */
export interface WorkerRouteServices<TBindings>
  extends StudioLeaseRouteServices<TBindings>,
    UsageRouteServices<TBindings> {}

/** Builds the complete ordered list of typed Worker API routes. */
export function createApiRoutes<TBindings>(
  services?: WorkerRouteServices<TBindings>,
): readonly RegisteredRoute<TBindings>[] {
  return [
    createHealthRoute<TBindings>(),
    createClockRoute<TBindings>(),
    createAdminPingRoute<TBindings>(),
    ...createAdminUsageRoutes<TBindings>(services),
    ...createStudioLeaseRoutes<TBindings>(services),
  ];
}
