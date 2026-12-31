# ULTRA SNEAKERS — integração inicial
Painel Next.js: login Supabase, verificação de administrador, leitura e edição de produtos, preço, frete e publicação. Usa as tabelas já criadas manualmente. Não execute o schema.sql antigo (referência da versão inicial, incompatível com o banco atual).

No computador, instale Node.js LTS, extraia o ZIP, abra o terminal na pasta admin e execute:

    npm install
    npm run dev

Abra http://localhost:3000 e entre com a conta criada em Authentication > Users. A configuração pública está em admin/.env.local. Não use service_role no navegador.

Ainda não testado contra o servidor nem compilado. Se houver erro de permissão, verificar grants e RLS. Aplicativo mobile continua sendo prévia estática; fotos, estoque, pedidos, cupons, checkout, publicação e testes ainda pendentes. Não publicar produtos sem verificar autenticidade e direitos de imagens.

## Catalog / payments / store-managed Sales Tax update

- Admin Clothing route uses the existing products/variants tables, not a second inventory. Existing records default to footwear. Admins can add sizes and variant photos, product videos, and moderate verified delivered-purchase reviews.
- Apply `supabase/catalog_reviews.sql`, then `supabase/catalog_reviews_rls_fix.sql`, then `supabase/store_managed_sales_tax.sql` once to a compatible database (migration history for the live project already records the corresponding changes). Do not run these again on a database where the changes are applied.
- Mobile's Stripe integration uses the existing authenticated `stripe-wallet` Supabase Edge Function and Stripe PaymentSheet / SetupIntent / saved-card confirmation. Set the LIVE publishable key in the Expo build environment, never a secret key. Apple Pay needs a real Apple merchant identifier and provisioning; Google Pay needs a supported Android device and configuration. Native dev/production build required. The website checkout is maintained separately and is not included in this repository.
- Only the signed Stripe webhook may mark orders paid. No payment is made by building the app. Retry payment on the same unpaid order rather than submitting another order.
- Sales tax is store-managed, not Stripe Tax. Manual admin order tax supports no separate tax (only where legally permitted), a verified amount, or a verified percentage excluding shipping, before Stripe payment. Online Sales Tax is off by default and activation is locked until the external website is updated to call the address-aware preview RPC. Rules require exact country/state/city/postal code, product category, official source, and verification date; no rates are seeded. Missing/expired rules prevent a tax-enabled checkout. Complex exemptions, discounts, shipping, and local boundary cases must be verified before configuring a rule. Store tax totals are not tax returns. Paid orders are preserved.
- New native bundles and admin production build should be verified before deploying. Test Stripe with an isolated sandbox; never charge a real card to test a feature without explicit consent.
