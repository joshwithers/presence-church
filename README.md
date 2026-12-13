# Presence Church

An Astro website for the Gold Coast, Toowoomba and Philippines campuses of Presence Church. Astro generates static HTML. The demo Worker applies the campus calendar to dated pages on each request.

Kent and his agent can start with the [launch checklist](LAUNCH.md).

## Make your first change

Open the church’s copy of this repository on GitHub. To edit the Toowoomba welcome, open [the Toowoomba page](src/content/locations/toowoomba.mdx), choose the pencil, and change a sentence in the welcome. Use **Preview** to read your edit and **Commit changes** to save it. Once the church connects its production branch to Cloudflare, saving to that branch starts a build. When the build succeeds, open `/toowoomba` on the church website to check it. Your agent can do the same edit for you, or prepare a change for you to review first.

For a new event, give your agent the campus, title, date, time, venue, description and the final day it should appear. Ask it to copy an event in the same campus folder and show you both calendar listings.

## Domain and public Markdown

[site.config.mjs](site.config.mjs) holds the demo and production website addresses. The default build uses the demo address. Set the build variable `PUBLIC_DEPLOYMENT=production` to select `https://presence.org.au`. Astro uses that address for canonical links, social previews, church structured data, the sitemap, robots and the agent directory. Saving this setting prepares the website files. Connecting the domain to the Worker is a separate step in [LAUNCH.md](LAUNCH.md).

Every built HTML page has a UTF-8 Markdown file beside it. For example, `/toowoomba.md` is the text version of `/toowoomba`. The homepage is `/index.md`. The [agent directory](https://presence-church-demo.withersco.workers.dev/llms.txt) lists the published pages. The Worker also responds to `Accept: text/markdown` on a page URL. Calendar filters and campus-local expiry apply to both formats. Edit the source files below and rebuild to update them.

## Form management

The [forms CRM guide](crm/README.md) covers staff sign-in, building forms, connecting HTML endpoints, individual entries, CSV downloads, email rules and the church-owned subdomain rollout. The [endpoint directory](crm/ENDPOINTS.md) includes every website form and its POST URL.

The hosted demo uses a [testing CRM](https://presence-forms-test.withersco.workers.dev/) and a separate database. Use fictitious entries there. The demo deployment builds with `npm run build:testing`, and routes submission email to the designated testers.

## Content

- Each campus has a permanent QR destination at `/<campus>/links`. Edit the extra links in `src/content/links/`. The Gold Coast page also accepts the old `/inservice` address. Connect sends the local team the visitor’s details and emails the visitor their chosen next steps, copying info@presence.org.au. Each campus links to the church-wide prayer request and praise report forms. Giving displays the campus giving page, or the campus contact when no giving page is configured. The print QR images for [Gold Coast](public/qr/goldcoast.png), [Toowoomba](public/qr/toowoomba.png) and [the Philippines](public/qr/philippines.png) point to the production domain. Check the destinations after the domain switch before putting them on display.
- To post campus news, copy [the Gold Coast notice](src/content/news/goldcoast/december-service-break.md) under `src/content/news/<campus>/`. Set the title, campus and final display date (`expiresOn`), then write the notice in Markdown. It appears after the build and expires at the end of that date in the campus time zone. The links page also picks up the campus event calendar. Sections with no current items disappear.
- Edit church-wide information and campus subpages in `src/content/pages/`. For example, `goldcoast/visit.mdx` publishes at `/goldcoast/visit`. Use MDX for forms, photo galleries or video.
- Put a dated gathering or service change in `src/content/events/<campus>/<slug>.mdx`. Copy an existing entry and set its campus, title, description, venue, time, `startsOn` and `expiresOn`. Quote the dates in YYYY-MM-DD format. Entries automatically appear in the church and campus event directories. On `/events` visitors can select a location and share the filtered calendar. Location names come from the locations collection. To try the location links locally, run `npm run build` and `npx wrangler dev`. The Gold Coast overview also lists its events. Set `expandOnCampus: true` for a full announcement on that overview. A poster needs both a local `poster` image and `posterAlt`.
- `expiresOn` is inclusive in the campus time zone. Starting at the next local midnight the Worker removes the listing, poster and registration from the HTML. Old event links then show the date, venue and a link to upcoming events. No scheduled build or visitor JavaScript is required.
- Ongoing campus ministries live in `src/content/ministries/<campus>/`. Study programmes live in `src/content/courses/`. Their directory pages populate from the collections.
- Each build checks the public Instagram profile for each campus and picks up to six posts in the order Instagram displays them. It downloads new thumbnails and serves them from the church site. The gallery heading opens the campus profile, and each photo opens its original post. No Instagram account setup is needed for this build step. If Instagram is unavailable, the build uses its cached gallery or the photos checked into the repository. [Build and daily refresh options](LAUNCH.md#5--agent-checks-the-campus-instagram-galleries)
- Edit service times, addresses, contact details and map coordinates in `src/content/locations/`. Write the visitor welcome, beliefs, service style and arrival guidance in the body of each location’s MDX file. The same entries populate the homepage, campus pages and Church structured data.
- Navigation lives in `src/lib/site.ts`. Legacy redirects live in `public/_redirects`.
- The native church forms use `src/data/forms.json` for fields, choices and inbox groups. The Worker validates submissions and sends through Cloudflare Email Service in production. The hosted demo saves sample entries to its testing CRM and sends notifications to the designated testers. The standalone preview validates sample input locally. Mailchimp newsletter lists, Tithely funds and the Toowoomba PayPal destination have their own integrations.
- Gerstner components and tokens are in `src/components/lexington/`. Switzer is self-hosted and its licence is in `public/fonts/FFL.txt`.

## Development and release

Use the Node version in `.node-version`. Run `npm ci`, then `npm run dev`. Run `npm run check`, `npm run build` and `npm test` before a release. The tests run the Worker locally across both campus time-zone boundaries. The build verifies routes, links, images, fragments, redirects, metadata, the sitemap and all three Church records.

GitHub Actions builds and tests each push to main and saves the deployable `worker-demo` artifact, including the Worker entry point, calendar manifest and static assets. An authenticated local checkout can release it with `gh run download RUN_ID --name worker-demo --dir /tmp/presence-release-RUN_ID` and `npx wrangler deploy --config /tmp/presence-release-RUN_ID/wrangler.jsonc`. The Wrangler configuration targets the demo Worker on workers.dev.

Check the three `campus-instagram` entries in the build log before publishing an Instagram update. Instagram sometimes withholds public previews from hosted build runners. If GitHub reports saved photos, run `npm run deploy` from a Mac that can load the public profiles. That command builds again and publishes the resulting site to the demo Worker.

Public pages permit indexing. The church’s production configuration is `wrangler.production.jsonc`. A production build uses `PUBLIC_DEPLOYMENT=production npm run build`. The source website and its DNS are managed separately.

## Original site backup

Open `archive/index.html` in the project workspace to browse the 11 December 2026 offline capture. The raw public pages, source sitemap, asset checksums and original hosted video accompany the offline copy. The GitHub release also holds the ZIP. The archive is excluded from the site build and source history.
