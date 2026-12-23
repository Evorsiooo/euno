// Prints what is left to do by hand after a Cloudflare deploy (ADR 0003: a per-host setup script). Run: npm run setup:cloudflare
import { readFileSync } from "node:fs";

// The bucket the deploy creates, read from the deploy file so the two cannot drift apart.
const wrangler = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
const bucket = /"bucket_name":\s*"([^"]+)"/.exec(wrangler)?.[1] ?? "your media bucket";

console.log(`Steps left after deploying to Cloudflare

Needed
  1. Choose a setup code (any private text) and save it:
       npx wrangler secret put SETUP_CODE
  2. Open your site at /setup and create the first admin with that code.

Needed to upload music (R2 bucket "${bucket}")
  3. Give the bucket a public address (your own domain, or its r2.dev address).
  4. Save the public address:
       npx wrangler secret put R2_PUBLIC_URL
     Create R2 access keys for the bucket, then save the other four values together (with only
     some of them the site stops working). Put them in a private file, save it, then delete it:
       { "R2_ACCOUNT_ID": "...", "R2_BUCKET_NAME": "${bucket}",
         "R2_ACCESS_KEY_ID": "...", "R2_SECRET_ACCESS_KEY": "..." }
       npx wrangler secret bulk that-file.json
  5. Add this CORS rule on the bucket, with your site's address, or listeners cannot play
     files and uploads fail:
       [
         {
           "AllowedOrigins": ["https://your-site.example"],
           "AllowedMethods": ["GET", "PUT"],
           "AllowedHeaders": ["content-type", "if-none-match", "range"]
         }
       ]

Optional (bot check, outside sign-in, live voice and more)
  See README.md and docs/architecture/multi-host.md, "Settings read at start".

You run no database command: the app sets up its own database on the first request.`);
