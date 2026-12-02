import type { RegisteredRoute } from "../http/defineRoute";
import { createClockRoute } from "./clock";
import { createAdminPingRoute, createHealthRoute } from "./health";
import { createAdminQuotaRoute, type QuotaRouteServices } from "./quota";
import { createStudioLeaseRoutes, type StudioLeaseRouteServices } from "./studioLease";

export type { QuotaRouteServices } from "./quota";
export type { StudioLeaseRouteServices } from "./studioLease";

/**
 * Optional service resolvers injected by the Worker entrypoint (`worker/index.ts`)
 * so route definitions stay decoupled from cloud vendor adapters.
 */
export interface WorkerRouteServices<TBindings>
  extends StudioLeaseRouteServices<TBindings>,
    QuotaRouteServices<TBindings> {}

/** Builds the complete ordered list of typed Worker API routes. */
export function createApiRoutes<TBindings>(
  services?: WorkerRouteServices<TBindings>,
): readonly RegisteredRoute<TBindings>[] {
  return [
    createHealthRoute<TBindings>(),
    createClockRoute<TBindings>(),
    createAdminPingRoute<TBindings>(),
    createAdminQuotaRoute<TBindings>(services),
    ...createStudioLeaseRoutes<TBindings>(services),
  ];
}
