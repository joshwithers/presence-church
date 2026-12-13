# Presence Church forms

The staff workspace is configured for `forms.presence.org.au`. Public HTML forms send a URL-encoded POST to `/f/{form-id}` on that host. Cloudflare D1 stores the entry and its delivery jobs in one transaction. A visitor’s receipt means the entry has been saved. Each email has its own delivery record. The [website endpoint directory](ENDPOINTS.md) lists every form and every page that displays it.

The DISC assessment saves the optional name and four scores calculated by the server. The four newsletter forms record a signup request and post the original subscription fields to their respective Mailchimp lists, where confirmation continues. The Toowoomba giving button records a checkout request and opens the church’s existing PayPal donation button. PayPal handles payment details and payment confirmation. Managers can add notifications to these forms or select an approved replacement service. See [Connecting services](INTEGRATIONS.md) for Buttondown, SMS and Stripe Checkout.

## Staff workflow

1. Enter an approved staff email and open the eight-digit code in the same browser where you requested it. Codes expire after ten minutes. Sessions last eight hours, and signing out revokes the session.
2. Select **Create form**. Give each field a label and a unique key. Text, long text, email, phone, whole number, date, select and checkbox fields are supported. Keep a field’s key when changing its wording. Use **Accept submissions** to open or pause the endpoint.
3. The form owner receives the staff notification. Add rules for other fixed mailboxes or select an email field as the recipient. Use `{{first-name}}` to reference a field with the key `first-name`. AI rules send the prompt and its referenced answers to Workers AI. Write the fallback message that should be sent if generation is unavailable. Leave confidential fields out of prompts and visitor messages unless their use is approved.
4. Open **Connect an HTML form** and copy its HTML into the church website. An existing HTML form can use the same action, input names, honeypot and Turnstile widget. Include the Turnstile loader once per page. After changing fields, update the published HTML. The built-in campus and ministry forms take their fields from the website source and keep their existing staff routing.
5. Open an individual entry to read its answers and messages, see mail acceptance and mark it reviewed. **Download all entries (CSV)** produces one row per entry for that form, including fields removed since submission. **Download entries from all my forms (CSV)** produces one row per answer across the forms you can access. Keep the page open during a large export. The CRM assembles one file and offers **Save CSV** when it is ready. An API client can call either CSV endpoint with `?part=first` and append each response in order, following the `X-CSV-Next` header until absent.

## Local development

For local development, run `npm run build`, apply the migrations with `npx wrangler d1 migrations apply DB --local --config crm/wrangler.jsonc`, then run `npm run dev:crm` and open `http://localhost:8787`. To connect the local Astro site, run `PUBLIC_FORM_CRM_ORIGIN=http://localhost:8787 npm run dev` and open `http://localhost:4321`. Use test configuration in `crm/.dev.vars` for individual integrations. Set `TEST_MAILBOXES` for local submission notifications. Only the explicit CRM setting `FORM_MODE=send` enables live delivery and checkout. The automated suite exercises sign-in and submission with simulated mail, AI and spam checks.

## Hosted testing

`npm run build:testing` connects the Withers Co demo website to the dedicated `presence-forms-test` Worker. Use `crm/wrangler.testing.jsonc` for this Worker and its D1 migrations. Deploy the CRM first, then publish the same build with `wrangler deploy --config wrangler.jsonc`. Keep this build selection for subsequent demo releases. The website and CRM both use their own `workers.dev` addresses.

Set the testing Worker’s `STAFF_ACCESS`, `FORM_FROM`, `TEST_MAILBOXES` (comma-separated), `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET`. The widget must permit the demo website hostname. Sign-in codes go to the staff member who requests them. All submission notifications go to the designated testers, including copies of visitor messages. Newsletter and payment forms save test entries and stop before opening the provider.

## Church account setup

Use the church’s Cloudflare account and its verified sender. Confirm the account, the proposed subdomain and a church-controlled test mailbox with Kent. The CRM deploy command below attaches its configured custom domain.

1. From the repository root, use the pinned Node version. Run `npm ci`, `npm run check`, `npm run build` and `npm test`. The build generates the public site, the native form routes and the CRM assets. Dry-run the CRM bundle with `npx wrangler deploy --config crm/wrangler.jsonc --dry-run`.
2. Create a D1 database with `npx wrangler d1 create presence-forms --config crm/wrangler.jsonc`. Set its returned `database_id` on the `DB` binding in the church’s copy of [the CRM configuration](wrangler.jsonc). Run `npx wrangler d1 migrations apply DB --remote --config crm/wrangler.jsonc`. The migrations register the built-in forms and preserve their existing settings. Confirm rate-limit namespace `1002` is dedicated to this application.
3. Set up Cloudflare Email Sending for the church’s sender domain and enable sending to visitor addresses. Configure Workers AI if AI email rules will be used. The configured text model is Cloudflare’s hosted Llama 3.3. [Email Sending setup](https://developers.cloudflare.com/email-service/get-started/send-emails/) · [Workers AI model](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/)
4. Create a managed Turnstile widget for the public **website hostname**. Set the CRM variables `TURNSTILE_SITE_KEY` and `SITE_ORIGIN` and confirm `CRM_ORIGIN` in the configuration. Production currently expects the website at `https://presence.org.au` and the CRM at `https://forms.presence.org.au`. A staging deployment needs its own approved website origin, widget, CRM origin, database and staff settings. Verification checks the hostname, action and form ID. [Turnstile verification](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
5. Store each of the following on the **CRM Worker** using `npx wrangler secret put NAME --config crm/wrangler.jsonc`. Choose a retention period for entries, delivery bodies and downloaded exports with the church. Entries persist until removed by the database administrator.

| Setting | Value |
| --- | --- |
| `FORM_FROM` | A church-controlled address on the verified sending domain |
| `FORM_RECIPIENTS` | JSON mapping native inbox groups to approved mailboxes. Groups are `office`, `pastoral`, `groups`, `business`, `toowoomba` and `philippines`. A form ID overrides its group. |
| `STAFF_ACCESS` | JSON mapping each approved staff email to an array of grants. For example, `{"editor@example.org":[],"pastor@example.org":["group:pastoral"],"assistant@example.org":["form:welcomecard"]}`. Replace all examples with approved identities. Each staff member can manage their own forms. A grant permits viewing, editing and exporting the specified form or group. Removing an owner from the staff list also closes intake on their custom forms. |
| `TURNSTILE_SECRET` | The private key paired with the public website widget |

6. At the approved subdomain activation, deploy with `npx wrangler deploy --config crm/wrangler.jsonc`. Sign in, create a test form, publish its snippet on the approved site origin and submit fictitious details to the church-controlled mailbox. Check the individual entry, CSV, staff notification, visitor email and selected AI rule. Verify an account with different grants has the intended access.
7. The website production build (`PUBLIC_DEPLOYMENT=production`) posts to `https://forms.presence.org.au/f/{id}` and reads the public Turnstile key from the CRM. An alternate deployment may set `PUBLIC_FORM_CRM_ORIGIN` and optionally supply `PUBLIC_TURNSTILE_SITE_KEY` at build time. Deploy the tested website and CRM from the same source revision at Kent’s approved cutover. Verify the campus, DISC, Mailchimp and PayPal paths on the public pages. A CRM-enabled build retires the old mail-only endpoints.

## Delivery and recovery

The Worker saves the entry even when the mail sender or church inbox is unavailable. Its five-minute scheduled handler retries temporary failures with backoff. After five unsuccessful attempts, staff can correct the configuration and retry the message from the entry. Open a message to read its text, recipient and delivery status. **Accepted by mail service** records the provider acknowledgement. Verify arrival in the destination mailbox during launch.

A definite failure can be retried after its cause is fixed. If the Worker lost the provider acknowledgement, the entry shows **Acceptance unconfirmed**. Check the provider’s activity before retrying that message. Staff notifications and visitor emails have independent delivery states. Visitor mail is capped at six messages per destination per hour.

To roll back the website integration, restore the previous working website deployment or set the website build variable `PUBLIC_FORM_MODE=legacy` and rebuild with the existing native email settings. Leave the CRM database and Worker available to authorised staff for entries already received and pending delivery. Use Cloudflare’s [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) for database recovery.

## Future hosted forms and payments

The current public contract uses stable form and field IDs. Entry snapshots preserve the labels, keys and values that were submitted. A hosted renderer can consume the same schema and submission endpoint, with schema extensions for conditional sections and repeatable groups. For a future Stripe release, associate a server-created Checkout Session with the entry ID and confirm payment from a verified, idempotent webhook. Store payment references and status separately from form answers.
