import definitions from '../src/data/forms.mjs';
import routes from '../.astro/form-routes.json' with { type: 'json' };
import { ended } from '../src/lib/calendar.mjs';

const maxBytes = 64 * 1024;
const welcomeOffice = 'info@presence.org.au';
const emailAddress = /^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]+$/;
const isEmail = value => typeof value === 'string' && value.length <= 254 && emailAddress.test(value);
const escape = value => value.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) return new URLSearchParams();
  let size = 0;
  const chunks = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new RangeError();
    }
    chunks.push(value);
  }
  return new URLSearchParams(await new Blob(chunks).text());
}

function validate(fields, body, locationOptions) {
  const answers = [];
  let replyTo;
  let filled = false;
  for (const f of fields) {
    if (f.type === 'section') continue;
    const values = body.getAll(f.id).map(value => value.trim()).filter(Boolean);
    const label = f.label || f.options[0];
    const options = f.id === 'location' ? locationOptions ?? [] : f.options;
    if (f.required && !values.length) return { error:'Please complete “' + label + '”.' };
    if (f.type !== 'checkbox' && values.length > 1) return { error:'Please enter one answer for “' + label + '”.' };
    for (const value of values) {
      if (value.length > (f.type === 'textarea' ? 6000 : 500) || (f.type !== 'textarea' && /[\r\n]/.test(value))) return { error:'Please check the entry for “' + label + '”.' };
      if (options && !options.includes(value)) return { error:'Please select a listed option for “' + label + '”.' };
      if (f.type === 'email') {
        if (!isEmail(value)) return {error:'Please enter a valid email address.'};
        replyTo ??= value;
      }
      if (f.type === 'number' && !/^-?\d+$/.test(value)) return {error:'Please enter a whole number for “' + label + '”.'};
      if (f.type === 'date') {
        const date = new Date(value + 'T00:00:00Z');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+date) || date.toISOString().slice(0,10) !== value) return {error:'Please enter a valid date for “' + label + '”.'};
      }
    }
    if (values.length) filled = true;
    answers.push([label, values.length ? [...new Set(values)].join(', ') : f.type === 'checkbox' ? 'Not selected' : 'Not supplied']);
  }
  return filled ? {answers,replyTo} : {error:'Please enter at least one detail before sending.'};
}

function result(request, status, message, path) {
  const headers = { 'Cache-Control':'no-store', 'X-Robots-Tag':'noindex', 'Vary':'Accept', 'X-Content-Type-Options':'nosniff' };
  if (request.headers.get('Accept')?.includes('application/json')) return Response.json({message},{status,headers});
  const title = status < 400 ? 'Form confirmation' : 'Form update';
  const back = status >= 400 ? '<p>Use your browser’s Back button to review your entries.</p>' : '';
  return new Response('<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + title + ' | Presence Church</title><style>body{max-width:38rem;margin:10vh auto;padding:1.25rem;font:1.15rem/1.55 system-ui}a{color:inherit}</style></head><body><main><p>Presence Church</p><h1>' + title + '</h1><p>' + escape(message) + '</p>' + back + '<p><a href="' + escape(path) + '">Return to the church page</a></p></main></body></html>',{status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
}

function welcomeMessage(welcome, interests, origin) {
  const steps = welcome.steps.filter(step => !interests.length || interests.includes(step.label));
  const links = steps.map(step => ({ label: step.label, url: new URL(step.path, origin).href }));
  const intro = 'Thanks for visiting Presence Church ' + welcome.campus + '. Here are some next steps you can take in your own time.';
  const signoff = 'If you have a question, reply to this email to reach the church office.';
  return {
    subject: 'Your next steps at Presence Church ' + welcome.campus,
    text: [intro, ...links.map(link => link.label + '\n' + link.url), signoff].join('\n\n'),
    html: '<p>' + escape(intro) + '</p><ul>' + links.map(link => '<li><a href="' + escape(link.url) + '">' + escape(link.label) + '</a></li>').join('') + '</ul><p>' + signoff + '</p>',
  };
}

export async function handleForm(request, env, now) {
  const url = new URL(request.url);
  const match = /^\/forms\/([a-z0-9-]+)(\/received)?$/.exec(url.pathname);
  if (!match || !Object.hasOwn(definitions,match[1])) return result(request,404,'This form could not be found.','/');
  const id = match[1], form = definitions[id], route = routes[id];
  const preview = env.FORM_MODE === 'preview';
  const confirmation = preview ? 'Thank you.' : form.confirmation ?? 'Thank you. Your submission has been sent to the church team.';
  if (match[2] && request.method === 'GET') return result(request,200,confirmation,route.path);
  if (match[2] || request.method !== 'POST') return new Response(null,{status:405,headers:{Allow:match[2]?'GET':'POST'}});
  const respond = (code,msg) => result(request,code,msg,route.path);
  if (route.until && ended(route.until,route.zone,now)) return respond(410,'Registration for this event has closed.');
  const origin = request.headers.get('Origin');
  if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') return respond(403,'Please use the form on the church website.');
  if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/x-www-form-urlencoded') return respond(415,'Please submit the website form.');
  if (Number(request.headers.get('Content-Length')) > maxBytes) return respond(413,'The submission is too long.');
  let data;
  try { data = await readBody(request); }
  catch (err) { return respond(err instanceof RangeError ? 413 : 400,'The form could not be read. Please check your entries.'); }
  if (data.get('_website')) return respond(400,'Please use the form on the church website.');
  const { error, answers, replyTo } = validate(form.fields,data,route.locationOptions);
  if (error) return respond(422,error);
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
