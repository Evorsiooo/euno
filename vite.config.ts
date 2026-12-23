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
  build: {
    // light-dark() is newer than the oldest browsers Tailwind supports (the targets below). Without this the
    // built CSS has no colours there; Lightning CSS rewrites it into a form they read (design guide, section 11).
    cssMinify: "lightningcss",
    cssTarget: ["chrome111", "firefox128", "safari16.4", "ios16.4"],
  },
  define: {
    __EUNO_MODULES_ENABLED__: JSON.stringify(modulesEnabled),
  },
  resolve: {
    alias: {
      "@euno/client": path.resolve(rootDir, "packages/client/src/index.ts"),
    },
  },
});
