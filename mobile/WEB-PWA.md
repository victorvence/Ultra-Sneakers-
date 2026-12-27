# ULTRA SNEAKERS — Web app (PWA)

This version reuses the existing mobile store and Supabase backend. It does not change the root admin/CRM application, database, checkout enablement or payment settings. The PWA requires internet access to shop. Its service worker caches only an offline notice, never customer data.

## Local build

From the repository's `mobile` directory:

1. Install Node.js 22 LTS and run `npm ci` (or `npm install` if there is no lock file).
2. Copy `.env.example` to `.env.local` and set the real `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Use only the public/publishable key. Never expose a secret, service role key, or database password.
3. Run `npm run build:web`. The output is `dist/`.
4. Run `npm run web` to develop locally.

## Cloudflare Pages setup

Create a Pages project linked to this GitHub repository. Test a preview branch before publishing. Use:

- Framework preset: None
- Root directory: `mobile`
- Build command: `npm run build:web`
- Output directory: `dist`
- Node version: 22 (set `NODE_VERSION=22` in the build environment if necessary)
- Environment variables: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; configure separately for preview and production.

In Supabase Authentication > URL Configuration, add the exact deployed HTTPS origin (with trailing slash) to Redirect URLs for email confirmation; set Site URL to the final store URL only when ready to launch.

## Before launch

- Verify HTTPS; check the catalog/images, inventory/size options, login, favorites, cart, order history and checkout preview on Safari (iPhone) and Chrome (Android).
- In both browsers, install from the browser menu; on iPhone Safari, tap Share > Add to Home Screen (and enable Open as Web App if shown).
- Verify offline mode shows the offline notice, and reconnecting returns to the store.
- Verify RLS and the publishable key; ensure other customers' orders are inaccessible.
- Do not enable live checkout or submit a real order without the store owner's approval.
- The simple U icon is a temporary brand mark; replace it with the approved store logo if desired.
