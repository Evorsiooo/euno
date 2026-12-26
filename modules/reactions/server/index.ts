import { z } from "zod";
import { hasPermission } from "../../../platform/contracts";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext, type ServerModule } from "../../serverTypes";
import { reactionsManifest as manifest } from "../manifest";
import { reactionsSettings } from "./settings";
import { countVotes, MIGRATIONS, removeVote, saveVote, trackScores } from "./store";

const target = {
  kind: z.enum(["track", "replay"]),
  id: z.string().min(1).max(128),
};

const voteSchema = z.object({
  ...target,
  voter: z.string().regex(/^[a-zA-Z0-9-]{16,64}$/),
  /** 1 like, -1 dislike, 0 takes it back. */
  value: z.union([z.literal(1), z.literal(0), z.literal(-1)]),
});

function routes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "POST",
      path: `${manifest.apiPrefix}/vote`,
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: moduleRateLimit(manifest.id, reactionsSettings, "vote"),
      inputSchema: voteSchema,
      handler: async ({ input, request }) => {
        const { kind, id, voter, value } = input;
        if (value === 0) {
          await removeVote(context.database, { kind, id }, voter);
          return Response.json({ ok: true });
        }
        const [{ votesPerAddress }, sender] = await Promise.all([context.readSettings(reactionsSettings), context.senderKey(request)]);
        const saved = await saveVote(context.database, { kind, id, voter, sender, value }, votesPerAddress, Date.now());
        return saved ? Response.json({ ok: true }) : jsonError(409, "NOT_SAVED", "Try again later");
      },
    }),
    defineRoute({
      method: "GET",
      path: `${manifest.apiPrefix}/counts`,
      auth: { mode: "required" },
      authorize: ({ principal }) => hasPermission(principal, "library:write"),
      rateLimit: moduleRateLimit(manifest.id, reactionsSettings, "counts"),
      inputSchema: z.object(target),
      handler: async ({ input }) => Response.json({ ok: true, ...(await countVotes(context.database, input)) }, { headers: { "cache-control": "no-store" } }),
    }),
  ];
}

export const reactionsServerModule: ServerModule = {
  manifest,
  settings: reactionsSettings,
  migrations: MIGRATIONS,
  routes,
  signals: (context) => ({ trackScores: (trackIds) => trackScores(context.database, trackIds) }),
};

export default reactionsServerModule;
