# Connecting services to a form

A form manager can enable approved services under **Form settings → Connected services**. A connection can add an optional newsletter signup, send a fixed SMS or offer checkout. The form keeps its existing endpoint. Each entry shows the service outcome alongside its email notifications.

## Set up a connection

1. Create the form and copy the ID from its endpoint. For an optional signup or SMS, add the email or phone field and a checkbox that names what the visitor is agreeing to. Publish matching inputs on the website. Ask for an international phone number with its country code for SMS.
2. Set the CRM Worker's `FORM_CONNECTIONS` binding to a JSON object. Each key names one connection. Use a stable lowercase ID starting with a letter, up to 40 characters, with digits and underscores allowed. List the exact form IDs authorised to use it. The example below uses fictional identifiers.
3. For Buttondown and Twilio, store the credential in a Worker secret named `CONNECT_` followed by the uppercase connection ID. For example, `CONNECT_RETREAT_NEWS` holds the Buttondown API key and `CONNECT_RETREAT_SMS` holds the secret for a Twilio messaging API key. Keep each credential associated with its approved account. Use a fresh connection ID when moving a service to another account.
4. Open the form settings, check the destination and consent wording, select the connections and save. Changing a destination, field mapping or SMS template requires a fresh selection. Removing a connection prevents queued jobs from using it. A credential rotation that changes a configured key SID also needs a fresh selection.
5. The hosted testing Worker simulates these services. Staff can submit fictitious details and inspect the entry. On a live deployment, verify the first authorised signup, message or checkout in its provider dashboard.

```json
{
  "retreat_news": {
    "type": "buttondown",
    "label": "Church newsletter",
    "forms": ["example-retreat-form"],
    "recipient": "email",
    "consentField": "contact_choices",
    "consentValue": "Send me church news"
  },
  "retreat_sms": {
    "type": "twilio",
    "label": "Retreat reminder",
    "forms": ["example-retreat-form"],
    "recipient": "mobile",
    "consentField": "contact_choices",
    "consentValue": "Text me the retreat details",
    "account": "AC00000000000000000000000000000000",
    "dailyLimit": 50,
    "apiKeySid": "SK00000000000000000000000000000000",
    "messagingService": "MG00000000000000000000000000000000",
    "message": "Thanks for registering. The retreat starts at 10 am."
  },
  "retreat_fee": {
    "type": "stripe-link",
    "label": "Retreat registration fee",
    "forms": ["example-retreat-form"],
    "url": "https://buy.stripe.com/test_example"
  }
}
```

**Buttondown** receives only the selected email address and handles double opt-in. Use a newsletter-specific API key with subscriber write permission. A platform account can also specify the newsletter UUID in a `newsletter` property. Each queued signup uses its own stable idempotency key. An existing or unsubscribed address keeps its provider settings. [Creating a subscriber](https://docs.buttondown.com/api-subscribers-create) · [API authentication](https://docs.buttondown.com/api-authentication) · [Idempotency keys](https://docs.buttondown.com/api-idempotency-keys)

**Twilio** receives the opted-in phone number, approved Messaging Service SID and configured message. Choose the maximum number of dispatch attempts this connection can make in a rolling 24 hours. Concurrent submissions and manual retries share this limit. A blocked message stays on its entry for staff to retry when capacity is available. A dispatch can contain multiple billable SMS segments. Each accepted SMS records its Twilio message SID. Staff can use that SID to check final delivery. [Twilio API keys](https://www.twilio.com/docs/iam/api-keys) · [Twilio Message resource](https://www.twilio.com/docs/messaging/api/message-resource)

**Stripe Checkout** uses an existing church-approved Payment Link. Configure the product, amount and currency in Stripe. The visitor continues to Stripe with the entry ID as `client_reference_id`. The CRM records that it offered checkout. Confirm payment in Stripe. The link is reusable. A future release can issue a separate Checkout Session for each registration and automate fulfilment from verified, deduplicated Stripe payment events. [Stripe Payment Link parameters](https://docs.stripe.com/payment-links/url-parameters)

## Switching an existing website form

To move a dedicated newsletter form, configure a Buttondown connection with its exact form ID (for example `newsletter-enewsletter`), `"recipient": "EMAIL"` and `"replaces": "Mailchimp"`. The visitor's **Subscribe** action is the opt-in on these dedicated forms. Select the replacement in form settings. This routes new entries directly to Buttondown and suppresses the Mailchimp handoff. Other forms require their own explicit opt-in choice. For the existing Toowoomba giving form, a Stripe connection can specify `"forms": ["toowoomba-paypal"]` and `"replaces": "PayPal"`. Deselect and save to restore the original provider for new entries.

## Failure and recovery

The entry and all required jobs commit together. A duplicate submission with the same submission key produces one set of jobs. Custom HTML clients should send a UUID in `_submission` and reuse it for retries of the same answers. Each service runs independently. Provider rate limits honour the retry interval. A missing credential retries with backoff. After five unsuccessful attempts, staff can correct the configuration and retry from the entry. A provider timeout, an unreadable acceptance receipt or an interrupted send is marked **Acceptance unconfirmed**. Check the provider's activity before manually retrying to avoid sending a second message.

A removed or changed connection is marked **Skipped**. Re-enabling a different destination applies to new submissions. Test entries retain their simulation setting across retries. The hourly recipient limit applies independently to email, newsletter and SMS delivery.

## Adding another provider

Register an adapter in [providers.mjs](integrations/providers.mjs). Supply a staff-facing `name`, a safe `describe(config)` summary and a `valid(config, fields)` check. For background work, implement `plan(config, values)` to select authorised fields and check consent, then `send(config, payload, secret, jobId)` to make the request and return a verified provider receipt. Return `null` from `plan` when the visitor did not request the service. For a hosted checkout, implement `handoff(config, entryId)` and restrict the permitted destination inside `valid`.

The submission handler, staff interface, testing mode, delivery queue and retry controls are shared. Add a contract test with simulated provider responses in [check-crm.mjs](../scripts/check-crm.mjs). Apply all CRM D1 migrations, including [0003_integrations.sql](migrations/0003_integrations.sql), before deploying the Worker.
