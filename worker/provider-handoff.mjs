import { escape } from './form-fields.mjs';

// Re-post only the provider's approved fields. The browser keeps the visitor's
// confirmation, cookies and checkout with the original Mailchimp list or PayPal button.
export function providerHandoff(request, form, values, siteOrigin) {
  return handoffResponse(request, nativeHandoff(form, values), siteOrigin);
}
export function nativeHandoff(form, values) {
  const { provider, action, trap } = form.handoff;
  const fields = Object.fromEntries(
    form.handoff.fields.map((key) => {
      const answers = values[key] || [];
      return [key, answers.length > 1 ? answers : answers[0] || ''];
    })
  );
  if (trap) fields[trap] = '';
  return { provider, action, fields, method: 'POST' };
}
export function handoffResponse(request, handoff, siteOrigin) {
  const { provider, action, fields, method } = handoff;
  const headers = {
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    Vary: 'Origin, Accept',
  };
  if (request.headers.get('Origin') === siteOrigin) headers['Access-Control-Allow-Origin'] = siteOrigin;
  const message = 'Continue to ' + provider + ' to finish.';
  if (request.headers.get('Accept')?.includes('application/json')) {
    return Response.json({ message, handoff: { method, action, ...(fields && { fields }) } }, { headers });
  }
  if (method === 'GET') return new Response(null, { status: 303, headers: { ...headers, Location: action } });
  const nonce = crypto.randomUUID();
  headers['Content-Security-Policy'] =
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; script-src 'nonce-" +
    nonce +
    "'; form-action " +
    new URL(action).origin;
  headers['Content-Type'] = 'text/html; charset=utf-8';
  const inputs = Object.entries(fields)
    .flatMap(([key, values]) =>
      [values]
        .flat()
        .map((value) => '<input type="hidden" name="' + escape(key) + '" value="' + escape(value) + '">')
    )
    .join('');
  const html = `<!doctype html>
<html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Continue to ${escape(provider)} | Presence Church</title></head><body>
<main><h1>${escape(message)}</h1>
<form method="post" action="${escape(action)}">${inputs}
<button type="submit">Continue to ${escape(provider)}</button></form></main>
<script nonce="${nonce}">document.forms[0].requestSubmit()</script></body></html>`;
  return new Response(html, { headers });
}
