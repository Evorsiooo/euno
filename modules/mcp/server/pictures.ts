/** The page behind the one-time link of `ask_for_image`: what the picture is for, and marking the link used. */
import { z } from "zod";
import { hasPermission } from "../../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext } from "../../serverTypes";
import { mcpManifest as manifest } from "../manifest";
import { hashOf, noStore } from "./common";
import type { PictureTarget } from "./libraryTools";
import { mcpSettings } from "./settings";
import * as store from "./store";

const code = z.string().regex(/^[0-9a-f]{64}$/);
const gone = () => jsonError(404, "NOT_FOUND", "Not found", noStore.headers);

export function pictureRoutes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  // Staff only, like connecting; only the person the link was made for gets an answer, and the upload itself is
  // checked again by the picture routes.
  const own = { auth: { mode: "required" }, authorize: ({ principal }: { principal: Parameters<typeof hasPermission>[0] }) => hasPermission(principal, "studio:control", "default"), rateLimit: moduleRateLimit(manifest.id, mcpSettings, "staff") } as const;
  const find = async (value: string, userId: string) => {
    const found = await store.peekCode<PictureTarget>(context.database, await hashOf(value), "picture", Date.now());
    return found?.userId === userId ? found.data : null;
  };
  return [
    defineRoute({
      ...own,
      method: "GET",
      path: `${manifest.apiPrefix}/picture`,
      inputSchema: z.object({ code }),
      handler: async ({ input, principal }) => {
        const target = await find(input.code, principal!.userId);
        if (target === null) return gone();
        const song = target.ownerKind === "track_cover" ? (await context.describeTracks([target.ownerId])).get(target.ownerId) : undefined;
        return Response.json({ ok: true, ...target, name: song === undefined ? null : `${song.artist} - ${song.title}` }, noStore);
      },
    }),
    defineRoute({
      ...own,
      method: "POST",
      path: `${manifest.apiPrefix}/picture-used`,
      inputSchema: z.object({ code }).strict(),
      handler: async ({ input, principal }) => {
        if ((await find(input.code, principal!.userId)) === null) return gone();
        await store.takeCode(context.database, await hashOf(input.code), "picture", Date.now());
        return Response.json({ ok: true }, noStore);
      },
    }),
  ];
}
