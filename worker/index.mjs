import markdownPages from '../.astro/markdown-routes.json' with { type: 'json' };
import { pageMarkdown, prefersMarkdown } from './markdown.mjs';
import paths from '../.astro/calendar-routes.json' with { type: 'json' };
import { filterEventsByLocation } from '../src/lib/event-filters.mjs';
import { handleForm } from './forms.mjs';
import { ended } from '../src/lib/calendar.mjs';
import { updateImageMetadata } from './social-image.mjs';

const calendarPages = new Set(paths);

export async function serve(request, env, now = new Date()) {
  const url = new URL(request.url);
  if (url.pathname.startsWith('/forms/')) return handleForm(request, env, now);
  if (request.method !== 'GET' && request.method !== 'HEAD') return env.ASSETS.fetch(request);

  // The home page also accepts the literal "/" + ".md" spelling.
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); }
  catch { return env.ASSETS.fetch(request); }
  const clean = pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '').replace(/\.html$/, '').replace(/\/index$/, '') || '/';
  const markdown = clean.endsWith('.md');
  const path = clean === '/index.md' || clean === '/.md' ? '/' : markdown ? clean.slice(0, -3) : clean;
  if (!Object.hasOwn(markdownPages, path)) return env.ASSETS.fetch(request);
  const file = path === '/' ? '/index.md' : path + '.md';
  if (clean === '/.md' || clean !== url.pathname) {
    url.pathname = markdown ? file : path;
    return Response.redirect(url.href, 308);
  }

  const alternate = new URL(file, url);
  if (path === '/events' && url.searchParams.has('campus')) {
    alternate.searchParams.set('campus', url.searchParams.get('campus'));
  }
  const markdownHref = alternate.pathname + alternate.search;
  const wantsMarkdown = markdown || prefersMarkdown(request.headers.get('Accept'));
  let response;
  if (wantsMarkdown && markdownPages[path]) {
    const body = request.method === 'HEAD' ? null : pageMarkdown(markdownPages[path], url.searchParams, now);
    response = new Response(body, { headers: { 'Cache-Control': 'no-store' } });
  } else if (wantsMarkdown) {
    response = await env.ASSETS.fetch(new Request(alternate, request));
  } else if (calendarPages.has(path) || path === '/events') {
    response = await calendarHtml(request, env, now, path, url);
  } else {
    response = await env.ASSETS.fetch(request);
  }
  const result = new Response(response.body, response);
  result.headers.append('Vary', 'Accept');
  result.headers.append('Link', '<' + markdownHref + '>; rel="alternate"; type="text/markdown", </llms.txt>; rel="describedby"');
  if (wantsMarkdown && (response.ok || response.status === 304)) {
    result.headers.set('Content-Type', 'text/markdown; charset=utf-8');
    result.headers.set('Content-Location', markdownHref);
    result.headers.set('X-Content-Type-Options', 'nosniff');
  } else if (result.headers.get('Content-Type')?.startsWith('text/html')) {
    result.headers.set('Content-Type', 'text/html; charset=utf-8');
  }
  return result;
}

async function calendarHtml(request, env, now, path, url) {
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
  const requested = path === '/events' ? url.searchParams.get('campus')?.trim().toLowerCase() : undefined;
  const campus = markdownPages[path]?.campuses.includes(requested) ? requested : undefined;
  updateImageMetadata(html, campus, now);
  if (path === '/events') {
    if (url.searchParams.has('campus')) {
      const query = new URLSearchParams({ campus: url.searchParams.get('campus') });
      html.on('link[rel="alternate"][type="text/markdown"]', { element(el) { el.setAttribute('href', '/events.md?' + query); } });
    }
    html.on('[data-static-location-nav]', { element(el) { el.removeAttribute('data-static-location-nav'); } });
    filterEventsByLocation(url.searchParams, (selector, element) => html.on(selector, { element }));
  }
  return html.transform(result);
}

export default { fetch(request, env) { return serve(request, env); } };
