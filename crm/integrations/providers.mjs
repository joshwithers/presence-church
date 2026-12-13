import { DeliveryError, providerRequest } from './transport.mjs';

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const phone = /^\+[1-9]\d{1,14}$/;
const hasField = (fields, key, type) => fields.some((f) => f.id === key && f.type === type);
function optIn(config, fields, type) {
  return (
    hasField(fields, config.recipient, type) &&
    fields.some(
      (f) => f.id === config.consentField && f.type === 'checkbox' && f.options?.includes(config.consentValue)
    )
  );
}
function contact(config, values) {
  if (!config.replaces && !values[config.consentField]?.includes(config.consentValue)) return null;
  const to = values[config.recipient]?.[0];
  return to ? { to } : null;
}

const buttondown = {
  name: 'Buttondown',
  describe: (c) =>
    (c.newsletter ? 'Newsletter ' + c.newsletter : 'Newsletter assigned to this API key') +
    ' · ' +
    c.recipient +
    ' · ' +
    (c.consentValue || 'Dedicated Subscribe form'),
  replaces: 'Mailchimp',
  valid: (c, fields) =>
    (c.replaces ? hasField(fields, c.recipient, 'email') : optIn(c, fields, 'email')) &&
    (c.newsletter === undefined || (typeof c.newsletter === 'string' && uuid.test(c.newsletter))),
  plan: contact,
  send(config, payload, secret, jobId) {
    return providerRequest(
      'https://api.buttondown.com/v1/subscribers',
      {
        method: 'POST',
        headers: {
          Authorization: 'Token ' + secret,
          ...(config.newsletter && { 'Buttondown-Context': config.newsletter }),
          'X-Idempotency-Key': jobId,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ email_address: payload.to }),
      },
      (result) => uuid.test(result?.id) && result.id,
      async (response) => {
        if (response.status === 409) return new DeliveryError('pending', 'Signup is already being processed');
        if (response.status === 400) {
          const error = await response.json().catch(() => null);
          if (['email_already_exists', 'subscriber_already_exists'].includes(error?.code))
            return new DeliveryError('skipped', 'Address already exists in Buttondown');
        }
      }
    );
  },
};
const twilio = {
  name: 'Twilio SMS',
  metered: true,
  describe: (c) =>
    c.messagingService +
    ' · Up to ' +
    c.dailyLimit +
    ' dispatches per 24 hours · ' +
    c.recipient +
    ' · ' +
    c.consentValue +
    ' · ' +
    c.message,
  valid: (c, fields) =>
    optIn(c, fields, 'tel') &&
    typeof c.account === 'string' &&
    /^AC[a-f0-9]{32}$/i.test(c.account) &&
    typeof c.apiKeySid === 'string' &&
    /^SK[a-f0-9]{32}$/i.test(c.apiKeySid) &&
    Number.isSafeInteger(c.dailyLimit) &&
    c.dailyLimit > 0 &&
    typeof c.messagingService === 'string' &&
    /^MG[a-f0-9]{32}$/i.test(c.messagingService) &&
    typeof c.message === 'string' &&
    c.message.trim().length > 0 &&
    c.message.length <= 320,
  plan(config, values) {
    const destination = contact(config, values);
    if (!destination) return null;
    const to = destination.to.replace(/[ ()-]/g, '');
    if (!phone.test(to))
      return { state: 'skipped', detail: 'An international phone number is required for SMS' };
    return { to, text: config.message };
  },
  send(config, payload, secret) {
    return providerRequest(
      'https://api.twilio.com/2010-04-01/Accounts/' + config.account + '/Messages.json',
      {
        method: 'POST',
        headers: { Authorization: 'Basic ' + btoa(config.apiKeySid + ':' + secret) },
        body: new URLSearchParams({
          To: payload.to,
          MessagingServiceSid: config.messagingService,
          Body: payload.text,
        }),
      },
      (result) => /^SM[0-9a-f]{32}$/i.test(result?.sid) && result.sid
    );
  },
};
const stripe = {
  name: 'Stripe Checkout',
  describe: (c) => c.url,
  replaces: 'PayPal',
  valid: (c) => typeof c.url === 'string' && /^https:\/\/buy\.stripe\.com\/[a-zA-Z0-9_]+$/.test(c.url),
  handoff(config, entry) {
    const url = new URL(config.url);
    url.searchParams.set('client_reference_id', entry);
    return { provider: 'Stripe Checkout', method: 'GET', action: url.href };
  },
};

export const providers = new Map([
  ['buttondown', buttondown],
  ['twilio', twilio],
  ['stripe-link', stripe],
]);

export function dispatchConnection(adapter, config, payload, env, jobId) {
  const secret = env['CONNECT_' + payload.connection.toUpperCase()];
  if (typeof secret !== 'string' || !secret.trim())
    throw new DeliveryError('pending', 'Configure the connection credential');
  return () => adapter.send(config, payload, secret, jobId);
}
