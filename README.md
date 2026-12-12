# Presence Church

An Astro website for the Gold Coast, Toowoomba and Philippines campuses of Presence Church. Astro generates static HTML. The demo Worker applies the campus calendar to dated pages on each request.

## Content

- Edit church-wide information and campus subpages in `src/content/pages/`. For example, `goldcoast/visit.mdx` publishes at `/goldcoast/visit`. Use MDX for forms, photo galleries or video.
- Put a dated gathering or service change in `src/content/events/<campus>/<slug>.mdx`. Copy an existing entry and set its campus, title, description, venue, time, `startsOn` and `expiresOn`. Quote the dates in YYYY-MM-DD format. Entries automatically appear in the church and campus event directories. The Gold Coast overview also lists its events. Set `expandOnCampus: true` for a full announcement on that overview. A poster needs both a local `poster` image and `posterAlt`.
- `expiresOn` is inclusive in the campus time zone. Starting at the next local midnight the Worker removes the listing, poster and registration from the HTML. Old event links then show the date, venue and a link to upcoming events. No scheduled build or visitor JavaScript is required.
- Ongoing campus ministries live in `src/content/ministries/<campus>/`. Study programmes live in `src/content/courses/`. Their directory pages populate from the collections.
- The Instagram gallery is curated in `src/data/instagram.json`. Its reel players load on demand. New Instagram posts appear on the linked account and can be added to the gallery by editing the file.
- Edit service times, addresses, contact details and map coordinates in `src/content/locations/`. The same entries populate the homepage, campus pages and Church structured data.
- Navigation lives in `src/lib/site.ts`. Legacy redirects live in `public/_redirects`.
- The church’s form destinations are in `src/data/forms.json`. A form opens on the church’s existing hosted site, which handles the fields, consent and delivery. Newsletter forms submit to the existing Mailchimp lists. Giving links preserve the church’s Tithely fund and location IDs and the Toowoomba PayPal destination.
- Gerstner components and tokens are in `src/components/lexington/`. Switzer is self-hosted and its licence is in `public/fonts/FFL.txt`.

## Development and release

Use the Node version in `.node-version`. Run `npm ci`, then `npm run dev`. Run `npm run check`, `npm run build` and `npm test` before a release. The tests run the Worker locally across both campus time-zone boundaries. The build verifies routes, links, images, fragments, redirects, metadata, the sitemap and all three Church records.

GitHub Actions builds and tests each push to main and saves the deployable `worker-demo` artifact, including the Worker entry point, calendar manifest and static assets. An authenticated local checkout can release it with `gh run download RUN_ID --name worker-demo --dir /tmp/presence-release-RUN_ID` and `npx wrangler deploy --config /tmp/presence-release-RUN_ID/wrangler.jsonc`. The Wrangler configuration targets the demo Worker on workers.dev.

The demo emits noindex metadata. A future production build uses `PUBLIC_DEPLOYMENT=production npm run build`. The source website and its DNS are managed separately.

## Original site backup

Open `archive/index.html` in the project workspace to browse the 11 December 2026 offline capture. The raw public pages, source sitemap, asset checksums and original hosted video accompany the offline copy. The private GitHub release also holds the ZIP. The archive is excluded from the site build and source history.
