import { nativeHandoff, handoffResponse } from '../worker/provider-handoff.mjs';
import { escape, validateSubmission } from '../worker/form-fields.mjs';
import { digest, limitIp, now, readRequest, requireThat, staff, testingMode } from './security.mjs';
import { formById, intakeStatus } from './forms.mjs';
import { checkoutAvailable, planConnections } from './integrations/connections.mjs';
import { messages, deliverJobs } from './delivery.mjs';

export function publicResult(request, env, status, message) {
  const origin = request.headers.get('Origin');
  const headers = { Vary: 'Accept, Origin' };
  if (origin === env.SITE_ORIGIN) headers['Access-Control-Allow-Origin'] = origin;
  if (request.headers.get('Accept')?.includes('application/json'))
    return Response.json({ message }, { status, headers });
  const heading = status < 400 ? 'Form received' : 'Check your submission';
  const back = status >= 400 ? '<p>Use your browser’s Back button to return to the form.</p>' : '';
  return new Response(
    '<!doctype html><html lang="en-AU"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      heading +
      ' | Presence Church</title><main><h1>' +
      heading +
      '</h1><p>' +
      escape(message) +
      '</p>' +
      back +
      '<p><a href="' +
      escape(env.SITE_ORIGIN) +
      '">Presence Church home</a></p></main></html>',
    { status, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' } }
  );
}
async function verify(request, env, token, id) {
  requireThat(
    env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY,
    503,
    'Spam protection is temporarily unavailable.'
  );
  requireThat(token && token.length <= 2048, 422, 'Complete the spam protection check and try again.');
  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token });
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) body.set('remoteip', ip);
  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    body,
    signal: AbortSignal.timeout(10000),
  });
  requireThat(response.ok, 503, 'Spam protection is temporarily unavailable.');
  const check = await response.json();
  requireThat(
    check.success === true &&
      check.hostname === new URL(env.SITE_ORIGIN).hostname &&
      check.action === 'church_form' &&
      check.cdata === id,
    422,
    'Refresh the spam protection check and try again.'
  );
}
export async function submit(request, env, ctx, id) {
  requireThat(request.method === 'POST', 405, 'Submit this endpoint from the church form.');
  requireThat(
    request.headers.get('Origin') === env.SITE_ORIGIN,
    403,
    'Please use the form on the church website.'
  );
  await limitIp(request, env, 'submit');
  const form = await formById(env.DB, id);
  requireThat(form, 404, 'This form could not be found.');
  requireThat(intakeStatus(form, form.native ? null : staff(env)) === 'open', 410, 'This form is closed.');
  const data = await readRequest(request, 'application/x-www-form-urlencoded');
  requireThat(
    !data.get('_website') && !(form.handoff?.trap && data.get(form.handoff.trap)),
    400,
    'Please use the form on the church website.'
  );
  const validated = validateSubmission(form, data, form.route?.locationOptions);
  requireThat(!validated.error, 422, validated.error);
  const token = data.get('cf-turnstile-response') || '';
  requireThat(token && token.length <= 2048, 422, 'Complete the spam protection check and try again.');
  const challenge = await digest(token);
  const suppliedKey = data.get('_submission');
  requireThat(!suppliedKey || /^[a-f0-9-]{36}$/i.test(suppliedKey), 422, 'Reload this form and try again.');
  const key = suppliedKey || challenge;
  const fingerprint = await digest(JSON.stringify(validated.valuesById));
  function accepted(receipt) {
    const handoff = receipt?.handoff;
    if (receipt?.checkoutUnavailable)
      return publicResult(
        request,
        env,
        200,
        'Your entry is saved. Checkout is unavailable. Contact the church before paying.'
      );
    if (receipt?.testing || testingMode(env))
      return publicResult(
        request,
        env,
        200,
        handoff
          ? 'Test entry saved. The test ends here before opening ' + handoff.provider + '.'
          : 'Thank you. Your test entry has been saved.'
      );
    if (handoff) return handoffResponse(request, handoff, env.SITE_ORIGIN);
    if (!receipt && form.handoff)
      return publicResult(
        request,
        env,
        200,
        'Your earlier entry was saved. Contact the church to confirm its status.'
      );
    return publicResult(request, env, 200, 'Thank you. The church has received your submission.');
  }
  const existing = () =>
    env.DB.prepare(
      'SELECT form_id,submission_key,fingerprint,receipt FROM entries WHERE (form_id=? AND submission_key=?) OR challenge=?'
    )
      .bind(id, key, challenge)
      .first();
  async function same(row) {
    requireThat(
      row.form_id === id && row.fingerprint === fingerprint,
      409,
      'The form changed after it was sent. Reload it to start a new entry.'
    );
    const receipt = JSON.parse(row.receipt);
    if (
      receipt?.checkoutPin &&
      !receipt.testing &&
      !(await checkoutAvailable(env, form, receipt.checkoutPin))
    )
      return accepted({ checkoutUnavailable: true });
    if (
      receipt?.handoff &&
      !receipt.testing &&
      !receipt.checkoutPin &&
      form.connections.some((id) => form.connectionPins[id]?.replaces === receipt.handoff.provider)
    )
      return publicResult(
        request,
        env,
        200,
        'Your earlier entry was saved. Contact the church to confirm its status.'
      );
    return accepted(receipt);
  }
  const prior = await existing();
  if (prior) return same(prior);
  await verify(request, env, token, id);
  const entry = crypto.randomUUID();
  const connections = await planConnections(env, form, validated.valuesById, entry);
  const handoff =
    form.handoff && !connections.replacesNative
      ? nativeHandoff(form, validated.valuesById)
      : connections.handoff;
  const testing = testingMode(env);
  const receipt = {
    testing,
    handoff: testing && handoff ? { provider: handoff.provider } : handoff,
    checkoutPin: connections.checkoutPin,
    checkoutUnavailable: connections.checkoutUnavailable,
  };
  const jobs = [...messages(form, env, validated), ...connections.jobs];
  const fields = form.fields.filter((f) => f.type !== 'section');
  const answers = validated.answers.map(([label, display], i) => ({
    id: fields[i].id,
    type: fields[i].type,
    label,
    display,
    values: validated.valuesById[fields[i].id],
  }));
  const timestamp = now();
  const inserts = [
    env.DB.prepare(
      `INSERT INTO entries(id,form_id,submission_key,fingerprint,challenge,answers,received,form_version,receipt)
    SELECT ?,?,?,?,?,?,?,?,? WHERE COALESCE((SELECT version FROM forms WHERE id=?),0)=?`
    ).bind(
      entry,
      id,
      key,
      fingerprint,
      challenge,
      JSON.stringify(answers),
      timestamp,
      form.version,
      JSON.stringify(receipt),
      id,
      form.version
    ),
  ];
  const jobIds = [];
  for (const job of jobs) {
    const jobId = crypto.randomUUID();
    const channel = job.channel || 'email';
    const recipient = job.visitor
      ? await digest((channel === 'email' ? '' : channel + ':') + job.to.toLowerCase())
      : null;
    inserts.push(
      env.DB.prepare(
        `INSERT INTO deliveries(id,entry_id,kind,payload,created,due,recipient_key,channel,detail,state)
      SELECT ?,?,?,?,?,?,?,?,?, COALESCE(?, CASE WHEN ? IS NOT NULL AND
        (SELECT COUNT(*) FROM deliveries WHERE recipient_key=? AND created>? AND state!='suppressed')>=6
        THEN 'suppressed' ELSE 'pending' END) WHERE EXISTS(SELECT 1 FROM entries WHERE id=?)`
      ).bind(
        jobId,
        entry,
        job.kind,
        JSON.stringify(job),
        timestamp,
        timestamp,
        recipient,
        channel,
        job.detail || null,
        job.state || null,
        recipient,
        recipient,
        timestamp - 3600,
        entry
      )
    );
    jobIds.push(jobId);
  }
  try {
    const [insert] = await env.DB.batch(inserts);
    requireThat(insert.meta.changes === 1, 409, 'The form was updated. Reload it before submitting.');
  } catch (error) {
    const concurrent = await existing();
    if (concurrent) return same(concurrent);
    throw error;
  }
  // The intake batch also consumes the Worker's request budget. Cron drains the remaining jobs.
  ctx.waitUntil(deliverJobs(env, jobIds.slice(0, 4)));
  return accepted(receipt);
}
