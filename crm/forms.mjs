import { configureConnections } from './integrations/connections.mjs';
import nativeForms from '../src/data/forms.mjs';
import routes from '../.astro/form-routes.json' with { type: 'json' };
import { isEmail } from '../worker/form-fields.mjs';
import { ended } from '../src/lib/calendar.mjs';
import { requireThat, staff } from './security.mjs';

export const fieldTypes = ['text', 'email', 'tel', 'textarea', 'number', 'date', 'select', 'checkbox'];
const fieldKey = /^[a-z][a-z0-9_-]{0,47}$/;
const hasNative = (id) => Object.hasOwn(nativeForms, id);
export const references = (template) =>
  Array.from(template.matchAll(/\{\{([^{}]+)\}\}/g), (match) => match[1]);
function input(ok, message) {
  requireThat(ok, 422, message);
}
function string(value, max, label) {
  input(typeof value === 'string' && value.trim().length > 0 && value.length <= max, 'Check ' + label + '.');
  return value.trim();
}
function single(value, max, label) {
  const clean = string(value, max, label);
  input(!/[\x00-\x1f\x7f]/.test(clean), 'Use one line for ' + label + '.');
  return clean;
}

export function formConfig(inputData, native) {
  const title = single(inputData.title, 120, 'the form name');
  const fields = native?.fields || inputData.fields;
  input(Array.isArray(fields) && fields.length && fields.length <= 80, 'Add between 1 and 80 fields.');
  const keys = new Set();
  const schema = native
    ? fields
    : fields.map((field) => {
        input(
          field &&
            typeof field === 'object' &&
            typeof field.id === 'string' &&
            fieldKey.test(field.id) &&
            !Object.hasOwn(Object.prototype, field.id) &&
            !keys.has(field.id),
          'Give each field a unique key starting with a lowercase letter.'
        );
        input(
          field.id !== 'cf-turnstile-response',
          'The key cf-turnstile-response is reserved for spam protection.'
        );
        keys.add(field.id);
        input(fieldTypes.includes(field.type), 'Choose a supported field type.');
        const out = {
          id: field.id,
          label: single(field.label, 240, 'the field label'),
          type: field.type,
          required: field.required === true,
        };
        if (['select', 'checkbox'].includes(out.type)) {
          input(
            Array.isArray(field.options) && field.options.length > 0 && field.options.length <= 60,
            'Add choices to each choice field.'
          );
          out.options = [...new Set(field.options.map((choice) => single(choice, 200, 'the choice label')))];
        }
        return out;
      });
  const rules = inputData.rules ?? [];
  input(Array.isArray(rules) && rules.length <= 8, 'Use up to eight additional email rules.');
  const checked = rules.map((rule) => {
    input(rule && ['fixed', 'field'].includes(rule.toType), 'Choose an email destination.');
    const to = single(rule.to, 254, 'the recipient');
    input(
      rule.toType === 'fixed' ? isEmail(to) : schema.some((f) => f.id === to && f.type === 'email'),
      'Choose a valid mailbox or an email field.'
    );
    const subject = single(rule.subject, 180, 'the email subject');
    input(['template', 'ai'].includes(rule.mode), 'Choose a message type.');
    const body = string(rule.body, 4000, 'the email text or prompt');
    const fallback = rule.mode === 'ai' ? string(rule.fallback, 4000, 'the fallback email text') : '';
    for (const template of [body, fallback]) {
      input(
        references(template).every((id) => schema.some((f) => f.type !== 'section' && f.id === id)),
        'A message refers to an unknown field.'
      );
      input(!/[{}]/.test(template.replace(/\{\{[^{}]+\}\}/g, '')), 'Use {{field-key}} for field references.');
    }
    return { toType: rule.toType, to, subject, mode: rule.mode, body, fallback };
  });
  return { title, active: inputData.active !== false, ...(!native && { fields: schema }), rules: checked };
}
function materialise(id, row) {
  const native = hasNative(id) ? nativeForms[id] : null;
  if (!native && !row) return null;
  const config = row ? JSON.parse(row.config) : {};
  const route = native ? routes[id] : null;
  const fields = native
    ? native.fields.map((f) =>
        f.id === 'location' && route?.locationOptions ? { ...f, options: route.locationOptions } : f
      )
    : config.fields;
  return {
    id,
    title: config.title || native?.label,
    active: config.active !== false,
    version: row?.version || 0,
    fields,
    rules: config.rules || [],
    connections: config.connections || [],
    connectionPins: config.connectionPins || {},
    owner: row?.owner || null,
    native: Boolean(native),
    inbox: native?.inbox,
    route,
    welcome: native?.welcome,
    handoff: native?.handoff,
    scales: native?.scales,
    inputFields: native?.inputFields,
  };
}
export const formById = async (db, id) =>
  materialise(id, await db.prepare('SELECT * FROM forms WHERE id=?').bind(id).first());
export function intakeStatus(form, staffAccess) {
  if (form.route?.until && ended(form.route.until, form.route.zone)) return 'expired';
  if (!form.native && !staffAccess.has(form.owner)) return 'owner-unavailable';
  return form.active ? 'open' : 'paused';
}
export function canManage(form, user) {
  return (
    form &&
    (form.owner === user.email ||
      user.grants.includes('form:' + form.id) ||
      (form.native && user.grants.includes('group:' + form.inbox)))
  );
}
export async function formsFor(env, user) {
  // Include only owned rows and explicitly shared forms in the dashboard query.
  const shared = user.grants
    .filter((grant) => typeof grant === 'string' && grant.startsWith('form:'))
    .map((grant) => grant.slice(5));
  const ids = [
    ...new Set([
      ...shared,
      ...Object.keys(nativeForms).filter((id) => canManage(materialise(id, null), user)),
    ]),
  ];
  const { results } = await env.DB.prepare(
    'SELECT * FROM forms WHERE owner=? OR id IN (SELECT value FROM json_each(?))'
  )
    .bind(user.email, JSON.stringify(ids))
    .all();
  const rows = new Map(results.map((row) => [row.id, row]));
  const staffAccess = staff(env);
  return [...new Set([...rows.keys(), ...ids.filter(hasNative)])]
    .map((id) => materialise(id, rows.get(id)))
    .filter((form) => canManage(form, user))
    .map((form) => ({
      id: form.id,
      title: form.title,
      active: form.active,
      native: form.native,
      intakeStatus: intakeStatus(form, staffAccess),
    }))
    .sort((a, b) => a.title.localeCompare(b.title));
}
export async function saveForm(env, user, prior, data) {
  const config = formConfig(data, prior?.native && nativeForms[prior.id]);
  const id = prior?.id ?? crypto.randomUUID();
  const db = env.DB;
  config.connections = data.connections === undefined ? prior?.connections || [] : data.connections;
  const versions =
    data.connections === undefined
      ? Object.fromEntries(
          Object.entries(prior?.connectionPins || {}).map(([key, pin]) => [key, pin.signature])
        )
      : data.connectionVersions;
  config.connectionPins = await configureConnections(
    env,
    { ...prior, id, fields: config.fields || prior?.fields },
    config.connections,
    versions
  );
  if (!prior) {
    await db
      .prepare('INSERT INTO forms(id,owner,config,version) VALUES(?,?,?,1)')
      .bind(id, user.email, JSON.stringify(config))
      .run();
  } else {
    requireThat(data.version === prior.version, 409, 'This form changed. Reopen it before saving.');
    const query =
      prior.version === 0
        ? db
            .prepare('INSERT INTO forms(id,config,version) VALUES(?,?,1) ON CONFLICT DO NOTHING')
            .bind(id, JSON.stringify(config))
        : db
            .prepare('UPDATE forms SET config=?,version=version+1 WHERE id=? AND version=?')
            .bind(JSON.stringify(config), id, prior.version);
    requireThat((await query.run()).meta.changes === 1, 409, 'This form changed. Reopen it before saving.');
  }
  return { id };
}
