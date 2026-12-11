# YOURBRAND Clothing Brand Platform

A full-stack storefront for a unisex streetwear brand. The Molten Ink landing page pairs a WebGL wordmark and liquid product reveals with a shopping flow backed by PostgreSQL.

**[Open the live storefront on Vercel](https://yourbrand-clothingbrand-platform.vercel.app/)**

[![YOURBRAND campaign photograph](yourbrand-next/public/assets/yourbrand/campaign.jpg)](https://yourbrand-clothingbrand-platform.vercel.app/)

## What you can try

- Browse the Collection, open a product, and check stock for a specific color and size.
- Switch between Indonesian with IDR prices and English with estimated USD prices. The English view uses a [Frankfurter reference rate](https://frankfurter.dev/). Orders are recorded in IDR.
- Sign in with a confirmed account to manage a cart, review a server-calculated total, and submit an order.
- Simulate a successful, failed, or pending payment and see the result in your order history.

The public catalog requires no account. The hosted demo uses Supabase's default email service, which delivers signup confirmation emails to project organization members. To test self-service signup with other addresses, configure custom SMTP on your own Supabase project. Use a fictional shipping address for demo orders.

## Architecture

| Layer | Implementation |
| --- | --- |
| Storefront | Next.js App Router, React, TypeScript, CSS, and WebGL with a reduced-motion fallback |
| Store API | Next.js Route Handlers and server-side Supabase sessions |
| Data and accounts | Supabase Auth for email and password login, PostgreSQL for catalog, SKU inventory, cart, and orders |
| Checkout | PostgreSQL transactions reserve stock per SKU. Idempotency keys keep retrying a checkout or payment from creating a duplicate. |
| Hosting | Vercel for the application and Supabase for Auth and PostgreSQL |

## Run locally

You'll need Node.js 24, npm, and a Supabase project.

```bash
git clone https://github.com/syahreza0511/yourbrand-clothingbrand-platform.git
cd yourbrand-clothingbrand-platform/yourbrand-next
npm ci
cp .env.example .env.local
```

1. In `.env.local`, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` using your Supabase project settings. Keep `YOURBRAND_SITE_URL=http://localhost:3000` for local development.
2. In Supabase SQL Editor, apply [the store schema](yourbrand-next/supabase/migrations/20261211000100_store.sql), then [the sample catalog](yourbrand-next/supabase/migrations/20261211000200_catalog.sql). Use a fresh database for this setup.
3. In Supabase **Authentication → URL Configuration**, set the site URL to `http://localhost:3000` for a local-only project. Add `http://localhost:3000/api/store/auth/confirm` to the redirect allowlist.
4. Run `npm run dev` and open [localhost:3000](http://localhost:3000).

Run `npm run build` from `yourbrand-next/` to check the production build. For a separate Vercel deployment, set the root directory to `yourbrand-next`, select Next.js and Node.js 24, and set the same Supabase variables there. Use your deployment's public URL for `YOURBRAND_SITE_URL` and add its `/api/store/auth/confirm` callback in Supabase.

## Original prototype and credits

The [standalone HTML prototype](prototypes/yourbrand-molten-storefront.html) remains available for comparison. Open it from a local clone with the repository's `assets/` directory in place.

The motion effects are adapted from [Molten Ink Template v3](https://kedhar-components.pages.dev/source/molten-ink-template.zip) by Kedhareswer Naidu. The MIT notice is included in the [WebGL script](yourbrand-next/public/molten-ink.js) and in the prototype. Rethink Sans is distributed with its [font license](yourbrand-next/public/assets/yourbrand/FONT-LICENSE.txt).
