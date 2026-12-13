import { glob, readFile, writeFile } from 'node:fs/promises';
import { compilePage } from './page-markdown.mjs';
import { pageMarkdown } from '../worker/markdown.mjs';
import { parse } from 'parse5';
import sharpService from 'astro/assets/services/sharp';
import { crmOrigin, productionCrmOrigin, siteOrigin } from '../site.config.mjs';
import definitions from '../src/data/forms.mjs';

const paths = [];
const markdownPages = {};
const buildDate = new Date();
const forms = {};
const previewFiles = new Set();
function inspect(node, path, window, formId) {
  const attrs = Object.fromEntries((node.attrs || []).map(a => [a.name,a.value]));
  if (attrs.property === 'og:image') {
    const candidates = attrs['data-image-candidates'] ? JSON.parse(decodeURIComponent(attrs['data-image-candidates'])) : [{ url: attrs.content }];
    for (const candidate of candidates) {
      const url = new URL(candidate.url);
      if (url.origin === siteOrigin && /\.(webp|avif)\.jpg$/i.test(url.pathname)) previewFiles.add(url.pathname);
    }
  }
  if (attrs['data-event-until']) window = { until:attrs['data-event-until'], zone:attrs['data-event-zone'] };
  if (node.tagName === 'form') {
    const id = attrs['data-church-form'];
    formId = id;
    if (!Object.hasOwn(definitions,id)) throw new Error('Unregistered form on ' + path + ': ' + (id || attrs.id || attrs.action || '(missing action)'));
    if (forms[id] && (forms[id].until !== window?.until || forms[id].zone !== window?.zone)) {
      throw new Error('Inconsistent registration window for ' + id);
    }
    const form = forms[id] ??= {path, pages:[], ...window, ...(crmOrigin && {crmOrigin}),
      ...(definitions[id].welcome && { origin: siteOrigin }) };
    if (path.includes('/events/')) form.path = path;
    form.pages.push(path);
  }
  // Validate campus choices in the Worker against the same published options visitors see.
  if (formId && node.tagName === 'select' && attrs.name === 'location') {
    forms[formId].locationOptions = node.childNodes.filter(child => child.tagName === 'option')
      .map(option => option.attrs.find(a => a.name === 'value')?.value).filter(Boolean);
  }
  for (const child of node.childNodes || []) inspect(child, path, window, formId);
}
for await (const file of glob('**/*.html', {cwd: 'dist'})) {
  const html = new TextDecoder('utf-8', {fatal:true}).decode(await readFile('dist/' + file));
  const path = file === 'index.html' ? '/' : '/' + file.slice(0,-5);
  const document = parse(html);
  const plan = compilePage(document, path);
  const markdown = pageMarkdown(plan, new URLSearchParams(), buildDate);
  await writeFile('dist/' + file.slice(0,-5) + '.md', markdown, 'utf8');
  markdownPages[path] = plan.parts.length ? plan : null;
  if (html.includes('data-event-until=')) paths.push(path);
  inspect(document, path);
}
// Social crawlers get a JPEG of the same photo. Keep the WebP/AVIF used in
// the page and convert each selected asset only once, including dated options.
for (const pathname of previewFiles) {
  const source = 'dist' + decodeURI(pathname.slice(0, -4));
  const { data, format } = await sharpService.transform(await readFile(source),
    { src: source, format: 'jpeg', background: 'white' }, { service: { config: {} } }, console);
  if (format !== 'jpeg') throw new Error('Could not create social preview for ' + source);
  await writeFile(source + '.jpg', data);
}
for (const id of Object.keys(definitions)) if (!forms[id]) throw new Error('Unrendered form: ' + id);
const endpoints = Object.keys(forms).sort().map(id => {
  const {pages} = forms[id];
  return '| ' + definitions[id].label + ' | ' + pages.sort().map(page => '`' + page + '`').join(', ') +
    ' | `' + productionCrmOrigin + '/f/' + id + '` |';
});
const inventory = ['# Website form endpoints', '',
  'Each row lists a registered form, the site pages that display it and its production POST endpoint. The hosted demo uses the same paths on `https://presence-forms-test.withersco.workers.dev`. The standalone preview handles these IDs at `/forms/{id}`.', '',
  '| Form | Website pages | CRM endpoint |', '| --- | --- | --- |', ...endpoints, ''].join('\n');
await writeFile('crm/ENDPOINTS.md',inventory);
console.log('Registered ' + endpoints.length + ' website endpoints across ' + Object.values(forms).reduce((n,f) => n + f.pages.length,0) + ' form placements.');
await writeFile('.astro/form-routes.json', JSON.stringify(forms) + '\n');
await writeFile('.astro/calendar-routes.json', JSON.stringify(paths.sort()) + '\n');
await writeFile('.astro/markdown-routes.json', JSON.stringify(markdownPages) + '\n');
