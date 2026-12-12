# Presence Church

An Astro website for the Gold Coast, Toowoomba and Philippines campuses of Presence Church. Pages render to static HTML and Cloudflare Workers serves the generated files.

## Content

- Edit church information in `src/content/pages/`. Filenames preserve the public URLs. Markdown pages that include forms, photo galleries or video use MDX.
- Edit service times, addresses, contact details and map coordinates in `src/content/locations/`. The same entries populate the homepage, campus pages and Church structured data.
- Navigation lives in `src/lib/site.ts`. Legacy redirects live in `public/_redirects`.
- The church’s form destinations are in `src/data/forms.json`. A form opens on the church’s existing hosted site, which handles the fields, consent and delivery. Newsletter forms submit to the existing Mailchimp lists. Giving links preserve the church’s Tithely fund and location IDs and the Toowoomba PayPal destination.
- Gerstner components and tokens are in `src/components/lexington/`. Switzer is self-hosted and its licence is in `public/fonts/FFL.txt`.

## Development and release

Use the Node version in `.node-version`. Run `npm ci`, then `npm run dev`. Run `npm run check` and `npm run build` before a release. The build verifies routes, links, images, fragments, redirects, metadata, the sitemap and all three Church records.

GitHub Actions builds and tests each push to main and saves the deployable `worker-assets` artifact. An authenticated local checkout can release it with `gh run download RUN_ID --name worker-assets --dir /tmp/presence-release-RUN_ID` and `npx wrangler deploy --assets /tmp/presence-release-RUN_ID`. The Wrangler configuration targets the demo Worker on workers.dev.

The demo emits noindex metadata. A future production build uses `PUBLIC_DEPLOYMENT=production npm run build`. The source website and its DNS are managed separately.

## Original site backup

Open `archive/index.html` in the project workspace to browse the 11 December 2026 offline capture. The raw public pages, source sitemap, asset checksums and original hosted video accompany the offline copy. The private GitHub release also holds the ZIP. The archive is excluded from the site build and source history.
