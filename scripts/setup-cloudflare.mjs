// Prints what is left to do by hand after a Cloudflare deploy (ADR 0003: a per-host setup script). Run: npm run setup:cloudflare
console.log(`Steps left after deploying to Cloudflare

Needed
  1. Choose a setup code (any private text) and save it:
       npx wrangler secret put SETUP_CODE
  2. Open your site at /setup and create the first admin with that code.

Needed to upload music
  3. Create a bucket (Cloudflare R2 or any S3-compatible storage), give it a public address and
     create access keys for it.
  4. Add this CORS rule on the bucket, with your site's address, or listeners cannot play
     files and uploads fail:
       [
         {
           "AllowedOrigins": ["https://your-site.example"],
           "AllowedMethods": ["GET", "PUT"],
           "AllowedHeaders": ["content-type", "if-none-match", "range"]
         }
       ]
  5. On your site, open Admin, Settings, Storage and add it.

Optional (bot check, outside sign-in, live voice and more)
  See README.md and docs/architecture/multi-host.md, "Settings read at start".

You run no database command: the app sets up its own database on the first request.`);
