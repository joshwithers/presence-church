import { glob, readFile, writeFile } from 'node:fs/promises';
import { compilePage } from './page-markdown.mjs';
import { pageMarkdown } from '../worker/markdown.mjs';
import { parse } from 'parse5';
import sharpService from 'astro/assets/services/sharp';
import { siteOrigin } from '../site.config.mjs';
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
  if (node.tagName === 'form' && attrs.action?.startsWith('/forms/')) {
    const id = attrs.action.slice('/forms/'.length);
    formId = id;
    if (!Object.hasOwn(definitions,id)) throw new Error('Unknown church form ' + id);
    if (forms[id] && (forms[id].until !== window?.until || forms[id].zone !== window?.zone)) {
      throw new Error('Inconsistent registration window for ' + id);
    }
    if (!forms[id] || path.includes('/events/')) forms[id] = { path, ...window,
      ...(definitions[id].welcome && { origin: siteOrigin }) };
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
await writeFile('.astro/form-routes.json', JSON.stringify(forms) + '\n');
await writeFile('.astro/calendar-routes.json', JSON.stringify(paths.sort()) + '\n');
await writeFile('.astro/markdown-routes.json', JSON.stringify(markdownPages) + '\n');
