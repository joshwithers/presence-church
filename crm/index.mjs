import {
  requireThat,
  Problem,
  signedIn,
  staff,
  startLogin,
  finishLogin,
  logout,
  readRequest,
  now,
} from './security.mjs';
import { canManage, formById, formsFor, intakeStatus, saveForm } from './forms.mjs';
import { publicResult, submit } from './submissions.mjs';
import { entryDetail, entryList, exportAllCsv, exportCsv } from './entries.mjs';
import { deliver, drain } from './delivery.mjs';
import { connectionOptions } from './integrations/connections.mjs';
import { embed } from './embed.mjs';

async function api(request, env, ctx, url) {
  const path = url.pathname,
    method = request.method;
  requireThat(url.origin === env.CRM_ORIGIN, 404, 'Page not found.');
  if (method !== 'GET')
    requireThat(request.headers.get('Origin') === env.CRM_ORIGIN, 403, 'Reopen the CRM and try again.');
  const json = () => readRequest(request, 'application/json');
  if (path === '/api/login' && method === 'POST') return startLogin(request, env, await json(), ctx);
  if (path === '/api/login/verify' && method === 'POST') return finishLogin(request, env, await json());
  if (path === '/api/logout' && method === 'POST') return logout(request, env);
  const user = await signedIn(request, env);
  requireThat(user, 401, 'Sign in to view church forms.');
  if (path === '/api/entries.csv' && method === 'GET')
    return exportAllCsv(env.DB, await formsFor(env, user), url);
  if (path === '/api/forms') {
    if (method === 'GET') return Response.json({ email: user.email, forms: await formsFor(env, user) });
    if (method === 'POST')
      return Response.json(await saveForm(env, user, null, await json()), { status: 201 });
  }
  const match =
    /^\/api\/forms\/([a-z0-9-]+)(?:\/(entries\.csv|entries)(?:\/([a-f0-9-]{36})(?:\/retry\/([a-f0-9-]{36}))?)?)?$/.exec(
      path
    );
  requireThat(match, 404, 'Page not found.');
  const [, id, resource, entry, job] = match;
  const form = await formById(env.DB, id);
  requireThat(canManage(form, user), 404, 'Form not found.');
  if (!resource && method === 'GET') {
    const { connectionPins, ...editable } = form;
    return Response.json({
      form: {
        ...editable,
        connectionOptions: await connectionOptions(env, form),
        intakeStatus: intakeStatus(form, staff(env)),
      },
      ...embed(form, env),
    });
  }
  if (!resource && method === 'PUT') return Response.json(await saveForm(env, user, form, await json()));
  if (resource === 'entries.csv' && !entry && method === 'GET') return exportCsv(env.DB, form, url);
  if (resource === 'entries' && !entry && method === 'GET')
    return Response.json(await entryList(env.DB, id, url.searchParams.get('before')));
  if (resource === 'entries' && entry) {
    if (!job && method === 'GET') return Response.json(await entryDetail(env.DB, id, entry));
    if (!job && method === 'PATCH') {
      const data = await json();
      requireThat(typeof data.reviewed === 'boolean', 422, 'Choose a review status.');
      const result = await env.DB.prepare('UPDATE entries SET reviewed=? WHERE id=? AND form_id=?')
        .bind(+data.reviewed, entry, id)
        .run();
      requireThat(result.meta.changes === 1, 404, 'Entry not found.');
      return Response.json({ ok: true });
    }
    if (job && method === 'POST') {
      const result = await env.DB.prepare(
        `UPDATE deliveries SET state='pending',attempts=0,due=?,detail=NULL
        WHERE id=? AND state IN ('failed','unconfirmed','limited') AND entry_id=? AND EXISTS(SELECT 1 FROM entries WHERE id=? AND form_id=?)`
      )
        .bind(now(), job, entry, entry, id)
        .run();
      requireThat(result.meta.changes === 1, 409, 'This message is unavailable for retry.');
      ctx.waitUntil(deliver(env, job));
      return Response.json({ ok: true });
    }
  }
  throw new Problem(405, 'Method not allowed.');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const isPublic = url.pathname.startsWith('/f/');
    let result;
    try {
      if (url.pathname === '/widget-key' && request.method === 'GET' && url.origin === env.CRM_ORIGIN) {
        requireThat(env.TURNSTILE_SITE_KEY, 503, 'Spam protection is temporarily unavailable.');
        result = Response.json(
          { sitekey: env.TURNSTILE_SITE_KEY },
          { headers: { 'Access-Control-Allow-Origin': env.SITE_ORIGIN } }
        );
      } else if (isPublic) {
        const match = /^\/f\/([a-z0-9-]{1,100})$/.exec(url.pathname);
        requireThat(match && url.origin === env.CRM_ORIGIN, 404, 'Form not found.');
        result = await submit(request, env, ctx, match[1]);
      } else if (url.pathname.startsWith('/api/')) result = await api(request, env, ctx, url);
      else if (['GET', 'HEAD'].includes(request.method)) result = await env.ASSETS.fetch(request);
      else throw new Problem(405, 'Method not allowed.');
    } catch (error) {
      const known = error instanceof Problem;
      if (!known) console.error('CRM request unavailable', isPublic ? 'public' : 'staff');
      const status = known ? error.status : 503;
      const message = known ? error.message : 'The service is temporarily unavailable. Please try again.';
      result = isPublic
        ? publicResult(request, env, status, message)
        : Response.json({ message }, { status });
    }
    const response = new Response(result.body, result);
    for (const [key, value] of Object.entries({
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
      'Referrer-Policy': (isPublic && result.headers.get('Referrer-Policy')) || 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        (isPublic && result.headers.get('Content-Security-Policy')) ||
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'",
    }))
      response.headers.set(key, value);
    return response;
  },
  async scheduled(_event, env) {
    await drain(env);
  },
};
