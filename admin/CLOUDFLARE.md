# Ultra Sneakers admin — Cloudflare Workers

The admin uses Next.js and OpenNext. The existing Vercel commands are preserved.
Deploy this as a Worker, not a static Pages export.

1. From the repository root, enter `admin/`.
2. Install dependencies with `npm ci`.
3. Copy `.env.example` to `.env.local` and substitute the existing Supabase project URL and **public/publishable** key. Next.js embeds these public values at build time. Never supply a service-role key or Stripe secret as a NEXT_PUBLIC variable.
4. Run `npm run build:cloudflare` and `npm run preview:cloudflare`; verify admin authentication, access restrictions, and routes (including orders, customers and chat) before publishing.
5. Authenticate Wrangler (`npx wrangler login`), select the intended Cloudflare account and confirm the Worker name in `wrangler.jsonc`. Run `npm run deploy:cloudflare` to publish. For Workers Builds, set the root directory to `admin`, provide the public build variables and use the deploy script.
6. Verify the returned URL on desktop and mobile. Do not change DNS or switch production traffic until verified.

No changes to Supabase migrations, payment credentials or existing Vercel hosting are required for this setup.
