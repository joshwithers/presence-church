import paths from '../.astro/calendar-routes.json' with { type: 'json' };
import { applyEventFilters } from '../src/lib/event-filters.mjs';
import { handleForm } from './forms.mjs';
import { ended } from '../src/lib/calendar.mjs';

const calendarPages = new Set(paths);

export async function serve(request, env, now = new Date()) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/forms/')) return handleForm(request,env,now);
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { return env.ASSETS.fetch(request); }
  const path = pathname.replace(/\/{2,}/g, '/').replace(/\/index(?:\.html)?$|\.html$|\/+$/g, '') || '/';
  if (!['HEAD', 'GET'].includes(request.method) || (!calendarPages.has(path) && path !== '/events')) {
    return env.ASSETS.fetch(request);
  }
  // A static validator describes the build artifact. The rendered calendar can
  // change at local midnight while that artifact and its ETag stay identical.
  const headers = new Headers(request.headers);
  const validators = ['If-None-Match', 'If-Modified-Since', 'Range', 'If-Range'];
  const conditional = validators.some(name => headers.has(name));
  for (const name of validators) headers.delete(name);
  const response = await env.ASSETS.fetch(conditional ? new Request(request, { headers }) : request);
  if (response.status !== 200 || !response.headers.get('Content-Type')?.startsWith('text/html')) return response;
  const result = new Response(response.body, response);
  result.headers.set('Cache-Control', 'no-store');
  for (const header of ['ETag', 'Last-Modified', 'Content-Length']) result.headers.delete(header);
  if (request.method === 'HEAD') return result;
  const html = new HTMLRewriter().on('[data-event-until]', {
    element(element) {
      const expired = ended(element.getAttribute('data-event-until'), element.getAttribute('data-event-zone'), now);
      if (expired !== (element.getAttribute('data-event-state') === 'ended')) element.remove();
      else element.removeAttribute('hidden');
    },
  });
  if (path === '/events') {
    html.on('form[data-static-event-filters]', { element(el) { el.removeAttribute('data-static-event-filters'); } });
    applyEventFilters(url.searchParams, (selector,element) => html.on(selector,{element}), (el,search) => {
      const value = search.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;').replaceAll('>','&gt;');
      el.setAttribute('value',value);
    });
  }
  return html.transform(result);
}

export default { fetch(request, env) { return serve(request, env); } };
