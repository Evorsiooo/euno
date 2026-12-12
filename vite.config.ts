import path from "node:path";
import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const modulesEnabled = process.env.EUNO_DISABLE_MODULES !== "1";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    cloudflare({
      configPath: "./wrangler.jsonc",
    }),
  ],
  define: {
    __EUNO_MODULES_ENABLED__: JSON.stringify(modulesEnabled),
  },
  resolve: {
    alias: {
      "@euno/client": path.resolve(rootDir, "packages/client/src/index.ts"),
    },
  },
});
