# Presence Church

An Astro website for the Gold Coast, Toowoomba and Philippines campuses of Presence Church. Astro generates static HTML. The demo Worker applies the campus calendar to dated pages on each request.

Kent and his agent can start with the [launch checklist](LAUNCH.md).

## Content

- Edit church-wide information and campus subpages in `src/content/pages/`. For example, `goldcoast/visit.mdx` publishes at `/goldcoast/visit`. Use MDX for forms, photo galleries or video.
- Put a dated gathering or service change in `src/content/events/<campus>/<slug>.mdx`. Copy an existing entry and set its campus, title, description, event `category`, venue, time, `startsOn` and `expiresOn`. Quote the dates in YYYY-MM-DD format. Entries automatically appear in the church and campus event directories. On `/events` visitors can combine an event name, type and campus. Category choices come from the collection. To try the server-side filters locally, run `npm run build` and `npx wrangler dev`. The Gold Coast overview also lists its events. Set `expandOnCampus: true` for a full announcement on that overview. A poster needs both a local `poster` image and `posterAlt`.
- `expiresOn` is inclusive in the campus time zone. Starting at the next local midnight the Worker removes the listing, poster and registration from the HTML. Old event links then show the date, venue and a link to upcoming events. No scheduled build or visitor JavaScript is required.
- Ongoing campus ministries live in `src/content/ministries/<campus>/`. Study programmes live in `src/content/courses/`. Their directory pages populate from the collections.
- Each connected Instagram account is refreshed at build time. Gold Coast has a saved fallback in `src/data/instagram.json`. Toowoomba has a profile link until connected. Credentials, the optional daily schedule and renewal are in [the launch checklist](LAUNCH.md).
- Edit service times, addresses, contact details and map coordinates in `src/content/locations/`. Write the visitor welcome, beliefs, service style and arrival guidance in the body of each location’s MDX file. The same entries populate the homepage, campus pages and Church structured data.
- Navigation lives in `src/lib/site.ts`. Legacy redirects live in `public/_redirects`.
- The 35 native church forms use `src/data/forms.json` for fields, choices and inbox groups. The Worker validates submissions and sends through Cloudflare Email Service in production. The demo accepts sample input without sending or storing it. Mailchimp newsletter lists, Tithely funds and the Toowoomba PayPal destination have their own integrations.
- Gerstner components and tokens are in `src/components/lexington/`. Switzer is self-hosted and its licence is in `public/fonts/FFL.txt`.

## Development and release

Use the Node version in `.node-version`. Run `npm ci`, then `npm run dev`. Run `npm run check`, `npm run build` and `npm test` before a release. The tests run the Worker locally across both campus time-zone boundaries. The build verifies routes, links, images, fragments, redirects, metadata, the sitemap and all three Church records.

GitHub Actions builds and tests each push to main and saves the deployable `worker-demo` artifact, including the Worker entry point, calendar manifest and static assets. An authenticated local checkout can release it with `gh run download RUN_ID --name worker-demo --dir /tmp/presence-release-RUN_ID` and `npx wrangler deploy --config /tmp/presence-release-RUN_ID/wrangler.jsonc`. The Wrangler configuration targets the demo Worker on workers.dev.

The demo emits noindex metadata. The church’s production configuration is `wrangler.production.jsonc`. A production build uses `PUBLIC_DEPLOYMENT=production npm run build`. The source website and its DNS are managed separately.

## Original site backup

Open `archive/index.html` in the project workspace to browse the 11 December 2026 offline capture. The raw public pages, source sitemap, asset checksums and original hosted video accompany the offline copy. The private GitHub release also holds the ZIP. The archive is excluded from the site build and source history.
