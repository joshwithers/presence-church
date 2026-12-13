import assert from 'node:assert/strict';
import { readdir, readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'parse5';
import { after, before, test } from 'node:test';
import { getPlatformProxy } from 'wrangler';
import crm from '../crm/index.mjs';
import native from '../src/data/forms.mjs';
import routes from '../.astro/form-routes.json' with { type: 'json' };
import { ended } from '../src/lib/calendar.mjs';

const site = 'https://church.example',
  host = 'https://forms.church.example';
const owner = 'editor@example.org',
  other = 'office@example.org';
const temp = await mkdtemp(join(tmpdir(), 'church-crm-test-'));
const configPath = join(temp, 'wrangler.json');
await writeFile(
  configPath,
  JSON.stringify({
    name: 'crm-test',
    compatibility_date: '2026-12-10',
    d1_databases: [{ binding: 'DB', database_name: 'local-test' }],
  })
);
const platform = await getPlatformProxy({ configPath, persist: false });
let env,
  originalFetch,
  sent = [],
  checks = new Map(),
  tasks = [];
const ctx = {
  waitUntil(p) {
    tasks.push(p);
  },
};
async function settled() {
  await Promise.all(tasks.splice(0));
}
before(async () => {
  const db = platform.env.DB;
  for (const name of (await readdir('crm/migrations')).filter((f) => f.endsWith('.sql')).sort()) {
    for (const sql of (await readFile('crm/migrations/' + name, 'utf8')).split(';').filter((s) => s.trim())) {
      await db.prepare(sql).run();
    }
  }
  assert.deepEqual(
    (await db.prepare('SELECT id FROM forms WHERE owner IS NULL ORDER BY id').all()).results.map((f) => f.id),
    Object.keys(native).sort()
  );
  env = {
    DB: db,
    CRM_ORIGIN: host,
    SITE_ORIGIN: site,
    TURNSTILE_SITE_KEY: 'fixture',
    TURNSTILE_SECRET: 'fixture',
    FORM_LIMIT: { limit: async () => ({ success: true }) },
    FORM_FROM: 'church@example.org',
    FORM_MODE: 'send',
    FORM_RECIPIENTS: JSON.stringify(
      Object.fromEntries(Object.values(native).map((f) => [f.inbox, f.inbox + '@example.org']))
    ),
    STAFF_ACCESS: JSON.stringify({ [owner]: ['group:pastoral'], [other]: ['group:office'] }),
    EMAIL: {
      send: async (mail) => {
        sent.push(mail);
        return { messageId: 'local' };
      },
    },
    AI: { run: async () => ({ response: 'Generated acknowledgement' }) },
  };
  originalFetch = globalThis.fetch;
  globalThis.fetch = (url, options) => {
    if (url !== 'https://challenges.cloudflare.com/turnstile/v0/siteverify')
      return originalFetch(url, options);
    const token = options.body.get('response'),
      id = checks.get(token);
    checks.delete(token);
    return Promise.resolve(
      Response.json({ success: Boolean(id), hostname: 'church.example', action: 'church_form', cdata: id })
    );
  };
});
after(async () => {
  globalThis.fetch = originalFetch;
  await settled();
  await platform.dispose();
  await rm(temp, { recursive: true, force: true });
});
async function request(
  path,
  { method = 'GET', data, cookie, origin = host, bindings = env, headers = {} } = {}
) {
  const init = { method, headers: { Origin: origin, Accept: 'application/json', ...headers } };
  if (cookie) init.headers.Cookie = cookie;
  if (data instanceof URLSearchParams) init.body = data;
  else if (data !== undefined) {
    init.body = JSON.stringify(data);
    init.headers['Content-Type'] = 'application/json';
  }
  return crm.fetch(new Request(host + path, init), bindings, ctx);
}
const cookieOn = (response) => response.headers.getSetCookie()[0].split(';')[0];
async function login(email) {
  const r = await request('/api/login', { method: 'POST', data: { email } });
  assert.equal(r.status, 200);
  await settled();
  const cookie = cookieOn(r),
    code = sent
      .findLast((mail) => mail.to === email && mail.subject.includes('sign-in'))
      .text.match(/\b\d{8}\b/)[0];
  const verify = () => request('/api/login/verify', { method: 'POST', cookie, data: { code } });
  assert.equal((await request('/api/login/verify', { method: 'POST', data: { code } })).status, 401);
  const response = await verify();
  assert.equal(response.status, 200);
  assert.match(response.headers.getSetCookie()[0], /Secure; HttpOnly; SameSite=Strict/);
  assert.equal((await verify()).status, 401);
  return cookieOn(response);
}
function publicBody(id, answers) {
  const token = crypto.randomUUID();
  checks.set(token, id);
  return new URLSearchParams([
    ...Object.entries(answers),
    ['cf-turnstile-response', token],
    ['_submission', crypto.randomUUID()],
  ]);
}
const post = (id, data, extra = {}) => request('/f/' + id, { method: 'POST', origin: site, data, ...extra });
const initial = {
  title: 'Welcome visitors',
  active: true,
  fields: [
    { id: 'name', label: 'Name', type: 'text', required: true },
    { id: 'email', label: 'Email', type: 'email', required: true },
    { id: 'notes', label: 'Private notes', type: 'textarea' },
  ],
  rules: [
    {
      toType: 'field',
      to: 'email',
      mode: 'ai',
      subject: 'Thank you',
      body: 'Greet {{name}}',
      fallback: 'Thanks {{name}}',
    },
    {
      toType: 'fixed',
      to: 'team@example.org',
      mode: 'template',
      subject: 'New visitor',
      body: 'Visitor {{name}}',
    },
  ],
};

test('sign-in requires an approved mailbox, a fresh code and its original browser; access revocation is immediate', async () => {
  assert.equal((await request('/api/forms')).status, 401);
  const count = sent.length;
  const unknown = await request('/api/login', { method: 'POST', data: { email: 'unknown@example.org' } });
  await settled();
  assert.equal(unknown.status, 200);
  assert.equal(sent.length, count);
  const cookie = await login(owner);
  const library = await (await request('/api/forms', { cookie })).json();
  assert(library.forms.some((f) => f.id === 'prayer-requests'));
  assert.equal((await request('/api/forms/toowoomba', { cookie })).status, 404);
  assert.equal(
    (await request('/api/forms', { cookie, bindings: { ...env, STAFF_ACCESS: '{}' } })).status,
    401
  );
  assert.equal(
    (await request('/api/logout', { cookie, origin: site, method: 'POST', data: {} })).status,
    403
  );
  assert.equal((await request('/api/logout', { cookie, method: 'POST', data: {} })).status, 200);
  assert.equal((await request('/api/forms', { cookie })).status, 401);
});
test('created forms, inbox, field-based AI, retry, per-form CSV, historical fields and isolation', async () => {
  const cookie = await login(owner),
    unprivileged = await login(other);
  const create = (data) => request('/api/forms', { cookie, method: 'POST', data });
  assert.equal((await create({ ...initial, rules: [{ ...initial.rules[0], to: 'name' }] })).status, 422);
  assert.equal(
    (await create({ ...initial, rules: [{ ...initial.rules[0], body: 'Use {{missing}}' }] })).status,
    422
  );
  const created = await create(initial);
  assert.equal(created.status, 201);
  const { id } = await created.json(),
    path = '/api/forms/' + id;
  const view = await (await request(path, { cookie })).json();
  assert.equal(view.endpoint, host + '/f/' + id);
  assert(view.html.includes('name="name"') && view.html.includes('data-cdata="' + id + '"'));
  const data = publicBody(id, {
    name: '=Example, "Visitor"',
    email: 'person@example.org',
    notes: 'Private\nquestion',
    to: 'bypass@example.org',
  });
  let prompt;
  const bindings = {
    ...env,
    AI: {
      run: async (_, body) => {
        prompt = body;
        return { response: 'Welcome to church.' };
      },
    },
  };
  const r = await post(id, data, { bindings });
  assert.equal(r.status, 200, await r.text());
  assert.equal(r.headers.get('access-control-allow-origin'), site);
  await settled();
  assert(prompt);
  assert(!JSON.stringify(prompt).includes('Private'));
  assert(sent.some((mail) => mail.to === owner && mail.text.includes('Private\nquestion')));
  assert(sent.some((mail) => mail.to === 'person@example.org' && mail.text === 'Welcome to church.'));
  assert(!sent.some((mail) => mail.to === 'bypass@example.org'));
  const count = sent.length;
  assert.equal((await post(id, data)).status, 200);
  await settled();
  assert.equal(sent.length, count);
  data.set('name', 'changed');
  assert.equal((await post(id, data)).status, 409);
  const list = await (await request(path + '/entries', { cookie })).json();
  assert.equal(list.items.length, 1);
  const detail = path + '/entries/' + list.items[0].id;
  const entry = await (await request(detail, { cookie })).json();
  assert.equal(entry.deliveries.length, 3);
  for (const item of entry.deliveries) assert.equal(item.state, 'sent');
  assert.equal((await request(detail, { cookie, method: 'PATCH', data: { reviewed: true } })).status, 200);
  for (const restricted of [path, path + '/entries', detail, path + '/entries.csv'])
    assert.equal((await request(restricted, { cookie: unprivileged })).status, 404);
  const revised = { ...initial, fields: initial.fields.slice(0, 2), version: view.form.version };
  assert.equal((await request(path, { cookie, method: 'PUT', data: revised })).status, 200);
  assert.equal((await request(path, { cookie, method: 'PUT', data: revised })).status, 409);
  const csv = await (await request(path + '/entries.csv', { cookie })).text();
  assert(csv.includes('Private notes [notes]') && csv.includes('Private\nquestion') && csv.includes('"Yes"'));
  assert(csv.includes(`"'=Example, ""Visitor"""`));
  const fallback = publicBody(id, { name: 'Visitor', email: 'fallback@example.org' });
  const badMail = {
    ...env,
    AI: {
      run: async () => {
        throw Error();
      },
    },
    EMAIL: {
      send: async (mail) => {
        if (mail.to === owner) throw Object.assign(Error(), { code: 'E_RATE_LIMIT_EXCEEDED' });
        sent.push(mail);
        return { messageId: 'ok' };
      },
    },
  };
  assert.equal((await post(id, fallback, { bindings: badMail })).status, 200);
  await settled();
  assert(sent.some((m) => m.to === 'fallback@example.org' && m.text === 'Thanks Visitor'));
  const queued = await env.DB.prepare(
    "SELECT id FROM deliveries WHERE state='pending' AND attempts=1"
  ).first();
  assert(queued);
  await env.DB.prepare('UPDATE deliveries SET due=0 WHERE id=?').bind(queued.id).run();
  await crm.scheduled({}, env);
  assert.equal(
    (await env.DB.prepare('SELECT state FROM deliveries WHERE id=?').bind(queued.id).first()).state,
    'sent'
  );
  assert.equal(
    (await request(path, { cookie, method: 'PUT', data: { ...revised, active: false, version: 2 } })).status,
    200
  );
  assert.equal((await post(id, publicBody(id, { name: 'A', email: 'e@example.org' }))).status, 410);
});
test('public protections reject invalid submissions and the native campus forms retain consent and email routing', async () => {
  const id = 'connect-goldcoast',
    good = () => publicBody(id, { name: 'Guest', email: 'guest@example.org', message: 'A private question' });
  const body = good();
  assert.equal((await post(id, body, { origin: 'https://another.example' })).status, 403);
  assert.equal(
    (await post(id, body, { bindings: { ...env, FORM_LIMIT: { limit: async () => ({ success: false }) } } }))
      .status,
    429
  );
  body.set('_website', 'filled');
  assert.equal((await post(id, body)).status, 400);
  body.delete('_website');
  body.set('cf-turnstile-response', 'invalid');
  assert.equal((await post(id, body)).status, 422);
  const wrong = publicBody('different', {});
  body.set('cf-turnstile-response', wrong.get('cf-turnstile-response'));
  assert.equal((await post(id, body)).status, 422);
  const native = await post(id, good(), { headers: { Accept: 'text/html' } });
  assert.equal(native.status, 200);
  assert.match(await native.text(), /Form received/);
  await settled();
  const welcome = sent.findLast((m) => m.to === 'guest@example.org');
  assert.deepEqual(welcome.cc, ['info@presence.org.au']);
  assert(!welcome.text.includes('private question'));
  assert(welcome.text.includes(site + '/courses/alpha'));
  assert(sent.some((m) => m.to === 'pastoral@example.org' && m.text.includes('A private question')));
  const prayer = publicBody('prayer-requests', {});
  assert.equal((await post('prayer-requests', prayer)).status, 422);
});
test('every native endpoint respects its event window and stores the published schema', async () => {
  for (const [id, form] of Object.entries(native)) {
    const data = publicBody(id, {});
    for (const f of (form.inputFields || form.fields).filter((f) => f.type !== 'section')) {
      const options = f.id === 'location' ? routes[id].locationOptions : f.options;
      data.append(
        f.id,
        options?.[0] ||
          { email: 'sample@example.org', date: '2026-04-15', number: '3', tel: '0400000000' }[f.type] ||
          'Sample'
      );
    }
    const closed = routes[id].until && ended(routes[id].until, routes[id].zone);
    const result = await post(id, data);
    assert.equal(result.status, closed ? 410 : 200, id);
    const saved = await env.DB.prepare('SELECT answers FROM entries WHERE form_id=? AND submission_key=?')
      .bind(id, data.get('_submission'))
      .first();
    if (closed) assert.equal(saved, null, id);
    else
      assert.deepEqual(
        JSON.parse(saved.answers).map((answer) => answer.id),
        form.fields.filter((f) => f.type !== 'section').map((f) => f.id),
        id
      );
    await settled();
  }
});
test('both CSV downloads include every page and a combined export includes only accessible forms', async () => {
  const cookie = await login(other),
    path = '/api/forms/send-us-an-email';
  const form = (await (await request(path, { cookie })).json()).form;
  assert(form);
  const sql = env.DB.prepare(
    'INSERT INTO entries(id,form_id,submission_key,fingerprint,challenge,answers,received) VALUES(?,?,?,?,?,?,?)'
  );
  const seed = (formId, name) => {
    const id = crypto.randomUUID();
    return sql.bind(
      id,
      formId,
      id,
      id,
      id,
      JSON.stringify([{ id: 'notes', label: 'Notes', display: name, values: [name] }]),
      12345
    );
  };
  await env.DB.batch([
    ...Array.from({ length: 62 }, (_, i) => seed(form.id, 'Record ' + i + ' end')),
    seed('prayer-requests', 'Restricted pastoral entry'),
  ]);
  const first = await (await request(path + '/entries', { cookie })).json();
  assert.equal(first.items.length, 50);
  const second = await (await request(path + '/entries?before=' + first.next, { cookie })).json();
  assert(second.items.length >= 12);
  for (const route of [path + '/entries.csv', '/api/entries.csv']) {
    const response = await request(route, { cookie });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('Content-Disposition'), /attachment/);
    const csv = await response.text();
    for (let i = 0; i < 62; i++) assert(csv.includes('Record ' + i + ' end'));
    assert(!csv.includes('Restricted pastoral entry'));
    assert.equal((await request(route)).status, 401);
  }
});
test('a storage failure rolls back the entry, a concurrent retry records once, and uncertain email is held for staff', async () => {
  const id = 'connect-goldcoast',
    address = 'test-delivery@example.org';
  const data = publicBody(id, { name: 'Rollback test', email: address });
  await env.DB.prepare(
    "CREATE TRIGGER simulate_storage_failure BEFORE INSERT ON deliveries BEGIN SELECT RAISE(ABORT,'simulated storage failure'); END"
  ).run();
  const before = sent.length;
  try {
    assert.equal((await post(id, data)).status, 503);
    assert.equal(
      (
        await env.DB.prepare('SELECT count(*) AS n FROM entries WHERE submission_key=?')
          .bind(data.get('_submission'))
          .first()
      ).n,
      0
    );
    await settled();
    assert.equal(sent.length, before);
  } finally {
    await env.DB.prepare('DROP TRIGGER simulate_storage_failure').run();
  }
  const first = publicBody(id, { name: 'Concurrency test', email: address });
  const second = publicBody(id, { name: 'Concurrency test', email: address });
  second.set('_submission', first.get('_submission'));
  const bindings = {
    ...env,
    EMAIL: {
      send: async (mail) => {
        if (mail.to === address) return {};
        return env.EMAIL.send(mail);
      },
    },
  };
  const results = await Promise.all([post(id, first, { bindings }), post(id, second, { bindings })]);
  assert.deepEqual(
    results.map((r) => r.status),
    [200, 200]
  );
  await settled();
  const saved = await env.DB.prepare('SELECT id FROM entries WHERE submission_key=?')
    .bind(first.get('_submission'))
    .all();
  assert.equal(saved.results.length, 1);
  const entryId = saved.results[0].id;
  const job = await env.DB.prepare(
    "SELECT id,state FROM deliveries WHERE entry_id=? AND kind='Campus next steps'"
  )
    .bind(entryId)
    .first();
  assert.equal(job.state, 'unconfirmed');
  const count = sent.length;
  await crm.scheduled({}, env);
  assert.equal(sent.length, count);
  // Use a newly authorised operator to exercise the exact-form grant and retry.
  const retryUser = 'delivery@example.org',
    staff = env.STAFF_ACCESS;
  env.STAFF_ACCESS = JSON.stringify({ ...JSON.parse(staff), [retryUser]: ['form:' + id] });
  try {
    const cookie = await login(retryUser),
      path = '/api/forms/' + id + '/entries/' + entryId + '/retry/' + job.id;
    assert.equal((await request('/api/forms/prayer-requests', { cookie })).status, 404);
    assert.equal((await request(path, { cookie, method: 'POST' })).status, 200);
    await settled();
    assert.equal((await request(path, { cookie, method: 'POST' })).status, 409);
    assert.equal(sent.findLast((m) => m.to === address).to, address);
  } finally {
    env.STAFF_ACCESS = staff;
  }
});
test('a challenge locks after five incorrect codes and an expired session cannot export', async () => {
  const user = 'lockout@example.org',
    prior = env.STAFF_ACCESS;
  env.STAFF_ACCESS = JSON.stringify({ ...JSON.parse(prior), [user]: [] });
  try {
    const r = await request('/api/login', { method: 'POST', data: { email: user } });
    await settled();
    const cookie = cookieOn(r),
      code = sent.findLast((m) => m.to === user).text.match(/\b\d{8}\b/)[0];
    const wrong = code === '00000000' ? '00000001' : '00000000';
    for (let n = 0; n < 5; n++)
      assert.equal(
        (await request('/api/login/verify', { cookie, method: 'POST', data: { code: wrong } })).status,
        401
      );
    assert.equal(
      (await request('/api/login/verify', { cookie, method: 'POST', data: { code } })).status,
      401
    );
    const session = await login(user);
    await env.DB.prepare('UPDATE sessions SET expires=0 WHERE email=?').bind(user).run();
    assert.equal((await request('/api/entries.csv', { cookie: session })).status, 401);
  } finally {
    env.STAFF_ACCESS = prior;
  }
});

test('DISC stores and emails the four calculated totals without retaining individual ratings', async () => {
  const id = 'disc-assessment',
    form = native[id];
  const answers = { person: 'Sample', 'total-d': '555', D0: '9' };
  for (const [index, scale] of form.scales.entries()) {
    for (const q of scale.questions) answers[q.id] = String(index + 1);
  }
  const good = publicBody(id, answers);
  assert.equal((await post(id, good)).status, 200);
  await settled();
  const row = await env.DB.prepare('SELECT answers FROM entries WHERE form_id=? AND submission_key=?')
    .bind(id, good.get('_submission'))
    .first();
  const results = JSON.parse(row.answers);
  assert.deepEqual(
    results.map((f) => [f.id, f.display]),
    [
      ['person', 'Sample'],
      ['total-d', '5'],
      ['total-i', '10'],
      ['total-s', '15'],
      ['total-c', '20'],
    ]
  );
  assert.match(sent.at(-1).text, /C total\n20/);
  for (const invalid of ['', '6', '1.5']) {
    const data = publicBody(id, { ...answers, D0: invalid });
    assert.equal((await post(id, data)).status, 422);
  }
});
test('all five provider forms hand off approved fields after recording the entry', async () => {
  function findForm(node) {
    if (node.tagName === 'form') return node;
    for (const child of node.childNodes || []) {
      const form = findForm(child);
      if (form) return form;
    }
  }
  for (const [id, form] of Object.entries(native).filter(([, form]) => form.handoff)) {
    const answers = Object.fromEntries(
      form.fields.map((f) => [
        f.id,
        f.options?.[0] || (f.type === 'email' ? 'subscriber@example.org' : 'Sample'),
      ])
    );
    const data = publicBody(id, {
      ...answers,
      action: 'https://other.example',
      unexpected: 'private',
      amount: '100',
    });
    const before = sent.length;
    const response = await post(id, data, { headers: { Accept: 'text/html' } });
    assert.equal(response.status, 200, id);
    const handoff = findForm(parse(await response.text()));
    const attrs = Object.fromEntries(handoff.attrs.map((a) => [a.name, a.value]));
    assert.deepEqual(attrs, { method: 'post', action: form.handoff.action });
    const inputs = handoff.childNodes
      .filter((n) => n.tagName === 'input')
      .map((n) => Object.fromEntries(n.attrs.map((a) => [a.name, a.value])));
    const expected = { ...answers, ...(form.handoff.trap && { [form.handoff.trap]: '' }) };
    assert.deepEqual(Object.fromEntries(inputs.map(({ name, value }) => [name, value])), expected);
    assert(
      response.headers.get('content-security-policy').includes('form-action ' + new URL(attrs.action).origin)
    );
    const replay = await post(id, data);
    assert.deepEqual((await replay.json()).handoff, {
      method: 'POST',
      action: attrs.action,
      fields: expected,
    });
    await settled();
    assert.equal(sent.length, before);
    const count = await env.DB.prepare(
      'SELECT count(*) AS n FROM entries WHERE form_id=? AND submission_key=?'
    )
      .bind(id, data.get('_submission'))
      .first();
    assert.equal(count.n, 1);
    if (form.handoff.trap)
      assert.equal(
        (await post(id, publicBody(id, { ...answers, [form.handoff.trap]: 'filled' }))).status,
        400
      );
    else assert.equal((await post(id, publicBody(id, { hosted_button_id: 'different' }))).status, 422);
  }
});
test('registered website forms can be opened in the CRM and expose the same endpoints as the embed HTML', async () => {
  const manager = 'forms-manager@example.org',
    original = env.STAFF_ACCESS;
  const grants = [...new Set(Object.values(native).map((f) => 'group:' + f.inbox))];
  env.STAFF_ACCESS = JSON.stringify({ ...JSON.parse(original), [manager]: grants });
  try {
    const cookie = await login(manager);
    const { forms } = await (await request('/api/forms', { cookie })).json();
    assert.deepEqual(
      forms
        .filter((f) => f.native)
        .map((f) => f.id)
        .sort(),
      Object.keys(native).sort()
    );
    for (const id of Object.keys(native)) {
      const data = await (await request('/api/forms/' + id, { cookie })).json();
      assert.equal(data.endpoint, host + '/f/' + id);
      assert(data.html.includes('action="' + data.endpoint + '"'));
      assert.deepEqual(data.form.route.pages, routes[id].pages);
      assert(data.form.route.pages.length);
    }
    const widget = await request('/widget-key', { origin: site });
    assert.deepEqual(await widget.json(), { sitekey: env.TURNSTILE_SITE_KEY });
    assert.equal(widget.headers.get('Access-Control-Allow-Origin'), site);
  } finally {
    env.STAFF_ACCESS = original;
  }
});

test('a valid entry survives mail setup failure and retries to its configured team', async () => {
  const id = 'connect-goldcoast';
  const data = publicBody(id, { name: 'Routing test', email: 'routing-test@example.org' });
  const missingMail = { ...env, EMAIL: undefined, FORM_RECIPIENTS: '{}' };
  const receipt = await post(id, data, { bindings: missingMail });
  assert.equal(receipt.status, 200);
  await settled();
  const entry = await env.DB.prepare('SELECT id FROM entries WHERE form_id=? AND submission_key=?')
    .bind(id, data.get('_submission'))
    .first();
  const outbox = () =>
    env.DB.prepare('SELECT kind,state,payload FROM deliveries WHERE entry_id=?').bind(entry.id).all();
  assert((await outbox()).results.every((job) => job.state === 'pending'));
  await env.DB.prepare('UPDATE deliveries SET due=0 WHERE entry_id=?').bind(entry.id).run();
  await crm.scheduled({}, env);
  const jobs = (await outbox()).results;
  assert.equal(jobs.length, 2);
  assert(jobs.every((job) => job.state === 'sent'));
  assert.equal(
    JSON.parse(jobs.find((job) => job.kind === 'Staff notification').payload).to,
    'pastoral@example.org'
  );
});

test('slow AI preparation cannot dispatch after its job has been recovered', async () => {
  const id = crypto.randomUUID(),
    entry = crypto.randomUUID(),
    job = crypto.randomUUID();
  await env.DB.prepare(
    'INSERT INTO entries(id,form_id,submission_key,fingerprint,challenge,answers,received) VALUES(?,?,?,?,?,?,?)'
  )
    .bind(entry, id, entry, entry, entry, '[]', 1)
    .run();
  const payload = {
    to: 'lease-test@example.org',
    subject: 'Lease test',
    text: 'Fallback',
    prompt: 'Greet the visitor',
    fields: {},
  };
  await env.DB.prepare('INSERT INTO deliveries(id,entry_id,kind,payload,created,due) VALUES(?,?,?,?,0,0)')
    .bind(job, entry, 'Email rule 1', JSON.stringify(payload))
    .run();
  const { deliver } = await import('../crm/delivery.mjs');
  const started = Promise.withResolvers(),
    release = Promise.withResolvers();
  const first = deliver(
    {
      ...env,
      AI: {
        run: async () => {
          started.resolve();
          await release.promise;
          return { response: 'Previous attempt' };
        },
      },
    },
    job
  );
  try {
    await started.promise;
    await env.DB.prepare('UPDATE deliveries SET due=0 WHERE id=?').bind(job).run();
    await crm.scheduled({}, env);
  } finally {
    release.resolve();
    await first;
  }
  const result = await env.DB.prepare('SELECT state,prepared_body FROM deliveries WHERE id=?')
    .bind(job)
    .first();
  assert.equal(result.state, 'sent');
  assert.equal(sent.filter((mail) => mail.to === payload.to).length, 1);
  assert.notEqual(result.prepared_body, 'Previous attempt');
});

test('staff see the same event closure as visitors, and challenge fields belong to the widget', async () => {
  const address = 'calendar-editor@example.org',
    previous = env.STAFF_ACCESS;
  env.STAFF_ACCESS = JSON.stringify({ ...JSON.parse(previous), [address]: ['group:office'] });
  try {
    const cookie = await login(address);
    const { forms } = await (await request('/api/forms', { cookie })).json();
    for (const f of forms.filter((f) => routes[f.id]?.until)) {
      const isClosed = ended(routes[f.id].until, routes[f.id].zone);
      assert.equal(f.intakeStatus, isClosed ? 'expired' : 'open');
      const detail = await (await request('/api/forms/' + f.id, { cookie })).json();
      assert.equal(detail.form.intakeStatus, f.intakeStatus);
    }
    const response = await request('/api/forms', {
      cookie,
      method: 'POST',
      data: { title: 'New form', fields: [{ id: 'cf-turnstile-response', label: 'Answer', type: 'text' }] },
    });
    assert.equal(response.status, 422);
  } finally {
    env.STAFF_ACCESS = previous;
  }
});

test('requesting a fifth sign-in code preserves the last code issued to that browser', async () => {
  const email = 'resend@example.org';
  const bindings = { ...env, STAFF_ACCESS: JSON.stringify({ [email]: [] }) };
  let cookie;
  for (let i = 0; i < 5; i++) {
    const response = await request('/api/login', { method: 'POST', data: { email }, bindings, cookie });
    assert.equal(response.status, 200);
    if (response.headers.has('Set-Cookie')) cookie = cookieOn(response);
    await settled();
  }
  const delivered = sent.filter((mail) => mail.to === email);
  assert.equal(delivered.length, 4);
  const code = delivered.at(-1).text.match(/\b\d{8}\b/)[0];
  const verified = await request('/api/login/verify', { method: 'POST', data: { code }, cookie, bindings });
  assert.equal(verified.status, 200);
});

test('large CSV downloads stay within one request budget and keep a stable snapshot across parts', async () => {
  const email = 'exporter@example.org',
    previous = env.STAFF_ACCESS;
  env.STAFF_ACCESS = JSON.stringify({ ...JSON.parse(previous), [email]: [] });
  try {
    const cookie = await login(email);
    const { id } = await (await request('/api/forms', { cookie, method: 'POST', data: initial })).json();
    const seed = (n) => {
      const key = crypto.randomUUID(),
        value = 'Export item ' + n;
      return env.DB.prepare(
        'INSERT INTO entries(id,form_id,submission_key,fingerprint,challenge,answers,received) VALUES(?,?,?,?,?,?,1)'
      ).bind(
        key,
        id,
        key,
        key,
        key,
        JSON.stringify([{ id: 'notes', type: 'text', label: 'Notes', values: [value], display: value }])
      );
    };
    for (let base = 0; base < 1300; base += 100)
      await env.DB.batch(Array.from({ length: 100 }, (_, i) => seed(base + i)));
    const path = '/api/forms/' + id + '/entries.csv';
    const countDB = () => {
      let queries = 0;
      return {
        prepare(sql) {
          assert(++queries <= 50, 'export exceeded the database query budget for a single request');
          return env.DB.prepare(sql);
        },
      };
    };
    const part = (url, token = cookie) =>
      request(url, { cookie: token, bindings: { ...env, DB: countDB() } });
    const direct = await part(path);
    if (direct.status === 200) await direct.text();
    assert.equal(direct.status, 303);
    for (const url of [path, '/api/entries.csv']) {
      let cursor = url + '?part=first',
        csv = '',
        parts = 0;
      do {
        const response = await part(cursor);
        assert.equal(response.status, 200);
        csv += await response.text();
        cursor = response.headers.get('X-CSV-Next');
        if (!parts++ && url === path) {
          assert(cursor);
          await seed(1300).run();
          assert.equal((await request(cursor)).status, 401);
        }
      } while (cursor);
      assert(parts > 1);
      assert.equal(csv.match(/Entry ID/g).length, 1);
      const matches = Array.from(csv.matchAll(/"Export item (\d+)"/g), (match) => Number(match[1]));
      assert.deepEqual(
        matches,
        Array.from({ length: url === path ? 1300 : 1301 }, (_, i) => i)
      );
    }
  } finally {
    env.STAFF_ACCESS = previous;
  }
});

test('hosted testing sends to both testers, protects codes, and stops provider handoffs before leaving the CRM', async () => {
  const tester = 'tester-one@example.org',
    second = 'tester-two@example.org',
    visitor = 'visitor-at-test@example.org';
  const bindings = {
    ...env,
    FORM_MODE: 'testing',
    TEST_MAILBOXES: tester + ',' + second,
    STAFF_ACCESS: JSON.stringify({ [tester]: [], [second]: [] }),
  };
  const start = sent.length;
  for (const email of [tester, second]) {
    const res = await request('/api/login', { method: 'POST', bindings, data: { email } });
    assert.equal(res.status, 200);
    await settled();
    const mail = sent.at(-1);
    assert.equal(mail.to, email);
    assert(!mail.cc);
  }
  const id = 'connect-goldcoast';
  const receipt = await post(id, publicBody(id, { name: 'Test user', email: visitor }), { bindings });
  assert.equal(receipt.status, 200);
  assert.match((await receipt.json()).message, /test entry/);
  await settled();
  const notifications = sent.slice(start + 2);
  assert.equal(notifications.length, 2);
  for (const mail of notifications) {
    assert.equal(mail.to, tester);
    assert.deepEqual(mail.cc, [second]);
    assert(!mail.replyTo);
    assert.match(mail.subject, /^\[Test\]/);
  }
  const form = 'toowoomba-paypal';
  const handoff = await post(
    form,
    publicBody(form, { hosted_button_id: native[form].fields[0].options[0] }),
    { bindings, headers: { Accept: 'text/html' } }
  );
  assert.equal(handoff.status, 200);
  const html = await handoff.text();
  assert.match(html, /Test entry saved/);
  assert(!html.includes('paypal.com'));
  const withoutInbox = { ...bindings, TEST_MAILBOXES: '' };
  const saved = await post(id, publicBody(id, { name: 'No route', email: 'visitor-two@example.org' }), {
    bindings: withoutInbox,
  });
  assert.equal(saved.status, 200);
  await settled();
  assert.equal(sent.length, start + 4);
});

async function connectionFixture(t) {
  const manager = crypto.randomUUID() + '@example.org';
  const oldAccess = env.STAFF_ACCESS;
  env.STAFF_ACCESS = JSON.stringify({ [manager]: ['group:office'] });
  t.after(() => {
    env.STAFF_ACCESS = oldAccess;
  });
  const cookie = await login(manager);
  const fields = [
    { id: 'email', type: 'email', label: 'Email', required: true },
    { id: 'phone', type: 'tel', label: 'Mobile' },
    {
      id: 'choices',
      type: 'checkbox',
      label: 'Contact permissions',
      options: ['Church news', 'SMS reminder'],
    },
    { id: 'private', type: 'textarea', label: 'Private notes' },
  ];
  const created = await request('/api/forms', { cookie, method: 'POST', data: { title: 'Retreat', fields } });
  assert.equal(created.status, 201);
  const { id } = await created.json();
  const configs = {
    news: {
      type: 'buttondown',
      forms: [id],
      newsletter: crypto.randomUUID(),
      recipient: 'email',
      consentField: 'choices',
      consentValue: 'Church news',
    },
    reminder: {
      type: 'twilio',
      forms: [id],
      account: 'AC' + '1'.repeat(32),
      messagingService: 'MG' + '2'.repeat(32),
      dailyLimit: 50,
      apiKeySid: 'SK' + '4'.repeat(32),
      recipient: 'phone',
      consentField: 'choices',
      consentValue: 'SMS reminder',
      message: 'Retreat starts at ten.',
    },
    fee: { type: 'stripe-link', forms: [id], url: 'https://buy.stripe.com/test_retreat' },
  };
  const bindings = {
    ...env,
    FORM_CONNECTIONS: configs,
    CONNECT_NEWS: 'fixture-news',
    CONNECT_REMINDER: 'fixture-sms',
  };
  const getForm = async (key = id) =>
    (await (await request('/api/forms/' + key, { cookie, bindings })).json()).form;
  async function enable(keys, key = id, change = {}) {
    const form = await getForm(key);
    const connectionVersions = Object.fromEntries(
      form.connectionOptions.map((item) => [item.id, item.version])
    );
    return request('/api/forms/' + key, {
      cookie,
      bindings,
      method: 'PUT',
      data: { ...form, connections: keys, connectionVersions, ...change },
    });
  }
  const data = (choices = [], phone = '+61 412 345 678') => {
    const value = publicBody(id, {
      email: crypto.randomUUID() + '@example.org',
      phone,
      private: 'Pastoral notes',
    });
    for (const item of choices) value.append('choices', item);
    return value;
  };
  const entry = async (value) => {
    await settled();
    const saved = await env.DB.prepare('SELECT id FROM entries WHERE form_id=? AND submission_key=?')
      .bind(id, value.get('_submission'))
      .first();
    return (await request('/api/forms/' + id + '/entries/' + saved.id, { cookie, bindings })).json();
  };
  const calls = [];
  const priorFetch = globalThis.fetch;
  let reply = (url) =>
    url.hostname === 'api.buttondown.com'
      ? Response.json({ id: crypto.randomUUID() })
      : Response.json({ sid: 'SM' + '3'.repeat(32) });
  globalThis.fetch = async (input, options) => {
    const url = new URL(input);
    if (url.hostname === 'challenges.cloudflare.com') return priorFetch(input, options);
    assert(['api.buttondown.com', 'api.twilio.com'].includes(url.hostname));
    calls.push({ url, options });
    return reply(url, options);
  };
  t.after(() => {
    globalThis.fetch = priorFetch;
  });
  return {
    id,
    cookie,
    bindings,
    configs,
    data,
    entry,
    getForm,
    enable,
    calls,
    setReply(fn) {
      reply = fn;
    },
  };
}

test('connections are form-scoped, send only consented fields, and reuse one checkout on concurrent submissions', async (t) => {
  const f = await connectionFixture(t);
  f.configs.other = { ...f.configs.fee, forms: ['another-form'] };
  f.configs.invalid = { ...f.configs.fee, url: 'https://example.org/checkout' };
  assert.deepEqual(
    (await f.getForm()).connectionOptions.map((o) => o.id),
    ['news', 'reminder', 'fee']
  );
  assert.equal((await f.enable(['other'])).status, 422);
  assert.equal((await f.enable(['fee'], undefined, { connectionVersions: { fee: 'outdated' } })).status, 409);
  assert.equal((await f.enable(['news', 'reminder', 'fee'])).status, 200);
  const value = f.data(['Church news', 'SMS reminder']);
  const second = new URLSearchParams(value);
  second.set('cf-turnstile-response', publicBody(f.id, {}).get('cf-turnstile-response'));
  const [r, duplicate] = await Promise.all([
    post(f.id, value, { bindings: f.bindings }),
    post(f.id, second, { bindings: f.bindings }),
  ]);
  assert.equal(r.status, 200);
  assert.equal(duplicate.status, 200);
  const receipt = await r.json();
  assert.deepEqual(await duplicate.json(), receipt);
  const detail = await f.entry(value);
  assert.equal(receipt.handoff.action, f.configs.fee.url + '?client_reference_id=' + detail.id);
  assert.equal(receipt.handoff.method, 'GET');
  assert.equal(detail.handoff, 'Stripe Checkout');
  assert.deepEqual(detail.deliveries.map((d) => d.channel).sort(), ['buttondown', 'email', 'twilio']);
  assert(detail.deliveries.every((d) => d.state === 'sent'));
  const news = f.calls.find((c) => c.url.hostname === 'api.buttondown.com').options;
  assert.deepEqual(JSON.parse(news.body), { email_address: value.get('email') });
  assert.equal(news.headers['Buttondown-Context'], f.configs.news.newsletter);
  assert.equal(
    news.headers['X-Idempotency-Key'],
    detail.deliveries.find((d) => d.channel === 'buttondown').id
  );
  const sms = f.calls.find((c) => c.url.hostname === 'api.twilio.com').options;
  assert.deepEqual(Object.fromEntries(sms.body), {
    To: '+61412345678',
    MessagingServiceSid: f.configs.reminder.messagingService,
    Body: f.configs.reminder.message,
  });
  assert.equal(sms.redirect, 'manual');
  assert.equal(sms.headers.Authorization, 'Basic ' + btoa(f.configs.reminder.apiKeySid + ':fixture-sms'));
  const redirect = await post(f.id, value, { bindings: f.bindings, headers: { Accept: 'text/html' } });
  assert.equal(redirect.status, 303);
  assert.equal(redirect.headers.get('Location'), receipt.handoff.action);
  const noConsent = f.data();
  await post(f.id, noConsent, { bindings: f.bindings });
  assert.deepEqual(
    (await f.entry(noConsent)).deliveries.map((job) => job.channel),
    ['email']
  );
  assert.equal(f.calls.length, 2);
  const invalidPhone = f.data(['SMS reminder'], '04 1234 5678');
  await post(f.id, invalidPhone, { bindings: f.bindings });
  assert.equal((await f.entry(invalidPhone)).deliveries.find((d) => d.channel === 'twilio').state, 'skipped');
  assert.equal(f.calls.length, 2);
  f.configs.fee.url = 'https://buy.stripe.com/test_changed';
  assert(!(await f.getForm()).connectionOptions.find((o) => o.id === 'fee').selected);
  assert.match(
    (await (await post(f.id, value, { bindings: f.bindings })).json()).message,
    /Checkout is unavailable/
  );
});

test('a test entry stays simulated on replay and during a production-mode drain', async (t) => {
  const f = await connectionFixture(t);
  assert.equal((await f.enable(['fee', 'news', 'reminder'])).status, 200);
  const value = f.data(['Church news', 'SMS reminder']);
  const testing = { ...f.bindings, FORM_MODE: 'testing', TEST_MAILBOXES: 'testing@example.org' };
  const response = await post(f.id, value, { bindings: testing });
  assert.match((await response.json()).message, /before opening Stripe/);
  let detail = await f.entry(value);
  assert(detail.deliveries.filter((d) => d.channel !== 'email').every((d) => d.state === 'simulated'));
  // Model a Worker restart before the first dispatch, after the test binding is removed.
  await env.DB.prepare("UPDATE deliveries SET state='pending',due=0 WHERE entry_id=? AND state='simulated'")
    .bind(detail.id)
    .run();
  await crm.scheduled({}, f.bindings);
  detail = await f.entry(value);
  assert(detail.deliveries.filter((d) => d.channel !== 'email').every((d) => d.state === 'simulated'));
  const replay = await post(f.id, value, { bindings: f.bindings, headers: { Accept: 'text/html' } });
  const html = await replay.text();
  assert.match(html, /Test entry saved/);
  assert(!html.includes('buy.stripe.com'));
  assert.equal(f.calls.length, 0);
});

test('credentials, throttling, uncertain provider acceptance, and revoked destinations have separate outcomes', async (t) => {
  const f = await connectionFixture(t);
  assert.equal((await f.enable(['news', 'reminder'])).status, 200);
  delete f.bindings.CONNECT_NEWS;
  const value = f.data(['Church news', 'SMS reminder']);
  f.setReply(() => {
    throw new Error('Provider timeout');
  });
  assert.equal((await post(f.id, value, { bindings: f.bindings })).status, 200);
  let detail = await f.entry(value);
  const sms = detail.deliveries.find((d) => d.channel === 'twilio');
  const news = detail.deliveries.find((d) => d.channel === 'buttondown');
  assert.equal(sms.state, 'unconfirmed');
  assert.equal(news.state, 'pending');
  assert.equal(f.calls.length, 1);
  f.bindings.CONNECT_NEWS = 'restored-test-fixture';
  f.setReply(() => new Response('', { status: 429, headers: { 'Retry-After': '600' } }));
  const wake = () => env.DB.prepare('UPDATE deliveries SET due=0 WHERE id=?').bind(news.id).run();
  await wake();
  await crm.scheduled({}, f.bindings);
  const queued = await env.DB.prepare('SELECT state,due FROM deliveries WHERE id=?').bind(news.id).first();
  assert.equal(queued.state, 'pending');
  assert(queued.due >= Math.floor(Date.now() / 1000) + 598);
  assert.equal(f.calls.length, 2);
  await crm.scheduled({}, f.bindings);
  assert.equal(f.calls.length, 2);
  f.configs.news.newsletter = crypto.randomUUID();
  await wake();
  await crm.scheduled({}, f.bindings);
  detail = await f.entry(value);
  assert.equal(detail.deliveries.find((d) => d.id === news.id).state, 'skipped');
  assert.equal(detail.deliveries.find((d) => d.id === sms.id).state, 'unconfirmed');
  assert.equal(f.calls.length, 2);
});

test('the existing Subscribe button can switch providers without changing the endpoint or subscribing twice', async (t) => {
  const f = await connectionFixture(t);
  const id = 'newsletter-enewsletter';
  f.configs.news = {
    type: 'buttondown',
    forms: [id, f.id],
    recipient: 'EMAIL',
    replaces: 'Mailchimp',
    newsletter: crypto.randomUUID(),
  };
  assert.equal((await f.enable(['news'], id)).status, 200);
  assert.equal((await f.enable(['news'])).status, 422);
  const value = publicBody(id, { EMAIL: 'newsletter-migration@example.org' });
  const receipt = await post(id, value, { bindings: f.bindings });
  assert.equal(receipt.status, 200);
  assert.equal((await receipt.json()).handoff, undefined);
  await settled();
  assert.equal(f.calls.length, 1);
  assert.deepEqual(JSON.parse(f.calls[0].options.body), {
    email_address: 'newsletter-migration@example.org',
  });
  assert.equal((await f.enable([], id)).status, 200);
  const restored = await post(id, publicBody(id, { EMAIL: 'restored@example.org' }), {
    bindings: f.bindings,
  });
  assert.equal((await restored.json()).handoff.action, native[id].handoff.action);
});

test('a disconnected job stays cancelled after re-enabling and unknown modes simulate all services', async (t) => {
  const f = await connectionFixture(t);
  delete f.configs.news.newsletter;
  delete f.bindings.CONNECT_NEWS;
  assert.equal((await f.enable(['news', 'fee'])).status, 200);
  const old = f.data(['Church news']);
  await post(f.id, old, { bindings: f.bindings });
  const job = (await f.entry(old)).deliveries.find((d) => d.channel === 'buttondown');
  assert.equal(job.state, 'pending');
  assert.equal((await f.enable([])).status, 200);
  assert.equal((await f.enable(['news', 'fee'])).status, 200);
  f.bindings.CONNECT_NEWS = 'test-only';
  await env.DB.prepare('UPDATE deliveries SET due=0 WHERE id=?').bind(job.id).run();
  await crm.scheduled({}, f.bindings);
  assert.equal((await f.entry(old)).deliveries.find((d) => d.id === job.id).state, 'skipped');
  assert.match(
    (await (await post(f.id, old, { bindings: f.bindings })).json()).message,
    /Checkout is unavailable/
  );
  const value = f.data(['Church news']);
  const bindings = { ...f.bindings, FORM_MODE: undefined, TEST_MAILBOXES: 'preview@example.org' };
  const simulated = await post(f.id, value, { bindings });
  assert.match((await simulated.json()).message, /before opening Stripe/);
  assert.equal((await f.entry(value)).deliveries.find((d) => d.channel === 'buttondown').state, 'simulated');
  assert.equal(f.calls.length, 0);
  f.setReply(() => Response.json({ code: 'subscriber_already_exists' }, { status: 400 }));
  const previousSubscriber = f.data(['Church news']);
  await post(f.id, previousSubscriber, { bindings: f.bindings });
  assert.equal(
    (await f.entry(previousSubscriber)).deliveries.find((d) => d.channel === 'buttondown').state,
    'skipped'
  );
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].options.headers['Buttondown-Context'], undefined);
});

test('a broken connection catalog preserves entries and ordinary mail while reporting the unavailable checkout', async (t) => {
  const f = await connectionFixture(t);
  assert.equal((await f.enable(['fee', 'news'])).status, 200);
  f.bindings.FORM_CONNECTIONS = '{';
  const value = f.data(['Church news']);
  const response = await post(f.id, value, { bindings: f.bindings });
  assert.equal(response.status, 200);
  assert.match((await response.json()).message, /Checkout is unavailable/);
  const { deliveries } = await f.entry(value);
  assert.equal(deliveries.find((job) => job.channel === 'email').state, 'sent');
  assert(deliveries.filter((job) => job.channel !== 'email').every((job) => job.state === 'skipped'));
  assert.equal(f.calls.length, 0);
});

test('concurrent SMS requests share their connection limit across phone numbers', async (t) => {
  const f = await connectionFixture(t);
  // Use a separate connection from earlier tests, as an operator would for a separate budget.
  f.configs.retreat_limit = { ...f.configs.reminder, dailyLimit: 1 };
  f.bindings.CONNECT_RETREAT_LIMIT = 'fixture-sms-limit';
  assert.equal((await f.enable(['retreat_limit'])).status, 200);
  const inputs = ['+61411000001', '+61411000002'].map((phone) => f.data(['SMS reminder'], phone));
  const responses = await Promise.all(inputs.map((value) => post(f.id, value, { bindings: f.bindings })));
  assert(responses.every((response) => response.ok));
  await settled();
  const entries = await Promise.all(inputs.map((value) => f.entry(value)));
  assert.deepEqual(entries.map((e) => e.deliveries.find((d) => d.channel === 'twilio').state).sort(), [
    'limited',
    'sent',
  ]);
  assert.equal(f.calls.length, 1);
});

test('a faulty adapter cannot prevent entry storage or delivery by another service', async (t) => {
  const { providers } = await import('../crm/integrations/providers.mjs');
  providers.set('unavailable-service', {
    name: 'Unavailable service',
    describe: () => 'Test connection',
    valid: () => true,
    plan() {
      throw new Error('Fixture planning failure');
    },
  });
  t.after(() => providers.delete('unavailable-service'));
  const f = await connectionFixture(t);
  f.configs.unavailable = { type: 'unavailable-service', forms: [f.id] };
  assert.equal((await f.enable(['unavailable', 'news'])).status, 200);
  const value = f.data(['Church news']);
  assert.equal((await post(f.id, value, { bindings: f.bindings })).status, 200);
  const detail = await f.entry(value);
  assert.deepEqual(Object.fromEntries(detail.deliveries.map((job) => [job.channel, job.state])), {
    email: 'sent',
    'unavailable-service': 'skipped',
    buttondown: 'sent',
  });
});

test('a giving form offers the approved checkout and keeps the original provider disabled if the replacement breaks', async (t) => {
  const f = await connectionFixture(t);
  const id = 'toowoomba-paypal';
  f.bindings.STAFF_ACCESS = JSON.stringify(
    Object.fromEntries(Object.keys(JSON.parse(env.STAFF_ACCESS)).map((email) => [email, ['form:' + id]]))
  );
  f.configs.fee.forms = [id];
  assert.equal((await f.enable(['fee'], id)).status, 422);
  f.configs.fee.replaces = 'PayPal';
  assert.equal((await f.enable(['fee'], id)).status, 200);
  const value = () => publicBody(id, { hosted_button_id: native[id].fields[0].options[0] });
  const checkout = await post(id, value(), { bindings: f.bindings, headers: { Accept: 'text/html' } });
  assert.equal(checkout.status, 303);
  assert.equal(new URL(checkout.headers.get('Location')).origin, 'https://buy.stripe.com');
  delete f.configs.fee;
  const saved = await post(id, value(), { bindings: f.bindings });
  assert.match((await saved.json()).message, /Checkout is unavailable/);
  assert.equal(f.calls.length, 0);
});
