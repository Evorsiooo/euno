import { z } from "zod";
import { defineRoute, jsonError, type RegisteredRoute } from "../../../worker/http/defineRoute";
import { moduleRateLimit, type ModuleContext, type ServerModule } from "../../serverTypes";
import { templateModuleManifest as manifest } from "../manifest";
import { templateSettings } from "./settings";

function routes<TBindings>(context: ModuleContext): readonly RegisteredRoute<TBindings>[] {
  return [
    defineRoute({
      method: "POST",
      path: `${manifest.apiPrefix}/notes`,
      auth: { mode: "public" },
      authorize: () => true,
      rateLimit: moduleRateLimit(manifest.id, templateSettings, "send"),
      inputSchema: z.object({ text: z.string().trim().min(1).max(1_000) }),
      handler: async ({ input }) => {
        const { maxLength } = await context.readSettings(templateSettings);
        if (input.text.length > maxLength) return jsonError(400, "INVALID_INPUT", "Invalid request parameters");
        await context.database.execute("INSERT INTO template_notes (text) VALUES (?)", [input.text]);
        return Response.json({ ok: true });
      },
    }),
  ];
}

export const templateServerModule: ServerModule = {
  manifest,
  settings: templateSettings,
  migrations: [{ tag: "template/0001_create", sql: "CREATE TABLE template_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL)" }],
  routes,
};

export default templateServerModule;
