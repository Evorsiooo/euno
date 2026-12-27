// Prints what is left to do by hand after a Cloudflare deploy (ADR 0003: a per-host setup script). Run: npm run setup:cloudflare
// The steps themselves are in docs/setup.md, which the app also shows.
console.log(`Steps left after deploying to Cloudflare

  1. Choose a setup code (any private text) and save it:
       npx wrangler secret put SETUP_CODE
  2. Open your site at /setup and create the first admin with that code.
  3. Follow the checklist on the Overview page. The full guide is docs/setup.md:
       https://github.com/Evorsiooo/euno/blob/main/docs/setup.md

You run no database command: the app sets up its own database on the first request.`);
