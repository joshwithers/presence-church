import { digest, now, requireThat, staff, testingMode } from '../security.mjs';
import { providers, dispatchConnection } from './providers.mjs';
import { DeliveryError } from './transport.mjs';

function catalog(env) {
  try {
    const value =
      typeof env.FORM_CONNECTIONS === 'string' ? JSON.parse(env.FORM_CONNECTIONS) : env.FORM_CONNECTIONS;
    return new Map(
      Object.entries(value || {}).filter(
        ([id, config]) =>
          /^[a-z][a-z0-9_]{0,39}$/.test(id) && providers.has(config?.type) && Array.isArray(config.forms)
      )
    );
  } catch {
    return new Map();
  }
}

async function signature(config) {
  // Reordering bindings or changing a display label does not change a destination.
  const keys = Object.keys(config)
    .filter((key) => key !== 'label' && key !== 'forms')
    .sort();
  return digest(JSON.stringify(keys.map((key) => [key, config[key]])));
}

function available(config, form) {
  const adapter = providers.get(config?.type);
  if (!adapter || !config.forms.includes(form.id)) return false;
  if (config.replaces) {
    if (config.replaces !== adapter.replaces || config.replaces !== form.handoff?.provider) return false;
  } else if (adapter.handoff && form.handoff) return false;
  try {
    return adapter.valid(config, form.fields);
  } catch {
    return false;
  }
}

export async function connectionOptions(env, form) {
  const options = [];
  for (const [id, config] of catalog(env)) {
    if (!available(config, form)) continue;
    const adapter = providers.get(config.type);
    const version = await signature(config);
    options.push({
      id,
      label: config.label || id,
      provider: adapter.name,
      description: adapter.describe(config),
      version,
      selected: form.connectionPins?.[id]?.signature === version,
    });
  }
  for (const id of form.connections) {
    if (!options.some((option) => option.id === id))
      options.push({
        id,
        label: id,
        provider: 'Configuration unavailable',
        selected: false,
        unavailable: true,
      });
  }
  return options;
}

export async function configureConnections(env, form, requested, versions) {
  requireThat(
    Array.isArray(requested) && requested.length <= 8 && new Set(requested).size === requested.length,
    422,
    'Choose up to eight different connections.'
  );
  const configs = catalog(env);
  const pins = Object.create(null);
  let handoffs = 0;
  for (const id of requested) {
    const config = configs.get(id);
    requireThat(available(config, form), 422, 'A connection is unavailable for these form fields.');
    const adapter = providers.get(config.type);
    if (adapter.handoff || config.replaces) handoffs++;
    const version = await signature(config);
    requireThat(versions?.[id] === version, 409, 'A connection changed. Reopen its settings before saving.');
    const previous = form.connectionPins?.[id];
    const activation = previous?.signature === version ? previous.activation : crypto.randomUUID();
    pins[id] = { type: config.type, replaces: config.replaces || null, signature: version, activation };
  }
  requireThat(handoffs <= 1, 422, 'Choose one provider to handle the visitor’s next step.');
  return pins;
}

export async function planConnections(env, form, values, entry) {
  const jobs = [];
  let handoff,
    checkoutPin,
    checkoutUnavailable = false,
    replacesNative = false;
  const configs = catalog(env);
  for (const id of form.connections) {
    const pin = form.connectionPins[id];
    const adapter = providers.get(pin?.type);
    if (pin?.replaces) replacesNative = true;
    const config = configs.get(id);
    const base = {
      kind: 'Connection ' + id,
      channel: pin?.type || 'unavailable',
      connection: id,
      formId: form.id,
      signature: pin?.signature,
      activation: pin?.activation,
      testing: testingMode(env),
    };
    if (!available(config, form) || (await signature(config)) !== pin?.signature) {
      jobs.push({ ...base, state: 'skipped', detail: 'Review the connection in form settings' });
      if (adapter?.handoff) checkoutUnavailable = true;
      continue;
    }
    try {
      if (adapter.handoff) {
        handoff = adapter.handoff(config, entry);
        checkoutPin = { id, signature: pin.signature, activation: pin.activation };
      } else {
        const payload = adapter.plan(config, values);
        if (payload)
          jobs.push({ ...payload, ...base, visitor: typeof payload.to === 'string' && Boolean(payload.to) });
      }
    } catch {
      jobs.push({ ...base, state: 'skipped', detail: 'The service could not prepare this submission' });
      if (adapter.handoff) checkoutUnavailable = true;
    }
  }
  return { jobs, handoff, checkoutPin, checkoutUnavailable, replacesNative };
}

export async function checkoutAvailable(env, form, pin) {
  const config = catalog(env).get(pin.id);
  return (
    form.connectionPins[pin.id]?.signature === pin.signature &&
    form.connectionPins[pin.id]?.activation === pin.activation &&
    available(config, form) &&
    (await signature(config)) === pin.signature
  );
}

export async function prepareConnection(env, job, payload) {
  if (payload.testing || testingMode(env))
    throw new DeliveryError('simulated', 'Test submission. No provider request was made.');
  const config = catalog(env).get(payload.connection);
  const adapter = providers.get(config?.type);
  const form = await env.DB.prepare('SELECT owner,config,version FROM forms WHERE id=?')
    .bind(payload.formId)
    .first();
  const settings = form && JSON.parse(form.config);
  if (
    !adapter?.send ||
    config.type !== job.channel ||
    !config.forms.includes(payload.formId) ||
    !settings?.connections?.includes(payload.connection) ||
    settings.connectionPins?.[payload.connection]?.signature !== payload.signature ||
    settings.connectionPins?.[payload.connection]?.activation !== payload.activation ||
    (form.owner && !staff(env).has(form.owner)) ||
    (await signature(config)) !== payload.signature
  )
    throw new DeliveryError('skipped', 'Connection removed or changed before delivery');
  const send = dispatchConnection(adapter, config, payload, env, job.id);
  return {
    formVersion: form.version,
    async send() {
      if (adapter.metered) {
        // Reserve before the call so concurrent requests and manual retries share one ceiling.
        const timestamp = now();
        let reservation;
        try {
          reservation = await env.DB.prepare(
            `INSERT INTO connection_attempts(connection,started)
             SELECT ?,? WHERE (SELECT COUNT(*) FROM connection_attempts WHERE connection=? AND started>?)<?`
          )
            .bind(payload.connection, timestamp, payload.connection, timestamp - 86400, config.dailyLimit)
            .run();
        } catch {
          throw new DeliveryError('pending', 'Connection capacity check unavailable');
        }
        if (!reservation.meta.changes)
          throw new DeliveryError('limited', 'Connection dispatch limit reached for the past 24 hours');
      }
      return send();
    },
  };
}
