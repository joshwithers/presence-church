import definitions from '../src/data/forms.mjs';
import routes from '../.astro/form-routes.json' with { type: 'json' };
import { ended } from '../src/lib/calendar.mjs';

import { providerHandoff } from './provider-handoff.mjs';
import { maxBytes, isEmail, escape, bodyText, validateSubmission, welcomeMessage } from './form-fields.mjs';

const welcomeOffice = 'info@presence.org.au';

function result(request, status, message, path) {
  const headers = { 'Cache-Control':'no-store', 'X-Robots-Tag':'noindex', 'Vary':'Accept', 'X-Content-Type-Options':'nosniff' };
  if (request.headers.get('Accept')?.includes('application/json')) return Response.json({message},{status,headers});
  const title = status < 400 ? 'Form confirmation' : 'Form update';
  const back = status >= 400 ? '<p>Use your browser’s Back button to review your entries.</p>' : '';
  return new Response('<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + title + ' | Presence Church</title><style>body{max-width:38rem;margin:10vh auto;padding:1.25rem;font:1.15rem/1.55 system-ui}a{color:inherit}</style></head><body><main><p>Presence Church</p><h1>' + title + '</h1><p>' + escape(message) + '</p>' + back + '<p><a href="' + escape(path) + '">Return to the church page</a></p></main></body></html>',{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
}

export async function handleForm(request, env, now) {
  const url = new URL(request.url);
  const match = /^\/forms\/([a-z0-9-]+)(\/received)?$/.exec(url.pathname);
  if (!match || !Object.hasOwn(definitions,match[1])) return result(request,404,'This form could not be found.','/');
  const id = match[1], form = definitions[id], route = routes[id];
  if (route.crmOrigin) return result(request,410,'This form has moved. Reopen the church page before submitting.',route.path);
  const preview = env.FORM_MODE === 'preview';
  const confirmation = form.handoff ? 'Use the church form to continue to ' + form.handoff.provider + '.' : preview ? 'Thank you.' : form.confirmation ?? 'Thank you. Your submission has been sent to the church team.';
  if (match[2] && request.method === 'GET') return result(request,200,confirmation,route.path);
  if (match[2] || request.method !== 'POST') return new Response(null,{status:405,headers:{Allow:match[2]?'GET':'POST'}});
  const respond = (code,msg) => result(request,code,msg,route.path);
  if (route.until && ended(route.until,route.zone,now)) return respond(410,'Registration for this event has closed.');
  const origin = request.headers.get('Origin');
  if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') return respond(403,'Please use the form on the church website.');
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/x-www-form-urlencoded') return respond(415,'Please submit the website form.');
  if (Number(request.headers.get('Content-Length')) > maxBytes) return respond(413,'The submission is too long.');
  let data;
  try { data = new URLSearchParams(await bodyText(request)); }
  catch (err) { return respond(err instanceof RangeError ? 413 : 400,'The form could not be read. Please check your entries.'); }
  if (data.get('_website') || (form.handoff?.trap && data.get(form.handoff.trap))) return respond(400,'Please use the form on the church website.');
  const { error, answers, replyTo, valuesById } = validateSubmission(form,data,route.locationOptions);
  if (error) return respond(422,error);
  if (form.handoff) {
    if (preview) return respond(200, 'Preview complete. No request was sent to ' + form.handoff.provider + '.');
    if (env.FORM_MODE !== 'send') return respond(503,'This form is temporarily unavailable.');
    return providerHandoff(request,form,valuesById,url.origin);
  }
  if (!preview) {
    let inboxes;
    try { inboxes = JSON.parse(env.FORM_RECIPIENTS); } catch { /* An incomplete setup must keep the submission unsent. */ }
    const to = inboxes?.[id] ?? inboxes?.[form.inbox];
    const unavailable = 'Email delivery is currently unavailable. Please contact the campus directly.';
    if (env.FORM_MODE !== 'send' || !isEmail(to) || !isEmail(env.FORM_FROM) || !env.EMAIL || !env.FORM_LIMIT) return respond(503,unavailable);
    try {
      const limit = await env.FORM_LIMIT.limit({key:request.headers.get('CF-Connecting-IP') || 'unknown'});
      if (!limit.success) return respond(429,'Too many submissions. Please wait a minute before trying again.');
      const text = answers.map(([label,value]) => label + '\n' + value).join('\n\n');
      const from = {email:env.FORM_FROM,name:'Presence Church website'};
      const label = form.welcome ? 'New visitor at Presence Church ' + form.welcome.campus : form.label;
      const sent = await env.EMAIL.send({
        from, to, ...(replyTo && {replyTo}),
        subject:'Presence Church website — ' + label, text:label + '\nPage: ' + route.path + '\n\n' + text,
        html:'<h1>' + escape(label) + '</h1><p>Page: ' + escape(route.path) + '</p><dl>' + answers.map(([label,value]) => '<dt>' + escape(label) + '</dt><dd>' + escape(value).replaceAll('\n','<br>') + '</dd>').join('') + '</dl>',
      });
      if (!sent?.messageId) return respond(503,unavailable);
    } catch {
      console.error('Church form delivery failed', id);
      return respond(503,unavailable);
    }
    if (form.welcome) {
      try {
        const sent = await env.EMAIL.send({
          from: { email: env.FORM_FROM, name: 'Presence Church' }, to: replyTo,
          ...(replyTo.toLowerCase() !== welcomeOffice && { cc: [welcomeOffice] }), replyTo: welcomeOffice,
          ...welcomeMessage(form.welcome, data.getAll('interests').map(value => value.trim()), route.origin),
        });
        if (!sent?.messageId) throw new Error('Email was not accepted');
      } catch {
        console.error('Church welcome email delivery failed', id);
        return respond(200, 'The campus team has received your details. We couldn’t send your next-steps email. You can find your next step on the campus links page.');
      }
    }
  }
  if (request.headers.get('Accept')?.includes('application/json')) return respond(200,confirmation);
  return new Response(null,{status:303,headers:{Location:'/forms/' + id + '/received','Cache-Control':'no-store'}});
}
